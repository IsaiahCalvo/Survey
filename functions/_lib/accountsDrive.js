// accounts.kalvoe.com/drive/oauth/... (KAL-1075): connecting OneDrive or Google
// Drive comes back here from Microsoft's or Google's page, so a person never
// sees the server's own address. The server (supabase/functions/sheet-sync)
// does the work; this only passes the visit on and sends the person where it
// says to go next. The server uses this address once its SHEET_SYNC_PUBLIC_URL
// is https://accounts.kalvoe.com/drive.

import { SIGN_IN_SERVER } from '../../src/utils/signInStart.js';

const SERVER_PATH = '/functions/v1/sheet-sync';
const DONE_PAGE = 'https://survey.kalvoe.com/google-connected.html';
// The one-time code is traded and the tokens are kept before the answer comes.
const TIMEOUT_MS = 25_000;

const PATHS = {
  '/drive/oauth/callback': 'google',
  '/drive/oauth/msgraph/callback': 'msgraph',
  '/drive/oauth/msgraph/admin': 'msgraph',
};

function goTo(location) {
  return new Response(null, {
    status: 302,
    headers: { Location: location, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' },
  });
}

/** The answer for one of the addresses above, or null for any other. */
export async function answerAccountsDrive(request, { fetchImpl = fetch, timeoutMs = TIMEOUT_MS } = {}) {
  const url = new URL(request.url);
  if (!Object.hasOwn(PATHS, url.pathname)) return null;
  // Anything but a GET must not use up a one-time code.
  if (request.method !== 'GET') return new Response(null, { status: 405, headers: { Allow: 'GET' } });

  const upstream = `${SIGN_IN_SERVER}${SERVER_PATH}${url.pathname.slice('/drive'.length)}${url.search}`;
  let answer = null;
  try {
    answer = await fetchImpl(upstream, { redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    // The code may have been used before the answer was lost: say it failed,
    // and the person presses Connect again.
  }
  const next = answer && answer.status >= 300 && answer.status < 400 ? answer.headers.get('location') : null;
  if (next && /^https?:\/\//i.test(next)) return goTo(next);
  const provider = PATHS[url.pathname] === 'msgraph' ? 'provider=msgraph&' : '';
  return goTo(`${DONE_PAGE}?${provider}result=failed`);
}
