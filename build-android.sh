#!/bin/sh
set -eu
cd "$(dirname "$0")"
domain=${TV_DOMAIN:-$(sed -n 's/^TV_DOMAIN=//p' .env | head -1)}
[ -n "$domain" ] || { echo "请先设置 TV_DOMAIN"; exit 1; }
umask 077
mkdir -p private/mobile
keydir=${TV_SIGN_DIR:-"$(dirname "$PWD")/qingkong-android-keys"}
if [ -s private/mobile/android.apk ] && { [ ! -s "$keydir/android.jks" ] || [ ! -s "$keydir/password" ]; }; then
 echo '缺少原安卓签名材料，保留已发布 APK。请检查 TV_SIGN_DIR。' >&2
 exit 1
fi
mkdir -p "$keydir"
cache=${TV_SDK_CACHE:-"$(dirname "$PWD")/qingkong-android-sdk"}
mkdir -p "$cache"
for name in platform-35_r02.zip build-tools_r35_linux.zip; do
 if [ ! -s "$cache/$name" ]; then
  curl -fsSL --retry 3 "https://dl.google.com/android/repository/$name" -o "$cache/$name.tmp"
  mv "$cache/$name.tmp" "$cache/$name"
 fi
done
docker run --rm -v "$cache:/archives:ro" --platform linux/amd64 -v "$PWD/mobile/android:/src:ro" -v "$PWD/private/mobile:/out" -v "$keydir:/keys" -e KEYDIR=/keys -e DEST=/out -e TV_DOMAIN="$domain" eclipse-temurin:21-jdk-jammy bash /src/build.sh
echo "安卓安装页 https://$domain/apps"
echo "请离线备份签名目录 $keydir"
