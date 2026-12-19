#!/bin/sh
set -eu
cd "$(dirname "$0")"
if [ ! -e sources.json ]; then
  cp sources.example.json sources.json
  chmod 600 sources.json
fi
project=${COMPOSE_PROJECT_NAME:-qingkong-tv}
compose() { docker compose -p "$project" "$@"; }
compose config -q
sh ./stamp-version.sh
if [ "${1:-}" = "--auto-port" ]; then
  # Keep the configured port if it works. Retry only a host port collision.
  export TV_BIND=127.0.0.1
  log=$(mktemp)
  trap 'rm -f "$log"' EXIT
  next=19090
  while ! compose up -d --wait >"$log" 2>&1; do
    cat "$log" >&2
    if ! grep -Eiq 'port is already allocated|address already in use' "$log" || [ "$next" -gt 19100 ]; then
      exit 1
    fi
    export TV_PORT=$next
    echo "尝试 127.0.0.1:$next"
    next=$((next+1))
  done
  port=$(compose port web 80 | awk -F: 'NR==1 {print $NF}')
  case "$port" in ''|*[!0-9]*) exit 1;; esac
  touch .env
  sed -i -E '/^[[:space:]]*(export[[:space:]]+)?TV_(PORT|BIND)[[:space:]]*=/d' .env
  printf '\nTV_BIND=127.0.0.1\nTV_PORT=%s\n' "$port" >> .env
else
  compose up -d --wait
fi
compose ps
echo "Web: http://$(compose port web 80)"
