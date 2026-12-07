# Walkthru vs Survey — phone screens (pass 2, real captures)

7 Dec 2026. Local only. No live sign-in.

- **Survey:** Playwright Chromium device emulation of `/mobile` on local Vite (`127.0.0.1:5199`) pointed at local Supabase (`127.0.0.1:54421`). Touch, pinch, pen, handles recorded.
- **Walkthru:** Playwright of Expo web on a throwaway never-pushed branch (`audit/mobile-expo-web-local`) with `react-native-web`, API at a loopback mock (`127.0.0.1:54521`). No Android SDK on this VM. Not a store build.
- Made-up names only (Cedar Studio QA, Collier NYC, audit@local.test).

Mark: **same** / **different** / **missing**.

| Screen / gesture | Survey | Walkthru | Mark | Picture |
| --- | --- | --- | --- | --- |
| Sign-in | Email + password on screen, Google, company SSO, create account | Google + Microsoft only. Email after 5 taps on the logo | different | [signin](https://github.com/IsaiahCalvo/Walkthu/blob/qa-evidence/evidence/audit-mobile/pass2/compare/signin.png) |
| Home list | **Documents** tab, search, Last edited, Upload, avatar | **Walkthroughs**, full-width + New, Settings is a fourth tab | different | [home](https://github.com/IsaiahCalvo/Walkthu/blob/qa-evidence/evidence/audit-mobile/pass2/compare/home.png) |
| Bottom nav | Documents / Projects / Templates. Settings in avatar | Walkthroughs / Projects / Templates / Settings | different | [home](https://github.com/IsaiahCalvo/Walkthu/blob/qa-evidence/evidence/audit-mobile/pass2/compare/home.png) |
| Projects | Card list, New project, search | Plain rows. Open in Plot / Open in browser / Send to Plot. No Survey send | different | [projects](https://github.com/IsaiahCalvo/Walkthu/blob/qa-evidence/evidence/audit-mobile/pass2/compare/projects.png) |
| Templates | Editable list, New template | Read-only. “Edit on the web.” | different | [templates](https://github.com/IsaiahCalvo/Walkthu/blob/qa-evidence/evidence/audit-mobile/pass2/compare/templates.png) |
| Account menu | Avatar: Archive, Settings, Sign out, build | None. Settings is a tab | missing | [account](https://github.com/IsaiahCalvo/Walkthu/blob/qa-evidence/evidence/audit-mobile/pass2/compare/account.png) |
| Settings | General, Annotations, Connected services, Subscription, Crash reports, Privacy | Account, Sync, About | different | [settings](https://github.com/IsaiahCalvo/Walkthu/blob/qa-evidence/evidence/audit-mobile/pass2/compare/settings.png) |
| Plan / viewer | Survey chrome: page pill, icon rail, dock, share | Title header, labelled rail, Record, worn tracker | different | [viewer](https://github.com/IsaiahCalvo/Walkthu/blob/qa-evidence/evidence/audit-mobile/pass2/compare/viewer.png) |
| Draw / pen | Full groups, colour, width. Touch stroke landed | Pen, Line, Arrow, Callout, Eraser. Coral only. Stroke landed | different | [draw](https://github.com/IsaiahCalvo/Walkthu/blob/qa-evidence/evidence/audit-mobile/pass2/compare/draw.png) [pen](https://github.com/IsaiahCalvo/Walkthu/blob/qa-evidence/evidence/audit-mobile/pass2/compare/pen.png) |
| Shape handles | Rectangle shows corner/edge handles + duplicate/delete | No rectangle tool, so no handles | missing | [handles](https://github.com/IsaiahCalvo/Walkthu/blob/qa-evidence/evidence/audit-mobile/pass2/compare/handles.png) |
| Polygon | Polygon tool in Shapes group | Missing | missing | Survey [12-polygon](https://github.com/IsaiahCalvo/Walkthu/blob/qa-evidence/evidence/audit-mobile/pass2/survey-390x844-12-polygon-tool.png) |
| Pinch-zoom | Pinch works. Zoom menu with **159%**, plus/minus, Fit page/width/height | Pinch works. **No zoom %**, no plus/minus, no Fit | different | [zoom](https://github.com/IsaiahCalvo/Walkthu/blob/qa-evidence/evidence/audit-mobile/pass2/compare/zoom.png) |
| Landscape | Viewer and handles still usable; sign-in is a modal over Documents | Plan + Record stay; labelled rail | different | [landscape](https://github.com/IsaiahCalvo/Walkthu/blob/qa-evidence/evidence/audit-mobile/pass2/compare/landscape.png) |
| Suite hand-off | Same as web (share). Plot/Walkthru from the web app | Open in Plot, Open in browser, Send to Plot. **No Send to Survey** | missing | [handoff](https://github.com/IsaiahCalvo/Walkthu/blob/qa-evidence/evidence/audit-mobile/pass2/compare/handoff.png) |

## Timings (Chromium, this VM)

| App | Size | Cold start | Plan / sample open | Pinch FPS (≈1.2s rAF) |
| --- | --- | --- | --- | --- |
| Survey `/mobile` | 390×844 | 3631 ms | 2472 ms | 22.4 |
| Survey `/mobile` | 430×932 | 2648 ms | 2364 ms | 32.9 |
| Survey `/mobile` | 844×390 | 2104 ms | 2438 ms | 28.8 |
| Walkthru Expo web | 390×844 | 1891 ms | 1398 ms | 39.3 |
| Walkthru Expo web | 430×932 | 1760 ms | 1402 ms | 39.5 |
| Walkthru Expo web | 844×390 | 1831 ms | 1373 ms | 39.8 |

These are not phone-CPU numbers. Survey is the real `/mobile` bundle against local Postgres. Walkthru is Expo web + mocks (native SQLite/camera/audio stubbed). Walkthru `hasZoomPercent` was **false** on every size.

Gesture videos: [survey-390x844-gestures.mp4](https://github.com/IsaiahCalvo/Walkthu/blob/qa-evidence/evidence/audit-mobile/pass2/video-mp4/survey-390x844-gestures.mp4), [walkthru-390x844-gestures.mp4](https://github.com/IsaiahCalvo/Walkthu/blob/qa-evidence/evidence/audit-mobile/pass2/video-mp4/walkthru-390x844-gestures.mp4).
