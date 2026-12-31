/**
 * Microsoft's sign-in in a tab of its own (KAL-1076), so the window that asked
 * keeps what was typed in it, as Google's does. Microsoft comes back to the
 * app's own address; public/sign-in-answer.js leaves its answer here and shows
 * how it ended. Survey holds the source; Plot carries it byte for byte.
 */
const ANSWER_KEY = 'kalvoe.sign-in-tab';
const WAIT_KEY = 'kalvoe.sign-in-wait';
const WAIT_MS = 10 * 60 * 1000;

/** The `state` to send Microsoft: its look is what sign-in-answer.js goes by. */
export const signInTabState = () => `kv-tab-${crypto.randomUUID()}`;

/** A blank tab for the sign-in, or null when the browser blocked it. Call it inside the press. */
export function openSignInTab(company) {
  let tab = null;
  try { tab = window.open('', '_blank'); } catch { /* blocked */ }
  if (!tab) return null;
  try {
    tab.opener = null;
    tab.document.title = company;
    tab.document.body.style.cssText = 'margin:0;background:#131315;color:#d2d1cc;font:14px system-ui,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh';
    tab.document.body.textContent = `Opening ${company} sign-in…`;
  } catch { /* a blank tab still works */ }
  return tab;
}

/**
 * What Microsoft said to the sign-in that carried `state`: { code } or { error },
 * or null when the person gave up (`signal`) or it took too long.
 * Closing the tab can't be seen: Microsoft's pages cut the tie to this one.
 */
export function signInTabAnswer(state, { signal, waitMs = WAIT_MS, everyMs = 400 } = {}) {
  return new Promise((resolve) => {
    const started = Date.now();
    try { localStorage.setItem(WAIT_KEY, state); } catch { /* the wait runs out */ }
    const read = () => {
      try {
        const left = JSON.parse(localStorage.getItem(ANSWER_KEY) || 'null');
        if (left?.state !== state) return null;
        localStorage.removeItem(ANSWER_KEY);
        return left.code ? { code: left.code } : { error: left.error || 'failed' };
      } catch { return null; }
    };
    const end = (answer) => {
      clearInterval(timer);
      signal?.removeEventListener('abort', stop);
      try { if (localStorage.getItem(WAIT_KEY) === state) localStorage.removeItem(WAIT_KEY); } catch { /* nothing kept */ }
      resolve(answer);
    };
    const stop = () => end(null);
    const timer = setInterval(() => {
      const answer = read();
      if (answer || Date.now() - started > waitMs) end(answer);
    }, everyMs);
    if (signal?.aborted) stop();
    else signal?.addEventListener('abort', stop);
  });
}
