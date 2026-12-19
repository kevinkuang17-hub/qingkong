#!/bin/sh
# Run only from a checkout directly inside the existing Compose deployment.
set -eu
cd "$(dirname "$0")"
src=$(pwd -P)
dst=$(dirname "$src")
domain=${1:?请指定域名}
case "$domain" in *[!A-Za-z0-9.-]*|'') exit 1;; esac
fail(){ echo "$*" >&2; exit 1; }
command -v curl >/dev/null
[ "$(git rev-parse --show-toplevel)" = "$src" ] || fail '内层目录不是独立仓库'
rev=$(git rev-parse HEAD)
[ "$rev" = "$(git rev-parse origin/main)" ] || fail '请先同步内层仓库 main 分支'
cd "$dst"
[ -f compose.yaml ] && [ -f server.mjs ] && [ -d public ] && [ ! -L public ] || fail '上级目录不是预期的晴空部署目录'
app=$(docker compose ps -q app)
[ -n "$app" ] || fail '上级目录未找到正在运行的 app'
mount=$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/app"}}{{.Source}}{{end}}{{end}}' "$app")
[ "$mount" = "$dst" ] || fail "容器挂载 $mount 与 $dst 不一致，已停止"
if [ -e .git ]; then
 case "$(git remote get-url origin)" in
  https://github.com/kevinkuang17-hub/qingkong|https://github.com/kevinkuang17-hub/qingkong.git|git@github.com:kevinkuang17-hub/qingkong.git) ;;
  *) fail '外层仓库来源不同，已停止' ;;
 esac
 [ "$(git branch --show-current)" = main ] || fail '外层仓库不在 main 分支'
 git diff --quiet && git diff --cached --quiet || fail '外层仓库有未提交的修改，已停止'
 git fetch "$src" "$rev"
 git merge --ff-only FETCH_HEAD
 [ "$(git rev-parse HEAD)" = "$rev" ] || fail '外层提交与内层不同，已停止'
else
 # No git checkout outside. Export only tracked web runtime files.
 for parent in mobile mobile/android mobile/android/res mobile/android/res/drawable; do
  [ ! -L "$parent" ] || fail "目标是符号链接，停止更新 $parent"
 done
 backup=$(mktemp -d "$dst-web-backup.XXXXXXXX")
 echo "原网页和服务代码备份在 $backup"
 git -C "$src" ls-tree -r --name-only "$rev" | grep -E '^([a-zA-Z0-9_-]+\.mjs|public/[a-zA-Z0-9._-]+|stamp-version\.sh|update-web\.sh|build-android\.sh|mobile/android/(TV\.java|AndroidManifest\.xml|build\.sh|res/drawable/icon\.xml)|webclip\.plist)$' > "$backup/files"
 while IFS= read -r f; do
  [ ! -L "$f" ] || fail "目标是符号链接，停止更新 $f"
  if [ -e "$f" ]; then
   [ -f "$f" ] || fail "目标不是普通文件 $f"
   cp -p --parents "$f" "$backup/"
  fi
 done < "$backup/files"
 git -C "$src" archive --format=tar -o "$backup/release.tar" "$rev" $(cat "$backup/files")
 tar --no-same-owner -xf "$backup/release.tar"
fi
echo "已将 $rev 部署至 $dst"
export QK_RELEASE_SOURCE="$src"
exec sh ./update-web.sh "$domain"
