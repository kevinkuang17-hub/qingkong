#!/bin/sh
set -eu
cd "$(dirname "$0")"
mkdir -p private/models/whisper
(
 cd private/models
 for name in config.json tokenizer.json vocabulary.txt model.bin; do
  curl --retry 3 -fsSL "https://huggingface.co/Systran/faster-whisper-tiny.en/resolve/main/$name" -o "whisper/$name"
 done
 curl --retry 3 -fsSL https://argos-net.com/v1/translate-en_zh-1_9.argosmodel -o zh.zip
 sha256sum -c ../../captions/checksums
 unzip -qo zh.zip
)
docker compose --profile captions up -d --build --wait captions
touch private/captions.enabled
echo '中文字幕服务已开启，请重新打开英语频道'
