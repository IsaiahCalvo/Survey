import { SHORTCUT_SECTIONS, documentedChords } from './keyboardShortcuts.js';
import { isTypingTarget } from './typingTarget.js';

const STORAGE_KEY = 'survey:keyboard-shortcuts';
// A drag reads the keys held with the mouse, so a letter can't stand in for it.
// The desktop app's own menu listens for its keys, so those stay as they are.
const MENU_CHORDS = new Set(SHORTCUT_SECTIONS.flatMap((section) => section.items).filter((item) => item.desktopAppOnly).flatMap((item) => item.chords));
const assignable = (chord) => !MENU_CHORDS.has(chord) && !/(click|drag|scroll|arrow|space|escape|enter|delete|backspace|pageup|pagedown|numbers|f3|\?)/.test(chord);
export const canAssignShortcut = assignable;
let saved = {};
try { saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}'); } catch { /* blocked storage */ }
if (!saved || typeof saved !== 'object' || Array.isArray(saved)) saved = {};
const known = new Set(documentedChords());
saved = Object.fromEntries(Object.entries(saved).filter(([key, value]) => known.has(key) && assignable(key) && typeof value === 'string' && value.length < 40));
export const shortcutBinding = (chord) => saved[chord] || chord;
const labelOf = (chord) => SHORTCUT_SECTIONS.flatMap((section) => section.items).find((item) => item.chords.includes(chord))?.label || 'another shortcut';
const isMac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent || '');
// The place of each key on the keyboard (`event.code`). Several handlers read
// the place, not the letter, so a forwarded key must carry the right one: Fit
// width moved to Ctrl+Alt+Y used to go out as Ctrl+1 at KeyY, which is Redo.
const SIGN_CODES = { '-': 'Minus', '=': 'Equal', '[': 'BracketLeft', ']': 'BracketRight', '/': 'Slash', '.': 'Period' };
const SIGN_KEYS = Object.fromEntries(Object.entries(SIGN_CODES).map(([key, code]) => [code, key]));
const SHIFTED = { '-': '_', '=': '+', '[': '{', ']': '}', '/': '?', '.': '>' };
const NAMED = { home: 'Home', end: 'End' };
const codeForKey = (key) => (/^[a-z]$/.test(key) ? `Key${key.toUpperCase()}` : /^\d$/.test(key) ? `Digit${key}` : NAMED[key] || SIGN_CODES[key] || '');
const keyForCode = (code) => /^Key([A-Z])$/.exec(code || '')?.[1].toLowerCase() || /^Digit(\d)$/.exec(code || '')?.[1] || SIGN_KEYS[code] || null;
const PLAIN_KEY = /^[a-z0-9\[\]=/.-]$/;
export function eventChord(event) {
  let key = String(event.key || '').toLowerCase();
  if (['control', 'meta', 'alt', 'shift', 'unidentified'].includes(key) || !key) return null;
  if (key === '+') key = '=';
  // Shift and Alt change the sign a key types (Shift+] is "}", Option+Z on a
  // Mac is "Ω"): read those by their place. "?" stays itself: it opens the list.
  if (key !== '?' && !PLAIN_KEY.test(key) && (event.shiftKey || event.altKey)) key = keyForCode(event.code) || key;
  if (key === 'dead') return null;
  return [event.metaKey || event.ctrlKey ? 'mod' : '', event.altKey ? 'alt' : '', event.shiftKey ? 'shift' : '', key].filter(Boolean).join('+');
}
/** The keydown the app's own handlers know a chord by. */
export function chordKeyInit(chord, { mac = false } = {}) {
  const parts = chord.split('+');
  const key = parts.pop();
  const shiftKey = parts.includes('shift');
  const mod = parts.includes('mod');
  return {
    key: NAMED[key] || (shiftKey ? SHIFTED[key] || key.toUpperCase() : key),
    code: codeForKey(key),
    shiftKey, altKey: parts.includes('alt'), ctrlKey: mod && !mac, metaKey: mod && mac,
  };
}
// A field or an open menu keeps its keys. A tab, a radio or a slider only uses
// arrows, so a changed key still works right after one was clicked.
const keepsLetters = (target) => isTypingTarget(target)
  && !(target.matches?.('[role="tab"], [role="radio"], [role="slider"]:not(input)')
    && !target.closest('[role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"]'));
// Search answers from inside its own box too, so its changed keys do as well.
const SEARCH_CHORDS = new Set(['mod+f', 'mod+g', 'mod+shift+g']);
export function assignShortcut(original, chord) {
  if (!assignable(original) || !known.has(original)) return 'This shortcut cannot be changed.';
  if (!chord || !/^(?:(?:mod|alt|shift)\+)*[a-z0-9\[\]=/.-]$/.test(chord)) return 'Press a letter or a key combination.';
  if (['mod+w', 'mod+q', 'mod+l', 'mod+t', 'mod+n', 'mod+r', 'mod+shift+w', 'mod+shift+t'].includes(chord)) return 'This key is used by your browser.';
  const conflict = [...known].find(key => key !== original && shortcutBinding(key) === chord);
  if (conflict) return `This key is already used by ${labelOf(conflict)}.`;
  saved = { ...saved, [original]: chord };
  if (original === chord) delete saved[original];
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(saved)); } catch { /* keep this session */ }
  return null;
}
export function resetShortcut(original) {
  const conflict = [...known].find(key => key !== original && shortcutBinding(key) === original);
  if (conflict) return 'The default key is used by another shortcut. Change that shortcut first.';
  const next = { ...saved };
  delete next[original];
  saved = next;
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(saved)); } catch { /* keep this session */ }
  return null;
}
export function installShortcutRemapping() {
  if (typeof window === 'undefined') return () => {};
  const remap = event => {
    if (event.__surveyRemapped) return;
    const pressed = eventChord(event);
    const original = Object.keys(saved).find(key => saved[key] === pressed);
    if (keepsLetters(event.target) && !(/^mod\+/.test(pressed || '') && SEARCH_CHORDS.has(original || pressed))) return;
    if (!original) {
      // Ctrl and + is also typed as Ctrl+Shift+=.
      const old = pressed === 'mod+shift+=' ? 'mod+=' : pressed;
      if (saved[old] && saved[old] !== old) { event.preventDefault(); event.stopImmediatePropagation(); }
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    const forwarded = new KeyboardEvent(event.type, {
      ...chordKeyInit(original, { mac: isMac() }),
      repeat: event.repeat, bubbles: true, cancelable: true,
    });
    Object.defineProperty(forwarded, '__surveyRemapped', { value: true });
    // First and last page: a slider or a tab in focus would take Home and End.
    const target = original === 'home' || original === 'end' ? document.body : event.target || document.body;
    const unhandled = target.dispatchEvent(forwarded);
    // The browser copies picked words only for its own key.
    if (unhandled && original === 'mod+c' && event.type === 'keydown') document.execCommand?.('copy');
  };
  window.addEventListener('keydown', remap, true);
  window.addEventListener('keyup', remap, true);
  return () => { window.removeEventListener('keydown', remap, true); window.removeEventListener('keyup', remap, true); };
}
