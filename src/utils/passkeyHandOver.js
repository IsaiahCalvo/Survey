// Signing in with a passkey from a desktop or phone app (KAL-1086).
//
// A passkey belongs to kalvoe.com, so only a page there can ask for it. The app
// opens accounts.kalvoe.com/passkey in the person's own browser (a computer) or
// the phone's sign-in sheet, and gets the finished sign-in back, as it does for
// Google (KAL-1078, KAL-1059).
//
// The way back runs through an address any program on the device might read. So
// the app makes a one-time key as long as the answer, the page locks the answer
// with it, and only the app can open it (a one-time pad: a random key, used
// once, on a message no longer than itself). The key travels after the #, which
// a browser never sends to a server. `state` ties the answer to this ask, so
// nobody can hand the app a sign-in of their own.
//
// One copy for the suite: Walkthru and Plot carry this file byte for byte. It
// must import nothing.

export const PASSKEY_PAGE = 'https://accounts.kalvoe.com/passkey';
const KEY_BYTES = 512;
const APPS = ['survey', 'walkthru', 'plot'];

const toText = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const toBytes = (text) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (letter) => letter.charCodeAt(0));
const lock = (bytes, key) => bytes.map((byte, index) => byte ^ key[index]);

/**
 * The app's side: the page to open, and how to read the answer it comes back
 * with. `back`: the app's own address for answers. `random(n)`: n random bytes
 * (a phone app has its own source).
 */
export function askForPasskey({ app, back, page = PASSKEY_PAGE, random = (n) => crypto.getRandomValues(new Uint8Array(n)) }) {
  const key = Uint8Array.from(random(KEY_BYTES));
  const state = toText(Uint8Array.from(random(24)));
  return {
    url: `${page}#${new URLSearchParams({ app, back, state, key: toText(key) })}`,
    /** { refreshToken }, { cancelled }, or an Error. */
    read(address) {
      const query = String(address || '').split('?')[1]?.split('#')[0] || '';
      const params = new URLSearchParams(query);
      if (params.get('state') !== state) throw new Error('Sign-in did not come back to the app. Try again.');
      if (params.get('error')) return { cancelled: true };
      const refreshToken = String.fromCharCode(...lock(toBytes(params.get('code') || ''), key));
      if (!/^[\x21-\x7e]{8,}$/.test(refreshToken)) throw new Error('Sign-in did not come back to the app. Try again.');
      return { refreshToken };
    },
  };
}

/**
 * The page's side: what the address asks for, or null when it is not one of
 * our apps asking. `allowed(back)`: the address to answer at, or ''.
 */
export function readPasskeyAsk(hash, allowed) {
  const params = new URLSearchParams(String(hash || '').replace(/^#/, ''));
  const app = params.get('app');
  const state = params.get('state') || '';
  const back = allowed(params.get('back') || '');
  let key;
  try { key = toBytes(params.get('key') || ''); } catch { return null; }
  if (!APPS.includes(app) || !back || key.length !== KEY_BYTES || !/^[\w-]{32}$/.test(state)) return null;
  const answer = (params) => `${back}${back.includes('?') ? '&' : '?'}${new URLSearchParams({ ...params, state })}`;
  return {
    app,
    finished(refreshToken) {
      const bytes = Uint8Array.from(refreshToken, (letter) => letter.charCodeAt(0));
      if (!bytes.length || bytes.length > KEY_BYTES) throw new Error('This sign-in cannot be handed over.');
      return answer({ code: toText(lock(bytes, key)) });
    },
    cancelled: () => answer({ error: 'access_denied' }),
  };
}
