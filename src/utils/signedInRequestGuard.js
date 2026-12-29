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

export function withSignedInGuard(fetchImpl, { publicKey, readItem, now = Date.now, onHeldBack = null }) {
  return async (input, init) => {
    const url = typeof input === 'string' ? input : String(input?.url ?? input);
    if (!DATA_URL.test(url)) return fetchImpl(input, init);
    const headers = headersOf(input, init);
    if (headers.get('authorization') !== `Bearer ${publicKey}`) return fetchImpl(input, init);
    const saved = readStoredSession(readItem);
    if (!saved) return fetchImpl(input, init);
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
