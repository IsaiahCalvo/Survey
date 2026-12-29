import type { CapacitorConfig } from '@capacitor/cli';

// UX 2026-04-22: Capacitor wraps the Vite-built web bundle as native iOS and
// Android apps. The same bundle ships to Electron (desktop) and the two
// mobile targets without a fork. The `webDir` must match Vite's build output;
// `appId` is the permanent store identifier — do not change after submission.
const env = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const liveReloadUrl = env.CAPACITOR_SERVER_URL?.trim();
// CI-only: the signed-in Android walk talks to a local Supabase over plain
// http (127.0.0.1 via adb reverse). Serving the app from http://localhost
// avoids mixed-content blocking there. Never set for a store build.
const e2eLocalHttp = env.CAPACITOR_E2E_LOCAL_HTTP === '1';

const config: CapacitorConfig = {
  appId: 'com.kalvoe.survey',
  appName: 'Survey',
  webDir: 'dist',
  ...(liveReloadUrl
    ? {
        server: {
          // Dev-only live reload: set CAPACITOR_SERVER_URL to a LAN/Tailscale
          // Vite URL before `npx cap sync`. Omit it for production builds.
          url: liveReloadUrl,
          cleartext: true
        }
      }
    : {}),
  ...(e2eLocalHttp && !liveReloadUrl ? { server: { androidScheme: 'http', cleartext: true } } : {}),
  ios: {
    // UX 2026-04-22: Let the web view fill the whole screen edge-to-edge;
    // CSS safe-area insets inside the app handle the content padding. With
    // `always`, the native shell pushed the web view down past the status
    // bar and revealed a white iOS root view behind it. `never` + dark
    // native background makes the status-bar strip match the app's grey.
    //
    // UX 2026-09-17 (revision-2 palette): this is --surface-1 from
    // src/styles/tokens.css, written as a literal because a native config
    // cannot read a CSS variable. It is what `npx cap sync` copies into
    // ios/App/App/capacitor.config.json, so changing it here is the only
    // place the native background is decided. Keep it in step with the token.
    // #2410: the suite look (on by default) makes that #131315, the same
    // ground index.html's body and the launch screen paint, so a cold start
    // shows one colour from the launch screen to the first page frame.
    contentInset: 'never',
    backgroundColor: '#131315'
  },
  plugins: {
    // UX 2026-09-22 (owner bug: "the keyboard pushes the WHOLE app shell up").
    // The app manages the keyboard itself — src/mobile/keyboardViewport.js
    // measures it from visualViewport, publishes --keyboard-inset, and
    // mobilePdfViewer.css spends that inset on the PDF scroller alone so the
    // header, rail and dock never move. The OS must therefore NOT resize or
    // scroll the web view underneath us:
    //   resize: 'none'         — do not touch the web view's frame or body.
    //   resizeOnFullScreen     — off, same reason, for the Android side.
    //   scroll: false          — do not auto-scroll the web view to the caret;
    //                            that auto-scroll IS the reported bug.
    // @capacitor/keyboard is not installed today, so these are inert in the
    // current build: `npx cap sync` copies them into
    // ios/App/App/capacitor.config.json and the plugin reads them the day it
    // is added. The web-side fix above is what makes the Capacitor app behave
    // right now, because the native shell runs the same bundle.
    Keyboard: {
      resize: 'none',
      resizeOnFullScreen: false,
      scroll: false
    },
    // KAL-1018: Capacitor's own SystemBars shortens Android's web view for the
    // keyboard, so the bars rode up and the plan shrank. SurveyKeyboardPlugin.java
    // leaves the bars' room in its place and tells the page the keyboard's height.
    SystemBars: {
      insetsHandling: 'disable'
    },
    // #2377 (iOS sim, 2026-12-08): the native launch screen dropped about
    // 0.7 s before the web view painted, so the app flashed blank between the
    // gold mark and index.html's own copy of it. The splash plugin keeps the
    // launch screen up until index.html hides it on its first painted frame
    // (the inline script after .boot-mark). launchAutoHide with a 4 s
    // launchShowDuration is only a backstop if that hide call never comes.
    // No fade, so the native mark and the page's mark swap in one frame.
    SplashScreen: {
      launchAutoHide: true,
      launchShowDuration: 4000,
      launchFadeOutDuration: 0,
      showSpinner: false,
      backgroundColor: '#131315'
    }
  },
  backgroundColor: '#131315'
};

export default config;
