#!/bin/sh
set -eu
cd "$(dirname "$0")"
./deploy.sh --auto-port
docker compose -f compose.yaml -f compose.tls.yaml up -d --wait
docker compose -f compose.yaml -f compose.tls.yaml logs --tail=15 edge
