// A browser (or a company's rule on it) can be set to keep no site data. Then
// no sign-in lasts past the page it was made on, and nothing drawn is kept on
// the device. Chrome still says that cookies are on, so this puts one down and
// looks for it. Asked only of a web page in its own
// tab: a desktop app's file address and a page inside Teams answer for
// something else.
export function browserKeepsNothing(w = globalThis.window) {
  try {
    if (!w || !/^https?:$/.test(w.location.protocol) || w.top !== w) return false;
    w.document.cookie = 'kv_keeps=1; path=/; max-age=60; samesite=lax';
    if (!/(^|; )kv_keeps=1/.test(w.document.cookie)) return true;
    w.document.cookie = 'kv_keeps=; path=/; max-age=0; samesite=lax';
    return false;
  } catch { return false; }
}

export const KEEPS_NOTHING_MESSAGE = 'This browser is set to keep no site data, so it can’t keep you signed in. Allow site data for this site in the browser’s settings, then load the page again.';
