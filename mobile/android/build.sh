#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
[[ ${TV_DOMAIN:-} =~ ^[a-zA-Z0-9.-]+$ ]] || { echo "Set TV_DOMAIN"; exit 1; }
export SDK=${SDK:-/tmp/sdk}
mkdir -p "$SDK"
sdkfile(){
 if [[ ! -d "$SDK/$3" ]]; then
  cp "/archives/$1" "$SDK/$1"
  echo "$2  $SDK/$1" | sha256sum -c -
  (cd "$SDK" && jar xf "$1")
 fi
}
sdkfile build-tools_r35_linux.zip bd3a4966912eb8b30ed0d00b0cda6b6543b949d5ffe00bea54c04c81e1561d88 android-15
sdkfile platform-35_r02.zip 0988cacad01b38a18a47bac14a0695f246bc76c1b06c0eeb8eb0dc825ab0c8e0 android-35
chmod +x "$SDK/android-15/"{aapt,d8,zipalign,apksigner}
export PATH="$SDK/android-15:$PATH"
jar="$SDK/android-35/android.jar"
work=$(mktemp -d)
mkdir "$work/classes"
echo "package com.qingkong.live; final class Site {static final String URL=\"https://$TV_DOMAIN\";}" > "$work/Site.java"
java com.sun.tools.javac.Main -encoding UTF-8 -source 8 -target 8 -bootclasspath "$SDK/android-15/core-lambda-stubs.jar:$jar" -d "$work/classes" TV.java "$work/Site.java"
aapt package -f -M AndroidManifest.xml -S res -I "$jar" -F "$work/app.apk"
d8 --lib "$jar" --min-api 26 --output "$work" "$work"/classes/com/qingkong/live/*.class
cd "$work"
aapt add app.apk classes.dex
zipalign -f 4 app.apk aligned.apk
mkdir -p "$KEYDIR" "$DEST"
if [[ ! -f "$KEYDIR/android.jks" ]];then
 head -c 32 /dev/urandom | base64 > "$KEYDIR/password"
 keytool -genkeypair -keystore "$KEYDIR/android.jks" -storepass:file "$KEYDIR/password" -alias tv -dname "CN=Qingkong TV" -validity 10000 -keyalg RSA -keysize 3072
fi
apksigner sign --ks "$KEYDIR/android.jks" --ks-pass "file:$KEYDIR/password" --out tv.apk aligned.apk
apksigner verify --verbose tv.apk
aapt dump badging tv.apk | head -4 || true
if [[ -s "$DEST/android.apk" ]]; then
 signer(){ apksigner verify --print-certs "$1" | sed -n 's/^Signer #1 certificate SHA-256 digest: //p'; }
 previous=$(signer "$DEST/android.apk")
 [[ -n "$previous" && "$previous" = "$(signer tv.apk)" ]] || { echo '签名不同，已保留原 APK。请恢复原签名目录。'; exit 1; }
fi
cp tv.apk "$DEST/android.tmp"
mv "$DEST/android.tmp" "$DEST/android.apk"
sha256sum "$DEST/android.apk"
code=$(aapt dump badging tv.apk | sed -n "s/^package: .*versionCode='\([0-9]*\)'.*/\1/p")
[[ "$code" =~ ^[0-9]+$ ]]
printf '%s %s\n' "$code" "$(sha256sum tv.apk | cut -d' ' -f1)" > "$DEST/build.tmp"
mv "$DEST/build.tmp" "$DEST/android.build"
