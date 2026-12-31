// Google and Microsoft on accounts.kalvoe.com, with no other address on the
// way (KAL-1059, owner 2026-12-30: a person must never see the sign-in
// server's own address). This page asks the provider itself, the provider
// sends the person back here, to /auth/callback, and the page hands the signed
// answer to the sign-in server, which checks it and makes the session. Same
// app at the provider as before, so everyone keeps the account they have.
//
// Anything that goes wrong on the way back, but for the person saying no,
// signs in the older way: through the server's own return address.
//
// The page that adds Google or Microsoft to an account ("Link" in Settings)
// goes the same way: the answer is added to the person's own account instead of
// signing in with it (KAL-1075).
//
// functions/_lib/appSignIn.js uses the same providers for the apps.

import { accountsUrl, safeReturnTo } from '../utils/kalvoeAccounts.js';
import { base64Url, hex, secret, sha256 } from '../utils/signInSecrets.js';

export const PROVIDER_RETURN_PATH = '/auth/callback';
const PENDING_KEY = 'kalvoe.accounts.provider';
const MICROSOFT = 'https://login.microsoftonline.com/common/oauth2/v2.0';

// accounts.kalvoe.com/auth/callback is on each provider's own list of return
// addresses. Microsoft answers with a one-time code; Google, which gives a web
// page no code without a secret, with the signed answer itself.
const PROVIDERS = {
  azure: {
    authorize: `${MICROSOFT}/authorize`,
    clientId: '0da81a9e-2b05-46ee-b826-5efc5114c765',
    scope: 'openid email',
    code: true,
  },
  google: {
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    clientId: '88293580204-c72jvgepa1fns35acq8mrgcfnu3a8isc.apps.googleusercontent.com',
    scope: 'openid email profile',
    code: false,
  },
};

export const comesBackToAccounts = (provider) => Object.hasOwn(PROVIDERS, provider);

/** The provider's page for one sign-in. `nonce` is the hash the signed answer must carry. */
export async function providerAddress(provider, { origin, state, nonce, verifier, responseMode }) {
  const { authorize, clientId, scope, code } = PROVIDERS[provider];
  const url = new URL(authorize);
  const params = {
    client_id: clientId,
    redirect_uri: `${origin}${PROVIDER_RETURN_PATH}`,
    response_type: code ? 'code' : 'id_token',
    response_mode: responseMode,
    scope,
    state,
    nonce,
    prompt: 'select_account',
    ...(code ? { code_challenge: base64Url(await sha256(verifier)), code_challenge_method: 'S256' } : {}),
  };
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
  return url.toString();
}

/**
 * The provider's page for this tab's sign-in. `back` is the accounts page to
 * finish on. `link` is the id of the account to add the sign-in to; `back` is
 * then the app's page.
 */
export async function providerSignInAddress(provider, back, { origin, storage, link = '' }) {
  const { code } = PROVIDERS[provider];
  const pending = { provider, back, state: secret(), nonce: secret(), ...(code ? { verifier: secret() } : {}), ...(link ? { link } : {}) };
  storage.setItem(PENDING_KEY, JSON.stringify(pending));
  return providerAddress(provider, {
    origin,
    state: pending.state,
    verifier: pending.verifier,
    // The server is given the nonce itself and compares its hash.
    nonce: hex(await sha256(pending.nonce)),
    // After the #, so no server log ever holds the answer.
    responseMode: 'fragment',
  });
}

export const isProviderReturn = (location) => String(location.pathname || '').replace(/\/+$/, '') === PROVIDER_RETURN_PATH;

function takePending(storage) {
  let pending = null;
  try {
    pending = JSON.parse(storage.getItem(PENDING_KEY) || 'null');
    storage.removeItem(PENDING_KEY);
  } catch { /* storage off, or not ours */ }
  return pending && comesBackToAccounts(pending.provider) ? pending : null;
}

/** The provider's signed answer, or '' when there is none. */
export async function idTokenFor(pending, answer, { origin, fetchImpl, timeoutMs, headers }) {
  const provider = PROVIDERS[pending.provider];
  if (!provider.code) return answer.get('id_token') || '';
  if (!answer.get('code')) return '';
  const response = await fetchImpl(`${MICROSOFT}/token`, {
    method: 'POST',
    ...(headers ? { headers } : {}),
    body: new URLSearchParams({
      client_id: provider.clientId,
      grant_type: 'authorization_code',
      code: answer.get('code'),
      redirect_uri: `${origin}${PROVIDER_RETURN_PATH}`,
      code_verifier: pending.verifier,
      scope: provider.scope,
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  return response.ok ? (await response.json()).id_token || '' : '';
}

/**
 * Finishes a sign-in that came back from the provider.
 * Answers `{ goTo }`, the page to open next, or `{ retry, back, link }`: the
 * provider to sign in with, or to add to the account, the older way.
 */
export async function finishProviderSignIn({ location, storage, auth, fetchImpl = fetch, timeoutMs = 15_000 }) {
  const { origin } = location;
  const answer = new URLSearchParams(String(location.hash || '').replace(/^#/, '') || location.search || '');
  const pending = takePending(storage);
  const failed = (page, error) => {
    const url = new URL(page);
    url.searchParams.set('error', error);
    return { goTo: url.toString() };
  };
  // Not the sign-in this tab started: an old tab, or somebody else's link.
  if (!pending || !answer.get('state') || answer.get('state') !== pending.state
    || (pending.link ? safeReturnTo(pending.back) !== pending.back : new URL(pending.back, origin).origin !== origin)) {
    return failed(`${origin}/sign-in`, 'server_error');
  }
  const { back, provider, link } = pending;
  if (link) return finishLink();
  if (answer.get('error') === 'access_denied') return failed(back, 'access_denied');
  try {
    const token = await idTokenFor(pending, answer, { origin, fetchImpl, timeoutMs });
    if (token) {
      const { data, error } = await auth.signInWithIdToken({ provider, token, nonce: pending.nonce });
      if (!error && data?.session) return { goTo: back };
      console.warn('[accounts] The sign-in server refused the answer:', error?.code || error?.message || 'no session');
    }
  } catch (error) {
    console.warn('[accounts] The sign-in could not finish here:', error?.name || 'error');
  }
  return { retry: provider, back };

  async function finishLink() {
    if (answer.get('error') === 'access_denied') return { goTo: back };
    // Signed out, or in as somebody else, since the page left for the provider:
    // the sign-in would land on the wrong account.
    const now = await auth.getSession();
    if (now.data?.session?.user?.id !== link) return { goTo: accountsUrl('signIn', { returnTo: back, reason: 'expired' }, null) };
    try {
      const token = await idTokenFor(pending, answer, { origin, fetchImpl, timeoutMs });
      if (token) {
        const { data, error } = await auth.linkIdentity({ provider, token, nonce: pending.nonce });
        if (!error && data?.session) return { goTo: back };
        if (error?.code === 'identity_already_exists') return { goTo: linkProblemAddress(provider, back, 'taken') };
        console.warn('[accounts] The sign-in server did not add the sign-in:', error?.code || error?.message || 'no session');
      }
    } catch (error) {
      console.warn('[accounts] The sign-in could not be added here:', error?.name || 'error');
    }
    return { retry: provider, back, link: true };
  }
}

/** The page that says why a sign-in could not be added, with a way to try again. */
export function linkProblemAddress(provider, back, problem) {
  const url = new URL(accountsUrl('link', { returnTo: back, provider }, null));
  url.searchParams.set('problem', problem);
  return url.toString();
}
