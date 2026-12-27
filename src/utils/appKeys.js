import { TYPING_SELECTOR } from '../components/dismissRules.js';

// The app's own Cmd/Ctrl keys: save, print, pin a tool, fit and zoom. None of
// them edits text, so they stay the app's while someone types. A field used to
// let them all through, and the browser saved, printed or zoomed the whole app.
const APP_KEYS = new Set(['s', 'p', 'k', '0', '1', '2', '=', '+', '-']);

// On a Mac, Ctrl with a letter moves the cursor or cuts to the end of the line.
const onMac = () => /Mac/.test(globalThis.navigator?.platform || '');

export function isAppKey(event) {
  return Boolean((event?.metaKey || (event?.ctrlKey && !onMac())) && !event.altKey
    && APP_KEYS.has(String(event.key || '').toLowerCase()));
}

/** True in a field that takes words (not a menu, a slider or a dialog). */
export const isTextField = (element) => Boolean(element?.closest?.(TYPING_SELECTOR));

/**
 * Where the app has nothing to do for one of these keys (Home has no page to
 * print or zoom), the browser does not answer it either while you type.
 */
export function installAppKeys(win = window) {
  const last = (event) => { if (isAppKey(event) && isTextField(event.target)) event.preventDefault(); };
  // Put on again at every key so it runs after all the others: some of them
  // leave a key alone once it is claimed.
  const first = (event) => {
    // Some fields keep their keys to themselves so a letter picks no tool.
    // These keys are not for the field, so they go on to the app.
    if (isAppKey(event) && isTextField(event.target)) event.stopPropagation = () => {};
    win.removeEventListener('keydown', last);
    win.addEventListener('keydown', last);
  };
  win.addEventListener('keydown', first, true);
  return () => {
    win.removeEventListener('keydown', first, true);
    win.removeEventListener('keydown', last);
  };
}
