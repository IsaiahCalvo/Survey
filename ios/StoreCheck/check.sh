#!/bin/bash
# KalvoeStore.swift against Apple's App Store testing kit (README.md). macOS only.
set -euo pipefail
cd "$(dirname "$0")"
OUT="${1:-$PWD/build}"
mkdir -p "$OUT"
command -v xcodegen >/dev/null || brew install --quiet xcodegen
xcodegen generate --quiet
UDID=$(xcrun simctl list devices available -j | node -e '
  const d = JSON.parse(require("fs").readFileSync(0)).devices;
  const all = Object.entries(d).filter(([r]) => r.includes("iOS")).flatMap(([, l]) => l);
  console.log(all.reverse().find((x) => x.name.startsWith("iPhone")).udid)')
status=0
xcodebuild test -project StoreCheck.xcodeproj -scheme StoreCheck -destination "id=$UDID" \
  -derivedDataPath "$OUT/derived" > "$OUT/store-check.log" 2>&1 || status=$?
grep -E "error:|Test Case .*(passed|failed)|TEST (SUCCEEDED|FAILED)" "$OUT/store-check.log" | sort -u || true
[ "$status" = 0 ] || { tail -60 "$OUT/store-check.log"; exit "$status"; }
node readPurchases.mjs "$OUT/store-check.log"
