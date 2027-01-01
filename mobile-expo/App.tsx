import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Appearance, AppState, BackHandler, Linking, Platform, Pressable, Keyboard, StatusBar as ClockBar, StyleSheet, Text, useColorScheme, View } from 'react-native';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as AuthSession from 'expo-auth-session';
import { discovery as googleDiscovery } from 'expo-auth-session/providers/google';
import { StatusBar } from 'expo-status-bar';
import * as WebBrowser from 'expo-web-browser';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, WebViewMessageEvent } from 'react-native-webview';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  acknowledgeNativeAnalyticsEvents,
  claimNativeAnalyticsEvents,
  createNativeDiagnosticPersistenceGate,
  loadNativeDiagnosticState,
  mergeNativeDiagnosticStates,
} from './src/nativeDiagnosticStore.js';
import {
  consentProviderOf,
  isAllowedOAuthStartUrl,
  isSurveyOrigin,
  parseNativeShellMessage,
  placeForShellLoad,
  readFileChunk,
  resolveSurveyDeepLink,
} from './src/nativeShellProtocol.js';
import { createPhoneFileSaver } from './src/nativeShellFiles.js';

// Settings -> General -> Appearance, told by the page
// (src/mobile/phoneAppearance.js): the clock, the strip behind it, the
// keyboard and the phone's own sheets follow it. Kept, so the next start is
// right at once; dark until the person picks.
type ShellAppearance = 'light' | 'dark' | 'system';
const APPEARANCE_KEY = 'kalvoe.appearance';
const GROUND = { dark: '#131315', light: '#f4f4f6' };
const isAppearance = (value: unknown): value is ShellAppearance => value === 'light' || value === 'dark' || value === 'system';

function useShellAppearance() {
  const phoneScheme = useColorScheme();
  const [appearance, setAppearance] = useState<ShellAppearance>('dark');
  useEffect(() => {
    AsyncStorage.getItem(APPEARANCE_KEY).then((saved) => {
      if (isAppearance(saved)) setAppearance(saved);
    }).catch(() => {});
  }, []);
  useEffect(() => {
    // Not on Android: there it hides the phone's own mode from the page, which
    // asks for it in Match system.
    if (Platform.OS === 'ios') Appearance.setColorScheme(appearance === 'system' ? 'unspecified' : appearance);
  }, [appearance]);
  const theme: 'light' | 'dark' = appearance === 'system' ? (phoneScheme === 'light' ? 'light' : 'dark') : appearance;
  // On an iPhone the keyboard brings back the clock colour the app started
  // with, black on a dark app after a change from Light: set it again. The
  // other colour goes first, since iOS skips a colour it thinks is on.
  useEffect(() => {
    if (Platform.OS !== 'ios') return undefined;
    const again = () => {
      ClockBar.setBarStyle(theme === 'light' ? 'light-content' : 'dark-content');
      ClockBar.setBarStyle(theme === 'light' ? 'dark-content' : 'light-content');
    };
    const subs = (['keyboardWillShow', 'keyboardDidShow', 'keyboardDidHide'] as const).map((name) => Keyboard.addListener(name, again));
    return () => subs.forEach((sub) => sub.remove());
  }, [theme]);
  const choose = (next: ShellAppearance) => {
    setAppearance(next);
    AsyncStorage.setItem(APPEARANCE_KEY, next).catch(() => {});
  };
  return { theme, choose };
}

export { resolveSurveyDeepLink } from './src/nativeShellProtocol.js';

const DEFAULT_SURVEY_URL = 'https://survey.kalvoe.com/mobile';
const GOOGLE_IOS_CLIENT_ID = '88293580204-481ecgudu1qgmlh2nvdhip13jtqj0iku.apps.googleusercontent.com';
const GOOGLE_REDIRECT_URI = 'com.googleusercontent.apps.88293580204-481ecgudu1qgmlh2nvdhip13jtqj0iku:/oauthredirect';

WebBrowser.maybeCompleteAuthSession();

// KAL-947: Google and Microsoft sign-in through the phone's own sign-in sheet
// (see src/utils/nativeOAuthSession.js in the web app). Expo Go cannot use the
// native Google client below, and Google refuses sign-in inside a WebView.
// The sheet closes on OAUTH_APP_RETURN and hands that address back.
//  - Expo Go: Supabase returns straight to Expo Go's own address
//    (exp://u.expo.dev/..., exp://*.exp.direct/... are on Supabase's list).
//  - Installed app: com.kalvoe.survey.expo:// is not on Supabase's list, so
//    Supabase returns to survey.kalvoe.com/auth/native-return
//    (functions/auth/native-return.js), which forwards the code to the app.
const IS_EXPO_GO = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
const NATIVE_APP_RETURN = 'com.kalvoe.survey.expo://auth-callback';
const OAUTH_APP_RETURN = IS_EXPO_GO
  ? AuthSession.makeRedirectUri({ path: 'auth-callback' })
  : NATIVE_APP_RETURN;
const OAUTH_REDIRECT_TO = IS_EXPO_GO
  ? OAUTH_APP_RETURN
  : 'https://survey.kalvoe.com/auth/native-return';
// The "Open Survey" button on the last page of a Google Drive or OneDrive
// sign-in (public/google-connected.html).
const CONSENT_RETURN = 'com.kalvoe.survey://sheet-connected';

function resolveSurveyUrl(configuredUrl = process.env.EXPO_PUBLIC_SURVEY_URL) {
  try {
    const url = new URL(configuredUrl?.trim() || DEFAULT_SURVEY_URL);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      throw new Error(`Unsupported Survey URL protocol: ${url.protocol}`);
    }
    // These identify the real mobile viewer and the native safe-area bridge.
    // Override conflicting caller values so every shell launch is consistent.
    url.searchParams.set('mobileNav', 'tabs');
    url.searchParams.set('nativeShell', 'expo');
    return url.toString();
  } catch (error) {
    console.warn('Invalid EXPO_PUBLIC_SURVEY_URL; using the deployed Survey app.', error);
    const fallbackUrl = new URL(DEFAULT_SURVEY_URL);
    fallbackUrl.searchParams.set('mobileNav', 'tabs');
    fallbackUrl.searchParams.set('nativeShell', 'expo');
    return fallbackUrl.toString();
  }
}

function withLaunchCacheBust(surveyUrl: string, launchId: string) {
  const url = new URL(surveyUrl);
  // Expo Go keeps the WKWebView data store (and therefore auth) between
  // launches. A launch-scoped URL bypasses stale HTML without clearing the
  // signed-in profile or disabling caching for hashed assets and PDFs.
  url.searchParams.set('shellLaunch', launchId);
  return url.toString();
}

const SURVEY_URL = resolveSurveyUrl();
const SURVEY_ORIGIN = new URL(SURVEY_URL).origin;
// No sign of progress for this long (and no app on screen) counts as a failed
// load. A slow connection that is still downloading keeps the clock reset.
const SHELL_LOAD_TIMEOUT_MS = 15_000;
// "Survey could not connect" tries again by itself on this widening schedule,
// and whenever the app comes back to the front.
const SHELL_AUTO_RETRY_DELAYS_MS = [4_000, 8_000, 15_000, 30_000];
// The one calm loading look (owner 2026-10-04, same as the web app's
// QuietLoading): nothing for the first moment, so a quick start shows no
// loading screen at all, then one quiet line fades in. Never a spinner.
const QUIET_LOADING_SHOW_AFTER_MS = 300;

// The line sits where the web app's own loading line sits on a phone (see
// QuietLoading.jsx): the middle of the area between the viewer's 34px header
// and its dock, so "Opening Survey…" hands over to "Loading documents…" in
// the same spot.
function QuietShellLoading({ topInset, bottomInset }: { topInset: number; bottomInset: number }) {
  const opacity = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const fade = Animated.timing(opacity, {
      toValue: 1,
      duration: 220,
      delay: QUIET_LOADING_SHOW_AFTER_MS,
      useNativeDriver: true,
    });
    fade.start();
    return () => fade.stop();
  }, [opacity]);
  return (
    <View
      pointerEvents="none"
      style={[styles.quietLoading, { top: topInset, paddingTop: 34, paddingBottom: 36 + bottomInset }]}
    >
      <Animated.Text style={[styles.quietLoadingText, { opacity }]}>Opening Survey…</Animated.Text>
    </View>
  );
}
console.info('[Survey shell]', { runtime: 'expo', url: SURVEY_URL });

function isExternalNavigationUrl(url: string) {
  try {
    const parsed = new URL(url);
    return (parsed.protocol === 'https:' || parsed.protocol === 'http:')
      && !isSurveyOrigin(parsed.origin, SURVEY_ORIGIN);
  } catch {
    return false;
  }
}

function SurveyApp() {
  const webViewRef = useRef<WebView<object>>(null);
  const processRecoveryRef = useRef<number[]>([]);
  const pdfDiagnosticRef = useRef<Array<Record<string, unknown>>>([]);
  const pendingNativeAnalyticsRef = useRef<Array<Record<string, unknown>>>([]);
  const nativeStoreHydratedRef = useRef(false);
  const nativeStoreWarningRef = useRef(false);
  const nativePersistenceGateRef = useRef(createNativeDiagnosticPersistenceGate(AsyncStorage));
  const nativeAnalyticsInFlightRef = useRef(new Set<string>());
  const nativeAnalyticsRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shellReadyRef = useRef(false);
  const shellReadyMessageHandledRef = useRef(false);
  const shellSessionIdRef = useRef(`expo-${Date.now()}-${Math.random().toString(16).slice(2)}`);
  const surveyLaunchUrlRef = useRef(withLaunchCacheBust(SURVEY_URL, shellSessionIdRef.current));
  const googleAuthInFlightRef = useRef(false);
  const oauthSessionInFlightRef = useRef(false);
  const loadTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastLoadProgressAtRef = useRef(0);
  const autoRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoRetryAttemptRef = useRef(0);
  // Crash hunt 2026-10-07: where the page last was (the web app reports it,
  // see src/utils/crashLog.js), so a reload after iOS kills the page's
  // process comes back to the same place; and the notes of those reloads,
  // handed to the page once it is up again (Settings -> Crash reports).
  const lastSurveyUrlRef = useRef<string | null>(null);
  const currentUrlRef = useRef<string>(SURVEY_URL);
  // iOS ended the page's process while the app was in the background: come
  // back to the page when the person does, not before (below).
  const endedAwayRef = useRef<string | null>(null);
  const pendingCrashNotesRef = useRef<Array<Record<string, unknown>>>([]);
  const [canGoBack, setCanGoBack] = useState(false);
  const [loadError, setLoadError] = useState(false);
  // 'crash': the page died again right after a reload — say so (not "could
  // not connect") and do not keep reloading it by itself.
  const [loadErrorKind, setLoadErrorKind] = useState<'connect' | 'crash'>('connect');
  // An automatic retry keeps "Survey could not connect" on screen until it
  // works, so a phone that stays offline does not blink between that and the
  // loading line every few seconds.
  const [quietRetry, setQuietRetry] = useState(false);
  const [shellReady, setShellReady] = useState(false);
  const [webViewKey, setWebViewKey] = useState(0);
  const [externalNavigationActive, setExternalNavigationActive] = useState(false);
  const { theme, choose: chooseAppearance } = useShellAppearance();
  const insets = useSafeAreaInsets();
  const nativeBottomInset = Math.max(insets.bottom, 10);
  // 2026-07-12 (S2 device-adaptive safe areas): publish ALL four device-
  // reported insets so the web side can be curve-aware (rounded corners,
  // notch) everywhere. The shell still pads the TOP natively (paddingTop
  // below), so --native-safe-area-top is informational — web chrome must not
  // consume it while running inside the shell (html[data-native-shell] rules
  // pin the header to 34px). Portrait is locked in app.json, so left/right
  // are normally 0; they exist for corner-curve awareness only.
  const nativeTopInset = Math.max(insets.top, 0);
  const nativeLeftInset = Math.max(insets.left, 0);
  const nativeRightInset = Math.max(insets.right, 0);
  const nativeSafeAreaScript = useMemo(() => `
    (() => {
      const root = document.documentElement;
      const viewportContent = 'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover';
      let viewport = document.querySelector('meta[name="viewport"]');
      if (!viewport) {
        viewport = document.createElement('meta');
        viewport.setAttribute('name', 'viewport');
        (document.head || root).appendChild(viewport);
      }
      viewport.setAttribute('content', viewportContent);

      let viewportStyle = document.querySelector('style[data-survey-mobile-viewport-lock]');
      if (!viewportStyle) {
        viewportStyle = document.createElement('style');
        viewportStyle.setAttribute('data-survey-mobile-viewport-lock', '');
        viewportStyle.textContent = 'input:not([type="hidden"]), textarea, select, [contenteditable="true"] { font-size: 16px !important; }';
        (document.head || root).appendChild(viewportStyle);
      }

      if (!window.__surveyPageZoomLockInstalled) {
        const preventPageZoom = (event) => event.preventDefault();
        document.addEventListener('gesturestart', preventPageZoom, { passive: false });
        document.addEventListener('gesturechange', preventPageZoom, { passive: false });
        document.addEventListener('gestureend', preventPageZoom, { passive: false });
        window.__surveyPageZoomLockInstalled = true;
      }

      root.style.setProperty('--native-safe-area-bottom', '${nativeBottomInset}px');
      root.style.setProperty('--native-safe-area-top', '${nativeTopInset}px');
      root.style.setProperty('--native-safe-area-left', '${nativeLeftInset}px');
      root.style.setProperty('--native-safe-area-right', '${nativeRightInset}px');
      root.dataset.nativeShell = 'expo';
      window.__surveyNativeShell = {
        oauthSession: true,
        oauthRedirectTo: ${JSON.stringify(OAUTH_REDIRECT_TO)},
        googleIdToken: ${IS_EXPO_GO ? 'false' : 'true'},
        kalvoeSignIn: true,
        passkeys: true,
        consentPages: true,
        files: true,
      };
      root.dataset.mobileViewport = 'locked';
      window.__surveyShellSessionId = '${shellSessionIdRef.current}';
      window.dispatchEvent(new CustomEvent('survey-native-safe-area-change', {
        detail: { bottom: ${nativeBottomInset}, top: ${nativeTopInset}, left: ${nativeLeftInset}, right: ${nativeRightInset} }
      }));

      const notifyShellReady = () => {
        if (window.__surveyShellReadySent) return true;
        const appRoot = document.getElementById('root');
        if (!appRoot?.firstElementChild || !window.ReactNativeWebView) return false;
        window.__surveyShellReadySent = true;
        window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'survey:shell-ready' }));
        window.__surveyShellReadyObserver?.disconnect();
        window.__surveyShellReadyObserver = null;
        return true;
      };
      if (!notifyShellReady() && !window.__surveyShellReadyObserver) {
        window.__surveyShellReadyObserver = new MutationObserver(notifyShellReady);
        window.__surveyShellReadyObserver.observe(root, { childList: true, subtree: true });
      }
    })();
    true;
  `, [nativeBottomInset, nativeTopInset, nativeLeftInset, nativeRightInset]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!canGoBack) return false;
      webViewRef.current?.goBack();
      return true;
    });
    return () => subscription.remove();
  }, [canGoBack]);

  useEffect(() => {
    webViewRef.current?.injectJavaScript(nativeSafeAreaScript);
  }, [nativeSafeAreaScript]);

  useEffect(() => () => {
    if (loadTimeoutRef.current) clearTimeout(loadTimeoutRef.current);
    if (nativeAnalyticsRetryTimerRef.current) clearTimeout(nativeAnalyticsRetryTimerRef.current);
    if (autoRetryTimerRef.current) clearTimeout(autoRetryTimerRef.current);
  }, []);

  const persistNativeDiagnosticState = () => {
    void nativePersistenceGateRef.current.persist(() => ({
        diagnostics: pdfDiagnosticRef.current,
        pendingEvents: pendingNativeAnalyticsRef.current,
        recoveries: processRecoveryRef.current,
      }))
      .catch(() => {
        if (nativeStoreWarningRef.current) return;
        nativeStoreWarningRef.current = true;
        console.warn('[Survey shell] Native diagnostic storage unavailable');
      });
  };

  useEffect(() => {
    let active = true;
    void loadNativeDiagnosticState(AsyncStorage).then((stored) => {
      if (!active) return;
      const merged = mergeNativeDiagnosticStates(stored, {
        diagnostics: pdfDiagnosticRef.current,
        pendingEvents: pendingNativeAnalyticsRef.current,
        recoveries: processRecoveryRef.current,
      });
      pdfDiagnosticRef.current = merged.diagnostics;
      pendingNativeAnalyticsRef.current = merged.pendingEvents;
      processRecoveryRef.current = merged.recoveries;
      nativeStoreHydratedRef.current = true;
      void nativePersistenceGateRef.current.markHydrated().catch(() => undefined);
      persistNativeDiagnosticState();
      if (shellReadyRef.current) flushNativeAnalyticsEvents();
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const openDeepLink = (url: string | null | undefined) => {
      const target = resolveSurveyDeepLink(url);
      if (!target) return;
      const launchId = `${shellSessionIdRef.current}-link-${Date.now()}`;
      surveyLaunchUrlRef.current = withLaunchCacheBust(target, launchId);
      setExternalNavigationActive(false);
      setCanGoBack(false);
      setQuietRetry(false);
      beginShellLoad();
      setWebViewKey((value) => value + 1);
    };
    void Linking.getInitialURL().then(openDeepLink).catch(() => undefined);
    const subscription = Linking.addEventListener('url', ({ url }) => openDeepLink(url));
    return () => subscription.remove();
  }, []);

  const armShellLoadTimeout = (delayMs: number) => {
    if (loadTimeoutRef.current) clearTimeout(loadTimeoutRef.current);
    loadTimeoutRef.current = setTimeout(() => {
      loadTimeoutRef.current = null;
      // 2026-10-07 (phone loading): a slow phone connection that is still
      // downloading the app is not a failure. Before, the 15 s clock ran
      // from the start of the load, so a slow start showed "Survey could not
      // connect" and then the app popped up over it a moment later.
      const quietFor = Date.now() - lastLoadProgressAtRef.current;
      if (quietFor < SHELL_LOAD_TIMEOUT_MS) {
        armShellLoadTimeout(SHELL_LOAD_TIMEOUT_MS - quietFor);
        return;
      }
      setShellReady(false);
      shellReadyRef.current = false;
      setLoadError(true);
    }, delayMs);
  };

  const beginShellLoad = () => {
    setLoadError(false);
    setLoadErrorKind('connect');
    setShellReady(false);
    shellReadyRef.current = false;
    shellReadyMessageHandledRef.current = false;
    nativeAnalyticsInFlightRef.current.clear();
    lastLoadProgressAtRef.current = Date.now();
    armShellLoadTimeout(SHELL_LOAD_TIMEOUT_MS);
  };

  const finishShellLoad = () => {
    if (loadTimeoutRef.current) clearTimeout(loadTimeoutRef.current);
    loadTimeoutRef.current = null;
    autoRetryAttemptRef.current = 0;
    setQuietRetry(false);
    setLoadError(false);
    setShellReady(true);
    shellReadyRef.current = true;
  };

  const failShellLoad = () => {
    if (loadTimeoutRef.current) clearTimeout(loadTimeoutRef.current);
    loadTimeoutRef.current = null;
    setShellReady(false);
    shellReadyRef.current = false;
    setLoadError(true);
  };

  const handleLoadStart = (event: { nativeEvent: { url: string } }) => {
    // OAuth pages render inside this WebView but do not own Survey's #root.
    // Keep them visible instead of waiting for the Survey-ready bridge.
    if (isExternalNavigationUrl(event.nativeEvent.url)) return;
    beginShellLoad();
  };

  const retry = () => {
    if (autoRetryTimerRef.current) clearTimeout(autoRetryTimerRef.current);
    autoRetryTimerRef.current = null;
    processRecoveryRef.current = [];
    persistNativeDiagnosticState();
    surveyLaunchUrlRef.current = withLaunchCacheBust(SURVEY_URL, `${shellSessionIdRef.current}-retry-${Date.now()}`);
    beginShellLoad();
    setWebViewKey((value) => value + 1);
  };

  // 2026-10-07 (phone loading): "Survey could not connect" no longer waits
  // for its button. It tries again by itself on a widening schedule and the
  // moment the app comes back to the front (the usual way a phone gets its
  // signal back), so the app loads without a tap once it can.
  useEffect(() => {
    if (!loadError || loadErrorKind === 'crash') return undefined;
    const attempt = autoRetryAttemptRef.current;
    const delay = SHELL_AUTO_RETRY_DELAYS_MS[Math.min(attempt, SHELL_AUTO_RETRY_DELAYS_MS.length - 1)];
    autoRetryTimerRef.current = setTimeout(() => {
      autoRetryTimerRef.current = null;
      autoRetryAttemptRef.current = attempt + 1;
      setQuietRetry(true);
      retry();
    }, delay);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      autoRetryAttemptRef.current = attempt + 1;
      setQuietRetry(true);
      retry();
    });
    return () => {
      subscription.remove();
      if (autoRetryTimerRef.current) clearTimeout(autoRetryTimerRef.current);
      autoRetryTimerRef.current = null;
    };
  }, [loadError, loadErrorKind]);

  const dismissExternalNavigation = () => {
    setExternalNavigationActive(false);
    setCanGoBack(false);
    setWebViewKey((value) => value + 1);
  };

  const sendGoogleAuthResult = (payload: Record<string, unknown>) => {
    const serialized = JSON.stringify(payload)
      .replace(/</g, '\\u003c')
      .replace(/\u2028/g, '\\u2028')
      .replace(/\u2029/g, '\\u2029');
    webViewRef.current?.injectJavaScript(`
      window.dispatchEvent(new CustomEvent('survey-native-google-auth-result', {
        detail: ${serialized}
      }));
      true;
    `);
  };

  const queueNativeAnalyticsEvent = (event: string, properties: Record<string, unknown>) => {
    pendingNativeAnalyticsRef.current = [...pendingNativeAnalyticsRef.current, {
      id: `native-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      event,
      properties: {
        surface: 'expo-webview',
        os: Platform.OS,
        route: '/mobile',
        ...properties,
      },
    }].slice(-8);
    persistNativeDiagnosticState();
  };

  function flushNativeAnalyticsEvents() {
    if (!nativeStoreHydratedRef.current || !shellReadyRef.current) return;
    const pending = claimNativeAnalyticsEvents(
      pendingNativeAnalyticsRef.current,
      nativeAnalyticsInFlightRef.current,
    );
    if (!pending.length) return;
    const serialized = JSON.stringify(pending)
      .replace(/</g, '\\u003c')
      .replace(/\u2028/g, '\\u2028')
      .replace(/\u2029/g, '\\u2029');
    webViewRef.current?.injectJavaScript(`
      for (const entry of ${serialized}) {
        window.dispatchEvent(new CustomEvent('survey-native-analytics', { detail: entry }));
      }
      true;
    `);
  }

  const scheduleNativeAnalyticsRetry = (retryAfterMs: number) => {
    if (nativeAnalyticsRetryTimerRef.current) return;
    const delay = Math.max(5_000, Math.min(Number(retryAfterMs) || 30_000, 15 * 60_000));
    nativeAnalyticsRetryTimerRef.current = setTimeout(() => {
      nativeAnalyticsRetryTimerRef.current = null;
      flushNativeAnalyticsEvents();
    }, delay);
  };

  const handleGoogleSignIn = async (requestId: string) => {
    if (googleAuthInFlightRef.current) {
      sendGoogleAuthResult({ requestId, ok: false, error: 'Google sign-in is already open.' });
      return;
    }

    googleAuthInFlightRef.current = true;
    try {
      if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) {
        throw new Error('Google sign-in is not available in Expo Go. Open the Survey app to continue.');
      }

      const request = new AuthSession.AuthRequest({
        clientId: GOOGLE_IOS_CLIENT_ID,
        redirectUri: GOOGLE_REDIRECT_URI,
        responseType: AuthSession.ResponseType.Code,
        scopes: ['openid', 'profile', 'email'],
        prompt: AuthSession.Prompt.SelectAccount,
        usePKCE: true,
      });
      const result = await request.promptAsync(googleDiscovery);

      if (result.type === 'cancel' || result.type === 'dismiss') {
        sendGoogleAuthResult({ requestId, ok: false, cancelled: true });
        return;
      }
      if (result.type !== 'success' || !result.params.code) {
        throw new Error(result.type === 'error'
          ? result.error?.message || 'Google sign-in failed.'
          : 'Google sign-in did not return an authorization code.');
      }

      const tokens = await AuthSession.exchangeCodeAsync({
        clientId: GOOGLE_IOS_CLIENT_ID,
        code: result.params.code,
        redirectUri: GOOGLE_REDIRECT_URI,
        extraParams: { code_verifier: request.codeVerifier || '' },
      }, googleDiscovery);
      if (!tokens.idToken) {
        throw new Error('Google sign-in did not return an identity token.');
      }

      sendGoogleAuthResult({ requestId, ok: true, idToken: tokens.idToken });
    } catch (error) {
      sendGoogleAuthResult({
        requestId,
        ok: false,
        error: error instanceof Error ? error.message : 'Google sign-in failed.',
      });
    } finally {
      googleAuthInFlightRef.current = false;
    }
  };

  const sendToPage = (eventName: string, payload: Record<string, unknown>) => {
    const serialized = JSON.stringify(payload)
      .replace(/</g, '\\u003c')
      .replace(/\u2028/g, '\\u2028')
      .replace(/\u2029/g, '\\u2029');
    webViewRef.current?.injectJavaScript(`
      window.dispatchEvent(new CustomEvent('${eventName}', {
        detail: ${serialized}
      }));
      true;
    `);
  };
  const sendOAuthSessionResult = (payload: Record<string, unknown>) => sendToPage('survey-native-oauth-result', payload);

  const fileSaverRef = useRef<ReturnType<typeof createPhoneFileSaver> | null>(null);
  fileSaverRef.current ??= createPhoneFileSaver((id: string, ok: boolean) => sendToPage('survey-native-file-result', { id, ok }));

  // Another site opens over the app, never in its place, so a tapped link
  // doesn't lose the drawing. Google's and Microsoft's consent pages open in
  // the phone's sign-in sheet; it closes on their last page's "Open Survey"
  // button, and the page gets the code (src/services/sheetSyncClaim.js).
  const openOutside = async (url: string) => {
    const provider = consentProviderOf(url);
    try {
      if (provider) {
        const result = await WebBrowser.openAuthSessionAsync(url, CONSENT_RETURN);
        sendToPage('survey-native-consent-return', result.type === 'success' ? { url: result.url } : { cancelled: provider });
      } else if (/^https?:/i.test(url)) {
        await WebBrowser.openBrowserAsync(url);
      } else {
        await Linking.openURL(url);
      }
    } catch {
      await Linking.openURL(url).catch(() => undefined);
    }
  };

  const handleOAuthSession = async (requestId: string, url: string) => {
    if (oauthSessionInFlightRef.current) {
      sendOAuthSessionResult({ requestId, ok: false, error: 'Sign-in is already open.' });
      return;
    }
    if (!isAllowedOAuthStartUrl(url, OAUTH_REDIRECT_TO) && !consentProviderOf(url)) {
      sendOAuthSessionResult({ requestId, ok: false, error: 'Survey could not open this sign-in page.' });
      return;
    }
    oauthSessionInFlightRef.current = true;
    try {
      const result = await WebBrowser.openAuthSessionAsync(url, OAUTH_APP_RETURN);
      if (result.type === 'success') {
        sendOAuthSessionResult({ requestId, ok: true, url: result.url });
      } else if (result.type === 'cancel' || result.type === 'dismiss') {
        sendOAuthSessionResult({ requestId, ok: false, cancelled: true });
      } else {
        sendOAuthSessionResult({ requestId, ok: false, error: 'Sign-in did not finish. Try again.' });
      }
    } catch (error) {
      sendOAuthSessionResult({
        requestId,
        ok: false,
        error: error instanceof Error ? error.message : 'Sign-in failed.',
      });
    } finally {
      oauthSessionInFlightRef.current = false;
    }
  };

  const handleWebMessage = (event: WebViewMessageEvent) => {
    try {
      if (!isSurveyOrigin(new URL(event.nativeEvent.url).origin, SURVEY_ORIGIN)) return;
      const message = parseNativeShellMessage(event.nativeEvent.data);
      if (!message) return;
      if (message?.type === 'survey:google-sign-in' && typeof message.requestId === 'string') {
        void handleGoogleSignIn(message.requestId);
      } else if (
        message?.type === 'survey:oauth-session'
        && typeof message.requestId === 'string'
        && typeof message.url === 'string'
      ) {
        void handleOAuthSession(message.requestId, message.url);
      } else if (message?.type === 'survey:file-chunk') {
        const chunk = readFileChunk(message);
        if (chunk) void fileSaverRef.current?.take(chunk);
      } else if (message?.type === 'survey:appearance') {
        if (isAppearance(message.appearance)) chooseAppearance(message.appearance);
      } else if (message?.type === 'survey:shell-ready') {
        if (shellReadyMessageHandledRef.current) return;
        shellReadyMessageHandledRef.current = true;
        finishShellLoad();
        flushNativeAnalyticsEvents();
        flushCrashNotes();
      } else if (message?.type === 'survey:location' && typeof message.url === 'string') {
        if (isSurveyOrigin(new URL(message.url).origin, SURVEY_ORIGIN)) lastSurveyUrlRef.current = message.url;
      } else if (message?.type === 'survey:native-analytics-ack' && Array.isArray(message.ids)) {
        for (const id of message.ids) nativeAnalyticsInFlightRef.current.delete(String(id));
        pendingNativeAnalyticsRef.current = acknowledgeNativeAnalyticsEvents(
          pendingNativeAnalyticsRef.current,
          message.ids,
        );
        persistNativeDiagnosticState();
      } else if (message?.type === 'survey:native-analytics-nack' && Array.isArray(message.ids)) {
        for (const id of message.ids) nativeAnalyticsInFlightRef.current.delete(String(id));
        // A negative acknowledgement never removes the persisted diagnostic.
        // Auth, network, collector, and quota failures remain retryable.
        persistNativeDiagnosticState();
        if (message.retryable !== false) scheduleNativeAnalyticsRetry(Number(message.retryAfterMs));
      } else if (message?.type === 'survey:diagnostic' && message.area === 'pdf-zoom') {
        const diagnostic = {
          event: message.event,
          detail: message.detail,
          timestamp: message.timestamp,
        };
        pdfDiagnosticRef.current = [...pdfDiagnosticRef.current, diagnostic].slice(-24);
        persistNativeDiagnosticState();
        console.info('[Survey phone PDF]', {
          ...diagnostic,
        });
      }
    } catch {
      // Ignore messages that are not part of Survey's small native bridge.
    }
  };

  const handleNavigationStateChange = (state: { canGoBack: boolean; url: string }) => {
    setCanGoBack(state.canGoBack);
    currentUrlRef.current = state.url;
    setExternalNavigationActive(isExternalNavigationUrl(state.url));
    try {
      if (isSurveyOrigin(new URL(state.url).origin, SURVEY_ORIGIN)) lastSurveyUrlRef.current = state.url;
    } catch { /* not a URL */ }
  };

  function flushCrashNotes() {
    const notes = pendingCrashNotesRef.current;
    if (!notes.length) return;
    pendingCrashNotesRef.current = [];
    const serialized = JSON.stringify(notes)
      .replace(/</g, '\\u003c')
      .replace(/\u2028/g, '\\u2028')
      .replace(/\u2029/g, '\\u2029');
    webViewRef.current?.injectJavaScript(`
      window.__surveyNativeCrashNotes = (window.__surveyNativeCrashNotes || []).concat(${serialized});
      window.dispatchEvent(new CustomEvent('survey-native-crash-note'));
      true;
    `);
  }

  const recoverTerminatedProcess = (source: string) => {
    // Away from the app this is the phone saving memory, not a fault in the
    // page, and a load would stop halfway: wait for the person to come back.
    if (AppState.currentState !== 'active') {
      endedAwayRef.current = source;
      return;
    }
    const now = Date.now();
    const recent = processRecoveryRef.current.filter((time) => now - time < 60_000);
    // Keep the recovery visible in Metro/device logs without opening Expo's
    // full-screen red LogBox over the app. The shell already owns the reload or
    // terminal error UI below; this diagnostic is not a React render failure.
    console.warn('[Survey shell] WebView process terminated', {
      source,
      recoveriesInLastMinute: recent.length,
      timestamp: now,
      lastPdfDiagnostics: pdfDiagnosticRef.current,
    });
    queueNativeAnalyticsEvent('$exception', {
      exceptionType: 'WebViewProcessTerminated',
      fatal: true,
      unhandled: true,
      source,
      recoveriesInLastMinute: recent.length,
      lastPdfDiagnostics: pdfDiagnosticRef.current,
    });
    queueNativeAnalyticsEvent('survey_webview_process_terminated', {
      source,
      recoveriesInLastMinute: recent.length,
      lastPdfDiagnostics: pdfDiagnosticRef.current,
    });
    pendingCrashNotesRef.current = [...pendingCrashNotesRef.current, {
      source,
      at: new Date(now).toISOString(),
      url: lastSurveyUrlRef.current,
      recoveriesInLastMinute: recent.length,
    }].slice(-5);
    if (recent.length >= 2) {
      processRecoveryRef.current = recent;
      persistNativeDiagnosticState();
      setLoadErrorKind('crash');
      setLoadError(true);
      return;
    }
    processRecoveryRef.current = [...recent, now];
    persistNativeDiagnosticState();
    // Quietly back to the same place (not the start of the app).
    surveyLaunchUrlRef.current = withLaunchCacheBust(
      lastSurveyUrlRef.current || SURVEY_URL,
      `${shellSessionIdRef.current}-recover-${now}`,
    );
    beginShellLoad();
    setWebViewKey((value) => value + 1);
  };

  const recoverRef = useRef(recoverTerminatedProcess);
  recoverRef.current = recoverTerminatedProcess;
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      const source = endedAwayRef.current;
      if (state !== 'active' || !source) return;
      endedAwayRef.current = null;
      recoverRef.current(`${source}-away`);
    });
    return () => subscription.remove();
  }, []);

  return (
    <View style={[styles.root, { paddingTop: insets.top, backgroundColor: GROUND[theme] }]}>
      <StatusBar style={theme === 'light' ? 'dark' : 'light'} />
      {/* react-native-webview 14.0.1 types default P to undefined, so plain <WebView> props become never. */}
      <WebView<object>
        key={webViewKey}
        ref={webViewRef}
        source={{ uri: surveyLaunchUrlRef.current }}
        style={styles.webView}
        originWhitelist={['*']}
        javaScriptEnabled
        domStorageEnabled
        setBuiltInZoomControls={false}
        // Android enlarges a page's words with the phone's own text size, the
        // words drawn on a drawing too. An iPhone does not.
        textZoom={100}
        allowsBackForwardNavigationGestures
        allowsInlineMediaPlayback
        // Survey media (owner 2026-10-01): the in-app audio recorder calls
        // getUserMedia. Grant the camera / microphone to the Survey site
        // itself without a second web prompt (iOS still asks once, with the
        // app.json usage strings); any other page in this view is asked.
        mediaCapturePermissionGrantType="grantIfSameHostElsePrompt"
        onShouldStartLoadWithRequest={(request) => {
          const place = placeForShellLoad(request, currentUrlRef.current, SURVEY_ORIGIN);
          if (place === 'outside') void openOutside(request.url);
          return place === 'app';
        }}
        onOpenWindow={(event) => {
          const url = event.nativeEvent.targetUrl;
          if (placeForShellLoad({ url, navigationType: 'click' }, SURVEY_URL, SURVEY_ORIGIN) === 'outside') void openOutside(url);
          else if (isExternalNavigationUrl(url) || !/^https?:/i.test(url)) return;
          else webViewRef.current?.injectJavaScript(`window.location.assign(${JSON.stringify(url)}); true;`);
        }}
        automaticallyAdjustContentInsets={false}
        automaticallyAdjustsScrollIndicatorInsets={false}
        contentInsetAdjustmentBehavior="never"
        contentInset={{ top: 0, right: 0, bottom: 0, left: 0 }}
        injectedJavaScriptBeforeContentLoaded={nativeSafeAreaScript}
        onLoadStart={handleLoadStart}
        onLoadProgress={() => { lastLoadProgressAtRef.current = Date.now(); }}
        onNavigationStateChange={handleNavigationStateChange}
        onMessage={handleWebMessage}
        onLoadEnd={() => {
          webViewRef.current?.injectJavaScript(nativeSafeAreaScript);
        }}
        onError={failShellLoad}
        onHttpError={failShellLoad}
        onContentProcessDidTerminate={() => recoverTerminatedProcess('ios-content-process')}
        onRenderProcessGone={() => {
          recoverTerminatedProcess('android-render-process');
          return true;
        }}
      />
      {!shellReady && !loadError && !quietRetry ? (
        <QuietShellLoading key={`loading-${webViewKey}`} topInset={insets.top} bottomInset={nativeBottomInset} />
      ) : null}
      {externalNavigationActive ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close sign-in"
          hitSlop={8}
          onPress={dismissExternalNavigation}
          style={[styles.externalNavigationClose, { top: insets.top + 8 }]}
        >
          <Text style={styles.externalNavigationCloseText}>×</Text>
        </Pressable>
      ) : null}
      {loadError || quietRetry ? (
        <View style={styles.centered}>
          {loadErrorKind === 'crash' ? (
            <>
              <Text style={styles.errorTitle}>Survey had to close</Text>
              <Text style={styles.errorBody}>The page used more memory than this phone allows. Survey opens again at the start.</Text>
            </>
          ) : (
            <>
              <Text style={styles.errorTitle}>Survey could not connect</Text>
              <Text style={styles.errorBody}>Check this phone's connection. Survey keeps trying by itself.</Text>
            </>
          )}
          <Pressable
            accessibilityRole="button"
            onPress={() => { setQuietRetry(false); retry(); }}
            style={styles.retryButton}
          >
            <Text style={styles.retryButtonText}>{loadErrorKind === 'crash' ? 'Open Survey' : 'Try again'}</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <SurveyApp />
    </SafeAreaProvider>
  );
}

// UX 2026-09-17 (revision-2 palette, owner approved): the Expo Go shell had
// five colours of its own — a near-black #090C12 root, a cool white #F4F5F7,
// a grey #9CA3AF, a warm cream #F4F1EA and a near-black button ink #11141A —
// none of which the app itself uses. React Native cannot read a CSS variable,
// so the tokens from src/styles/tokens.css are mirrored here as literals.
// Keep the two in step: this file is the ONLY place the native shell paints.
const PALETTE = {
  surface0: '#0d0f14',   // --surface-0
  text1: '#dadfe8',      // --text-1
  text3: '#8d96a6',      // --text-3
  accent: '#d8a84e',     // --accent
  accentText: '#15110a', // --accent-text
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: PALETTE.surface0,
  },
  webView: {
    flex: 1,
    backgroundColor: PALETTE.surface0,
  },
  externalNavigationClose: {
    position: 'absolute',
    right: 12,
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 100,
    elevation: 12,
  },
  externalNavigationCloseText: {
    color: PALETTE.text1,
    fontSize: 30,
    lineHeight: 32,
    fontWeight: '400',
  },
  centered: {
    // RN 0.86 (Expo SDK 57) removed StyleSheet.absoluteFillObject; absoluteFill
    // is the same {position:'absolute', top/right/bottom/left: 0} object and is
    // the supported spelling. Spreading the removed export would have silently
    // dropped the overlay's absolute positioning.
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: PALETTE.surface0,
    padding: 24,
  },
  quietLoading: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: PALETTE.surface0,
  },
  quietLoadingText: {
    color: PALETTE.text3,
    fontSize: 13,
    lineHeight: 18,
  },
  errorTitle: {
    color: PALETTE.text1,
    fontSize: 18,
    fontWeight: '700',
  },
  errorBody: {
    color: PALETTE.text3,
    fontSize: 14,
    textAlign: 'center',
  },
  retryButton: {
    minWidth: 120,
    marginTop: 10,
    paddingHorizontal: 18,
    paddingVertical: 11,
    alignItems: 'center',
    borderRadius: 6,
    backgroundColor: PALETTE.accent,
  },
  retryButtonText: {
    color: PALETTE.accentText,
    fontSize: 14,
    fontWeight: '700',
  },
});
