#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
xcodegen generate
target="$(mktemp -d)"
xcodebuild -project Qingkong.xcodeproj -scheme Qingkong -configuration Release \
 -destination 'generic/platform=iOS' -derivedDataPath "$target" \
 CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO TV_DOMAIN="${TV_DOMAIN:-}" build
mkdir -p "$target/Payload" build
ditto "$target/Build/Products/Release-iphoneos/Qingkong.app" "$target/Payload/Qingkong.app"
ditto -c -k --keepParent "$target/Payload" "$PWD/build/Qingkong-unsigned.ipa"
unzip -tq build/Qingkong-unsigned.ipa
