import { MS_STATE_TAG, NEW_ORIGIN } from './addressMove.js';
import { isNativeApp } from './proLock.js';

const currentLocation = () => (typeof window === 'undefined' ? null : window.location);

const LEGACY_ORIGIN = 'https://surveytool.app';
const REGISTERED_REDIRECT_ORIGINS = new Map([
  [LEGACY_ORIGIN, LEGACY_ORIGIN],
  ['https://www.surveytool.app', LEGACY_ORIGIN],
  // Registered in Survey's Microsoft app on 2026-12-06 (KAL-899), so a
  // sign-in started here comes straight back here.
  [NEW_ORIGIN, NEW_ORIGIN],
  ['http://localhost:5173', 'http://localhost:5173'],
]);

const registeredOriginFor = (location) => {
  const candidate = typeof location?.origin === 'string' ? location.origin : '';
  return REGISTERED_REDIRECT_ORIGINS.get(candidate) || NEW_ORIGIN;
};

export const microsoftRedirectUriFor = (location = currentLocation()) => {
  if (!location) return `${NEW_ORIGIN}/`;
  const path = /^\/mobile(?:\/|$)/.test(location.pathname || '') ? '/mobile' : '/';
  return new URL(path, registeredOriginFor(location)).toString();
};

/**
 * Whether a browser tab opened from here comes back to this same address, so it
 * can hand its answer to this page. The desktop and phone apps and Teams have
 * their own ways, and an address Microsoft doesn't know returns to another site.
 */
export const microsoftComesBackHere = (win = globalThis.window) => Boolean(win?.location)
  && !win.electronAPI && !isNativeApp(win) && win.self === win.top
  && registeredOriginFor(win.location) === win.location.origin;

// If a sign-in started on survey.kalvoe.com ever had to return through
// surveytool.app, the tag tells surveytool.app to send that return on to the
// new address, where the PKCE keys were saved (KAL-899). The new address is
// now registered with Microsoft, so it returns to itself and needs no tag.
export const microsoftStateFor = (state, location = currentLocation()) => (
  location?.origin === NEW_ORIGIN && registeredOriginFor(location) !== NEW_ORIGIN
    ? `${state}${MS_STATE_TAG}`
    : state
);

export const microsoftReturnUrlFor = (location = currentLocation()) => {
  if (!location) return '/';
  return `${location.pathname || '/'}${location.search || ''}${location.hash || ''}`;
};

export const cleanMicrosoftReturnUrl = (returnUrl, origin) => {
  const target = new URL(returnUrl || '/', origin);
  if (target.origin !== origin) throw new Error('cross-origin return');
  target.searchParams.delete('code');
  target.searchParams.delete('state');
  target.searchParams.delete('error');
  target.searchParams.delete('error_description');
  return `${target.pathname}${target.search}${target.hash}`;
};

// Is this page load the way back from Microsoft? A finished link carries
// `code`. A declined one carries `error`, which Kal Voe's own sign-in also
// uses, so it counts only with the state this tab sent.
export const isMicrosoftReturn = (search, sentState) => Boolean(microsoftAnswerIn(search || '', sentState));

export function microsoftOAuthErrorMessage(code) {
  switch (code) {
    case 'access_denied':
      return 'Microsoft access was declined. Try again or ask your Microsoft 365 admin for access.';
    case 'consent_required':
      return 'Microsoft needs your permission again. Reconnect your Microsoft account.';
    case 'interaction_required':
    case 'login_required':
    case 'invalid_grant':
      return 'Your Microsoft sign-in expired. Reconnect your Microsoft account.';
    default:
      return 'Microsoft sign-in could not finish. Try connecting again.';
  }
}

/**
 * Whether the address Survey was opened at is Microsoft answering a sign-in
 * Survey started: 'code' (yes), 'error' (the person said no, or their company
 * did), or null. An `error` only counts with the `state` Survey sent, since
 * Survey's own sign-in links use the same word.
 */
export function microsoftAnswerIn(search, storedState) {
  const params = new URLSearchParams(search);
  if (params.get('error')) return storedState && params.get('state') === storedState ? 'error' : null;
  return params.get('code') ? 'code' : null;
}

// Folder discovery and pagination need a fresh token even when no save is in progress.
// `ended`: Microsoft refused the sign-in for good. Without that word, a
// refresh that failed is a connection problem, not the person's sign-in.
export async function microsoftGraphAccessToken({ readToken, readExpiry, refresh, ended = () => true, now = () => Date.now() / 1000 }) {
  const expiresAt = readExpiry();
  if (expiresAt && expiresAt <= now() + 60) {
    await refresh();
  }
  const token = readToken();
  const currentExpiry = readExpiry();
  if (!token || (currentExpiry && currentExpiry <= now())) {
    if (!ended()) throw Object.assign(new Error('Could not reach Microsoft. Check your connection and try again.'), { offline: true });
    throw Object.assign(new Error('Microsoft session expired. Reconnect your Microsoft account.'), { statusCode: 401 });
  }
  return token;
}
