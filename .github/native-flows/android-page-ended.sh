#!/usr/bin/env bash
# Android ends the page's own process when the phone runs short of memory. The
# app must stay up and come back to the same drawing by itself: once with the
# app in front, once with it behind the phone's Home screen (KAL-1018). What was
# half done as the app went behind is kept: words being typed, a line half drawn.
# The app is open on Documents, with no account. Leaves it there.
# Usage: <script> OUT_DIR PLAN_PDF
set -euo pipefail
OUT="$1"
PDF="$2"
APP=com.kalvoe.survey
ev() { timeout 20 node .github/native-flows/webview-storage.mjs --eval "$1" 2>/dev/null || true; }
page_pid() { adb shell ps -A -o PID,NAME | tr -d '\r' | awk '/webview.*sandboxed_process/ { print $1; exit }'; }
open_page="(() => [...document.querySelectorAll('.survey-pdfjs-page-canvas')].some((c) => c.width > 0) && document.querySelector('[aria-label=\"Back to documents\"]') ? 'open' : 'not open')()"
wait_open() { # <shot name>
  local seen=''
  for _ in $(seq 1 60); do
    adb forward tcp:9222 "localabstract:webview_devtools_remote_$(adb shell pidof "$APP" | tr -d '\r')" >/dev/null 2>&1 || true
    seen=$(ev "$open_page")
    [ "$seen" = open ] && break
    sleep 1
  done
  adb exec-out screencap -p > "$OUT/$1.png"
  [ "$seen" = open ] && return 0
  adb logcat -d | grep -E "$APP|AndroidRuntime|RenderProcess" | grep -v "crashpad: " | tail -30 || true
  echo "::error::$1: the drawing is not open (${seen:-no answer})"; return 1
}
closed() { # <app pid>
  adb logcat -d > "$OUT/page-ended-logcat.txt" || true
  # Everything the app itself said last, and what Android said about it.
  grep -E " $1 |$APP|AndroidRuntime|lowmemorykiller" "$OUT/page-ended-logcat.txt" | grep -v "crashpad: " | tail -60 || true
  echo "::error::the whole app closed with its page"
}
end_page() { # <app pid>
  local page
  page=$(page_pid)
  [ -n "$page" ] || { echo "::error::no process of the page's own to end"; return 1; }
  adb shell su 0 kill -9 "$page"
  sleep 3
  # "screen gone: true" is a screen Android had already replaced (MainActivity.java).
  adb logcat -d -s SurveyPage | grep "page ended" | tail -2 || true
  [ "$(adb shell pidof "$APP" | tr -d '\r')" = "$1" ] || { closed "$1"; return 1; }
}

W=$(adb shell wm size | tail -1 | sed 's/.*: //;s/x.*//' | tr -d '\r'); H=$(adb shell wm size | tail -1 | sed 's/.*x//' | tr -d '\r')
tap() { adb shell input tap $((W * $1 / 100)) $((H * $2 / 100)); sleep 1; }
pick() { # <button's name>
  [ "$(ev "(() => { const b = [...document.querySelectorAll('button,[role=button],[role=menuitem]')].filter((b) => b.offsetParent).find((b) => (b.getAttribute('aria-label') || b.textContent || '').trim() === '$1'); b?.click(); return b ? 'ok' : 'missing'; })()")" = ok ] || { echo "::error::no $1 button"; return 1; }
  sleep 1
}
marks() { ev "new Set([...document.querySelectorAll('[data-annotation-id]')].map((mark) => mark.dataset.annotationId)).size"; }
kept() { # <what> <expression that is true when it is there>
  local seen=''
  for _ in $(seq 1 15); do
    seen=$(ev "String($2)")
    [ "$seen" = true ] && { echo "$1: kept."; return 0; }
    sleep 1
  done
  adb exec-out screencap -p > "$OUT/page-ended-lost.png"
  echo "::error::$1: lost when the phone ended the page"; return 1
}

ev "[...document.querySelectorAll('button')].find((b) => /^Continue without an account\$/.test(b.textContent.trim()))?.click()" >/dev/null
words=$(base64 -w0 "$PDF")
opened=''
for _ in $(seq 1 30); do
  opened=$(ev "(() => { const input = document.querySelector('input[type=file][accept*=\"pdf\"]'); if (!input) return 'no'; const files = new DataTransfer(); files.items.add(new File([Uint8Array.from(atob('$words'), (c) => c.charCodeAt(0))], 'Page ended.pdf', { type: 'application/pdf' })); input.files = files.files; input.dispatchEvent(new Event('change', { bubbles: true })); return 'yes'; })()")
  [ "$opened" = yes ] && break
  sleep 1
done
wait_open page-ended-0-before
sleep 2
app=$(adb shell pidof "$APP" | tr -d '\r')

end_page "$app"
wait_open page-ended-1-in-front
echo "In front: the app stayed and the drawing came back."

# Behind the Home screen, three times over: it failed one run and passed the
# next (Dec 30). A minute apart, because a third end within a minute closes the
# app on purpose (MainActivity.java).
for round in 1 2 3; do
  sleep "$([ "$round" = 1 ] && echo 12 || echo 61)"
  had=$(marks)
  if [ "$round" = 1 ]; then
    pick Text; tap 40 40; sleep 2
    adb shell input text Halfway; sleep 1
  elif [ "$round" = 2 ]; then
    pick Shapes; pick Polyline
    tap 35 50; tap 60 55; tap 40 60
  fi
  adb exec-out screencap -p > "$OUT/page-ended-2-half-done-$round.png"
  adb shell input keyevent KEYCODE_HOME
  sleep 3
  end_page "$app"
  adb shell am start -W -n "$APP/.MainActivity" >/dev/null
  wait_open "page-ended-2-from-behind-$round"
  if [ "$round" = 1 ]; then
    kept "Words being typed" "[...document.querySelectorAll('.survey-pdfjs-page-div *')].some((part) => !part.childElementCount && part.textContent.includes('Halfway'))"
  elif [ "$round" = 2 ]; then
    kept "A line half drawn" "new Set([...document.querySelectorAll('[data-annotation-id]')].map((mark) => mark.dataset.annotationId)).size > ${had:-0}"
  fi
  echo "From behind another screen, $round of 3: the app stayed and the drawing came back."
done

ev "document.querySelector('[aria-label=\"Back to documents\"]').click()" >/dev/null
sleep 3
