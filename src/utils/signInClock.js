// A computer whose clock is wrong stays signed in and at work (KAL-1053).
//
// A sign-in key lasts an hour. The server says when it runs out by its own
// clock, and supabase-js compares that with the device's:
//  - a clock that runs ahead makes every key look finished, so each request
//    asked for a new one first (27 in 25 seconds);
//  - a clock that runs behind makes a finished key look good. An hour after
//    signing in the server refused everything, "JWT expired", for as many
//    hours as the clock was behind: no lists, no documents, nothing saved.
// So the time a key runs out is kept by the device's own clock, and a key the
// server calls finished is renewed once and the request sent again.
const GRANT_URL = /\/auth\/v1\/(token|verify|signup|factors\/[^/]+\/verify|passkeys\/authentication\/verify)\b/;
const DATA_URL = /\/(rest|storage)\/v1\//;
// Two-step sign-in turned on elsewhere ends this sign-in at once, though its key
// still has time on it (KAL-1086): asking for a new one says so.
const FINISHED = /PGRST303|jwt expired|"exp\\*" claim|second_step_needed/i;
/** A clock this close is right. Its answers pass as they came. */
const CLOSE_ENOUGH_S = 30;
/** After a renewal that failed, this long passes before the next one. */
const REST_MS = 20_000;

export function withDeviceClock(fetchImpl, { now = Date.now } = {}) {
  return async (input, init) => {
    const response = await fetchImpl(input, init);
    if (!response?.ok || !GRANT_URL.test(String(input?.url ?? input))) return response;
    const answer = await response.clone().json().catch(() => null);
    const lasts = Number(answer?.expires_in);
    if (!answer?.access_token || !(lasts > 0)) return response;
    const ends = Math.round(now() / 1000) + lasts;
    if (Math.abs(ends - Number(answer.expires_at || 0)) <= CLOSE_ENOUGH_S) return response;
    return new Response(JSON.stringify({ ...answer, expires_at: ends }), {
      status: response.status,
      statusText: response.statusText,
      headers: { 'content-type': 'application/json' },
    });
  };
}

/** `renew(key)` gives a key newer than `key`, or null. */
export function withRenewedSignIn(fetchImpl, { publicKey, renew, clock = () => performance.now() }) {
  let asking = null;
  let restUntil = -Infinity;
  const newKey = (used) => {
    if (clock() < restUntil) return null;
    asking ??= Promise.resolve(renew(used)).catch(() => null).then((key) => {
      asking = null;
      if (!key || key === used) restUntil = clock() + REST_MS;
      return key === used ? null : key;
    });
    return asking;
  };
  return async (input, init) => {
    const response = await fetchImpl(input, init);
    if (response?.ok !== false || (response.status !== 401 && response.status !== 400 && response.status !== 403)) return response;
    // A Request or a stream can be read once only, so it can't be sent again.
    if (!DATA_URL.test(String(input?.url ?? input)) || !(typeof input === 'string' || input instanceof URL)
      || (typeof ReadableStream !== 'undefined' && init?.body instanceof ReadableStream)) return response;
    const headers = new Headers(init?.headers);
    const used = /^Bearer (.+)$/.exec(headers.get('authorization') || '')?.[1];
    if (!used || used === publicKey || init?.signal?.aborted) return response;
    if (!FINISHED.test(await response.clone().text().catch(() => ''))) return response;
    const key = await newKey(used);
    if (!key || init?.signal?.aborted) return response;
    headers.set('authorization', `Bearer ${key}`);
    return fetchImpl(input, { ...init, headers });
  };
}
