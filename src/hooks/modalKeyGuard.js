// While a modal dialog is open the page behind it is off, for keys as well as
// for the pointer. The viewer has some 50 key listeners on window/document and
// each one had to remember to look for a dialog; the ones that did not deleted
// or moved a picked mark from under a "New hyperlink" card (KAL-975). This one
// listener is set when the module loads, so it hears a key before all of them,
// and holds back every key the dialog itself has no use for.
import { openModalStack } from './modalStack.js';
import { TYPING_SELECTOR } from '../components/dismissRules.js';

// Keys a focused control in the dialog works with (buttons, option groups).
const CONTROL_KEYS = new Set([
  'Enter', ' ', 'Spacebar', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'Home', 'End', 'PageUp', 'PageDown',
]);
// The app's own Cmd/Ctrl keys: held back here, the browser must not answer
// them either (its Save page, Print, Find, page zoom).
const APP_COMBOS = new Set(['s', 'p', 'f', 'g', 'd', 'o', '=', '+', '-', '0']);

/**
 * What to do with a key while a modal dialog is open.
 * 'pass'  the dialog, or a field or menu of its, gets it
 * 'hold'  nobody but the browser gets it
 * 'block' nobody gets it, the browser neither
 */
export function modalKeyVerdict({ key, mod = false, typing = false, focused = false, inMenu = false }) {
  // The focus trap answers these two itself.
  if (key === 'Tab' || key === 'Escape') return 'pass';
  if (typing) return 'pass';
  if (focused && !mod && (inMenu || CONTROL_KEYS.has(key))) return 'pass';
  return mod && APP_COMBOS.has(String(key).toLowerCase()) ? 'block' : 'hold';
}

function topModal() {
  const container = openModalStack[openModalStack.length - 1]?.containerRef?.current;
  if (!container?.isConnected) return null;
  const dialog = container.closest?.('[aria-modal="true"]');
  // The shortcuts sheet records the keys you press, so it takes them all.
  if (!dialog || dialog.closest('[data-keyboard-shortcuts-modal]')) return null;
  return dialog;
}

export function onModalKeyDown(event) {
  if (!openModalStack.length || !topModal()) return;
  const target = event.target?.nodeType === 1 ? event.target : null;
  const verdict = modalKeyVerdict({
    key: event.key,
    mod: Boolean(event.metaKey || event.ctrlKey),
    typing: Boolean(event.isComposing || target?.closest(`${TYPING_SELECTOR}, select`)),
    focused: Boolean(target && target !== document.body && target !== document.documentElement),
    inMenu: Boolean(target?.closest('[role="menu"], [role="listbox"], [role="tree"], [role="grid"]')),
  });
  if (verdict === 'pass') return;
  if (verdict === 'block') event.preventDefault();
  event.stopImmediatePropagation();
}

if (typeof window !== 'undefined') window.addEventListener('keydown', onModalKeyDown, true);
