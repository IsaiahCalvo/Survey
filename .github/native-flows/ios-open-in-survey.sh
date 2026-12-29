#!/usr/bin/env bash
# "Open in Survey" on an iPhone simulator (src/mobile/nativeOpenFile.js): a PDF
# in Safari is shared to Survey and opens under its own name. Nobody is signed
# in here, so it also proves the sign-in card steps aside for the file.
# Usage: <script> OUT_DIR   (UDID = the booted simulator, Survey installed)
set -uo pipefail
OUT="$1/open-in-survey"
mkdir -p "$OUT" "$OUT/site"
node .github/native-flows/make-plan-pdf.mjs "$OUT/site/Level 2 plan.pdf" "Level 2 plan from Safari"
( cd "$OUT/site" && exec python3 -m http.server 8765 --bind 127.0.0.1 ) > "$OUT/server.log" 2>&1 &
SERVER=$!
trap 'kill $SERVER 2>/dev/null' EXIT
for i in $(seq 1 20); do curl -sf -o /dev/null http://127.0.0.1:8765/ && break; sleep 1; done
xcrun simctl terminate "$UDID" com.kalvoe.survey 2>/dev/null
# The first Safari start on a busy runner can outlast openurl's own wait.
for i in 1 2 3; do xcrun simctl openurl "$UDID" "http://127.0.0.1:8765/Level%202%20plan.pdf" && break; sleep 8; done
sleep 12
xcrun simctl io "$UDID" screenshot "$OUT/0-safari.png"
flow() { maestro --device "$UDID" test --test-output-dir "$OUT" ".github/native-flows/$1.yaml"; }
# Survey was closed above, so it runs again only once the sheet hands it the PDF.
running() {
  for i in $(seq 1 10); do
    xcrun simctl spawn "$UDID" launchctl list | grep -q "UIKitApplication:com.kalvoe.survey" && return 0
    sleep 3
  done
  return 1
}
# The share sheet is drawn by another process. It stays blank while Maestro
# watches the screen and drops Maestro's taps, so nothing watches it here, and
# the Mac's own mouse picks Survey, the second app in the row.
if flow ios-open-in-survey; then
  open -a Simulator
  sleep 60
  xcrun simctl io "$UDID" screenshot "$OUT/1-share-sheet.png"
  # A busy Mac's simulator can lose a click: the sheet then just stays open
  # (Dec 29: three lost in a row, twice). So it tries six times, holding the
  # button for a different time each time, always short of a long press.
  try=0
  for hold in 0.15 0.3 0.08 0.4 0.2 0.3; do
    try=$((try + 1))
    open -a Simulator
    swift .github/native-flows/sim-click.swift 0.39 0.74 "$hold"
    screencapture -x "$OUT/mac-$try.png"
    running && break
  done
  xcrun simctl io "$UDID" screenshot "$OUT/2-after-click.png"
  running && flow ios-opened-in-survey && { echo "Open in Survey passed."; exit 0; }
fi
xcrun simctl io "$UDID" screenshot "$OUT/failed.png"
maestro --device "$UDID" hierarchy > "$OUT/failed-hierarchy.json" 2>/dev/null
grep -oE '"(accessibilityText|text|title|resource-id)" ?: ?"[^"]+"' "$OUT/failed-hierarchy.json" | sort -u | head -80
echo "::error::the PDF did not open in Survey from Safari"
exit 1
