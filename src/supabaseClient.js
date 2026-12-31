/**
 * supabaseClient.js — singleton Supabase client plus auth-session helpers.
 *
 * Exports `supabase` (null when VITE_SUPABASE_* env is absent → offline mode),
 * isSupabaseAvailable, refresh-token recovery (recoverSupabaseAuthSession,
 * clearSupabaseAuthStorage), getSupabaseSession/getAuthSnapshot, and the
 * connected-services availability flag. Used app-wide for cloud sync + auth.
 */
import { createClient } from '@supabase/supabase-js';
import { isAuthRetryableFetchError, navigatorLock } from '@supabase/auth-js';
import { createSafeNavigatorLock, createTabBatchedLock } from './utils/safeNavigatorLock.js';
import {
  checkpointBodyFetch,
  enableCheckpointBodySubstitution,
} from './services/checkpointBodyFetch.js';
import { withRateLimitRetry } from './utils/rateLimitRetry.js';
import { serverWatch } from './utils/serverReachable.js';
import { readStoredSession, withSignedInGuard } from './utils/signedInRequestGuard.js';
import { withDeviceClock, withRenewedSignIn } from './utils/signInClock.js';
import { withQuickOfflineAuth } from './utils/quickOfflineAuth.js';
import { computeRealtimeReconnectDelayMs } from './utils/realtimePolicy.js';
import { isPageLeaving, withLeavingKeepalive } from './utils/undoWindow.js';

import { createKalvoeSharedAuthStorage, KALVOE_AUTH_KEY, readAuthStorageItem } from './utils/kalvoeSharedAuthStorage.js';
import { applyFunctionsUrlOverride } from './utils/functionsUrlOverride.js';

const env = import.meta.env || {};

// 2026-06-04 — Auth-token lock acquire-timeout clamp.
// supabase-js v2.104.0 calls the auth client's `lock` as
// `lock(name, lockAcquireTimeout, fn)` with lockAcquireTimeout defaulting to
// 5000ms. That `lockAcquireTimeout` option is NOT plumbed through
// createClient({ auth }) in this version (_initSupabaseAuthClient only forwards
// `lock`, not `lockAcquireTimeout`), so the only supported override is a custom
// `lock`. During cold document-open a stalled/orphaned navigator.locks
// "lock:sb-<ref>-auth-token" lock serializes every authed DB request behind it
// for the full 5s before auth-js's built-in steal-on-timeout recovery fires.
// We wrap the built-in navigatorLock and clamp the acquire timeout to 2500ms so
// recovery (lock stealing) kicks in sooner. This preserves cross-tab/window auth
// sync (still navigator.locks + steal recovery) — it is pure timeout tuning, not
// a no-op lock. Falls back to the original callback if navigatorLock is missing.
// Plain-HTTP mobile development hosts are not secure contexts, so Safari and
// WKWebView omit navigator.locks. Fall back to auth-js's inline behavior there;
// otherwise retain the timeout clamp and cross-tab locking used on desktop.
// Calls queued in this tab share one grant (see createTabBatchedLock).
const tabLock = createTabBatchedLock(createSafeNavigatorLock(navigatorLock));
// A page on its way out can't wait for a lock (utils/undoWindow.js).
const clampedAuthLock = (name, timeout, fn) => (isPageLeaving() ? fn() : tabLock(name, timeout, fn));
const supabaseUrl = env.VITE_SUPABASE_URL;
const supabaseAnonKey = env.VITE_SUPABASE_ANON_KEY;
const supabaseProjectRef = (() => {
  try {
    return supabaseUrl ? new URL(supabaseUrl).hostname.split('.')[0] : null;
  } catch {
    return null;
  }
})();
const sharedAuthStorage = supabaseProjectRef === 'cvamwtpsuvxvjdnotbeg'
  ? createKalvoeSharedAuthStorage()
  : null;
/** True when the sign-in lives in the one cookie Survey, Walkthru and Plot share. */
export const usesSharedKalvoeSignIn = Boolean(sharedAuthStorage);
const SUPABASE_AUTH_STORAGE_KEY = sharedAuthStorage ? KALVOE_AUTH_KEY : (
  supabaseProjectRef ? `sb-${supabaseProjectRef}-auth-token` : null
);

if (!supabaseUrl || !supabaseAnonKey) {
  console.warn('Supabase credentials not found. Running in offline mode.');
}

/** A sign-in key newer than `used`: another tab's, or a fresh one. */
async function newerSignInKey(used) {
  if (isPageLeaving()) return null;
  const { data } = await supabase.auth.getSession();
  if (data?.session && data.session.access_token !== used) return data.session.access_token;
  return (await supabase.auth.refreshSession()).data?.session?.access_token || null;
}

// 2026-10-06: `global.fetch` is the plain fetch, except that a multi-MB
// annotation checkpoint's request body is assembled from bytes the checkpoint
// worker prepared instead of from one huge string on the main thread (same
// bytes on the wire; see services/checkpointBodyFetch.js).
// A 429 waits a moment and is sent again (utils/rateLimitRetry.js).
// A read never goes out as a stranger's while a sign-in is saved here
// (utils/signedInRequestGuard.js).
// 2026-11-27: `realtime.reconnectAfterMs` uses jittered exponential backoff so
// an outage or DB restart does not trigger lockstep 10s reconnect storms across
// every open browser tab.
// A wrong clock on the device never ends a sign-in (utils/signInClock.js).
// VITE_SUPABASE_FUNCTIONS_URL (test stacks only) sends functions.invoke to
// functions served on their own port; see utils/functionsUrlOverride.js.
export const supabase = supabaseUrl && supabaseAnonKey
  ? applyFunctionsUrlOverride(enableCheckpointBodySubstitution(createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true,
        lock: clampedAuthLock,
        // Passkeys (KAL-1086): supabase-js keeps them behind this switch.
        experimental: { passkey: true },
        // Always named: left to itself, auth-js first tries a write, and on a
        // device whose storage is full it then forgets the saved sign-in.
        ...(typeof window === 'undefined' ? {} : { storage: sharedAuthStorage || createKalvoeSharedAuthStorage() }),
        ...(SUPABASE_AUTH_STORAGE_KEY ? { storageKey: SUPABASE_AUTH_STORAGE_KEY } : {}),
      },
      realtime: {
        reconnectAfterMs: (tries) => computeRealtimeReconnectDelayMs(tries),
      },
      global: {
        fetch: withSignedInGuard(withRenewedSignIn(withDeviceClock(withRateLimitRetry(serverWatch.wrap(withLeavingKeepalive(checkpointBodyFetch)))), {
          publicKey: supabaseAnonKey,
          renew: newerSignInKey,
        }), {
          publicKey: supabaseAnonKey,
          readItem: () => (SUPABASE_AUTH_STORAGE_KEY ? readAuthStorageItem(SUPABASE_AUTH_STORAGE_KEY) : null),
          onHeldBack: () => { if (serverWatch.isGone()) void serverWatch.ask(); },
        }),
      },
    })), env)
  : null;

// The dev-only fixture route intentionally exercises the full local editor
// without a cloud session. Keep its mock viewer identity out of Supabase
// consumers even when this checkout has valid public Supabase credentials.
// `devCloudLibrary=1` (dev only) keeps the library reads on for the
// two-account walks, whose every Supabase request an in-memory stand-in
// answers (debug/scenarios/test-plan/tp-fake-backend.mjs).
const isDevTestPdfRoute = () => (
  import.meta.env.DEV
  && typeof window !== 'undefined'
  && new URLSearchParams(window.location.search).has('testPdf')
  && new URLSearchParams(window.location.search).get('devCloudLibrary') !== '1'
);

withQuickOfflineAuth(supabase, {
  watch: serverWatch,
  readSaved: () => readStoredSession(() => (SUPABASE_AUTH_STORAGE_KEY ? readAuthStorageItem(SUPABASE_AUTH_STORAGE_KEY) : null)),
});

// Helper to check if Supabase is available
export const isSupabaseAvailable = () => supabase !== null && !isDevTestPdfRoute();

// KAL-947: a throwaway client for one Google or Microsoft sign-in in the Expo
// phone shell (src/utils/nativeOAuthSession.js). PKCE mode, so the sign-in
// sheet returns a one-time code rather than tokens; the PKCE secret stays in
// this object's memory. It never saves, refreshes or reads the page address;
// the finished session moves to `supabase` with setSession.
export const createPkceSignInClient = () => (supabaseUrl && supabaseAnonKey
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        flowType: 'pkce',
        experimental: { passkey: true },
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
        storageKey: 'survey-native-oauth',
      },
    })
  : null);

export const isAuthRefreshTokenError = (error) => {
  const message = String(error?.message || error || '').toLowerCase();
  const code = String(error?.code || '').toLowerCase();
  return code.includes('refresh')
    || message.includes('invalid refresh token')
    || message.includes('refresh token not found')
    || message.includes('refresh_token_not_found');
};

export const clearSupabaseAuthStorage = () => {
  if (typeof window === 'undefined') return;
  try {
    sharedAuthStorage?.removeItem(KALVOE_AUTH_KEY);
    if (SUPABASE_AUTH_STORAGE_KEY) {
      window.localStorage?.removeItem(SUPABASE_AUTH_STORAGE_KEY);
      window.sessionStorage?.removeItem(SUPABASE_AUTH_STORAGE_KEY);
    }
    const localKeys = [];
    for (let i = 0; i < (window.localStorage?.length || 0); i += 1) {
      const key = window.localStorage.key(i);
      if (key && /^sb-.+-auth-token$/.test(key)) localKeys.push(key);
    }
    localKeys.forEach((key) => window.localStorage.removeItem(key));
    const sessionKeys = [];
    for (let i = 0; i < (window.sessionStorage?.length || 0); i += 1) {
      const key = window.sessionStorage.key(i);
      if (key && /^sb-.+-auth-token$/.test(key)) sessionKeys.push(key);
    }
    sessionKeys.forEach((key) => window.sessionStorage.removeItem(key));
  } catch (err) {
    console.warn('[SupabaseAuth] failed to clear local auth storage', err?.message || String(err));
  }
};

export async function recoverSupabaseAuthSession(error, context = 'auth') {
  if (!isAuthRefreshTokenError(error)) return false;
  console.warn('[SupabaseAuth] clearing corrupted refresh token ' + JSON.stringify({
    context,
    message: error?.message || String(error),
  }));
  clearSupabaseAuthStorage();
  try {
    await supabase?.auth?.signOut?.({ scope: 'local' });
  } catch {
    // Storage was already cleared above; local sign-out is best-effort.
  }
  return true;
}

export async function getSupabaseSession(context = 'auth') {
  if (!supabase) return null;
  try {
    const { data: { session } } = await supabase.auth.getSession();
    return session || null;
  } catch (err) {
    if (await recoverSupabaseAuthSession(err, context)) return null;
    throw err;
  }
}

// 2026-10-07 (phone loading): the start-up read of the saved sign-in. When the
// saved token has expired and the network is down or slow (a phone opened
// after hours away, in a lift, on weak signal), getSession() answers "no
// session" with a retryable network error while the saved session stays in
// storage. Reading that as "signed out" showed a signed-in person the
// signed-out home and the sign-in sheet; `offline` tells the caller the sign-in
// is still there and only needs the network to come back.
//
// A slow refresh can also lose the auth lock to another reader (the lock is
// clamped to 2.5 s above), which throws "Lock broken by another request with
// the 'steal' option" - that reader carries on with the same saved sign-in, so
// it is a wait too, not a sign-out.
const isAuthLockStolenError = (error) => (
  error?.name === 'AbortError' || /lock broken|steal/i.test(String(error?.message || ''))
);

export async function readStartupSession(context = 'auth') {
  if (!supabase) return { session: null, offline: false };
  try {
    const { data, error } = await supabase.auth.getSession();
    const session = data?.session || null;
    return { session, offline: !session && isAuthRetryableFetchError(error) };
  } catch (err) {
    if (await recoverSupabaseAuthSession(err, context)) return { session: null, offline: false };
    if (isAuthLockStolenError(err)) return { session: null, offline: true };
    throw err;
  }
}

// 2026-04-26 — Snapshot of the current Supabase auth session, used by the
// cloud-sync hook to diagnose whether an empty cloud read came back from a
// fully-authenticated request or from one that was racing the auth handshake
// (which under RLS would silently return zero rows). Cheap, async, safe to
// call before any DB query whose emptiness would be load-bearing.
export async function getAuthSnapshot() {
  if (!supabase) return { hasSupabase: false };
  try {
    const session = await getSupabaseSession('getAuthSnapshot');
    if (!session) return { hasSupabase: true, hasSession: false };
    const expiresAt = session.expires_at || null;
    const nowSec = Math.floor(Date.now() / 1000);
    return {
      hasSupabase: true,
      hasSession: true,
      sessionUserId: session.user?.id || null,
      sessionEmail: session.user?.email || null,
      tokenExpiresAt: expiresAt,
      tokenSecondsRemaining: expiresAt ? expiresAt - nowSec : null,
      tokenLooksValid: expiresAt ? expiresAt > nowSec : false
    };
  } catch (err) {
    if (await recoverSupabaseAuthSession(err, 'getAuthSnapshot')) {
      return { hasSupabase: true, hasSession: false, authRecovered: true };
    }
    return { hasSupabase: true, authQueryError: err?.message || String(err) };
  }
}

// Helper to check if an error is a schema cache error (406)
// These errors should be silently ignored as the table will become available
export const isSchemaError = (error) => {
  if (!error) return false;
  return error.status === 406 || error.code === '406' || error.message?.includes('406');
};

// Flag to track if connected_services table is available
// This prevents repeated failed requests
let connectedServicesAvailable = null;

export const isConnectedServicesAvailable = () => connectedServicesAvailable;
export const setConnectedServicesAvailable = (available) => {
  connectedServicesAvailable = available;
};
