/**
 * The same shortcut on every keyboard.
 *
 * The app's handlers read `event.key` (the letter) in some places and
 * `event.code` (the key's place on a US keyboard) in others. On a US keyboard
 * the two agree. On others they don't:
 *   - German, Swiss, Czech: Y and Z trade places, so Ctrl+Y was read as Ctrl+Z
 *     by its place, and took back a second step instead of giving one back.
 *   - Most of Europe: "-" sits where "/" is, so Ctrl and - opened the list of
 *     shortcuts; on a German one "+" sits where "]" is.
 *   - French: A and Q, Z and W trade places, M is elsewhere, and 1 to 9 need Shift.
 *   - Russian, Greek, Hebrew, Arabic, Korean: R types "к", so no tool key worked.
 * So before any handler sees a key, its letter and its place are made to agree.
 * What is typed in a field is left as it is.
 *
 * Japanese, Chinese and Korean words are built before they stand: Enter picks
 * the word, Escape takes it back, the arrows walk the choices. On a Mac those
 * keys also reach the page, marked 229, and Enter then sent a half-typed
 * comment or closed a name. They are the input's own, so the app never sees them.
 */
import { TYPING_SELECTOR } from '../components/dismissRules.js';

const SIGN_PLACES = {
  '-': 'Minus', _: 'Minus', '=': 'Equal', '+': 'Equal', '[': 'BracketLeft', ']': 'BracketRight',
  '/': 'Slash', '?': 'Slash', '.': 'Period', ',': 'Comma', ';': 'Semicolon',
};
// Typed without Shift on a US keyboard. With Shift they come from another one,
// where Shift was only the way to the sign.
const NEEDS_NO_SHIFT = '-=[]/.,;';

/** What has to change for one key event, or null. */
export function agreedKey({ key, code, shiftKey = false, altKey = false } = {}, { typing = false, inList = false } = {}) {
  if (typing || typeof key !== 'string' || !code || code.startsWith('Numpad')) return null;
  if (/^[a-z]$/i.test(key)) {
    const place = `Key${key.toUpperCase()}`;
    return place === code ? null : { code: place };
  }
  const letter = /^Key([A-Z])$/.exec(code)?.[1];
  // "Process": the page has the keys, but a Chinese or Japanese input is on.
  if (letter && !altKey && !inList && (key === 'Process' || /^\p{L}$/u.test(key))) {
    const upper = key === 'Process' ? shiftKey : key !== key.toLowerCase() || shiftKey;
    return { key: upper ? letter : letter.toLowerCase() };
  }
  // Russian and Hebrew type "." and "," on the key that has "/" and "?" printed too.
  if (code === 'Slash' && (key === '.' || key === ',')) return { key: shiftKey ? '?' : '/' };
  if (Object.hasOwn(SIGN_PLACES, key)) {
    const place = SIGN_PLACES[key];
    if (place === code) return null;
    const change = { code: place };
    if (shiftKey && NEEDS_NO_SHIFT.includes(key)) change.shiftKey = false;
    if (altKey && (key === '[' || key === ']')) change.altKey = false; // Option+5 on a German Mac
    return change;
  }
  const digit = /^Digit(\d)$/.exec(code)?.[1];
  if (digit) {
    if (key.length === 1 && !shiftKey && !altKey && !/\d/.test(key)) return { key: digit };
    if (key === digit && shiftKey) return { shiftKey: false };
  }
  return null;
}

const BUILDS_A_WORD = /^(Enter|Escape|Tab|Backspace|Delete|Home|End|Page(Up|Down)|Arrow(Up|Down|Left|Right)| )$/;
export const isWordBuildingKey = (event) => event?.keyCode === 229 && BUILDS_A_WORD.test(event.key);

export function installKeyboardLetters(win = window) {
  const agree = (event) => {
    if (isWordBuildingKey(event)) { event.stopImmediatePropagation(); return; }
    if (event.isComposing) return;
    const mod = event.ctrlKey || event.metaKey;
    const at = event.target;
    // AltGr counts as Ctrl and Alt in some browsers: it is how "@" is typed.
    const typing = Boolean(at?.closest?.(TYPING_SELECTOR)) && (!mod || event.altKey);
    const inList = !mod && Boolean(at?.closest?.('select, [role="menu"], [role="listbox"], [role="combobox"]'));
    const change = agreedKey(event, { typing, inList });
    for (const [name, value] of Object.entries(change || {})) {
      Object.defineProperty(event, name, { value, configurable: true });
    }
  };
  win.addEventListener('keydown', agree, true);
  win.addEventListener('keyup', agree, true);
  return () => {
    win.removeEventListener('keydown', agree, true);
    win.removeEventListener('keyup', agree, true);
  };
}
