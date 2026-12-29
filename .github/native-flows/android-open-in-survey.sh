#!/usr/bin/env bash
# "Open in Survey" (src/mobile/nativeOpenFile.js): a PDF tapped in the phone's
# own Files app opens in Survey under its own name, with its words drawn. Twice: with Survey already
# running (appUrlOpen) and from a cold start (the launch url).
# Usage: <script> OUT_DIR
set -euo pipefail
OUT="$1"
APP=com.kalvoe.survey
TMP=$(mktemp -d)
ev() { node .github/native-flows/webview-storage.mjs --eval "$1"; }
attach() {
  for _ in $(seq 1 30); do
    PID=$(adb shell pidof "$APP" | tr -d '\r' || true)
    if [ -n "$PID" ]; then
      adb forward tcp:9222 "localabstract:webview_devtools_remote_$PID" >/dev/null
      ev "'up'" >/dev/null 2>&1 && return 0
    fi
    sleep 1
  done
  echo "::error::no Survey web view after opening the file"; return 1
}
screen() { adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 || true; adb shell cat /sdcard/ui.xml 2>/dev/null || true; }
# Tap the first thing on screen whose text is exactly $1. 1 when it isn't there.
tap_text() {
  local at
  at=$(screen | WANT="$1" node -e '
    const xml = require("fs").readFileSync(0, "utf8");
    for (const node of xml.match(/<node [^>]*>/g) || []) {
      const text = /\btext="([^"]*)"/.exec(node)?.[1];
      const box = /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(node);
      if (text !== process.env.WANT || !box) continue;
      const [x1, y1, x2, y2] = box.slice(1).map(Number);
      console.log(Math.round((x1 + x2) / 2), Math.round((y1 + y2) / 2));
      break;
    }')
  [ -n "$at" ] || return 1
  # shellcheck disable=SC2086
  adb shell input tap $at
}
open_from_files() { # <file name> <shot name>
  adb shell am start -W -a android.intent.action.VIEW_DOWNLOADS >/dev/null
  local tapped=''
  for _ in $(seq 1 20); do tap_text "$1" && { tapped=1; break; }; sleep 1; done
  if [ -z "$tapped" ]; then
    adb exec-out screencap -p > "$OUT/$2-files-missing.png"; screen > "$OUT/$2-files.xml"
    echo "::error::$1 is not listed in the Files app"; return 1
  fi
  # Survey may be the only app that opens PDFs, or one of several.
  sleep 2
  if ! adb shell dumpsys activity activities | grep -E "(top|m)ResumedActivity" | grep -q "$APP"; then
    adb exec-out screencap -p > "$OUT/$2-chooser.png"
    tap_text "Survey" || true; sleep 1; tap_text "Just once" || tap_text "JUST ONCE" || true
  fi
}
expect_open() { # <name without .pdf> <shot name>
  attach
  local seen=''
  for _ in $(seq 1 90); do
    seen=$(ev "(() => { const t = document.body.innerText + ' ' + document.title + ' ' + [...document.querySelectorAll('[aria-label]')].map(n => n.getAttribute('aria-label')).join(' '); const canvas = document.querySelector('.survey-pdfjs-page-canvas'); const page = canvas && canvas.width > 0 && !document.body.innerText.includes('Opening $1'); let ink = 0; if (page) { const copy = document.createElement('canvas'); copy.width = canvas.width; copy.height = canvas.height; const g = copy.getContext('2d'); g.drawImage(canvas, 0, 0); const px = g.getImageData(0, 0, copy.width, copy.height).data; for (let i = 0; i < px.length; i += 4) if (px[i] < 128 && px[i + 3] > 0) ink += 1; } return (page ? (ink > 50 ? 'words ' : 'blank ') : 'no-page ') + (t.includes('$1') ? 'named' : 'unnamed'); })()" 2>/dev/null || true)
    [ "$seen" = "words named" ] && break
    sleep 1
  done
  adb exec-out screencap -p > "$OUT/$2.png"
  echo "$2: $seen"
  [ "$seen" = "words named" ] && return 0
  ev "document.body.innerText.slice(0, 800)" || true
  adb logcat -d | grep -E "Capacitor|chromium.*CONSOLE" | tail -20 || true
  echo "::error::$1.pdf did not open in Survey ($seen)"; return 1
}

for name in "Level 2 plan" "Level 3 plan"; do
  node .github/native-flows/make-plan-pdf.mjs "$TMP/$name.pdf" "$name from Files"
  adb push "$TMP/$name.pdf" /sdcard/Download/ >/dev/null
done
adb shell content call --method scan_volume --uri content://media --arg external_primary >/dev/null
sleep 2

open_from_files "Level 2 plan.pdf" open-in-survey-running
expect_open "Level 2 plan" open-in-survey-running

adb shell am force-stop "$APP"
open_from_files "Level 3 plan.pdf" open-in-survey-cold
expect_open "Level 3 plan" open-in-survey-cold

# Back to the list: the app reopens where it was left, and the walk's next step
# (offline relaunch) starts from Documents.
left=$(ev "(() => { const b = [...document.querySelectorAll('[aria-label=\"Back to documents\"]')].find(n => n.offsetParent); if (!b) return 'missing'; b.click(); return 'ok'; })()")
[ "$left" = "ok" ] || { echo "::error::no Back to documents button ($left)"; exit 1; }
listed=''
for _ in $(seq 1 60); do
  listed=$(ev "document.body.textContent.includes('E2E Sample Drawing') && document.body.textContent.includes('Level 3 plan') ? 'listed' : 'not listed'" 2>/dev/null || true)
  [ "$listed" = "listed" ] && break
  sleep 1
done
adb exec-out screencap -p > "$OUT/open-in-survey-list.png"
[ "$listed" = "listed" ] || { echo "::error::the opened file is not in Documents"; exit 1; }
echo "Open in Survey passed."
