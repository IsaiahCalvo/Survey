/**
 * focusRingSource.js — draw the keyboard focus ring only while the user is
 * moving focus with the keyboard.
 *
 * Owner 2026-10-26: "sometimes buttons get a white border around them. It's
 * not all the time, and I don't know how to trigger it" (the "camera" row of
 * the new-marker card, the Select tool button). That border is the focus ring
 * (states.css section 4, --focus: a light grey). Chrome draws :focus-visible on
 * a CLICKED button as soon as any key is pressed while it holds focus (a tool
 * shortcut, Delete, Ctrl+Z), and on an element a script focuses after a key
 * press - so a mouse user who uses shortcuts gets rings at random.
 *
 * The rule here: a press (mouse, pen or finger) turns rings off; Tab, Shift+Tab
 * or an arrow / Home / End / Page key that MOVES focus turns them back on.
 * Enter and Space count too, but only when they MOVE focus (they open a
 * dialog or a menu that takes it; Walkthru #969, same rule in both apps).
 * Any other key (shortcuts, Escape) leaves the choice alone: a mouse user who
 * shuts a menu with Escape must not get a ring on its opener. Text fields keep
 * their focus look either way (states.css).
 *
 * Published as `<html data-focus-ring="pointer|keyboard">`; no attribute until
 * the first input, so the browser's own rule applies at start. A phone or
 * tablet starts at "pointer": a comment link opens a drawer before any touch,
 * and its first tab wore the ring and a tooltip nobody asked for (KAL-1018).
 */

const ROOT_ATTRIBUTE = 'data-focus-ring';
const NAVIGATION_KEYS = new Set(['Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown']);
// Keys that only change another key; they move nothing and end no watch.
const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta']);
// Keys that press the focused control. Space presses on key up.
const ACTIVATION_KEYS = new Set(['Enter', ' ']);

// How long after a key a focus move still counts as that key's. A dialog or
// menu can take focus a microtask, a frame or its opening motion later
// (Codex on Walkthru #969).
export const LATE_FOCUS_MS = 300;

let installed = false;
// Where focus was when a key that may move it went down; a focus change soon
// after means the key moved focus.
let pending = null;
// Where focus was when Space went down: a button presses on Space's key up.
let spaceFrom = null;

function setSource(doc, source) {
  const root = doc?.documentElement;
  if (root && root.getAttribute(ROOT_ATTRIBUTE) !== source) root.setAttribute(ROOT_ATTRIBUTE, source);
}

/** Which source a keydown says, or null when it says nothing. Exported for tests. */
export function focusSourceFromKey(event) {
  if (!event || event.metaKey || event.ctrlKey || event.altKey) return null;
  if (event.key === 'Tab') return 'keyboard';
  return NAVIGATION_KEYS.has(event.key) || ACTIVATION_KEYS.has(event.key) ? 'maybe-keyboard' : null;
}

export function installFocusRingSource(win = typeof window !== 'undefined' ? window : undefined) {
  if (installed || !win || typeof win.addEventListener !== 'function') return;
  installed = true;
  const doc = win.document;
  const options = { capture: true, passive: true };
  if (win.matchMedia?.('(pointer: coarse), (hover: none)')?.matches) setSource(doc, 'pointer');
  const keyMovedFocus = () => {
    pending = null;
    setSource(doc, 'keyboard');
  };
  const watch = (before) => {
    const watching = { before };
    pending = watching;
    // Focus already moved by the next task, as the arrow keys always did.
    win.setTimeout(() => {
      if (pending === watching && doc.activeElement !== before) keyMovedFocus();
    }, 0);
    win.setTimeout(() => {
      if (pending === watching) pending = null;
    }, LATE_FOCUS_MS);
  };
  // A press, leaving the window or hiding the page ends every watch: focus
  // that moves after that is not the key's (Codex, #969).
  const endAll = () => { pending = null; spaceFrom = null; };
  win.addEventListener('pointerdown', () => { endAll(); setSource(doc, 'pointer'); }, options);
  // Capture on window also sees every element's blur; only the window's own counts.
  win.addEventListener('blur', (event) => { if (!event?.target?.nodeType) endAll(); }, options);
  doc.addEventListener?.('visibilitychange', () => { if (doc.visibilityState === 'hidden') endAll(); }, options);
  // A focus move that comes later, within the window.
  win.addEventListener('focusin', () => {
    if (pending && doc.activeElement !== pending.before) keyMovedFocus();
  }, options);
  win.addEventListener('keydown', (event) => {
    // A Shift tap while Space is held: the browser still presses on Space up.
    if (MODIFIER_KEYS.has(event?.key)) return;
    // A new key ends the last key's watch: an Escape that shuts a dialog and
    // sends focus back must not count as an earlier Enter's move (Codex, #969).
    pending = null;
    // Any other key also ends a held Space: Space, Escape, then Space up
    // must not count Escape's focus return as Space's press.
    if (event?.key !== ' ') spaceFrom = null;
    const source = focusSourceFromKey(event);
    if (source === 'keyboard') { setSource(doc, 'keyboard'); return; }
    if (source !== 'maybe-keyboard') return;
    // An arrow key only counts when it moves focus (a menu, a list, a radio
    // group); in the viewer it pans the page and must not light the toolbar.
    const before = doc.activeElement;
    if (event.key === ' ') spaceFrom = before;
    watch(before);
  }, options);
  win.addEventListener('keyup', (event) => {
    if (!event || event.key !== ' ' || spaceFrom === null) return;
    const before = spaceFrom;
    spaceFrom = null;
    if (doc.activeElement === before) watch(before);
    else setSource(doc, 'keyboard');
  }, options);
}

/** Test helper: forget all state. */
export function resetFocusRingSourceForTests() {
  installed = false;
  pending = null;
  spaceFrom = null;
}
