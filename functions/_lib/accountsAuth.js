// accounts.kalvoe.com/auth/v1/authorize and /auth/v1/verify (KAL-1059, owner
// 2026-12-30): a sign-in with Google or Microsoft, and every link in an
// account email, starts on our own address. The phone's "Wants to Use ... to
// Sign In" question names the first address it opens, and that must be Kal
// Voe's, never the sign-in server's.
//
// Both only ask the sign-in server and pass on where it says to go next. It
// checks the return address against its own list, as it does when asked
// directly, so nothing here can send a person to a new place.
//
// A sign-in from one of our apps doesn't need the server on the way at all:
// see ./appSignIn.js.

import { finishAppSignIn, startAppSignIn } from './appSignIn.js';
import { SIGN_IN_SERVER } from '../../src/utils/signInStart.js';

const PARAMS = {
  '/auth/v1/authorize': [
    'provider', 'redirect_to', 'scopes', 'code_challenge', 'code_challenge_method', 'prompt', 'login_hint',
  ],
  '/auth/v1/verify': ['token', 'type', 'redirect_to'],
};
const TIMEOUT_MS = 10_000;

function goTo(location) {
  return new Response(null, {
    status: 302,
    headers: { Location: location, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' },
  });
}

/** The answer for one of the addresses above, or null for any other. */
export async function answerAccountsAuth(request, { fetchImpl = fetch, timeoutMs = TIMEOUT_MS } = {}) {
  const url = new URL(request.url);
  const app = await startAppSignIn(request, url) || await finishAppSignIn(request, url, { fetchImpl, timeoutMs });
  if (app) return app;
  if (!Object.hasOwn(PARAMS, url.pathname)) return null;
  // A mail scanner's HEAD must not use up a one-time link.
  if (request.method !== 'GET') return new Response(null, { status: 405, headers: { Allow: 'GET' } });

  const upstream = new URL(url.pathname, SIGN_IN_SERVER);
  for (const name of PARAMS[url.pathname]) {
    const value = url.searchParams.get(name);
    if (value !== null) upstream.searchParams.set(name, value);
  }
  // Too many people at once, or no answer: the person's own browser asks the
  // server itself. Signing in matters more than the address.
  const direct = () => goTo(upstream.toString());
  let answer;
  try {
    answer = await fetchImpl(upstream.toString(), {
      redirect: 'manual',
      headers: { 'User-Agent': request.headers.get('user-agent') || 'accounts.kalvoe.com' },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    // An email link may have been used up before the answer was lost.
    return url.pathname === '/auth/v1/authorize' ? direct() : goTo(`${url.origin}/sign-in`);
  }
  const next = answer.status >= 300 && answer.status < 400 ? answer.headers.get('location') : null;
  if (next && /^[a-z][a-z0-9+.-]*:/i.test(next)) return goTo(next);
  if (answer.status === 429 || answer.status >= 500) return direct();
  return goTo(`${url.origin}/sign-in?error=server_error&error_description=${encodeURIComponent('Sign-in could not start. Try again.')}`);
}
