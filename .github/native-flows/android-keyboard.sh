#!/usr/bin/env bash
# KAL-1018: the keyboard slides over the app (docs/suite/SUITE-RULES.md, "The
# phone keyboard"). A Text box tapped low on the page brings the keyboard up:
# the web view keeps its size, the bars stay put, the plan keeps its zoom, and
# the box sits above the keys. Runs after android-snap.sh, on the same page, in
# "Pencil only" mode (input goes through the stylus).
set -euo pipefail
OUT="$1"
# Google's keyboard shows a card about handwriting in place of its keys.
adb shell settings put secure stylus_handwriting_enabled 0
# The test phone has the computer's keyboard plugged in, and Android's own keyboard then
# draws no keys, whatever "show_ime_with_hard_keyboard" says. Unplug it (typing by adb needs none).
adb shell settings put secure show_ime_with_hard_keyboard 1
for path in $(adb shell dumpsys input | tr -d '\r' | awk '/^ +[0-9]+: / { name = tolower($0) } /Classes:/ { keys = /ALPHAKEY/ || name ~ /qwerty/ } /Path: \/dev\/input/ { if (keys) print $2; keys = 0 }' | sort -u); do
  echo "unplug the hardware keyboard: $path"
  adb shell su 0 rm "$path"
done
sleep 3
PID=$(adb shell pidof com.kalvoe.survey | tr -d '\r')
adb forward tcp:9222 "localabstract:webview_devtools_remote_$PID"
ev() { node .github/native-flows/webview-storage.mjs --eval "$1"; }
pick() { ev "(() => { const b = [...document.querySelectorAll('button,[role=button],[role=menuitem]')].filter(b => b.offsetParent).find(b => (b.getAttribute('aria-label') || b.textContent || '').trim() === '$1'); if (!b) return 'missing'; b.click(); return 'ok'; })()"; }
fail() {
  echo "::error::$1"
  adb shell dumpsys window InputMethod | grep -E "mGivenContentInsets|frame=|isOnScreen" | head -4 || true
  adb shell dumpsys input | grep -E "^ +[0-9-]+: |Classes:|Path:" | head -40 || true
  adb shell dumpsys activity com.kalvoe.survey | grep -oE "(qwerty|nokeys)[^ ]*" | head -2 || true
  adb exec-out screencap -p > "$OUT/28-keyboard-failed.png"
  exit 1
}
# view: the web view's height; page: the page's width on screen (its zoom); foot: the lowest bar's foot; field: the box typed in; keys: what the page was told.
look() { ev "(() => { const box = (e) => e && e.getBoundingClientRect(); const f = document.activeElement; const typing = f && (f.isContentEditable || /^(TEXTAREA|INPUT)$/.test(f.tagName)); const page = box(document.querySelector('.survey-pdfjs-page-div')); const dock = box(document.querySelector('.mobile-pdf-dock')); return JSON.stringify({ view: innerHeight, seen: Math.round(visualViewport.height), page: Math.round(page?.width || 0), foot: Math.round(dock?.bottom || 0), field: typing ? Math.round(box(f).bottom) : null, keys: Math.round(parseFloat(document.documentElement.style.getPropertyValue('--keyboard-inset')) || 0) }); })()"; }
W=$(adb shell wm size | sed 's/.*: //;s/x.*//' | tr -d '\r'); H=$(adb shell wm size | sed 's/.*x//' | tr -d '\r')
[ "$(pick Text)" = ok ] || fail "no Text tool"
sleep 1
BEFORE=$(look); echo "before: $BEFORE"
adb shell input stylus tap $((W / 2)) $((H * 70 / 100)); sleep 4
adb shell input text "Low"; sleep 2
UP=$(look); echo "keyboard up: $UP"
adb exec-out screencap -p > "$OUT/28-keyboard-up.png"
node -e '
  const [a, b] = process.argv.slice(1).map((s) => JSON.parse(s));
  const wrong = [];
  if (b.field === null) wrong.push("no box is being typed in");
  if (b.keys < 150) wrong.push("the page was not told about the keyboard");
  if (b.view !== a.view) wrong.push("the keyboard made the app shorter");
  if (b.page !== a.page) wrong.push("the plan changed its zoom");
  if (b.foot !== a.foot) wrong.push("the bars moved");
  if (b.field > b.view - b.keys) wrong.push("the keyboard covers the box");
  if (wrong.length) { console.log(wrong.join("; ")); process.exit(1); }
' "$BEFORE" "$UP" > "$OUT/keyboard.txt" || fail "$(cat "$OUT/keyboard.txt")"
# Back takes the keyboard down, and the page is told.
adb shell input keyevent KEYCODE_BACK; sleep 2
DOWN=$(look); echo "keyboard down: $DOWN"
adb exec-out screencap -p > "$OUT/29-keyboard-down.png"
[ "$(node -p 'JSON.parse(process.argv[1]).keys' "$DOWN")" = 0 ] || fail "the page still thinks the keyboard is up"
# Keep the words with the tick: while you type, the first press elsewhere only ends the
# typing (docs/DISMISS-RULES.md, R3), so the next walk's Back would be spent on that.
[ "$(pick "Keep text")" = ok ] || fail "no tick beside the text box"
sleep 2
[ "$(ev "document.querySelector('[data-text-edit-overlay]') ? 'open' : 'shut'")" = shut ] || fail "the tick did not end the typing"
adb shell settings put secure show_ime_with_hard_keyboard 0
echo "Keyboard check passed."
