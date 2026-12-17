#!/bin/sh
set -eu
if [ "$#" -lt 1 ]; then echo '使用 ./import.sh 清单文件 到期时间 [--apply]' >&2;exit 1;fi
file=$(realpath "$1")
test -f "$file"
cd "$(dirname "$0")"
docker run --rm --network none --user "$(id -u):$(id -g)" -v "$PWD:/app" -v "$file:/input:ro" -w /app node:22-alpine node import.mjs /input "${2:-}" "${3:-}"
