# Audit notes — mobile

Branch: `audit/mobile`. Notes only. No product code. No PR.

Pass date: 7 Dec 2026. Auditor. Walkthru `master` `ea1562ff`. Survey cloned at `main` `ae1e379`.

## What ran

- Walkthru `npm run test:mobile`: 52 files, 330 passed.
- Walkthru `npx expo start --web`: blocked — no `react-native-web` in the app. Not added.
- No Android emulator (`ANDROID_HOME` empty). No iOS simulator on Linux.
- Survey Expo shell was not pointed at production. Live/Nightly sign-in is forbidden.
- Evidence: reconstructions from source, on `qa-evidence` under `evidence/audit-mobile/`.

## Already owned (do not re-file)

| Item | Where |
| --- | --- |
| Phone layout should follow Survey (tabs, radii, Documents, Settings in avatar, 36px rail) | Linear KAL-906, Walkthru PR 732 (draft, In Review) |
| Keep zoom while switching iPhone markup tools | KAL-881, PR 680 |
| Floor plan upload from Files | KAL-887, PR 686 |
| Every PDF page after a phone upload | KAL-890 (Todo) |
| Sync a walk created on the phone | KAL-889, PR 687 |
| Sign in with Apple | KAL-882 |
| Web-in-browser phone bugs (tap targets, viewport zoom, Node card) | GitHub tester-report issues; those are the **web** app at phone width, not Expo |

## Architecture (the big gap)

Walkthru’s phone app is a **native Expo rewrite** (`apps/mobile`). Survey’s shipping phone app is the **web app at `/mobile` inside a WebView** (`mobile-expo/App.tsx`), plus a Capacitor shell, plus an unwired Expo Go prototype (`mobile-expo-go`).

Isaiah’s rule (desktops nearly the same ⇒ phones should be too) cannot hold while Walkthru reimplements every screen. Survey gets desktop markup, pinch, and suite transfers for free. Walkthru’s native app has a short tool list, a “Pin” label, Settings with three sections, and no send-to-Survey.

**Recommendation:** put both phones on Survey’s model — one shared web `/mobile` viewer in a thin native shell — or extract a shared `packages/mobile-ui` that both native apps import. Do not keep a third Expo Go prototype.

## Screen coverage (Walkthru Expo)

| Screen | File | Status |
| --- | --- | --- |
| Sign-in | `AuthScreen.tsx` | Compared. Google/Microsoft only; email behind 5 taps. |
| Walkthroughs | `DashboardScreen.tsx` | Compared. Layout owned by KAL-906. |
| Projects | `ProjectsTab.tsx` | Compared. Opens walks in the **browser**. Plot is a URL. No Survey send. Suite flag. |
| Templates | `TemplatesTab.tsx` | Read-only. “Edit on the web.” |
| Settings | `SettingsTab.tsx` | Account, Sync, About only. |
| Plan / capture | `CaptureScreen.tsx` | Draw: pen, line, arrow, callout, eraser. Rail label **Pin**. Camera + silent video. Master audio. Pinch/pan/double-tap in `PlanView.tsx`. |
| Camera | `CameraCapture.tsx` | Photo + muted video (120s). |

## Screen coverage (Survey phone)

| Screen | File | Status |
| --- | --- | --- |
| Shell | `mobile-expo/App.tsx` | WebView of `/mobile`. Default URL is production — not opened. |
| Hub tabs | `HubShell.jsx` | Documents, Projects, Templates. Settings in avatar. |
| Viewer | `MobilePdfViewerChrome.jsx` | Full desktop tool groups. Polygon/polyline comment: not tuned for touch. |
| Auth | `AuthModal.jsx` | Email/password on screen. Google native in Expo. Microsoft flagged. Store apps hide OAuth. |
| Settings | `AccountSettings.jsx` | Same sections as desktop. |
| Prototype | `mobile-expo-go/` | Mock data, not wired to sync. |

## Data hand-off

- Walkthru phone → web: outbox to shared Supabase (`walkthru` schema). This path exists.
- Walkthru phone → Plot: `plotWalkUrl` / `plotProjectUrl` in the browser. No `.kvjob`.
- Walkthru phone → Survey: **missing**.
- Shared id: not written on the phone; trigger after sync if the Node has a Category.
- Survey phone → Plot/Walkthru: same as web (WebView).

## Next (if runtime remains)

- Run Survey `mobile-expo-go` on Expo web with mock data (needs `react-native-web` in that package too).
- Local Survey Vite at `/mobile` **without** signing in, to screenshot AuthModal for real.
- Re-check KAL-906 after it merges, then drop layout notes.

## Issues filed this pass

Filled in after GitHub create.
