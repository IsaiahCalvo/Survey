// A fast "can we reach the cloud?" check before work that would otherwise sit
// in supabase-js's network retries (about 30 s per request) when offline.
// Any HTTP answer counts as reachable but a web filter's own page
// (webFilterAnswer.js); a failed or slow fetch does not.
import { isFilterAnswer } from './webFilterAnswer.js';

export async function canReachServer(baseUrl, { timeoutMs = 8000, fetchImpl = globalThis.fetch, online = globalThis.navigator?.onLine } = {}) {
  if (online === false) return false;
  if (!baseUrl || typeof fetchImpl !== 'function') return true;
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  let timer;
  try {
    const url = `${String(baseUrl).replace(/\/+$/, '')}/auth/v1/health`;
    const response = await Promise.race([
      fetchImpl(url, { method: 'GET', cache: 'no-store', signal: controller?.signal }),
      new Promise((_, reject) => { timer = setTimeout(() => { controller?.abort(); reject(new Error('timeout')); }, timeoutMs); }),
    ]);
    return !isFilterAnswer(response, url);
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

// Home said "Synced" while the server could not be reached (2026-12-27): only
// the browser's own online flag was read, and a Wi-Fi with no internet (or a
// server that is down) says it is online. The Supabase client's fetch goes
// through `wrap`: a request that fails, or is still out after `slowMs`, asks
// the quick check, and only if that fails too is the server gone. It then
// asks again on `retryMs` until the server answers. Any answer clears it.
export function createServerWatch({ check, slowMs = 8000, retryMs = [3000, 6000, 12000, 30000] } = {}) {
  let gone = false;
  let asking = null;
  let timer = null;
  let tries = 0;
  const listeners = new Set();
  const set = (next) => {
    if (!next) { clearTimeout(timer); timer = null; tries = 0; }
    if (gone === next) return;
    gone = next;
    listeners.forEach((fn) => fn());
  };
  const ask = () => {
    if (asking) return asking;
    asking = Promise.resolve().then(check).catch(() => false).then((ok) => {
      asking = null;
      set(!ok);
      if (ok) return;
      clearTimeout(timer);
      timer = setTimeout(ask, retryMs[Math.min(tries, retryMs.length - 1)]);
      timer?.unref?.();
      tries += 1;
    });
    return asking;
  };
  return {
    isGone: () => gone,
    subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    ask,
    wrap: (fetchImpl) => async (input, init) => {
      const slow = setTimeout(() => { if (!gone) ask(); }, slowMs);
      slow?.unref?.();
      try {
        const response = await fetchImpl(input, init);
        set(false);
        return response;
      } catch (error) {
        if (!gone && !init?.signal?.aborted && error?.name !== 'AbortError') ask();
        throw error;
      } finally {
        clearTimeout(slow);
      }
    },
  };
}

/** The one watch the app's Supabase client reports to. */
export const serverWatch = createServerWatch({
  check: () => canReachServer(import.meta.env?.VITE_SUPABASE_URL, { timeoutMs: 5000 }),
});

/** Runs `fn` when the server answers again. A Wi-Fi that was up with no
 *  internet behind it fires no 'online'. Returns the way to stop. */
export const onServerBack = (fn, watch = serverWatch) => watch.subscribe(() => { if (!watch.isGone()) fn(); });
