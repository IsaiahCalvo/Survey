export const KALVOE_AUTH_KEY = 'kv_sb_auth';
export const LEGACY_AUTH_KEY = 'sb-cvamwtpsuvxvjdnotbeg-auth-token';

const CHUNK_SIZE = 3000;
const MAX_CHUNKS = 16;
const COOKIE_ATTRIBUTES = 'Domain=.kalvoe.com; Path=/; SameSite=Lax; Secure';

export function createKalvoeSharedAuthStorage(browser = globalThis.window) {
  const hostname = browser?.location?.hostname || '';
  const useCookies = hostname === 'kalvoe.com' || hostname.endsWith('.kalvoe.com');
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
    getItem(key) {
      if (key !== KALVOE_AUTH_KEY) return readLocal(key);
      const session = readSession();
      if (session !== null) return session;
      const legacy = readLocal(LEGACY_AUTH_KEY);
      if (legacy !== null) {
        try {
          storage.setItem(key, legacy);
          if (readSession() === legacy) removeLocal(LEGACY_AUTH_KEY);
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
      removeLocal(LEGACY_AUTH_KEY);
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
