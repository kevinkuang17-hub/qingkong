"""One local CPU worker. Accept media bytes only, never fetch a source URL."""
import io, json, os, threading, re, subprocess
from difflib import SequenceMatcher
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import av
import numpy as np
import ctranslate2
import sentencepiece
from faster_whisper import WhisperModel

root = os.getenv("MODELS", "/models") + "/"
whisper_dir = root + "whisper-multi" if os.path.isfile(root + "whisper-multi/model.bin") else root + "whisper"
whisper = WhisperModel(whisper_dir, device="cpu", compute_type="int8", cpu_threads=2, num_workers=2)
multilingual = bool(getattr(whisper.model, "is_multilingual", False))
pair = root + "translate-en_zh-1_9/"
tokenizer = sentencepiece.SentencePieceProcessor(model_file=pair + "sentencepiece.model")
translator = ctranslate2.Translator(pair + "model", device="cpu", compute_type="int8", intra_threads=2)
slots = threading.BoundedSemaphore(2)
vtt_slots = threading.BoundedSemaphore(2)

def chinese(text):
    tokens = tokenizer.encode(text.strip(), out_type=str)
    words = translator.translate_batch([tokens], beam_size=2, max_decoding_length=125)[0].hypotheses[0]
    return "".join(words).replace("▁", " ").strip()


def translate_vtt(text):
    out = []
    cue = []
    in_skip = False
    def flush():
        if not cue:
            return
        joined = " ".join(cue).strip()
        cue.clear()
        if re.search(r"[\u4e00-\u9fff]", joined) or not re.search(r"[A-Za-z]{2,}", joined):
            out.append(joined)
            return
        try:
            zh = chinese(joined)
            out.append(zh or joined)
        except Exception:
            out.append(joined)
    for raw in text.splitlines():
        line = raw.strip()
        if not line:
            flush()
            in_skip = False
            out.append("")
            continue
        if line.startswith(("WEBVTT", "X-TIMESTAMP-MAP", "Region:", "STYLE", "NOTE")):
            flush()
            in_skip = line.startswith(("STYLE", "NOTE"))
            out.append(raw)
            continue
        if in_skip or "-->" in line or line.isdigit():
            flush()
            out.append(raw)
            continue
        clean = re.sub(r"<[^>]+>", "", line).strip()
        if clean:
            cue.append(clean)
    flush()
    return "\n".join(out) + "\n"


def read_strip(frame):
    # DW English's dark lower third, excluding the static DW NEWS logo.
    if frame.width > 4096 or frame.height > 2160 or frame.height < 360:
        return ""
    gray = frame.to_ndarray(format="gray")
    h, w = gray.shape
    strip = gray[round(.910*h):round(.965*h), round(.176*w):round(.937*w)]
    if np.mean(strip < 100) < .52 or np.mean(strip > 145) < .025:
        return ""
    enlarged = av.VideoFrame.from_ndarray(np.ascontiguousarray(strip), format="gray")
    pixels = enlarged.reformat(width=2000, height=82, format="gray").to_ndarray()
    image = b"P5\n2000 82\n255\n" + (255 - pixels).tobytes()
    raw = subprocess.run(["tesseract", "stdin", "stdout", "-l", "eng", "--psm", "7"],
                         input=image, env={**os.environ,"OMP_THREAD_LIMIT":"1"}, timeout=1.5, capture_output=True, check=True).stdout
    text = " ".join(raw.decode("utf8", "ignore").split())
    if len(text) > 180 or len(re.findall(r"[a-zA-Z]{3,}", text)) < 4:
        return ""
    return text


def news_strip(raw):
    # Two samples avoid translating the two cut-off words at the crop edges.
    lines = []
    with av.open(io.BytesIO(raw), format="mpegts", options={"protocol_whitelist": "pipe"}) as video:
        if not video.streams.video:
            return ""
        stream = video.streams.video[0]
        stream.thread_count = 1
        stream.codec_context.skip_frame = "NONREF"
        for i, frame in enumerate(video.decode(video=0)):
            if i == 0:
                first = frame.time
            if i == 0 or (frame.time is not None and first is not None and frame.time-first >= 3.5):
                lines.append(read_strip(frame))
            if len(lines) >= 2 or i >= 110:
                break
    lines = [line for line in lines if line]
    if not lines:
        return ""
    words = lines[0].split()
    if len(lines) == 2:
        other = lines[1].split()
        # Join only when a long run of words agrees at the moving boundary.
        match = SequenceMatcher(None, words, other, autojunk=False).find_longest_match()
        if match.size >= 4 and match.b <= 1 and match.a+match.size >= len(words)-2:
            words = words[:match.a+match.size] + other[match.b+match.size:]
    text = " ".join(words[1:-1]).strip(" .,|•-")
    if len(text) < 18:
        return ""
    return " · ".join(chinese(item) for item in re.split(r" [•·|\-] ", text) if len(item) >= 12)


def translate(raw, ticker=False):
    result = {}
    try:
        result = speech(raw)
    except Exception:
        if not ticker:
            raise
    if ticker:
        try:
            result["ticker"] = news_strip(raw)
        except Exception:
            result["ocrError"] = True
    return result


def open_audio(raw):
    if len(raw) > 376 and raw[0] == 71 and raw[188] == 71 and raw[376] == 71:
        return av.open(io.BytesIO(raw), format="mpegts", options={"protocol_whitelist": "pipe"})
    return av.open(io.BytesIO(raw))


def speech(raw):
    audio, pts = [], None
    with open_audio(raw) as container:
        converter = av.AudioResampler(format="flt", layout="mono", rate=16000)
        samples = 0
        for frame in container.decode(audio=0):
            if pts is None and frame.pts is not None and frame.time_base is not None:
                pts = round(frame.pts * frame.time_base * 90000)
            for part in converter.resample(frame):
                audio.append(part.to_ndarray().flatten())
                samples += part.samples
            if samples > 320000:
                break
    if not audio:
        return {}
    if pts is None:
        pts = 0
    arr = np.concatenate(audio)
    opts = dict(beam_size=1, condition_on_previous_text=False, temperature=(0.0, 0.2), word_timestamps=False, no_repeat_ngram_size=5, max_new_tokens=100)
    if multilingual:
        segments, info = whisper.transcribe(arr, task="translate", **opts)
        lang = getattr(info, "language", "en")
        prob = getattr(info, "language_probability", 0)
        if lang == "zh" and prob >= 0.75:
            return {"pts": pts % (1 << 33), "cues": [], "lang": "zh"}
        seg_list = list(segments)
        if not seg_list and lang == "en":
            segments, info = whisper.transcribe(arr, language="en", task="transcribe", **opts)
            seg_list = list(segments)
    else:
        segments, info = whisper.transcribe(arr, language="en", **opts)
        lang = "en"
        seg_list = list(segments)
    cues = []
    for segment in seg_list:
        text = segment.text.strip()
        if not text or segment.no_speech_prob > 0.85:
            continue
        zh = chinese(text)
        if zh:
            cues.append([segment.start, segment.end, zh])
    return {"pts": pts % (1 << 33), "cues": cues, "lang": lang}

class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200 if self.path == "/health" else 404)
        self.end_headers()

    def do_POST(self):
        size = int(self.headers.get("Content-Length", "0"))
        if self.path == "/translate-vtt" and 0 < size <= 512 * 1024:
            if not vtt_slots.acquire(timeout=1.5):
                return self.send_error(503)
            try:
                self.connection.settimeout(5)
                translated = translate_vtt(self.rfile.read(size).decode("utf8", "ignore")).encode("utf8")
                self.send_response(200)
                self.send_header("Content-Type", "text/vtt; charset=utf-8")
                self.send_header("Content-Length", str(len(translated)))
                self.end_headers()
                self.wfile.write(translated)
            except Exception:
                self.send_error(422)
            finally:
                vtt_slots.release()
            return
        if self.path != "/translate" or not 0 < size <= 10 * 1024 * 1024:
            return self.send_error(400)
        if not slots.acquire(False):
            return self.send_error(503)
        try:
            self.connection.settimeout(10)
            result = json.dumps(translate(self.rfile.read(size), self.headers.get("X-TV-Channel") == "dwenglish")).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(result)
        except Exception:
            self.send_error(422)
        finally:
            slots.release()

if __name__ == "__main__":
    ThreadingHTTPServer(("0.0.0.0", 8765), Handler).serve_forever()
