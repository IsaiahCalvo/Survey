# Mobile shells (pass 2)

## Capacitor

`capacitor.config.ts`: `appId: 'com.kalvoe.survey'`, `webDir: 'dist'`. Store build embeds the Vite output. Cold start does not fetch `survey.kalvoe.com` HTML.

## Expo WebView (shipping phone UI)

`mobile-expo/App.tsx`:

- `DEFAULT_SURVEY_URL = 'https://survey.kalvoe.com/mobile'`
- always adds `mobileNav=tabs` and `nativeShell=expo`
- `withLaunchCacheBust` adds `shellLaunch=` so WKWebView does not keep stale HTML
- `SHELL_LOAD_TIMEOUT_MS = 15_000`
- `SHELL_AUTO_RETRY_DELAYS_MS = [4_000, 8_000, 15_000, 30_000]`

Pass 1: that HTML is `Cache-Control: max-age=0`. Every Expo cold start therefore re-downloads the document and then the same hashed JS as the website.

This harness, Vite `/mobile?testPdf=clickable-link-test.pdf&mobileNav=tabs&nativeShell=expo`, 390×844: first-page canvas **2501 ms** (includes Vite compile; not the live host).

## Expo Go prototype

`mobile-expo-go/` is a separate React Native tree (own `App.tsx`). Not the store WebView.

## Closed duplicate

https://github.com/IsaiahCalvo/Survey/issues/2145 closed `not_planned` as a duplicate of https://github.com/IsaiahCalvo/Survey/issues/2125. Three shells remain. Do not reopen #2145; numbers belong on #2125.
