// Survey Nightly is for the people who run Survey and the testers they list at
// /flags (can_use_nightly() in the database). Anyone else who signs in here is
// sent back to Survey stable. If the check fails or errors, fail closed so
// unapproved accounts are never admitted on a transient RPC failure (#1599).
// The one exception is a check that can't reach the server at all (offline,
// #1941): an account this device last saw approved keeps its offline work,
// and the check runs again when the connection comes back.
import { createKalvoeSharedAuthStorage, KALVOE_AUTH_KEY } from './utils/kalvoeSharedAuthStorage.js';

const GATE_ID = 'survey-nightly-gate';
const STABLE_URL = 'https://survey.kalvoe.com';

function removeGate(doc) {
  doc.getElementById(GATE_ID)?.remove();
}

export function showNightlyGate(doc, { onSignOut } = {}) {
  if (doc.getElementById(GATE_ID)) return;
  const gate = doc.createElement('div');
  gate.id = GATE_ID;
  gate.setAttribute('role', 'dialog');
  gate.setAttribute('aria-modal', 'true');
  gate.setAttribute('aria-labelledby', `${GATE_ID}-title`);
  gate.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;padding:16px;background:#0d0f14;color:#f4f1ea;font:16px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;';
  gate.innerHTML = `
    <div style="max-width:420px;text-align:center">
      <h1 id="${GATE_ID}-title" style="font-size:22px;margin:0 0 8px">Survey Nightly is for testers</h1>
      <p style="margin:0 0 20px;color:#c9c4b8">This test copy has features that are not finished. Your account is not on the tester list, so use Survey instead.</p>
      <a href="${STABLE_URL}" style="display:inline-block;min-height:44px;line-height:44px;padding:0 20px;border-radius:6px;background:#6aa6f6;color:#0a1424;font-weight:600;text-decoration:none">Open Survey</a>
      <div><button type="button" style="margin-top:12px;min-height:44px;padding:0 16px;background:none;border:none;color:#c9c4b8;font:inherit;text-decoration:underline;cursor:pointer">Sign out</button></div>
    </div>`;
  const signOutBtn = gate.querySelector('button');
  signOutBtn.addEventListener('click', () => {
    signOutBtn.disabled = true;
    signOutBtn.textContent = 'Signing out…';
    Promise.resolve(onSignOut?.()).finally(() => {
      removeGate(doc);
    });
  });
  doc.body.appendChild(gate);
}

export async function signOutFromNightlyGate(supabase, storage = globalThis.localStorage) {
  // Prefer local scope so Sign out always clears the session and returns to
  // sign-in even when Supabase Auth /logout times out or returns 504.
  try {
    await supabase?.auth?.signOut?.({ scope: 'local' });
  } catch {
    try {
      await supabase?.auth?.signOut?.();
    } catch {
      // Fallback below clears any persisted Supabase auth token locally.
    }
  }
  try {
    if (supabase?.auth?.storageKey === KALVOE_AUTH_KEY) createKalvoeSharedAuthStorage().removeItem(KALVOE_AUTH_KEY);
    if (storage && typeof storage.length === 'number') {
      const keys = [];
      for (let i = 0; i < storage.length; i += 1) {
        const k = storage.key(i);
        if (k && /^sb-.*-auth-token/i.test(k)) keys.push(k);
      }
      keys.forEach((k) => storage.removeItem(k));
    }
  } catch {
    // Storage may be unavailable in restricted contexts.
  }
}

const ACCESS_KEY_PREFIX = 'survey.nightlyAccess.';
const UNREACHABLE = /failed to fetch|fetch failed|network|load failed|timed? ?out|offline/i;

function isOffline(nav = globalThis.navigator) {
  return nav?.onLine === false;
}

/**
 * The tester check as one of 'allowed', 'denied' or 'unreachable' (the
 * request never got an answer: offline, or the fetch itself failed). A
 * database error or a non-true answer is 'denied' (#1599).
 */
export async function checkNightlyAccessState(supabase, session, { nav } = {}) {
  if (!session?.user) return 'allowed';
  try {
    const { data, error } = await supabase.rpc('can_use_nightly');
    if (error) {
      const noAnswer = !error.code && UNREACHABLE.test(String(error.message || ''));
      return noAnswer || isOffline(nav) ? 'unreachable' : 'denied';
    }
    return data === true ? 'allowed' : 'denied';
  } catch {
    return 'unreachable';
  }
}

export async function checkNightlyAccess(supabase, session) {
  return (await checkNightlyAccessState(supabase, session)) === 'allowed';
}

/** The last answer this device got for `userId`: true, false, or null if none. */
export function lastNightlyAccess(userId, storage = globalThis.localStorage) {
  if (!userId) return null;
  try {
    const value = storage?.getItem?.(`${ACCESS_KEY_PREFIX}${userId}`);
    return value === '1' ? true : value === '0' ? false : null;
  } catch {
    return null;
  }
}

function rememberNightlyAccess(userId, allowed, storage = globalThis.localStorage) {
  if (!userId) return;
  try {
    storage?.setItem?.(`${ACCESS_KEY_PREFIX}${userId}`, allowed ? '1' : '0');
  } catch {
    // Storage may be unavailable in restricted contexts.
  }
}

/**
 * Whether to let the user in for a check result. An unreachable check lets in
 * only an account this device last saw approved; one never checked, or last
 * denied, stays behind the gate.
 */
export function admitsNightly(state, lastKnown) {
  if (state === 'allowed') return true;
  if (state === 'unreachable') return lastKnown === true;
  return false;
}

// After a check that got no answer, try again on a growing wait (the server
// can come back while the browser never went offline, so 'online' alone
// misses it). Capped so a long outage costs one request every few minutes.
export const NIGHTLY_RETRY_DELAYS_MS = [10_000, 20_000, 40_000, 80_000, 160_000, 300_000];

export function installNightlyGate(supabase, doc = document, { storage = globalThis.localStorage, win = globalThis.window } = {}) {
  if (!supabase?.auth) return;
  let latest = 0;
  let needsRecheck = false;
  let retryTimer = null;
  let retryCount = 0;
  const clearRetry = () => {
    if (retryTimer != null) win?.clearTimeout?.(retryTimer);
    retryTimer = null;
  };
  const check = async (session) => {
    const run = ++latest;
    const state = await checkNightlyAccessState(supabase, session);
    if (run !== latest) return;
    const userId = session?.user?.id;
    clearRetry();
    if (state === 'unreachable') {
      needsRecheck = true;
      const wait = NIGHTLY_RETRY_DELAYS_MS[Math.min(retryCount, NIGHTLY_RETRY_DELAYS_MS.length - 1)];
      retryCount += 1;
      retryTimer = win?.setTimeout?.(() => { retryTimer = null; checkCurrent(); }, wait) ?? null;
    } else {
      needsRecheck = false;
      retryCount = 0;
      if (userId) rememberNightlyAccess(userId, state === 'allowed', storage);
    }
    if (admitsNightly(state, lastNightlyAccess(userId, storage))) removeGate(doc);
    else showNightlyGate(doc, {
      onSignOut: async () => {
        latest += 1;
        await signOutFromNightlyGate(supabase);
        removeGate(doc);
      },
    });
  };
  const checkCurrent = () => supabase.auth.getSession?.().then(({ data }) => check(data?.session)).catch(() => {});
  checkCurrent();
  // A check that couldn't reach the server also runs again the moment the
  // device is back online, so the gate never waits for a reload (#1941).
  win?.addEventListener?.('online', () => {
    if (needsRecheck) checkCurrent();
  });
  supabase.auth.onAuthStateChange?.((event, session) => {
    if (
      event === 'SIGNED_IN'
      || event === 'SIGNED_OUT'
      || event === 'USER_UPDATED'
      || event === 'TOKEN_REFRESHED'
      || event === 'INITIAL_SESSION'
    ) {
      check(session);
    }
  });
}
