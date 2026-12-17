#!/bin/sh
set -eu
cd "$(dirname "$0")"
if [ ! -e sources.json ]; then
  cp sources.example.json sources.json
  chmod 600 sources.json
fi
docker compose -p qingkong-tv config -q
docker compose -p qingkong-tv up -d --wait
docker compose -p qingkong-tv ps
