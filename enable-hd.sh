#!/bin/sh
set -eu
cd "$(dirname "$0")"
mkdir -p private
docker compose --profile hd up -d --build --wait hd
touch private/hd.enabled
echo '按需转码已开启。重新打开频道即可读取画质列表。'
