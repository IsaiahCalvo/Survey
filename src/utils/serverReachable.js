// A fast "can we reach the cloud?" check before work that would otherwise sit
// in supabase-js's network retries (about 30 s per request) when offline.
// Any HTTP answer counts as reachable; only a failed or slow fetch does not.
export async function canReachServer(baseUrl, { timeoutMs = 8000, fetchImpl = globalThis.fetch, online = globalThis.navigator?.onLine } = {}) {
  if (online === false) return false;
  if (!baseUrl || typeof fetchImpl !== 'function') return true;
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  let timer;
  try {
    await Promise.race([
      fetchImpl(`${String(baseUrl).replace(/\/+$/, '')}/auth/v1/health`, { method: 'GET', cache: 'no-store', signal: controller?.signal }),
      new Promise((_, reject) => { timer = setTimeout(() => { controller?.abort(); reject(new Error('timeout')); }, timeoutMs); }),
    ]);
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

// A Wi-Fi with no internet (a jobsite, a hotel) says it is online and then
// answers nothing, and a storage read has no time limit of its own: a document
// sat on "Opening…" for minutes. `read` runs as normal; if it is still out and
// the server does not answer the quick check either, this fails as a dropped
// connection does (code SERVER_UNREACHABLE). `checksMs`: one check after the
// other, each with its own limit; every one has to fail.
export const SERVER_UNREACHABLE = 'SERVER_UNREACHABLE';
export async function readUnlessServerGone(read, { check, checksMs = [5000, 10000] } = {}) {
  let done = false;
  const reading = Promise.resolve().then(read).finally(() => { done = true; });
  const gone = (async () => {
    for (const timeoutMs of checksMs) {
      if (done || await check(timeoutMs)) return new Promise(() => {}); // the read decides
    }
    throw Object.assign(new TypeError('Failed to fetch'), { code: SERVER_UNREACHABLE });
  })();
  return Promise.race([reading, gone]);
}
