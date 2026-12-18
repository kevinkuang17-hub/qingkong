#!/bin/bash
set -eu
cd "$(dirname "$0")"
: "${TV_DOMAIN:?Set TV_DOMAIN}"
: "${TEAM_ID:?Set Apple Developer team ID}"
: "${BUNDLE_ID:?Set a unique bundle ID}"
xcodegen generate
xcodebuild -project Qingkong.xcodeproj -scheme Qingkong -configuration Release \
 -destination 'generic/platform=iOS' -archivePath "$PWD/build/Qingkong.xcarchive" \
 DEVELOPMENT_TEAM="$TEAM_ID" PRODUCT_BUNDLE_IDENTIFIER="$BUNDLE_ID" TV_DOMAIN="$TV_DOMAIN" \
 CURRENT_PROJECT_VERSION="${BUILD_NUMBER:-1}" -allowProvisioningUpdates archive
open build/Qingkong.xcarchive
