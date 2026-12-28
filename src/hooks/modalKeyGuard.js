// While a modal dialog is open the page behind it is off, for keys as well as
// for the pointer. The viewer has some 50 key listeners on window/document and
// each one had to remember to look for a dialog; the ones that did not deleted
// or moved a picked mark from under a "New hyperlink" card (KAL-975). This one
// listener is set when the module loads, so it hears a key before all of them,
// and holds back every key the dialog itself has no use for.
import { openMenuStack, openModalStack } from './modalStack.js';
import { TYPING_SELECTOR } from '../components/dismissRules.js';
import { isAppKey } from '../utils/appKeys.js';

// Keys a focused control in the dialog works with (buttons, option groups).
const CONTROL_KEYS = new Set([
  'Enter', ' ', 'Spacebar', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'Home', 'End', 'PageUp', 'PageDown',
]);
// The app's own Cmd/Ctrl keys: held back here, the browser must not answer
// them either (its Save page, Print, Find, page zoom).
const APP_COMBOS = new Set(['s', 'p', 'f', 'g', 'd', 'o', '=', '+', '-', '0', '1', '2', 'k']);

/**
 * What to do with a key while a modal dialog is open.
 * 'pass'  the dialog, or a field or menu of its, gets it
 * 'hold'  nobody but the browser gets it
 * 'block' nobody gets it, the browser neither
 */
export function modalKeyVerdict({ key, mod = false, typing = false, focused = false, inMenu = false }) {
  // The focus trap answers these two itself.
  if (key === 'Tab' || key === 'Escape') return 'pass';
  if (typing) return mod && isAppKey({ key, ctrlKey: true }) ? 'block' : 'pass';
  if (focused && !mod && (inMenu || CONTROL_KEYS.has(key))) return 'pass';
  return mod && APP_COMBOS.has(String(key).toLowerCase()) ? 'block' : 'hold';
}

// A dialog on its way out is still in the stack while it slides or fades away.
// The page is live again by then, so it holds no keys (the viewer's own check
// in PDFViewer skips the same ones).
const LEAVING = '[data-motion-state="closing"], [aria-hidden="true"], [inert]';

/** The front dialog that is still open, or null when it is not a modal one. */
export function topOpenModal(stack) {
  for (let i = stack.length - 1; i >= 0; i -= 1) {
    const container = stack[i]?.containerRef?.current;
    if (!container?.isConnected || container.closest?.(LEAVING)) continue;
    return container.closest?.('[aria-modal="true"]') || null;
  }
  return null;
}

function topModal() {
  const dialog = topOpenModal(openModalStack);
  // The shortcuts sheet records the keys you press, so it takes them all.
  return !dialog || dialog.closest('[data-keyboard-shortcuts-modal]') ? null : dialog;
}

/**
 * The same for an open menu (Share, your picture, a row's menu): R picked the
 * Rectangle and Ctrl+Z took back a mark behind it. Up, Down, Enter and Space
 * also work from the button that opened it.
 */
export function menuKeyVerdict({ key, mod = false, typing = false, focused = false, inMenu = false }) {
  if (!typing && !inMenu && (key.startsWith('Page') || ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(key))) return 'hold';
  return modalKeyVerdict({ key, mod, typing, focused: focused || key === 'ArrowDown' || key === 'ArrowUp' });
}

const menuIsOpen = () => openMenuStack.some((menu) => {
  const node = menu();
  return Boolean(node?.isConnected && node.getClientRects().length && !node.closest(LEAVING));
});

export function onModalKeyDown(event) {
  const modal = openModalStack.length ? topModal() : null;
  if (!modal && !menuIsOpen()) return;
  const target = event.target?.nodeType === 1 ? event.target : null;
  const verdict = (modal ? modalKeyVerdict : menuKeyVerdict)({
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
