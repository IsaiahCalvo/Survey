# Audit notes — mobile

Branch: `audit/mobile`. Notes only. No product code. No PR.

Pass date: 7 Dec 2026. Auditor. Walkthru `master` `ea1562ff`. Survey cloned at `main` `ae1e379`.

## What ran

- Walkthru `npm run test:mobile`: 52 files, 330 passed.
- Walkthru `npx expo start --web`: blocked — no `react-native-web` in the app. Not added.
- No Android emulator (`ANDROID_HOME` empty). No iOS simulator on Linux.
- Survey Expo shell was not pointed at production. Live/Nightly sign-in is forbidden.
- Survey local Vite was not started: `scripts/bootstrap-dev-env.mjs` writes the live Supabase URL into `.env`. Would have talked to production without a local/mock backend.
- `npm install --ignore-scripts` (skipped live `.env` write). 47 phone chrome/rail/five-group tests passed.
- Evidence: reconstructions from source, on `qa-evidence` under `evidence/audit-mobile/`.

## Already owned (do not re-file)

| Item | Where |
| --- | --- |
| Three phone shells (Capacitor, Expo WebView, Expo Go prototype) | Survey #2125 (this pass closed duplicate #2145) |
| Polygon/polyline not tuned for touch | Survey #2146 |
| Landscape Draw tools / page jumper / plus buttons / Measure icons | Survey #2131, #2133, #2132, #2134 |
| Phone layout should follow Survey | Linear KAL-906, Walkthru PR 732 |
| Walkthru native rewrite vs Survey WebView | Walkthru #788 |

## Architecture

Survey’s shipping phone app is the web app at `/mobile` inside a WebView (`mobile-expo/App.tsx`). Capacitor wraps the same bundle. `mobile-expo-go` is an unwired native prototype.

Walkthru reinvented a fourth path (native Expo screens). That is why the phones drift. Recommendation stays: one shared `/mobile` viewer in a thin native shell. Do not grow `mobile-expo-go`.

## Issues filed this pass

- https://github.com/IsaiahCalvo/Survey/issues/2146 — polygon/polyline touch finish (medium)
- https://github.com/IsaiahCalvo/Survey/issues/2145 — closed as duplicate of #2125; new facts commented on #2125

Walkthru counterparts: #784–#791, #788, #802 (no zoom percent on the native plan).

Evidence: Survey `qa-evidence` `ebad4f45` / `a90cf377`.
