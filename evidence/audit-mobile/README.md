# Audit-Mobile evidence (7 Dec 2026)

Rebuilt phone layouts from the Walkthru Expo source (`apps/mobile` on `master` `ea1562ff`) and the Survey phone source (`mobile-expo` WebView + `src/home/HubShell.jsx` + `src/mobile/MobilePdfViewerChrome.jsx` on `main` `ae1e379`).

These are **not** photos of a device. What blocked a live run:

- This Linux VM has **no Android SDK / emulator** and **no iOS simulator**.
- Walkthru Expo has **no web target**. `npx expo start --web` failed with: install `react-native-web`. Product code was not changed to add it.
- Survey’s shipping phone UI loads the hosted `/mobile` page in a WebView. The audit rules forbid signing in to the live or Nightly sites, so that shell was not opened.
- Walkthru mobile **unit tests did run**: `npm run test:mobile` — 52 files, **330 passed**.

Made-up names only (Cedar Studio QA, Collier NYC, tester@example.com).
