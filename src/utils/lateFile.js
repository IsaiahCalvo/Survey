// Right after an update the site can serve a new page up to a minute before
// all its files. A part of the app that loads after the start then fails. The
// browser remembers that for the life of the page, so the only way back is a
// reload once the file is there. This says which file it was and if it is.
const FILE = /(?:https?:\/\/|\/|\.\/)[^\s'"()]*?\.(?:m?js|css)\b/;

/** The file a failed load names, or '' (Safari names none). */
export function lateFileOf(error, base = globalThis.location?.href) {
  const name = FILE.exec(String(error?.message ?? ''))?.[0];
  if (!name) return '';
  try {
    const url = new URL(name, base);
    return url.origin === new URL(base).origin ? url.href : '';
  } catch {
    return '';
  }
}

/** Past the browser's own copy. A missing file is answered with the page itself. */
export async function fileIsThere(url, fetchImpl = globalThis.fetch) {
  try {
    const answer = await fetchImpl(url, { method: 'HEAD', cache: 'no-store' });
    return answer.ok && !/text\/html/.test(answer.headers.get('content-type') || '');
  } catch {
    return false;
  }
}

const TRIES_KEY = 'survey:late-file-reloads';
const MOST = 6;
const FORGET_MS = 600_000;

/** Notes one more reload by itself. False once there were enough: never a loop. */
export function mayReloadForLateFile(storage, now = Date.now()) {
  try {
    const [n, at] = String(storage.getItem(TRIES_KEY) || '0,0').split(',').map(Number);
    const tries = now - at < FORGET_MS ? n : 0;
    if (tries >= MOST) return false;
    storage.setItem(TRIES_KEY, `${tries + 1},${tries ? at : now}`);
    return true;
  } catch {
    return false;
  }
}
