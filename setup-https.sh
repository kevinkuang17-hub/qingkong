#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
umask 077
domain=${1:?Usage: ./setup-https.sh tv.example.com}
[[ $domain =~ ^[a-zA-Z0-9.-]+$ ]] || exit 1
read -rp "Let's Encrypt 邮箱: " mail
[[ $mail =~ ^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+$ ]] || exit 1
install -d -m 700 /etc/qingkong
read -rsp "Cloudflare DNS API Token (输入隐藏): " token
echo
[[ -n $token ]] || exit 1
printf '%s' "$token" > /etc/qingkong/cloudflare.token
chmod 600 /etc/qingkong/cloudflare.token
unset token
touch .env
sed -i -E '/^[[:space:]]*(export[[:space:]]+)?(TV_DOMAIN|ACME_EMAIL)[[:space:]]*=/d' .env
printf '\nTV_DOMAIN=%s\nACME_EMAIL=%s\n' "$domain" "$mail" >> .env
exec ./https.sh
