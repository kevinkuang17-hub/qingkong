#!/bin/bash
# Xcode manages the developer identity and provisioning. Never copy keys into this project.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
fail(){ printf '%s\n' "$1" >&2; exit 1; }
mode=${1:-device}
case "$mode" in
 device|store) ;;
 *) fail 'Usage: bash mobile/ios/sign.sh [device|store]' ;;
esac
TV_DOMAIN=${TV_DOMAIN:-$(sed -n 's/^TV_DOMAIN=//p' ../../.env 2>/dev/null || true)}
[[ $TV_DOMAIN =~ ^[a-zA-Z0-9][a-zA-Z0-9.-]*\.[a-zA-Z0-9-]+$ && $TV_DOMAIN != *..* ]] || fail '请设置 TV_DOMAIN，仅填域名。'
[[ ${TEAM_ID:-} =~ ^[A-Z0-9]{10}$ ]] || fail '请填写 Xcode 中的十位 TEAM_ID。'
if [[ $mode == device ]]; then
 BUNDLE_ID=${BUNDLE_ID:-com.qingkong.personal.$TEAM_ID}
 [[ ${DEVICE_ID:-} =~ ^[a-fA-F0-9-]{16,48}$ ]] || fail '请执行 xcrun xctrace list devices，设置真机 DEVICE_ID（UDID）。'
fi
[[ ${BUNDLE_ID:-} =~ ^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$ ]] || fail '请填写 BUNDLE_ID。正式发布须与 App Store Connect 中的记录一致。'
[[ ${BUILD_NUMBER:-1} =~ ^[1-9][0-9]*$ ]] || fail 'BUILD_NUMBER 必须为正整数。'
[[ $(uname -s) == Darwin ]] || fail '请在已登录 Apple 账号的 Mac 上运行，需 Xcode 16 或更新版本。'
for cmd in xcodebuild xcodegen xcrun codesign; do
 command -v "$cmd" >/dev/null || fail "缺少 $cmd，请先安装 Xcode 和 XcodeGen。"
done
xcodegen generate
mkdir -p build
out=$(mktemp -d "$PWD/build/sign.XXXXXXXX")
args=(-project Qingkong.xcodeproj -scheme Qingkong -allowProvisioningUpdates
 CODE_SIGN_STYLE=Automatic "DEVELOPMENT_TEAM=$TEAM_ID" "PRODUCT_BUNDLE_IDENTIFIER=$BUNDLE_ID" "TV_DOMAIN=$TV_DOMAIN")
if [[ -n ${BUILD_NUMBER:-} ]]; then args+=("CURRENT_PROJECT_VERSION=$BUILD_NUMBER"); fi
verify(){
 local app=$1
 codesign --verify --strict --deep "$app"
 local info
 info=$(codesign -dv --verbose=4 "$app" 2>&1)
 grep -Fxq "TeamIdentifier=$TEAM_ID" <<<"$info" || fail '签名团队不匹配。'
 grep -Fxq "Identifier=$BUNDLE_ID" <<<"$info" || fail '签名标识不匹配。'
 [[ $(/usr/libexec/PlistBuddy -c 'Print :TVDomain' "$app/Info.plist") == "$TV_DOMAIN" ]] || fail '站点域名不匹配。'
}
if [[ $mode == device ]]; then
 xcodebuild "${args[@]}" -configuration Debug -destination "platform=iOS,id=$DEVICE_ID" \
  -allowProvisioningDeviceRegistration -derivedDataPath "$out/Derived" build
 app="$out/Derived/Build/Products/Debug-iphoneos/Qingkong.app"
 verify "$app"
 xcrun devicectl device install app --device "$DEVICE_ID" "$app"
 echo '签名和安装完成，请在手机上打开晴空电视。'
else
 archive="$out/Qingkong.xcarchive"
 xcodebuild "${args[@]}" -configuration Release -destination 'generic/platform=iOS' -archivePath "$archive" archive
 cat >"$out/options.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>method</key><string>app-store-connect</string>
<key>destination</key><string>export</string>
<key>signingStyle</key><string>automatic</string>
<key>teamID</key><string>$TEAM_ID</string>
<key>manageAppVersionAndBuildNumber</key><false/>
</dict></plist>
PLIST
 xcodebuild -exportArchive -allowProvisioningUpdates -archivePath "$archive" \
  -exportOptionsPlist "$out/options.plist" -exportPath "$out/export"
 packages=("$out/export/"*.ipa)
 [[ ${#packages[@]} == 1 && -s ${packages[0]} ]] || fail '没有得到唯一的 IPA。'
 ditto -x -k "${packages[0]}" "$out/check"
 verify "$out/check/Payload/Qingkong.app"
 echo "已验证签名，尚未上传 App Store Connect。安装包位于 ${packages[0]}"
fi
