// "Deleted. Undo." hides the thing at once and tells the server a few seconds
// later. If the window closes in between, the wait ends there and the change is
// sent on the way out, so what was deleted does not come back at the next
// start. While the page is going, the Supabase client sends with `keepalive`
// and takes no cross-tab lock (supabaseClient.js): both would outlive the page.
const waiting = new Set();
let leaving = false;
let listening = false;

export const isPageLeaving = () => leaving;

function listen() {
  if (listening || typeof window === 'undefined') return;
  listening = true;
  window.addEventListener('pagehide', () => {
    leaving = true;
    for (const run of [...waiting]) run();
  });
  // Back from the browser's page cache: ordinary requests again.
  window.addEventListener('pageshow', () => { leaving = false; });
}

/**
 * Run `send` after `ms`, or at once when the page closes. Returns a function
 * that calls it off (for Undo).
 */
export function afterUndoWindow(send, ms) {
  listen();
  const run = () => { cancel(); return send(); };
  const timer = setTimeout(run, ms);
  function cancel() { clearTimeout(timer); waiting.delete(run); }
  waiting.add(run);
  return cancel;
}

/** A fetch that lets a small request finish after the page is gone. */
export const withLeavingKeepalive = (fetchImpl) => (input, init) => (
  leaving && (init?.body == null || (typeof init.body === 'string' && init.body.length < 60_000))
    ? fetchImpl(input, { ...init, keepalive: true })
    : fetchImpl(input, init)
);
