#!/bin/sh
set -eu
cd "$(dirname "$0")"
docker compose config -q
sh ./stamp-version.sh
docker compose restart app
docker compose up -d --no-deps --wait app
echo "网页、播放接口和 iOS 工程已更新。"
manifest=mobile/android/AndroidManifest.xml
code=$(sed -n 's/.*android:versionCode="\([0-9]*\)".*/\1/p' "$manifest")
apk=private/mobile/android.apk
if [ -s "$apk" ] && [ -n "$code" ] && [ -f private/mobile/android.build ] &&
   [ "$(cat private/mobile/android.build)" = "$code $(sha256sum "$apk" | cut -d' ' -f1)" ]; then
 echo "安卓安装包已是构建 $code"
else
 sh ./build-android.sh
fi
echo '已更新服务器下载页。iOS 原生安装仍需 Apple 签名发布。'
