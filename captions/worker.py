"""One local CPU worker. Accept media bytes only, never fetch a source URL."""
import io, json, os, threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import av
import numpy as np
import ctranslate2
import sentencepiece
from faster_whisper import WhisperModel

root = os.getenv("MODELS", "/models") + "/"
whisper = WhisperModel(root + "whisper", device="cpu", compute_type="int8", cpu_threads=2)
pair = root + "translate-en_zh-1_9/"
tokenizer = sentencepiece.SentencePieceProcessor(model_file=pair + "sentencepiece.model")
translator = ctranslate2.Translator(pair + "model", device="cpu", compute_type="int8", intra_threads=2)
slots = threading.BoundedSemaphore(1)

def translate(raw):
    audio, pts = [], None
    with av.open(io.BytesIO(raw), format="mpegts", options={"protocol_whitelist": "pipe"}) as container:
        converter = av.AudioResampler(format="flt", layout="mono", rate=16000)
        samples = 0
        for frame in container.decode(audio=0):
            if pts is None and frame.pts is not None:
                pts = round(frame.pts * frame.time_base * 90000)
            for part in converter.resample(frame):
                audio.append(part.to_ndarray().flatten())
                samples += part.samples
            if samples > 320000:
                break
    if not audio or pts is None:
        return {}
    segments, _ = whisper.transcribe(np.concatenate(audio), language="en", beam_size=1,
        condition_on_previous_text=False, temperature=0, word_timestamps=False)
    cues = []
    for segment in segments:
        if not segment.text.strip() or segment.no_speech_prob > 0.65:
            continue
        tokens = tokenizer.encode(segment.text.strip(), out_type=str)
        words = translator.translate_batch([tokens], beam_size=2, max_decoding_length=125)[0].hypotheses[0]
        zh = "".join(words).replace("▁", " ").strip()
        if zh:
            cues.append([segment.start, segment.end, zh])
    return {"pts": pts % (1 << 33), "cues": cues}

class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200 if self.path == "/health" else 404)
        self.end_headers()

    def do_POST(self):
        size = int(self.headers.get("Content-Length", "0"))
        if self.path != "/translate" or not 0 < size <= 10 * 1024 * 1024:
            return self.send_error(400)
        if not slots.acquire(False):
            return self.send_error(503)
        try:
            self.connection.settimeout(10)
            result = json.dumps(translate(self.rfile.read(size))).encode()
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
