// "Too many requests" (429) is not a failed save: the server did nothing and
// asks to be tried again in a moment (#2544). The Supabase client's fetch
// waits and sends the same request again, twice at most, before the caller
// hears of it.
//
// Only the database and Storage are retried on their own. A 429 from an edge
// function or from sign-in often has its own meaning (the monthly AI limit,
// "wait a minute"), so those are retried only when the answer says how long.
const WAITS_MS = [2000, 4000];
export const MAX_WAIT_MS = 15_000;

export function rateLimitWaitMs(response, url, attempt) {
  if (response?.status !== 429 || attempt >= WAITS_MS.length) return null;
  const header = response.headers?.get?.('retry-after');
  const asked = header ? (Number(header) * 1000 || Date.parse(header) - Date.now()) : NaN;
  // Longer than a person would wait on a spinner: say so at once instead.
  if (Number.isFinite(asked)) return asked <= MAX_WAIT_MS ? Math.max(asked, 0) : null;
  return /\/(rest|storage)\/v1\//.test(String(url)) ? WAITS_MS[attempt] : null;
}

const pause = (ms, signal) => new Promise((resolve) => {
  if (signal?.aborted) { resolve(); return; }
  const done = () => { clearTimeout(timer); signal?.removeEventListener?.('abort', done); resolve(); };
  const timer = setTimeout(done, ms);
  signal?.addEventListener?.('abort', done);
});

export function withRateLimitRetry(fetchImpl, { wait = pause } = {}) {
  return async (input, init) => {
    // A Request or a stream can be read once only, so it can't be sent again.
    const again = (typeof input === 'string' || input instanceof URL)
      && !(typeof ReadableStream !== 'undefined' && init?.body instanceof ReadableStream);
    for (let attempt = 0; ; attempt += 1) {
      const response = await fetchImpl(input, init);
      const ms = again ? rateLimitWaitMs(response, input, attempt) : null;
      if (ms === null) return response;
      await wait(ms, init?.signal);
      if (init?.signal?.aborted) return response;
    }
  };
}
