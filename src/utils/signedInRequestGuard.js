// A signed-in person's read never goes out as a stranger's (#2227).
//
// When the saved sign-in has run out and the network or the sign-in server is
// down or slow, supabase-js can't renew it, gets "no session", and sends the
// request with the public key instead. The server then answers as it would to
// someone signed out: an empty list, not an error. The screen showed "No
// projects yet" to an account full of them.
//
// While a sign-in is still saved on this device, such a request fails the way
// any request fails with no connection, so the lists keep what they show and
// try again. A sign-in the server refused is removed from the device by
// supabase-js itself, so a signed-out person's requests pass untouched.
//
// Work is different (KAL-1052). The request that finds the sign-in gone, and
// the saves after it, go out as a stranger's, and the server says "not
// allowed". That "no" is about the stranger, not the person who did the work.
// The stores took it as final and dropped marks and photos under a banner that
// said they were safe. So in a page that had a sign-in, a stranger's "not
// allowed" is no answer: it fails like a lost connection, the work waits, and
// it goes out when the person signs in again.
const DATA_URL = /\/(rest|storage)\/v1\//;

export function readStoredSession(readItem) {
  try {
    const saved = JSON.parse(readItem() || 'null');
    return saved?.access_token && saved?.refresh_token ? saved : null;
  } catch {
    return null;
  }
}

/** The headers of a fetch call, whichever of the two arguments holds them. */
const headersOf = (input, init) => new Headers(
  init?.headers ?? (typeof Request !== 'undefined' && input instanceof Request ? input.headers : undefined),
);

const NOT_ALLOWED = /"42501"|row-level security/i;

async function isNotAllowed(response) {
  if (!response || response.ok !== false || typeof response.clone !== 'function') return false;
  try {
    return NOT_ALLOWED.test(await response.clone().text());
  } catch {
    return false;
  }
}

export function withSignedInGuard(fetchImpl, { publicKey, readItem, now = Date.now, onHeldBack = null }) {
  let hadSignIn = Boolean(readStoredSession(readItem));
  // What a stranger was told no to: not sent again until there is a sign-in.
  const refused = new Set();
  const signInEnded = () => new TypeError('Failed to fetch: the sign-in has ended. Sign in again to send this.');
  return async (input, init) => {
    const url = typeof input === 'string' ? input : String(input?.url ?? input);
    if (!DATA_URL.test(url)) return fetchImpl(input, init);
    const headers = headersOf(input, init);
    if (headers.get('authorization') !== `Bearer ${publicKey}`) {
      hadSignIn = true;
      refused.clear();
      return fetchImpl(input, init);
    }
    const saved = readStoredSession(readItem);
    if (!saved) {
      const asked = `${init?.method ?? input?.method ?? 'GET'} ${url.split('?')[0]}`;
      if (refused.has(asked)) throw signInEnded();
      const response = await fetchImpl(input, init);
      if (hadSignIn && await isNotAllowed(response)) {
        refused.add(asked);
        throw signInEnded();
      }
      return response;
    }
    hadSignIn = true;
    // Signed in or renewed since this request asked for its token: use that.
    if (Number(saved.expires_at) * 1000 > now()) {
      headers.set('authorization', `Bearer ${saved.access_token}`);
      return fetchImpl(input, { ...init, headers });
    }
    // This one never reaches the network, so it can't show that the server is
    // back: the caller asks (serverReachable.js).
    onHeldBack?.();
    throw new TypeError('Failed to fetch: the sign-in could not be renewed yet.');
  };
}
