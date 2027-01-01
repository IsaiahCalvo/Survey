/**
 * AuthContext.jsx — Supabase auth provider and the app-wide useAuth() hook.
 *
 * Exports AuthContext, the useAuth() hook, and the AuthProvider that owns
 * user/session/loading plus the subscription tier. Boots the initial session
 * (with corrupted-token recovery and a DEV-only auto-login), listens to
 * onAuthStateChange, polls/refetches the tier (focus + every 5 min), and
 * exposes signUp/signIn/signInWithGoogle/signInWithSSO/signOut/resetPassword/
 * resendConfirmation/updatePassword/updateProfile plus derived `tier`/
 * `features` gating flags.
 * Also pushes developer-mode state to the Electron main process.
 */
import { noteSignOutAsked } from '../utils/signOutAsked.js';
import { askToChangeSignIns, createLinkedIdentityActions } from '../utils/linkedIdentities.js';
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  supabase,
  isSupabaseAvailable,
  readStartupSession,
  recoverSupabaseAuthSession,
  createPkceSignInClient,
  usesSharedKalvoeSignIn,
} from '../supabaseClient';
import { watchKalvoeAccount } from '../utils/kalvoeSharedAuthStorage.js';
import { ACCOUNTS_PAGES, isAccountsHost, returnAddress } from '../utils/kalvoeAccounts.js';
import { readStoredAuthSession, readStoredAuthUser } from '../utils/storedAuthUser.js';
import { provenFactors, sessionNeedsSecondStep } from '../utils/secondStep.js';
import { withHumanCheck } from '../utils/humanCheck.js';
import { passkeyWay, signInWithPasskeyOutside } from '../services/passkeys.js';
import { requestAccountDeletion, unlinkOAuthProvider } from '../utils/accountPlatform';
import { readLastKnownTier, tierAfterFailedRead, writeLastKnownTier } from '../services/lastKnownTier.js';
import { retryAuthServerHiccups } from '../components/authFlow.js';
import { pdfByteCache } from '../services/pdfByteCache.js';
import { accountFiles, forgetAccountTraces, forgetDeletedAccount } from '../services/forgetAccountTraces.js';
import { loadAccountExportKits } from '../services/exportFormats/accountKits.js';
import { isFeatureOn } from '../featureFlags.js';
import { clearCompanySignInRequired, markCompanySignInRequired } from '../utils/companySignIn.js';
import { createBackoffState } from '../utils/pollingBackoff.js';
import { nativeShellAuth, signedAnswerToLink, signInThroughNativeSession } from '../utils/nativeOAuthSession.js';
import { kalvoeSignInStart } from '../utils/signInStart.js';
import { linkProviderOnDesktop, signInWithCompanyOnDesktop, signInWithProviderOnDesktop } from '../utils/desktopSignIn.js';
import { comesBackToAccounts, providerSignInAddress } from '../accounts/providerSignIn.js';

// Google or Microsoft in this window. A browser shows the address it goes to, so
// it starts on accounts.kalvoe.com (KAL-1059). The desktop app opens the person's
// own browser (KAL-1078): Google refuses a sign-in inside an app's window. Only
// when that can't start does it use its window, which follows only the sign-in
// server itself (mainWindowAuthPolicy.cjs).
async function goToProvider(provider, options) {
  const inBrowser = !window.electronAPI;
  if (!inBrowser) {
    const signedIn = await signInWithProviderOnDesktop({
      supabase, createSignInClient: createPkceSignInClient, provider, scopes: options.scopes, queryParams: options.queryParams,
    });
    if (signedIn) return signedIn;
  }
  if (isAccountsHost() && comesBackToAccounts(provider)) {
    let address = '';
    try {
      address = await providerSignInAddress(provider, options.redirectTo, {
        origin: window.location.origin, storage: window.sessionStorage,
      });
    } catch { /* storage off: the older way below needs none */ }
    if (address) {
      window.location.assign(address);
      return { provider, url: address };
    }
  }
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider,
    options: { ...options, skipBrowserRedirect: inBrowser },
  });
  if (error) throw error;
  if (inBrowser && data?.url) window.location.assign(kalvoeSignInStart(data.url));
  return data;
}

// On accounts.kalvoe.com every link and sign-in comes back to that page with
// its query kept, so it still knows which app to send the person to.
function accountsReturnAddress(page = 'signIn') {
  const here = new URL(returnAddress(window.location.href));
  return `${here.origin}${ACCOUNTS_PAGES[page]}${here.search}`;
}

// Where Supabase sends the browser back after a Google or company sign-in.
// In Electron window.location.origin may be file://, which can't take a
// redirect, so it returns to the current page instead.
function authRedirectTarget() {
  if (window.electronAPI) return window.location.href.split('#')[0];
  if (isAccountsHost()) {
    return accountsReturnAddress(window.location.pathname === ACCOUNTS_PAGES.password ? 'password' : 'signIn');
  }
  const params = new URLSearchParams(window.location.search);
  if (params.has('project') && params.has('transfer')) {
    const query = new URLSearchParams({ project: params.get('project'), transfer: params.get('transfer') });
    return `${window.location.origin}${window.location.pathname}?${query}`;
  }
  if (/^\/mobile(?:\/|$)/.test(window.location.pathname)) {
    return `${window.location.origin}/mobile`;
  }
  return window.location.origin;
}

export const AuthContext = createContext({});

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

const authDebug = (...args) => {
  if (typeof window === 'undefined' || window.__AUTH_DEBUG !== true) return;
  try { console.debug(...args); } catch { /* ignore debug logging failures */ }
};

const DEV_AUTH_BOOTSTRAP_TOKEN = typeof __DEV_AUTH_BOOTSTRAP_TOKEN__ === 'string'
  ? __DEV_AUTH_BOOTSTRAP_TOKEN__
  : '';
const DEV_AUTH_RELAY_ENABLED = import.meta.env.DEV
  && typeof __DEV_AUTH_RELAY_ENABLED__ === 'boolean'
  && __DEV_AUTH_RELAY_ENABLED__;
const DEV_AUTH_RELAY_EMAIL = DEV_AUTH_RELAY_ENABLED
  && typeof __DEV_AUTH_RELAY_EMAIL__ === 'string'
  ? __DEV_AUTH_RELAY_EMAIL__.trim()
  : '';
const DEV_AUTH_AUTO_LOGIN_SUPPRESSED_KEY = 'survey:dev-auth:auto-login-suppressed';

const devAuthRelayAllows = (email) => DEV_AUTH_RELAY_ENABLED
  && Boolean(DEV_AUTH_RELAY_EMAIL)
  && String(email || '').trim().toLowerCase() === DEV_AUTH_RELAY_EMAIL.toLowerCase();

const isDevAuthAutoLoginSuppressed = () => {
  if (!DEV_AUTH_RELAY_ENABLED || typeof window === 'undefined') return false;
  try {
    return window.localStorage?.getItem(DEV_AUTH_AUTO_LOGIN_SUPPRESSED_KEY) === '1';
  } catch {
    return false;
  }
};

const setDevAuthAutoLoginSuppressed = (suppressed) => {
  if (!DEV_AUTH_RELAY_ENABLED || typeof window === 'undefined') return;
  try {
    if (suppressed) window.localStorage?.setItem(DEV_AUTH_AUTO_LOGIN_SUPPRESSED_KEY, '1');
    else window.localStorage?.removeItem(DEV_AUTH_AUTO_LOGIN_SUPPRESSED_KEY);
  } catch {
    console.warn('[dev-auth] could not persist owner auto-login preference');
  }
};

const isCaptchaBlockedAuthError = (error) => {
  const code = String(error?.code || '').toLowerCase();
  const message = String(error?.message || error || '').toLowerCase();
  return code.includes('captcha')
    || message.includes('captcha')
    || message.includes('captcha_token')
    || message.includes('human');
};

const requestNativeGoogleIdToken = () => {
  if (typeof window === 'undefined' || typeof window.ReactNativeWebView?.postMessage !== 'function') {
    return null;
  }

  const requestId = typeof window.crypto?.randomUUID === 'function'
    ? window.crypto.randomUUID()
    : `google-${Date.now()}-${Math.random().toString(36).slice(2)}`;

  return new Promise((resolve, reject) => {
    let timeoutId;
    const cleanup = () => {
      window.clearTimeout(timeoutId);
      window.removeEventListener('survey-native-google-auth-result', handleResult);
    };
    const handleResult = (event) => {
      const result = event?.detail;
      if (!result || result.requestId !== requestId) return;
      cleanup();
      if (result.cancelled) {
        resolve({ cancelled: true });
      } else if (result.ok && typeof result.idToken === 'string' && result.idToken) {
        resolve({ idToken: result.idToken });
      } else {
        reject(new Error(result.error || 'Google sign-in failed.'));
      }
    };

    window.addEventListener('survey-native-google-auth-result', handleResult);
    timeoutId = window.setTimeout(() => {
      cleanup();
      reject(new Error('Google sign-in timed out. Please try again.'));
    }, 120_000);
    window.ReactNativeWebView.postMessage(JSON.stringify({
      type: 'survey:google-sign-in',
      requestId,
    }));
  });
};

const runDevAuthBootstrap = async (email) => {
  if (!import.meta.env.DEV || !DEV_AUTH_BOOTSTRAP_TOKEN || !devAuthRelayAllows(email)) {
    return null;
  }
  try {
    const response = await fetch('/__dev-auth/session', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Dev-Auth-Bootstrap': DEV_AUTH_BOOTSTRAP_TOKEN,
      },
      body: JSON.stringify({ email }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(payload?.error || `dev auth bootstrap failed (${response.status})`);
    }
    if (!payload?.token_hash) {
      throw new Error('dev auth bootstrap response missing token_hash');
    }
    const { data, error: verifyError } = await supabase.auth.verifyOtp({
      token_hash: payload.token_hash,
      type: payload.type || 'magiclink',
    });
    if (verifyError) throw verifyError;
    return data?.session || null;
  } catch (bootstrapError) {
    console.warn('[dev-auto-login] captcha fallback failed ' + JSON.stringify({
      message: bootstrapError?.message || String(bootstrapError),
    }));
    return null;
  }
};

const runDevAuthBootstrapIfCaptchaBlocked = async (error, email) => {
  if (!isCaptchaBlockedAuthError(error)) return null;
  return runDevAuthBootstrap(email);
};

// In-flight subscription-tier reads keyed by userId. The two BOOT paths
// (finishAuthBoot + onAuthStateChange) can fire fetchSubscriptionTier for the
// same user within ~2ms of each other — this collapses that pair into one
// network read. Deliberate refreshes (window focus, 5-min interval, manual
// refreshSubscriptionTier) do NOT coalesce, so a mid-session Stripe upgrade is
// always picked up. In-flight only: the entry is removed as soon as the read
// settles, so nothing stale is ever cached. See KAL-251.
const inFlightTierByUser = new Map();

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [session, setSession] = useState(null);
  const [restoringStoredSession, setRestoringStoredSession] = useState(false);
  const [loading, setLoading] = useState(true);
  // A sign-in that still waits for the code from the authenticator app (KAL-1086):
  // nobody is signed in until it is in. The sign-in form asks for it.
  const [secondStep, setSecondStep] = useState(null);
  const [subscriptionTier, setSubscriptionTier] = useState('free');
  const [loadingTier, setLoadingTier] = useState(true);
  // Whose plan `subscriptionTier` is. After a sign-in the tier still reads the
  // default 'free' until this user's read lands; pro-lock waits for a match.
  const [tierUserId, setTierUserId] = useState(null);
  // The plan on screen, for a failed read to keep (lastKnownTier.js).
  const shownTierRef = useRef({ shownTier: null, shownUserId: null });

  // KAL-token-refresh: the live `user` object reference, kept in a ref so the
  // onAuthStateChange handler (created once, no deps) can compare an incoming
  // session's user against what's already in state WITHOUT re-subscribing.
  //
  // Why this exists: Supabase auto-refreshes the JWT roughly every hour and
  // fires TOKEN_REFRESHED with a brand-new session object whose `user` is a
  // fresh reference but identical in content (same id/email/metadata). If we
  // blindly setUser() on every such event, the context value gets a new `user`
  // reference, which propagates as a new prop to PDFViewer and re-runs the
  // document open/hydrate path on an already-open doc (re-resolve + re-paint +
  // "sync push count:0") — the user sees the viewer reload for no reason.
  // Adobe keeps the loaded PDF in memory across token refresh; so should we.
  // We only swap `user` when its identity actually changes; the JWT itself
  // lives on `session`, which we keep fresh below.
  const userRef = useRef(null);
  // Who was signed in here last: a session that ended by itself keeps it, a
  // Sign out clears it.
  const lastUserIdRef = useRef(null);
  const [accountWatch, setAccountWatch] = useState(0);

  // Returns true when the incoming auth user differs from the one already in
  // state in any way a consumer keys on (id / email / user_metadata). A pure
  // JWT refresh leaves all three unchanged, so it returns false → no setUser.
  const userIdentityChanged = (prev, next) => {
    if (!prev || !next) return prev !== next; // null<->user transitions matter
    if (prev.id !== next.id) return true;
    if (prev.email !== next.email) return true;
    try {
      if (JSON.stringify(prev.user_metadata) !== JSON.stringify(next.user_metadata)) {
        return true;
      }
    } catch {
      return true; // if metadata can't be compared, be safe and update
    }
    return false;
  };

  const setUserIfIdentityChanged = (nextUser) => {
    if (userIdentityChanged(userRef.current, nextUser)) {
      userRef.current = nextUser ?? null;
      if (nextUser) lastUserIdRef.current = nextUser.id;
      setUser(nextUser ?? null);
    }
    // else: pure token refresh — keep the stable `user` reference so an
    // already-open document does not re-resolve / re-download.
  };

  const takeSession = (next) => {
    const waits = sessionNeedsSecondStep(next);
    setSecondStep(waits ? next : null);
    const whole = waits ? null : next;
    setSession(whole);
    setUserIfIdentityChanged(whole?.user ?? null);
    return whole;
  };

  const getDevAutoLoginCredentials = () => {
    const devOverride = (() => {
      if (!import.meta.env.DEV || typeof window === 'undefined') return {};
      try {
        const raw = window.localStorage?.getItem('__fix20AuthOverride');
        const parsed = raw ? JSON.parse(raw) : null;
        if (parsed?.email && parsed?.password) {
          return { email: parsed.email, password: parsed.password };
        }
      } catch {
        // Ignore malformed dev-only harness state.
      }
      return {};
    })();
    return {
      email: DEV_AUTH_RELAY_ENABLED
        ? DEV_AUTH_RELAY_EMAIL
        : devOverride.email || (import.meta.env.DEV ? import.meta.env.VITE_DEV_AUTO_LOGIN_EMAIL : undefined),
      // DEV-only read: a production build must never inline a dev password,
      // even if one is left in a .env file Vite loads for every mode.
      password: devOverride.password || (import.meta.env.DEV ? import.meta.env.VITE_DEV_AUTO_LOGIN_PASSWORD : undefined),
    };
  };

  const runDevAutoLoginIfNeeded = async (session) => {
    // A manual Sign out is authoritative. Keep both the signed-out state and
    // any subsequently chosen non-owner session until the user explicitly
    // signs in as the configured dev owner again.
    if (isDevAuthAutoLoginSuppressed()) {
      authDebug('[dev-auto-login] skipped after explicit sign-out');
      return session;
    }

    const { email: devEmail, password: devPassword } = getDevAutoLoginCredentials();
    authDebug('[dev-auto-login] boot ' + JSON.stringify({
      hasDevEmail: !!devEmail,
      devEmailHint: devEmail ? devEmail.slice(0, 4) + '***' : null,
      hasDevPassword: !!devPassword,
      hasCachedSession: !!session,
      cachedSessionEmail: session?.user?.email || null,
      cachedSessionExpiresAt: session?.expires_at || null
    }));

    let needsAutoLogin = !session;
    const hasConfiguredDevAuth = Boolean(devEmail && (devPassword || devAuthRelayAllows(devEmail)));
    if (session && hasConfiguredDevAuth) {
      const cachedEmail = session?.user?.email;
      if (cachedEmail && cachedEmail.toLowerCase() !== devEmail.toLowerCase()) {
        authDebug('[dev-auto-login] cached session is for a different user, overriding ' + JSON.stringify({
          cachedEmail, devEmail
        }));
        needsAutoLogin = true;
        try { await supabase.auth.signOut({ scope: 'local' }); } catch { /* ignore */ }
        session = null;
      } else {
        authDebug('[dev-auto-login] cached session matches dev email, keeping it');
      }
    }

    authDebug('[dev-auto-login] decision ' + JSON.stringify({
      needsAutoLogin,
      willAttemptSignIn: needsAutoLogin && hasConfiguredDevAuth
    }));
    if (!needsAutoLogin) return session;

    if (devAuthRelayAllows(devEmail)) {
      const bootstrapSession = await runDevAuthBootstrap(devEmail);
      if (bootstrapSession) {
        authDebug('[dev-auto-login] owner relay OK ' + JSON.stringify({
          userId: bootstrapSession?.user?.id || null,
          email: bootstrapSession?.user?.email || null
        }));
        return bootstrapSession;
      }
      console.warn('[dev-auto-login] owner relay failed; check ~/.config/survey/dev-auth.env and restart Vite.');
    } else if (devEmail && devPassword) {
      try {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: devEmail,
          password: devPassword
        });
        if (error) {
          const bootstrapSession = await runDevAuthBootstrapIfCaptchaBlocked(error, devEmail);
          if (bootstrapSession) {
            authDebug('[dev-auto-login] captcha fallback OK ' + JSON.stringify({
              userId: bootstrapSession?.user?.id || null,
              email: bootstrapSession?.user?.email || null
            }));
            session = bootstrapSession;
          } else {
            console.warn('[dev-auto-login] sign-in FAILED ' + JSON.stringify({
              code: error.code || null,
              status: error.status || null,
              message: error.message || String(error)
            }));
          }
        } else {
          authDebug('[dev-auto-login] sign-in OK ' + JSON.stringify({
            userId: data?.user?.id || null,
            email: data?.user?.email || null
          }));
          session = data?.session ?? session;
        }
      } catch (err) {
        const bootstrapSession = await runDevAuthBootstrapIfCaptchaBlocked(err, devEmail);
        if (bootstrapSession) {
          authDebug('[dev-auto-login] captcha fallback OK ' + JSON.stringify({
            userId: bootstrapSession?.user?.id || null,
            email: bootstrapSession?.user?.email || null
          }));
          session = bootstrapSession;
        } else {
          console.warn('[dev-auto-login] sign-in THREW ' + JSON.stringify({
            message: err?.message || String(err)
          }));
        }
      }
    } else {
      console.warn('[dev-auto-login] needed sign-in but creds NOT loaded — skipped. Restart the dev server / Electron app to pick up .env.local.');
    }
    return session;
  };

  // Resolve the effective tier string for a user. Returns 'free' on no-row /
  // canceled; the active tier on active|trialing; null when the read failed
  // (logs it), so the caller keeps the last known plan (lastKnownTier.js).
  // Only an unexpected throw rejects.
  const resolveSubscriptionTier = async (userId) => {
    // my_effective_tier() is the same rule on the server, plus a paid company
    // seat (Enterprise company workspace) lifting Free or Pro to Enterprise.
    // A database without it yet (older local stack) falls back to the row.
    const effective = await supabase.rpc('my_effective_tier');
    if (!effective.error && typeof effective.data === 'string') return effective.data;
    if (effective.error && !['PGRST202', '42883'].includes(effective.error.code)) {
      console.error('Error fetching subscription tier:', effective.error);
      return null;
    }
    const { data, error } = await supabase
      .from('user_subscriptions')
      .select('tier, status')
      .eq('user_id', userId)
      .maybeSingle();

    if (error) {
      console.error('Error fetching subscription tier:', error);
      return null;
    }
    if (data && ['active', 'trialing'].includes(data.status)) {
      // Only allow Pro/Enterprise if subscription is active or trialing.
      return data.tier;
    }
    // No subscription row (free tier — maybeSingle returns null with NO error,
    // unlike .single() which raised PGRST116 and used to log a false "Error
    // fetching subscription tier" on every free-tier boot/focus/5-min refresh),
    // or a canceled/past_due/incomplete subscription -> fall back to free.
    return 'free';
  };

  // Fetch subscription tier from database. `coalesce:true` (the two boot paths)
  // shares a single in-flight read per userId; the focus/interval/manual
  // refreshes call with the default (a fresh read) so Stripe upgrades land.
  const showTier = (userId, tier) => {
    shownTierRef.current = { shownTier: tier, shownUserId: userId };
    setSubscriptionTier(tier);
    setTierUserId(userId);
  };
  const fetchSubscriptionTier = async (userId, { coalesce = false } = {}) => {
    if (!userId || !isSupabaseAvailable()) {
      setSubscriptionTier('free');
      setTierUserId(userId || null);
      setLoadingTier(false);
      return;
    }

    try {
      let tierPromise;
      if (coalesce && inFlightTierByUser.has(userId)) {
        // Join the boot read already in flight for this user.
        tierPromise = inFlightTierByUser.get(userId);
      } else {
        tierPromise = resolveSubscriptionTier(userId);
        if (coalesce) {
          inFlightTierByUser.set(userId, tierPromise);
          const done = () => {
            if (inFlightTierByUser.get(userId) === tierPromise) {
              inFlightTierByUser.delete(userId);
            }
          };
          tierPromise.then(done, done);
        }
      }
      const tier = await tierPromise;
      if (typeof tier === 'string') writeLastKnownTier(userId, tier);
      showTier(userId, typeof tier === 'string' ? tier : tierAfterFailedRead({ userId, ...shownTierRef.current }));
    } catch (err) {
      console.error('Error:', err);
      showTier(userId, tierAfterFailedRead({ userId, ...shownTierRef.current }));
    } finally {
      setLoadingTier(false);
    }
  };

  useEffect(() => {
    if (!isSupabaseAvailable()) {
      setLoading(false);
      setLoadingTier(false);
      return;
    }

    const finishAuthBoot = async (session) => {
      // UX 2026-04-22 / updated 2026-04-25: Dev auto-login. Fires whenever
      // the local env vars are present (from gitignored .env.local). Runs
      // BEFORE we flip `loading` to false so the OptionalAuthPrompt doesn't
      // flash the sign-in modal during the split second between
      // session-check and auto-login.
      //
      // The 2026-04-25 update: previously this only ran when `!session`,
      // which meant a stale-but-truthy cached session would block the
      // auto-login forever — the user had to manually sign out before the
      // hook would re-sign them in. Now we also override when (a) the
      // cached session's user email doesn't match the dev creds, or
      // (b) `getUser()` rejects the cached token as expired/invalid.
      session = await runDevAutoLoginIfNeeded(session);

      setRestoringStoredSession(false);
      session = takeSession(session);
      setLoading(false);

      // Fetch subscription tier
      if (session?.user) {
        fetchSubscriptionTier(session.user.id, { coalesce: true });
      } else {
        setLoadingTier(false);
      }
    };

    // Get initial session. If the cached refresh token is corrupted, clear it
    // and continue boot instead of leaving the app stuck half-signed-out.
    //
    // Let the device library open while Supabase validates the saved session.
    // Keep the cloud list reads paused until validation returns a real session.
    const storedUser = readStoredAuthUser(supabase.auth.storageKey);
    if (storedUser) {
      setRestoringStoredSession(true);
      setUserIfIdentityChanged(storedUser);
      // On a Wi-Fi with no internet neither this check nor the plan read ends
      // for a long time, and a Pro user was told to upgrade meanwhile. Go by
      // the last known paid plan until the read lands, as after a failed read.
      const lastTier = readLastKnownTier(storedUser.id);
      if (lastTier && lastTier !== 'free') showTier(storedUser.id, lastTier);
      setLoading(false);
    }

    // Retry failed auth refreshes when the API comes back, including outages
    // where the phone still has network connectivity.
    const AUTH_BOOT_RETRY_BASE_MS = 5_000;
    const AUTH_BOOT_RETRY_MAX_MS = 60_000;
    let bootDone = false;
    let bootRetryTimer = null;
    let bootWaitingForRetry = false;
    let bootReading = false;
    const bootBackoff = createBackoffState({
      baseMs: AUTH_BOOT_RETRY_BASE_MS,
      maxMs: AUTH_BOOT_RETRY_MAX_MS,
    });
    const isTabVisible = () => typeof document === 'undefined' || document.visibilityState === 'visible';
    const isDeviceOnline = () => typeof navigator === 'undefined' || navigator.onLine !== false;
    const clearBootRetryTimer = () => {
      if (bootRetryTimer) clearTimeout(bootRetryTimer);
      bootRetryTimer = null;
    };
    const scheduleBootRetry = (delayMs) => {
      clearBootRetryTimer();
      if (bootDone || !bootWaitingForRetry || !isTabVisible() || !isDeviceOnline()) return;
      bootRetryTimer = setTimeout(() => {
        bootRetryTimer = null;
        if (bootDone || !isTabVisible() || !isDeviceOnline()) return;
        readBootSession();
      }, Math.max(0, delayMs));
    };
    const stopBootRetry = () => {
      bootWaitingForRetry = false;
      clearBootRetryTimer();
      bootBackoff.reset();
      window.removeEventListener('online', readBootSession);
      document.removeEventListener('visibilitychange', readBootSessionWhenVisible);
    };
    function readBootSessionWhenVisible() {
      if (bootDone || !bootWaitingForRetry || !isTabVisible() || !isDeviceOnline()) return;
      if (bootBackoff.isBlocked()) {
        if (!bootRetryTimer) scheduleBootRetry(bootBackoff.remainingMs());
        return;
      }
      readBootSession();
    }
    function readBootSession(trigger) {
      const isOnlineEvent = trigger?.type === 'online';
      const force = Boolean(trigger?.force) || isOnlineEvent;
      if (bootDone) return;
      if (isOnlineEvent) {
        if (!bootWaitingForRetry) return;
        bootBackoff.reset();
        clearBootRetryTimer();
        if (!isTabVisible()) return;
      }
      if (bootReading) return;
      if (!force && bootWaitingForRetry && (!isTabVisible() || !isDeviceOnline())) return;
      if (!force && bootBackoff.isBlocked()) {
        scheduleBootRetry(bootBackoff.remainingMs());
        return;
      }
      clearBootRetryTimer();
      bootReading = true;
      readStartupSession('AuthProvider.getSession')
        .then(async ({ session, offline }) => {
          bootReading = false;
          if (bootDone) return;
          if (!session && offline) {
            const firstWait = !bootWaitingForRetry;
            bootWaitingForRetry = true;
            const delayMs = bootBackoff.recordFailure();
            if (firstWait) {
              authDebug('initial session read is waiting for the network');
              window.addEventListener('online', readBootSession);
              document.addEventListener('visibilitychange', readBootSessionWhenVisible);
            }
            scheduleBootRetry(delayMs);
            return;
          }
          bootDone = true;
          stopBootRetry();
          await finishAuthBoot(session);
        })
        .catch(async (error) => {
          bootReading = false;
          if (bootDone) return;
          bootDone = true;
          stopBootRetry();
          const recovered = await recoverSupabaseAuthSession(error, 'AuthProvider.getSession');
          if (!recovered) {
            console.warn('[Auth] initial session read failed ' + JSON.stringify({
              message: error?.message || String(error),
            }));
          }
          await finishAuthBoot(null);
        });
    }
    readBootSession({ force: true });

    // Listen for auth changes. Supabase fires an INITIAL_SESSION event
    // during boot which can briefly hand us a null session BEFORE the dev
    // auto-login resolves — that window was letting OptionalAuthPrompt flash
    // the modal even though we were about to sign the user in. Keep loading
    // owned solely by the initial getSession/auto-login path above; ignore
    // INITIAL_SESSION here and only react to real state changes (sign-in,
    // sign-out, token refresh).
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'INITIAL_SESSION') {
        return;
      }
      // A real auth event (the token refresh that finally got through, a
      // sign-in, a sign-out) settles a start-up that was waiting for the
      // network; the handler below then sets the user and ends `loading`.
      if (!bootDone) {
        bootDone = true;
        stopBootRetry();
      }
      // Always keep `session` fresh so the latest JWT is available to anything
      // that reads it. But only swap the `user` reference when the user's
      // identity actually changed — a TOKEN_REFRESHED event carries a new
      // session object with an identical user, and churning `user` would
      // re-resolve / re-download an already-open document for no reason.
      setRestoringStoredSession(false);
      session = takeSession(session);
      setLoading(false);

      // Fetch subscription tier when user changes
      if (session?.user) {
        fetchSubscriptionTier(session.user.id, { coalesce: true });
      } else {
        setSubscriptionTier('free');
        setTierUserId(null);
        setLoadingTier(false);
      }
    });

    return () => {
      bootDone = true;
      stopBootRetry();
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    // A sign-in kept anywhere else never matches the shared cookie, and the
    // page would reload once a second (#2452).
    if (loading || restoringStoredSession || !isSupabaseAvailable() || !usesSharedKalvoeSignIn) return undefined;
    return watchKalvoeAccount(window, () => userRef.current?.id ?? null, async () => {
      // The same person signed back in from the Kal Voe sign-in page or from
      // another app: take the new sign-in and leave their document as it is.
      const back = userRef.current ? null : readStoredAuthSession(supabase.auth.storageKey);
      if (back && back.user?.id === lastUserIdRef.current) {
        const { error } = await supabase.auth.setSession(back).catch((failure) => ({ error: failure }));
        if (!error) { setAccountWatch((round) => round + 1); return; }
      }
      // Reopen from the new cookie through normal boot. This drops the old
      // account's in-memory documents and tabs without clearing the shared cookie.
      window.location.reload();
    }, (stored) => !sessionNeedsSecondStep(stored));
  }, [loading, restoringStoredSession, accountWatch]);

  // 2026-04-26 — Tell the Electron main process whether to enable
  // developer mode (Reload + Toggle DevTools menu items, Cmd+R / Cmd+Shift+I
  // / F12 keyboard shortcuts). Only a developer-tier account flips it on
  // in shipped builds; free / Pro / Enterprise see a clean shipped app.
  useEffect(() => {
    if (typeof window === 'undefined' || !window.electronAPI?.setDeveloperMode) return;
    if (loadingTier) return;
    window.electronAPI.setDeveloperMode(subscriptionTier === 'developer').catch(() => {});
  }, [subscriptionTier, loadingTier]);

  // A company that requires its own sign-in (SSO) for its email domain: a
  // session made any other way (password, Google, Microsoft, magic link) is
  // signed out here, and the sign-in form says why. The server's sign-in
  // hook refuses such tokens too once it is switched on; this covers the
  // app either way. Any error lets the session stand.
  // It waits for the plan lookup to finish so it never competes with the
  // sign-in's own start-up requests (the hub re-renders as those land).
  useEffect(() => {
    if (!user?.id || user.is_anonymous || loadingTier || !isSupabaseAvailable()) return undefined;
    let cancelled = false;
    supabase.rpc('my_sign_in_needs_sso').then(({ data, error }) => {
      if (cancelled || error) return;
      if (data !== true) { clearCompanySignInRequired(); return; }
      markCompanySignInRequired(user.email);
      signOut().catch(() => {});
    }, () => {});
    return () => { cancelled = true; };
  }, [user?.id, loadingTier]);

  // Export kits assigned to this account (custom builds library); removed on sign-out.
  useEffect(() => {
    if (!user?.id || !isSupabaseAvailable()) return undefined;
    let off = null;
    let cancelled = false;
    loadAccountExportKits(supabase).then((fn) => { if (cancelled) fn(); else off = fn; }).catch(() => {});
    // Nightly: layouts this person made from their own sheet.
    // Loaded on demand to keep it off the first load.
    let ownStore = null;
    if (isFeatureOn('own-excel-layouts')) {
      import('../services/exportFormats/ownKitStore.js')
        .then(({ ownKitStore }) => { ownStore = ownKitStore; return ownKitStore.load(); })
        .then(() => { if (cancelled) ownStore?.unload(); })
        .catch(() => {});
    }
    return () => { cancelled = true; off?.(); ownStore?.unload(); };
  }, [user?.id]);

  // Refetch subscription tier when window regains focus (user returns from Stripe)
  useEffect(() => {
    const handleFocus = () => {
      if (user?.id) {
        fetchSubscriptionTier(user.id);
      }
    };

    window.addEventListener('focus', handleFocus);
    // Back online: read the plan again rather than wait for the next poll.
    window.addEventListener('online', handleFocus);
    return () => {
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('online', handleFocus);
    };
  }, [user]);

  // 2026-04-30 — Periodic subscription tier refresh (every 5 minutes).
  //
  // Why: user upgrades in Stripe mid-session would otherwise wait until next
  // focus to take effect. The window-focus listener above only fires when the
  // user returns to this tab; if they upgrade in another window/tab and keep
  // working in the app without refocusing, free-tier limits would keep
  // enforcing against a now-Pro account. Polling every 5 minutes guarantees
  // a hard upper bound on staleness without hammering the database.
  // Skip if no user. Clear the interval on cleanup.
  useEffect(() => {
    if (!user?.id) return;

    const intervalId = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      fetchSubscriptionTier(user.id);
    }, 300_000); // 5 minutes

    return () => clearInterval(intervalId);
  }, [user?.id]);

  // Sign up with email and password
  const signUp = async (email, password, metadata = {}, captchaToken) => {
    if (!isSupabaseAvailable()) {
      throw new Error('Supabase is not configured');
    }

    const { data, error } = await withHumanCheck((pass) => supabase.auth.signUp({
      email,
      password,
      options: {
        data: metadata,
        ...(isAccountsHost() ? { emailRedirectTo: accountsReturnAddress() } : {}),
        ...(pass ? { captchaToken: pass } : {}),
      },
    }), { action: 'signup', pass: captchaToken });

    if (error) throw error;
    return data;
  };

  // Sign in with email and password
  const signIn = async (email, password, captchaToken) => {
    if (!isSupabaseAvailable()) {
      throw new Error('Supabase is not configured');
    }

    const { data, error } = await withHumanCheck((pass) => retryAuthServerHiccups(() => supabase.auth.signInWithPassword({
      email,
      password,
      ...(pass ? { options: { captchaToken: pass } } : {}),
    }), { canRetry: !pass }), { action: 'login', pass: captchaToken });

    if (error) {
      const bootstrapSession = await runDevAuthBootstrapIfCaptchaBlocked(error, email);
      if (bootstrapSession) {
        setDevAuthAutoLoginSuppressed(false);
        return { session: bootstrapSession, user: bootstrapSession.user };
      }
      throw error;
    }
    if (devAuthRelayAllows(email)) setDevAuthAutoLoginSuppressed(false);
    return data;
  };

  // Sign in with Google OAuth
  const signInWithGoogle = async () => {
    if (!isSupabaseAvailable()) {
      throw new Error('Supabase is not configured');
    }

    // KAL-947: in the Expo phone shell without a working native Google client
    // (Expo Go), sign in through the phone's sign-in sheet instead.
    const shell = nativeShellAuth();
    if (shell?.oauthSession && !shell.googleIdToken) {
      return signInThroughNativeSession({
        supabase,
        createSignInClient: createPkceSignInClient,
        provider: 'google',
        redirectTo: shell.oauthRedirectTo,
        queryParams: { prompt: 'select_account' },
      });
    }

    const nativeCredential = requestNativeGoogleIdToken();
    if (nativeCredential) {
      const result = await nativeCredential;
      if (result.cancelled) return result;

      const { data, error } = await supabase.auth.signInWithIdToken({
        provider: 'google',
        token: result.idToken,
      });
      if (error) throw error;
      return data;
    }

    const redirectTo = authRedirectTarget();

    try {
      return await goToProvider('google', {
        redirectTo,
        // UX (2026-08-19, owner request): ALWAYS show Google's account chooser.
        // Without this, Google silently reuses the browser's signed-in account
        // (or a remembered choice), so a user with several Google accounts
        // cannot pick which one to sign in with. `select_account` forces the
        // picker on every click; it does not affect users with one account
        // beyond a single extra confirmation click.
        queryParams: { prompt: 'select_account' },
      });
    } catch (err) {
      console.error('OAuth error:', err);
      throw err;
    }
  };

  // Sign in with Microsoft (Supabase's "azure" provider). Work, school and
  // personal Microsoft accounts all work when the Azure app allows them.
  const signInWithMicrosoft = async () => {
    if (!isSupabaseAvailable()) {
      throw new Error('Supabase is not configured');
    }
    // KAL-947: in the Expo phone shell, Microsoft opens in the phone's
    // sign-in sheet (it shares the phone's accounts and passkeys) instead of
    // inside the app's web view.
    const shell = nativeShellAuth();
    if (shell?.oauthSession) {
      return signInThroughNativeSession({
        supabase,
        createSignInClient: createPkceSignInClient,
        provider: 'azure',
        redirectTo: shell.oauthRedirectTo,
        scopes: 'email',
        queryParams: { prompt: 'select_account' },
      });
    }
    return goToProvider('azure', {
      redirectTo: authRedirectTarget(),
      // Supabase needs the email scope from Microsoft to make the account.
      scopes: 'email',
      // Same as Google: always let the person pick which account.
      queryParams: { prompt: 'select_account' },
    });
  };

  // The code from the authenticator app, to finish a sign-in, or to prove it is
  // still them before the ways in change. An account can have more than one app.
  const proveSecondStep = async (code, { client = supabase, user: whose = secondStep?.user || session?.user } = {}) => {
    let failure = null;
    for (const factor of provenFactors(whose)) {
      const { data, error } = await client.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
      if (!error) return data;
      failure = error;
      if (error.code !== 'mfa_verification_failed') break;
    }
    throw failure || new Error('This account has no authenticator app.');
  };

  // The one code for a lost phone. It turns the second step off.
  const enterRecoveryCode = async (code) => {
    const { data, error } = await supabase.rpc('use_recovery_code', { p_code: code });
    if (error) throw error;
    if (data !== 'ok') throw Object.assign(new Error(data), { code: data === 'wait' ? 'recovery_code_wait' : 'recovery_code_wrong' });
    const renewed = await supabase.auth.refreshSession();
    if (renewed.error) throw renewed.error;
    supabase.functions.invoke('send-profile-change-notification', { body: { changedFields: ['second_step'] } }).catch(() => {});
  };

  // Back to an empty form: the half sign-in is dropped on this device only.
  const leaveSecondStep = async () => {
    noteSignOutAsked();
    await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
    setSecondStep(null);
  };

  const signInWithPasskey = async (captchaToken) => {
    if (!isSupabaseAvailable()) throw new Error('Supabase is not configured');
    if (passkeyWay() !== 'here') return signInWithPasskeyOutside({ supabase });
    const { data, error } = await withHumanCheck(
      (pass) => supabase.auth.signInWithPasskey(pass ? { options: { captchaToken: pass } } : undefined),
      { action: 'passkey', pass: captchaToken },
    );
    if (error) throw error;
    return data;
  };

  // With a second step on, a new password needs the current one and the code,
  // on a sign-in of its own: signing in again here would leave this window half
  // signed in. Auth then ends every other sign-in, so this window takes the new one.
  const changePasswordWithCode = async (newPassword, { email, currentPassword, code, captchaToken }) => {
    const client = createPkceSignInClient();
    const signedIn = await withHumanCheck((pass) => client.auth.signInWithPassword({
      email, password: currentPassword, ...(pass ? { options: { captchaToken: pass } } : {}),
    }), { action: 'account', pass: captchaToken });
    if (signedIn.error) throw signedIn.error;
    await proveSecondStep(code, { client, user: signedIn.data.user });
    const asked = await client.rpc('begin_auth_change', { p_action: 'password' });
    if (asked.error) throw asked.error;
    const changed = await client.auth.updateUser({ password: newPassword, current_password: currentPassword });
    if (changed.error) throw changed.error;
    const { data } = await client.auth.getSession();
    const { access_token, refresh_token } = data.session;
    const taken = await supabase.auth.setSession({ access_token, refresh_token });
    if (taken.error) throw taken.error;
  };

  // Sign in with SSO
  const signInWithSSO = async (domain, captchaToken) => {
    if (!isSupabaseAvailable()) {
      throw new Error('Supabase is not configured');
    }

    const onDesktop = window.electronAPI && await signInWithCompanyOnDesktop({
      supabase, createSignInClient: createPkceSignInClient, domain, captchaToken,
    });
    if (onDesktop) return onDesktop;

    // Without redirectTo Supabase sends everyone back to the Site URL
    // (surveytool.app), which drops Nightly, /mobile and desktop users on the
    // wrong app after their company login.
    const { data, error } = await withHumanCheck((pass) => supabase.auth.signInWithSSO({
      domain,
      options: {
        redirectTo: authRedirectTarget(),
        ...(pass ? { captchaToken: pass } : {}),
      },
    }), { action: 'sso', pass: captchaToken });

    if (error) throw error;
    return data;
  };

  // Sign out
  const signOut = async () => {
    if (!isSupabaseAvailable()) {
      throw new Error('Supabase is not configured');
    }

    // Persist before the network call and reload. Otherwise the dev relay sees
    // an empty session on the next boot and immediately signs the owner back in.
    setDevAuthAutoLoginSuppressed(true);
    noteSignOutAsked();

    try {
      // This device only. The default scope ends every session the account
      // has, so signing out at a desk would stop a walk on a phone.
      await supabase.auth.signOut({ scope: 'local' });
    } catch (error) {
      // If sign out fails (e.g., session already expired), log it but continue
      // We'll still clear the local session and reload
      console.warn('Sign out API call failed, clearing local session anyway:', error);
    }

    // w36: cloud PDFs this device kept for fast reopen must not outlive the
    // account on a shared computer. Awaited (at most 1.5 s): the reload below
    // would cut an unfinished IndexedDB clear short. (The next signed-out
    // start clears it too - except after an OFFLINE sign-out, which auth-js
    // abandons with the session still stored; the cache is then emptied by
    // the next real sign-out or another account signing in.)
    try {
      await Promise.race([Promise.all([pdfByteCache().clear(), forgetAccountTraces()]), new Promise((resolve) => setTimeout(resolve, 1_500))]);
    } catch { /* cache only */ }

    // The kept drawing of the rails carries the account's name (public/rail-paint.js).
    window.railPaint?.forget();

    // Always clear local state and refresh, even if API call failed
    userRef.current = null;
    lastUserIdRef.current = null;
    setUser(null);
    setSession(null);

    // Refresh the page to clear cached user documents, projects, and templates
    window.location.reload();
  };

  // Disconnect an optional OAuth identity without signing the Survey account
  // out. Supabase deliberately refuses to unlink the final identity because
  // that would leave the user with no way back into the account.
  const unlinkProvider = async (provider) => {
    if (!isSupabaseAvailable()) throw new Error('Supabase is not configured');
    await askToChangeSignIns(supabase);
    const nextUser = await unlinkOAuthProvider({
      auth: supabase.auth,
      user: userRef.current,
      provider,
    });
    userRef.current = nextUser;
    setUser(nextUser);
    return nextUser;
  };

  const deleteAccount = async () => {
    if (!isSupabaseAvailable()) throw new Error('Supabase is not configured');
    setDevAuthAutoLoginSuppressed(true);
    noteSignOutAsked();
    const goneId = userRef.current?.id;
    const files = accountFiles(goneId);
    const data = await requestAccountDeletion(supabase.functions);

    // The server has removed the Auth user. Clear the local refresh token even
    // when GoTrue can no longer accept a normal sign-out for that deleted user.
    try { await supabase.auth.signOut({ scope: 'local' }); } catch { /* local state below is authoritative */ }
    try {
      await Promise.race([Promise.all([pdfByteCache().clear(), forgetDeletedAccount(goneId, files)]), new Promise((resolve) => setTimeout(resolve, 3_000))]);
    } catch { /* cache only */ }
    window.railPaint?.forget();
    userRef.current = null;
    lastUserIdRef.current = null;
    setUser(null);
    setSession(null);
    window.location.reload();
    return data;
  };

  // Resend the signup confirmation email (rate-limited server-side; the
  // AuthModal also applies a client cooldown so users can't hammer it)
  const resendConfirmation = async (email) => {
    if (!isSupabaseAvailable()) {
      throw new Error('Supabase is not configured');
    }

    const { data, error } = await withHumanCheck((pass) => supabase.auth.resend({
      type: 'signup',
      email,
      options: {
        ...(isAccountsHost() ? { emailRedirectTo: accountsReturnAddress() } : {}),
        ...(pass ? { captchaToken: pass } : {}),
      },
    }), { action: 'resend' });

    if (error) throw error;
    return data;
  };

  // Reset password
  const resetPassword = async (email, captchaToken) => {
    if (!isSupabaseAvailable()) {
      throw new Error('Supabase is not configured');
    }

    const { data, error } = await withHumanCheck((pass) => supabase.auth.resetPasswordForEmail(email, {
      redirectTo: isAccountsHost() ? accountsReturnAddress('reset') : `${window.location.origin}/reset-password`,
      ...(pass ? { captchaToken: pass } : {}),
    }), { action: 'reset', pass: captchaToken });

    if (error) throw error;
    return data;
  };

  // Update password. The database refuses a password change the person's own
  // session did not ask for first (begin_auth_change), so an outside agent's
  // token cannot change it (migration 20261022020200). `currentPassword` is
  // sent when known, for Auth's "require current password" setting; reset
  // links have none and Auth does not ask for one there.
  const updatePassword = async (newPassword, { currentPassword } = {}) => {
    if (!isSupabaseAvailable()) {
      throw new Error('Supabase is not configured');
    }

    const { error: askError } = await supabase.rpc('begin_auth_change', { p_action: 'password' });
    if (askError) throw askError;
    const { data, error } = await supabase.auth.updateUser({
      password: newPassword,
      ...(currentPassword ? { current_password: currentPassword } : {}),
    });

    if (error) throw error;
    return data;
  };

  // Update user metadata
  const updateProfile = async (metadata) => {
    if (!isSupabaseAvailable()) {
      throw new Error('Supabase is not configured');
    }

    const { data, error } = await supabase.auth.updateUser({
      data: metadata,
    });

    if (error) throw error;
    return data;
  };

  // Refresh subscription tier — call after Stripe checkout, on document open,
  // or any other moment where a stale tier could mis-gate features. No-op when
  // not logged in. Already exposed below; the new 5-minute poller + the
  // existing window.focus listener are the automatic triggers.
  const refreshSubscriptionTier = async () => {
    if (user?.id) {
      await fetchSubscriptionTier(user.id);
    }
  };

  const linkedIdentityActions = useMemo(
    () => createLinkedIdentityActions(supabase?.auth, authRedirectTarget, {
      linkOutside: (page) => linkProviderOnDesktop({ supabase, createSignInClient: createPkceSignInClient, ...page }),
      askToChange: () => askToChangeSignIns(supabase),
      askSheet: (page) => signedAnswerToLink({ createSignInClient: createPkceSignInClient, ...page }),
    }), [],
  );
  const value = {
    ...linkedIdentityActions,
    user,
    session,
    restoringStoredSession,
    secondStep,
    proveSecondStep,
    enterRecoveryCode,
    leaveSecondStep,
    signInWithPasskey,
    changePasswordWithCode,
    // db-sync #8: first paint gates on auth readiness ONLY, never the
    // subscription-tier SELECT. `subscriptionTier` initializes to the safe
    // 'free' default (above) and the tier SELECT resolves asynchronously,
    // upgrading gated features when it lands. This removes one round-trip from
    // the critical boot path on cold connections. Consumers that read `tier`
    // (useSubscriptionLimits, useDatabase) already fall back to 'free' until
    // resolved; the developer-mode effect still waits on `loadingTier`.
    loading,
    loadingTier,
    tierUserId,
    signUp,
    signIn,
    signInWithGoogle,
    signInWithMicrosoft,
    signInWithSSO,
    signOut,
    unlinkProvider,
    deleteAccount,
    resendConfirmation,
    resetPassword,
    updatePassword,
    updateProfile,
    refreshSubscriptionTier,
    isAuthenticated: !!user,
    isSupabaseAvailable: isSupabaseAvailable(),
    plan: subscriptionTier,
    tier: subscriptionTier,
    isDeveloper: subscriptionTier === 'developer',
    features: {
      // 2026-04-26 — Cloud sync available to ALL tiers, including free.
      // Free users get cross-device sync of their own work; multi-user
      // edit-on-the-same-PDF (the `multiUserEdit` flag below) stays
      // gated to Pro/Enterprise/Developer. This means a free user
      // signed in on Mac and Windows sees the same PDFs and the same
      // marks; they just can't share an editable PDF with another user.
      cloudSync: true,
      multiUserEdit: ['pro', 'enterprise', 'developer'].includes(subscriptionTier),
      advancedSurvey: ['pro', 'enterprise', 'developer'].includes(subscriptionTier),
      excelExport: ['pro', 'enterprise', 'developer'].includes(subscriptionTier),
      oneDrive: ['pro', 'enterprise', 'developer'].includes(subscriptionTier),
      sso: ['enterprise', 'developer'].includes(subscriptionTier),
    }
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};
