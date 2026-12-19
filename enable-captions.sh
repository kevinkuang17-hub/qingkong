#!/bin/sh
set -eu
cd "$(dirname "$0")"
multi=${TV_WHISPER_MULTI:-0}
if [ "${1:-}" = "--multi" ]; then multi=1; fi
mkdir -p private/models/whisper
if [ "$multi" = "1" ]; then mkdir -p private/models/whisper-multi; fi
(
 cd private/models
 while read -r hash file; do
  if [ "$multi" = "1" ] && [ "${file#whisper/}" != "$file" ]; then continue; fi
  if printf '%s  %s\n' "$hash" "$file" | sha256sum -c - >/dev/null 2>&1; then continue; fi
  case "$file" in
   whisper/*) url="https://huggingface.co/Systran/faster-whisper-tiny.en/resolve/main/${file#whisper/}" ;;
   zh.zip) url=https://argos-net.com/v1/translate-en_zh-1_9.argosmodel ;;
   *) exit 1 ;;
  esac
  curl --retry 3 -fsSL "$url" -o "$file.part"
  printf '%s  %s\n' "$hash" "$file.part" | sha256sum -c -
  mv "$file.part" "$file"
 done < ../../captions/checksums
 if [ "$multi" = "1" ]; then
  for name in config.json model.bin tokenizer.json vocabulary.txt; do
   if [ ! -s "whisper-multi/$name" ]; then
    curl --retry 3 -fsSL "https://huggingface.co/Systran/faster-whisper-tiny/resolve/main/$name" -o "whisper-multi/$name.part"
    mv "whisper-multi/$name.part" "whisper-multi/$name"
   fi
  done
 else
  sha256sum -c ../../captions/checksums
 fi
 unzip -qo zh.zip
)
docker compose --profile captions up -d --build --wait captions
touch private/captions.enabled
if [ "$multi" = "1" ]; then
 echo '多语种自动识别中文字幕服务已开启（支持英语/日语/韩语/法语/德语等 99 种外语自动转中文）'
else
 echo '中文字幕服务已开启，请重新打开英语/国际频道（如需支持多语种自动识别，请运行 ./enable-captions.sh --multi）'
fi
