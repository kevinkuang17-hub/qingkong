#!/bin/sh
set -eu
cd "$(dirname "$0")"
src=${QK_RELEASE_SOURCE:-.}
if [ ! -e "$src/.git" ]; then
 echo '未找到 Git 历史，保留已有版本信息。' >&2
 exit 0
fi
if [ "$(git -C "$src" rev-parse --is-shallow-repository)" = true ]; then
 git -C "$src" fetch --unshallow origin main
fi
rev=$(git -C "$src" rev-parse HEAD)
number=$(git -C "$src" rev-list --first-parent --count "$rev")
mkdir -p private
tmp=$(mktemp private/web-version.XXXXXXXX)
trap 'rm -f "$tmp"' EXIT
printf '1.4.%s %s\n' "$number" "$rev" > "$tmp"
mv "$tmp" private/web-version
echo "晴空电视 Web v1.4.$number"
