// Google and Microsoft sign-in for the phone apps, with no address but Kal
// Voe's on the way (KAL-1075, owner 2026-12-30: a person must never see the
// sign-in server's own address).
//
//   1. The app opens accounts.kalvoe.com/auth/v1/authorize with app_state and
//      app_nonce, the hash of a one-time number only the app knows. This sends
//      the person on to Google or Microsoft.
//   2. The provider posts its answer to accounts.kalvoe.com/auth/callback, and
//      this sends its signed part (the ID token) back to the app.
//   3. The app signs in with it and its number. Without the number the answer
//      opens nothing.
//
// What step 2 needs sits in a cookie between the two, so an answer counts only
// in the browser that asked. Anything that goes wrong, but for the person
// saying no, goes on the older way, through the sign-in server's own return
// address, and the app gets a code instead.
//
// With app_only=1 there is no older way: the app is adding the sign-in to an
// account, and the older way would sign in as somebody else.

import { comesBackToAccounts, idTokenFor, isProviderReturn, providerAddress } from '../../src/accounts/providerSignIn.js';
import { secret } from '../../src/utils/signInSecrets.js';
import { appReturn } from '../../src/accounts/appReturn.js';

const COOKIE = '__Host-kv_app_sign_in';
const COOKIE_SECONDS = 15 * 60;

function goTo(location, cookie) {
  return new Response(null, {
    // 303: the provider posted its answer, and the next address is only opened.
    status: 303,
    headers: {
      Location: location,
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      // None: the provider's page posts the answer, from its own site.
      'Set-Cookie': `${COOKIE}=${cookie || ''}; Path=/; Secure; HttpOnly; SameSite=None; Max-Age=${cookie ? COOKIE_SECONDS : 0}`,
    },
  });
}

/** The way to the provider for a sign-in from one of our apps, or null for any other request. */
export async function startAppSignIn(request, url) {
  if (request.method !== 'GET' || url.pathname !== '/auth/v1/authorize') return null;
  const asked = (name) => url.searchParams.get(name) || '';
  const provider = asked('provider');
  const back = appReturn(asked('redirect_to'));
  const appState = asked('app_state');
  const nonce = asked('app_nonce');
  if (!back || !comesBackToAccounts(provider) || !/^[\w-]{16,128}$/.test(appState) || !/^[0-9a-f]{64}$/.test(nonce)) return null;

  const older = new URLSearchParams(url.search);
  older.delete('app_state');
  older.delete('app_nonce');
  older.delete('app_only');
  const pending = { provider, back, appState, state: secret(), verifier: secret(), older: asked('app_only') === '1' ? '' : older.toString() };
  const address = await providerAddress(provider, {
    origin: url.origin, state: pending.state, nonce, verifier: pending.verifier, responseMode: 'form_post',
  });
  return goTo(address, encodeURIComponent(JSON.stringify(pending)));
}

function pendingIn(request) {
  const found = (request.headers.get('cookie') || '').split('; ').find((part) => part.startsWith(`${COOKIE}=`));
  try {
    return JSON.parse(decodeURIComponent(found.slice(COOKIE.length + 1)));
  } catch {
    return null;
  }
}

/** The way back to the app with the provider's answer, or null for any other request. */
export async function finishAppSignIn(request, url, { fetchImpl, timeoutMs }) {
  if (request.method !== 'POST' || !isProviderReturn(url)) return null;
  const answer = new URLSearchParams(await request.text());
  const pending = pendingIn(request);
  if (!pending || !answer.get('state') || answer.get('state') !== pending.state) {
    return goTo(`${url.origin}/sign-in?error=server_error`);
  }
  const toApp = (params) => goTo(`${pending.back}${pending.back.includes('?') ? '&' : '?'}${new URLSearchParams({ ...params, state: pending.appState })}`);
  if (answer.get('error') === 'access_denied') {
    return toApp({ error: 'access_denied', error_description: 'You cancelled it.' });
  }
  try {
    const token = await idTokenFor(pending, answer, {
      origin: url.origin,
      fetchImpl,
      timeoutMs,
      // Microsoft gives a web page's code only to a request that names the page's site.
      headers: { Origin: url.origin },
    });
    if (token) return toApp({ id_token: token });
  } catch { /* the older way */ }
  if (!pending.older) return toApp({ error: 'server_error', error_description: 'Sign-in did not finish.' });
  return goTo(`${url.origin}/auth/v1/authorize?${pending.older}`);
}
