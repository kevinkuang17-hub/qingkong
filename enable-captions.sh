#!/bin/sh
set -eu
cd "$(dirname "$0")"
mkdir -p private/models/whisper
(
 cd private/models
 while read -r hash file; do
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
 sha256sum -c ../../captions/checksums
 unzip -qo zh.zip
)
docker compose --profile captions up -d --build --wait captions
touch private/captions.enabled
echo '中文字幕服务已开启，请重新打开英语频道'
