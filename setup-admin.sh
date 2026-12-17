#!/bin/sh
set -eu
cd "$(dirname "$0")"
umask 077
mkdir -p private
chmod 700 private
if [ ! -s private/key.sha256 ] || [ "${1:-}" = "--reset" ]; then
 key=$(openssl rand -hex 32)
 printf '%s' "$key" | sha256sum | cut -d' ' -f1 > private/key.sha256
 printf '管理密钥（仅本次显示，请保存） %s\n' "$key"
fi
docker compose up -d --no-deps --force-recreate --wait app
echo '应用已启动，使用站点 /admin 入口。'
