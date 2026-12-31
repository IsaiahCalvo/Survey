export const KALVOE_AUTH_KEY = 'kv_sb_auth';
export const LEGACY_AUTH_KEY = 'sb-cvamwtpsuvxvjdnotbeg-auth-token';

const CHUNK_SIZE = 3000;
const MAX_CHUNKS = 16;
const ACCOUNT_CHANGE_CONFIRM_MS = 120;
const COOKIE_ATTRIBUTES = 'Domain=.kalvoe.com; Path=/; SameSite=Lax; Secure';

export function isKalvoeCookieHost(hostname) {
  return hostname === 'kalvoe.com' || hostname?.endsWith('.kalvoe.com') === true;
}

// `isSignedIn(session)`: the app's own word on a saved sign-in, such as one that
// still waits for its second step (secondStep.js).
export function watchKalvoeAccount(browser, getCurrentUserId, onAccountChange, isSignedIn = () => true) {
  if (!isKalvoeCookieHost(browser.location.hostname)) return undefined;
  const { readSession } = createKalvoeSharedAuthStorage(browser);
  let changing = false;
  let confirmationTimer;
  const accountDiffers = () => {
    let storedUserId = null;
    try {
      const stored = JSON.parse(readSession());
      if (stored?.access_token && stored?.refresh_token && isSignedIn(stored)) storedUserId = stored.user?.id || null;
    } catch { /* An unreadable cookie cannot represent the current session. */ }
    return storedUserId !== getCurrentUserId();
  };
  const check = () => {
    if (changing || confirmationTimer !== undefined || browser.document.visibilityState === 'hidden') return;
    if (!accountDiffers()) return;

    // Another tab may be between writes to the shared session cookie chunks.
    confirmationTimer = browser.setTimeout(() => {
      confirmationTimer = undefined;
      if (browser.document.visibilityState === 'hidden' || !accountDiffers()) return;
      changing = true;
      onAccountChange();
    }, ACCOUNT_CHANGE_CONFIRM_MS);
  };
  browser.addEventListener('focus', check);
  browser.document.addEventListener('visibilitychange', check);
  const timer = browser.setInterval(check, 1000);
  return () => {
    browser.removeEventListener('focus', check);
    browser.document.removeEventListener('visibilitychange', check);
    browser.clearInterval(timer);
    if (confirmationTimer !== undefined) browser.clearTimeout(confirmationTimer);
  };
}

// One copy for the suite: Plot mirrors this file byte for byte (KAL-966), so
// the sign-in all three apps share on kalvoe.com is stored one way. It must
// import nothing. `legacyKey` is the app's own pre-suite storage key, moved
// into the shared session once and then removed.
export function createKalvoeSharedAuthStorage(browser = globalThis.window, { legacyKey = LEGACY_AUTH_KEY } = {}) {
  const hostname = browser?.location?.hostname || '';
  const useCookies = isKalvoeCookieHost(hostname);
  const readLocal = (key) => {
    try { return browser?.localStorage.getItem(key) ?? null; } catch { return null; }
  };
  const removeLocal = (key) => {
    try { browser?.localStorage.removeItem(key); } catch { /* storage blocked */ }
  };
  const writeCookie = (key, value, age) => {
    browser.document.cookie = `${key}=${value}; Max-Age=${age}; ${COOKIE_ATTRIBUTES}`;
  };
  const readCookies = () => new Map(browser.document.cookie.split(/;\s*/).map((entry) => {
    const separator = entry.indexOf('=');
    return [entry.slice(0, separator), entry.slice(separator + 1)];
  }));
  const readSession = () => {
    if (!useCookies) return readLocal(KALVOE_AUTH_KEY);
    const cookies = readCookies();
    const chunks = [];
    for (let index = 0; index < MAX_CHUNKS; index += 1) {
      const chunk = cookies.get(`${KALVOE_AUTH_KEY}.${index}`);
      if (chunk === undefined) break;
      chunks.push(chunk);
    }
    const value = chunks.length ? chunks.join('') : cookies.get(KALVOE_AUTH_KEY);
    try { return value === undefined ? null : decodeURIComponent(value); } catch { return null; }
  };

  const storage = {
    readSession,
    getItem(key) {
      if (key !== KALVOE_AUTH_KEY) return readLocal(key);
      const session = readSession();
      if (session !== null) return session;
      const legacy = readLocal(legacyKey);
      if (legacy !== null) {
        try {
          storage.setItem(key, legacy);
          if (readSession() === legacy) removeLocal(legacyKey);
        } catch { /* keep the legacy value if storage is blocked */ }
      }
      return legacy;
    },
    setItem(key, value) {
      if (key !== KALVOE_AUTH_KEY || !useCookies) {
        browser?.localStorage.setItem(key, value);
        return;
      }
      const encoded = encodeURIComponent(value);
      if (encoded.length > CHUNK_SIZE * MAX_CHUNKS) throw new Error('Kal Voe session exceeds the cookie storage limit.');
      const cookies = readCookies();
      for (let index = 0; index < MAX_CHUNKS; index += 1) {
        const name = `${key}.${index}`;
        const chunk = encoded.slice(index * CHUNK_SIZE, (index + 1) * CHUNK_SIZE);
        if (chunk) writeCookie(name, chunk, 34560000);
        else if (cookies.has(name)) writeCookie(name, '', 0);
      }
      if (cookies.has(key)) writeCookie(key, '', 0);
    },
    removeItem(key) {
      removeLocal(key);
      if (key !== KALVOE_AUTH_KEY) return;
      removeLocal(legacyKey);
      if (!useCookies) return;
      writeCookie(key, '', 0);
      for (let index = 0; index < MAX_CHUNKS; index += 1) writeCookie(`${key}.${index}`, '', 0);
    },
  };
  return storage;
}

export function readAuthStorageItem(key, storage = globalThis.localStorage) {
  if (key === KALVOE_AUTH_KEY && globalThis.window) {
    return createKalvoeSharedAuthStorage().getItem(key);
  }
  return storage?.getItem(key) ?? null;
}
