// KAL-947: Google and Microsoft sign-in inside Survey's Expo phone shell.
//
// Google refuses sign-in inside an embedded WebView, and Expo Go cannot use
// the shell's native Google client. So the shell offers one more bridge
// message: the page asks Supabase for a sign-in address (PKCE), the shell opens
// it in the phone's own sign-in sheet, and the sheet's return address comes
// back to the page, which trades the one-time code for a session. From
// accounts.kalvoe.com the sheet brings the provider's signed answer instead of
// a code (KAL-1075, ./appSignIn.js).
//
// The shell says what it can do with window.__surveyNativeShell (set by
// mobile-expo/App.tsx before the page loads):
//   oauthSession    true when the shell takes 'survey:oauth-session'
//   oauthRedirectTo the return address Supabase must send the code to
//   googleIdToken   true when the shell's native Google client works here
//                   (an installed build; false in Expo Go)
//   consentPages    true when the shell also takes Google's and Microsoft's own
//                   pages (linking an account, Google Drive, OneDrive)
//   kalvoeSignIn    true when the shell opens a sign-in that starts on
//                   accounts.kalvoe.com (KAL-1059): the phone's own question
//                   ("Wants to Use ... to Sign In") names that address
//   passkeys        true when the shell opens accounts.kalvoe.com/passkey (KAL-1086)
//   files           see src/mobile/expoShellFiles.js
// An older shell sets none of this and keeps its old behaviour.

import { askForSignedAnswer } from './appSignIn.js';
import { kalvoeSignInStart } from './signInStart.js';

export const NATIVE_OAUTH_REQUEST = 'survey:oauth-session';
export const NATIVE_OAUTH_RESULT_EVENT = 'survey-native-oauth-result';
const SESSION_TIMEOUT_MS = 5 * 60_000;

const defaultWindow = () => (typeof window === 'undefined' ? null : window);

export function nativeShellAuth(win = defaultWindow()) {
  const caps = win?.__surveyNativeShell;
  if (!caps || typeof caps !== 'object') return null;
  if (typeof win.ReactNativeWebView?.postMessage !== 'function') return null;
  const redirectTo = typeof caps.oauthRedirectTo === 'string' ? caps.oauthRedirectTo.trim() : '';
  return {
    oauthSession: caps.oauthSession === true && Boolean(redirectTo),
    oauthRedirectTo: redirectTo,
    googleIdToken: caps.googleIdToken === true,
    consentPages: caps.consentPages === true,
    kalvoeSignIn: caps.kalvoeSignIn === true,
    passkeys: caps.passkeys === true && Boolean(redirectTo),
  };
}

// Reads the sign-in answer from the sheet's return address: the provider's
// signed answer, a code, an error, or null when the address carries none.
export function parseOAuthReturn(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl) return null;
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  const params = new URLSearchParams(url.search);
  const hash = new URLSearchParams(url.hash.replace(/^#/, ''));
  const pick = (key) => params.get(key) || hash.get(key) || '';
  const error = pick('error_description') || pick('error');
  if (error) return { error: error.replace(/\+/g, ' ') };
  const idToken = pick('id_token');
  if (idToken) return { idToken, state: pick('state') };
  const code = pick('code');
  return code ? { code } : null;
}

export function openNativeOAuthSession(url, { win = defaultWindow(), timeoutMs = SESSION_TIMEOUT_MS } = {}) {
  const requestId = typeof win?.crypto?.randomUUID === 'function'
    ? win.crypto.randomUUID()
    : `oauth-${Date.now()}-${Math.random().toString(36).slice(2)}`;

  return new Promise((resolve, reject) => {
    let timeoutId;
    const cleanup = () => {
      win.clearTimeout(timeoutId);
      win.removeEventListener(NATIVE_OAUTH_RESULT_EVENT, handleResult);
    };
    const handleResult = (event) => {
      const result = event?.detail;
      if (!result || result.requestId !== requestId) return;
      cleanup();
      if (result.cancelled) resolve({ cancelled: true });
      else if (result.ok && typeof result.url === 'string' && result.url) resolve({ url: result.url });
      else reject(new Error(result.error || 'Sign-in failed. Try again.'));
    };
    win.addEventListener(NATIVE_OAUTH_RESULT_EVENT, handleResult);
    timeoutId = win.setTimeout(() => {
      cleanup();
      reject(new Error('Sign-in timed out. Try again.'));
    }, timeoutMs);
    win.ReactNativeWebView.postMessage(JSON.stringify({ type: NATIVE_OAUTH_REQUEST, requestId, url }));
  });
}

// The answer a sign-in page came back with, as the app's own session.
// `opened.asked` is there when the page was asked for a signed answer.
async function finishSignIn({ supabase, client, provider, opened }) {
  const { asked } = opened;
  if (opened.cancelled) return { cancelled: true };
  if (opened.timedOut) throw new Error('Sign-in timed out. Try again.');

  const answer = parseOAuthReturn(opened.url);
  if (!answer || (answer.idToken && (!asked || answer.state !== asked.state))) {
    throw new Error('Sign-in did not come back to Survey. Try again.');
  }
  if (answer.error) throw new Error(`Sign-in failed: ${answer.error}`);

  const exchanged = answer.idToken
    ? await client.auth.signInWithIdToken({ provider, token: answer.idToken, nonce: asked.nonce })
    : await client.auth.exchangeCodeForSession(answer.code);
  if (exchanged.error && answer.idToken) {
    console.warn('[sign-in] The server refused the signed answer:', exchanged.error.code || exchanged.error.message);
    return { signedAnswerRefused: true };
  }
  if (exchanged.error) throw exchanged.error;
  const tokens = exchanged.data?.session;
  if (!tokens?.access_token || !tokens?.refresh_token) {
    throw new Error('Sign-in did not return a session. Try again.');
  }
  const { data: signedIn, error: setError } = await supabase.auth.setSession({
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
  });
  if (setError) throw setError;
  return signedIn;
}

// Signs in on a page outside the app and trades its one-time code for a
// session. `createSignInClient` makes a throwaway Supabase client in PKCE mode:
// it holds the PKCE secret in memory for this one sign-in, and the finished
// session is handed to the app's own client with setSession.
// `getPage(client)` asks the server for the page; `open(url)` shows it and
// resolves { url } with the answer, or { cancelled }.
export async function signInOutside({ supabase, createSignInClient, provider, getPage, open }) {
  const client = createSignInClient();
  if (!client) throw new Error('Supabase is not configured');
  const { data, error } = await getPage(client);
  if (error) throw error;
  if (!data?.url) throw new Error('Could not open the sign-in page. Try again.');
  return finishSignIn({ supabase, client, provider, opened: await open(data.url) });
}

// Google or Microsoft through the phone shell's sign-in sheet.
export async function signInThroughNativeSession({
  supabase,
  createSignInClient,
  provider,
  redirectTo,
  scopes,
  queryParams,
  win = defaultWindow(),
}) {
  const signIn = (olderWay) => signInOutside({
    supabase,
    createSignInClient,
    provider,
    getPage: (client) => client.auth.signInWithOAuth(providerPage({ provider, redirectTo, scopes, queryParams })),
    open: async (url) => {
      const start = nativeShellAuth(win)?.kalvoeSignIn ? kalvoeSignInStart(url) : url;
      // Kal Voe's own address only: a local stack answers with a code.
      const asked = olderWay || start === url ? null : await askForSignedAnswer(start);
      return { ...await openNativeOAuthSession(asked?.url || start, { win }), asked };
    },
  });
  const done = await signIn(false);
  return done?.signedAnswerRefused ? signIn(true) : done;
}

// Google's or Microsoft's signed answer for an account that is already signed
// in, to add that sign-in to it. Answers { token, nonce }, { cancelled }, or
// null when this shell or the answer can't do it and the older way must.
// Never a code: trading one would sign in as another person.
export async function signedAnswerToLink({
  createSignInClient, provider, redirectTo, scopes, queryParams, win = defaultWindow(), openSession = openNativeOAuthSession,
}) {
  if (!nativeShellAuth(win)?.kalvoeSignIn) return null;
  const { data } = await createSignInClient().auth.signInWithOAuth(providerPage({ provider, redirectTo, scopes, queryParams }));
  const start = data?.url ? kalvoeSignInStart(data.url) : '';
  if (!start || start === data.url) return null;
  const asked = await askForSignedAnswer(start, { only: true });
  const opened = await openSession(asked.url, { win });
  if (opened.cancelled) return { cancelled: true };
  const back = new URL(opened.url).searchParams;
  if (back.get('state') !== asked.state) return null;
  if (back.get('error') === 'access_denied') return { cancelled: true };
  const token = back.get('id_token');
  return token ? { token, nonce: asked.nonce } : null;
}

export function providerPage({ provider, redirectTo, scopes, queryParams }) {
  return {
    provider,
    options: {
      redirectTo,
      skipBrowserRedirect: true,
      ...(scopes ? { scopes } : {}),
      ...(queryParams ? { queryParams } : {}),
    },
  };
}
