/**
 * On-screen keyboard viewport contract (owner bug 2026-09-22).
 *
 * "On the phone, when you type into a text box or callout on the page, the
 * on-screen keyboard pushes/scrolls the WHOLE app shell up (header, rail and
 * dock move) instead of only the PDF page scrolling so the text stays visible."
 *
 * A headless runner cannot raise a real soft keyboard, so these tests simulate
 * one: a 390x844 phone whose visual viewport shrinks by 336px (an iPhone
 * keyboard with its accessory bar). The controller is driven through the same
 * `update()` the real visualViewport listeners call.
 *
 * What is pinned here:
 *   - the measured inset, and the 80px floor that keeps a URL-bar collapse from
 *     counting as a keyboard;
 *   - the document is re-pinned to 0,0 — the browser's own reveal scroll is
 *     what moved the chrome, so it must be undone;
 *   - the chrome's own geometry is never written by the controller: it touches
 *     one CSS variable and one attribute on <html>, and nothing else;
 *   - the CSS that pins the shell and spends the inset on the PDF scroller;
 *   - the Capacitor config that tells the OS not to resize or scroll the
 *     web view underneath us.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  KEYBOARD_INSET_VAR,
  KEYBOARD_MIN_INSET_PX,
  KEYBOARD_MOTION_EASING,
  KEYBOARD_MOTION_MS,
  KEYBOARD_OPEN_ATTR,
  KEYBOARD_PREDICT_FRACTION,
  KEYBOARD_RETARGET_MS,
  KEYBOARD_SCROLL_ROOM_ATTR,
  KEYBOARD_SCROLL_ROOM_VAR,
  createKeyboardViewportController,
  getKeyboardClock,
  keyboardClockRunning,
  keyboardClockValue,
  keyboardFollowFrames,
  resetKeyboardClock,
  retargetKeyboardClock,
  startKeyboardClock,
  isKeyboardEditable,
  isAppleTouchWebKit,
  measureKeyboardInset,
  revealAboveKeyboard,
} from '../src/mobile/keyboardViewport.js';

const MOBILE_VIEWER_CSS_SOURCE = readFileSync(new URL('../src/mobile/mobilePdfViewer.css', import.meta.url), 'utf8');
const APP_SHELL_SOURCE = readFileSync(new URL('../src/AppShell.jsx', import.meta.url), 'utf8');
const CAPACITOR_CONFIG_SOURCE = readFileSync(new URL('../capacitor.config.ts', import.meta.url), 'utf8');
const TEXT_EDIT_OVERLAY_SOURCE = readFileSync(new URL('../src/components/TextEditOverlay.jsx', import.meta.url), 'utf8');
const SHEET_MOTION_SOURCE = readFileSync(new URL('../src/mobile/useMobileSheetMotion.js', import.meta.url), 'utf8');

// A 390x844 phone (iPhone 14/15/16/17 logical size).
const PHONE_W = 390;
const PHONE_H = 844;
const KEYBOARD_H = 336;

// Chrome rectangles as the phone viewer lays them out: header pinned to the
// top, tool rail down the left, dock pinned to the bottom. The fake DOM hands
// these back unchanged unless something writes to them — which is the point.
const chromeRects = () => ({
  header: { top: 0, left: 0, width: PHONE_W, height: 34 },
  rail: { top: 34, left: 0, width: 36, height: PHONE_H - 34 - 62 },
  dock: { top: PHONE_H - 62, left: 0, width: PHONE_W, height: 62 },
});

function createFakePhone({ keyboard = 0, revealScroll = 0 } = {}) {
  const listeners = new Map();
  const vvListeners = new Map();
  const styles = new Map();
  const attributes = new Map();

  const scrollingElement = { scrollTop: revealScroll, scrollLeft: 0 };
  const body = { scrollTop: 0, scrollLeft: 0 };

  const root = {
    style: {
      setProperty: (name, value) => styles.set(name, value),
      removeProperty: (name) => styles.delete(name),
      getPropertyValue: (name) => styles.get(name) ?? '',
    },
    setAttribute: (name, value) => attributes.set(name, value),
    removeAttribute: (name) => attributes.delete(name),
    getAttribute: (name) => attributes.get(name) ?? null,
  };

  const visualViewport = {
    width: PHONE_W,
    height: PHONE_H - keyboard,
    offsetTop: 0,
    offsetLeft: 0,
    addEventListener: (type, fn) => vvListeners.set(type, fn),
    removeEventListener: (type) => vvListeners.delete(type),
  };

  const win = {
    innerWidth: PHONE_W,
    innerHeight: PHONE_H,
    scrollX: 0,
    scrollY: revealScroll,
    visualViewport,
    document: { scrollingElement, documentElement: root, body },
    // Synchronous so a test can assert straight after dispatching.
    requestAnimationFrame: null,
    cancelAnimationFrame: () => {},
    addEventListener: (type, fn) => listeners.set(type, fn),
    removeEventListener: (type) => listeners.delete(type),
    scrollTo: (x, y) => { win.scrollX = x; win.scrollY = y; },
  };

  return {
    win,
    root,
    styles,
    attributes,
    visualViewport,
    scrollingElement,
    // Raise the keyboard exactly as iOS Safari reports it: the visual viewport
    // shrinks, window.innerHeight does not, and the browser has meanwhile
    // scrolled the document to reveal the caret.
    raiseKeyboard(height = KEYBOARD_H, documentReveal = 0) {
      visualViewport.height = PHONE_H - height;
      win.scrollY = documentReveal;
      vvListeners.get('resize')?.();
    },
    lowerKeyboard() {
      visualViewport.height = PHONE_H;
      win.scrollY = 0;
      vvListeners.get('resize')?.();
    },
  };
}

test('no keyboard measures as no inset', () => {
  assert.equal(measureKeyboardInset(null), 0);
  assert.equal(measureKeyboardInset({ innerHeight: PHONE_H }), 0);
  assert.equal(measureKeyboardInset({
    innerHeight: PHONE_H,
    visualViewport: { height: PHONE_H, offsetTop: 0 },
  }), 0);
});

test('a URL-bar collapse is not a keyboard', () => {
  const almost = KEYBOARD_MIN_INSET_PX - 1;
  assert.equal(measureKeyboardInset({
    innerHeight: PHONE_H,
    visualViewport: { height: PHONE_H - almost, offsetTop: 0 },
  }), 0);
  assert.equal(measureKeyboardInset({
    innerHeight: PHONE_H,
    visualViewport: { height: PHONE_H - KEYBOARD_MIN_INSET_PX, offsetTop: 0 },
  }), KEYBOARD_MIN_INSET_PX);
});

test('an offset visual viewport counts towards the covered height', () => {
  // iOS Safari slides the visual viewport up inside the layout viewport as
  // well as shrinking it; both halves are keyboard.
  assert.equal(measureKeyboardInset({
    innerHeight: PHONE_H,
    visualViewport: { height: PHONE_H - 300, offsetTop: 36 },
  }), 264);
});

test('a 336px keyboard publishes the inset and the open marker; the chrome never moves', () => {
  const phone = createFakePhone();
  const before = chromeRects();
  const controller = createKeyboardViewportController({ window: phone.win, root: phone.root });

  assert.equal(controller.getInset(), 0);
  assert.equal(phone.attributes.get(KEYBOARD_OPEN_ATTR), undefined);

  phone.raiseKeyboard(KEYBOARD_H);

  assert.equal(controller.getInset(), KEYBOARD_H);
  assert.equal(phone.styles.get(KEYBOARD_INSET_VAR), `${KEYBOARD_H}px`);
  assert.equal(phone.attributes.get(KEYBOARD_OPEN_ATTR), 'true');

  // The bug: header, rail and dock used to ride up with the document. The
  // controller writes only the keyboard variables and markers on <html> and
  // nothing else, so no chrome rectangle can change.
  // 2026-10-01 (owner: "a smoother animation when things ... come back
  // down"): besides the inset it publishes the PDF scroller's room
  // (--keyboard-scroll-room), which outlives the inset by the length of the
  // keyboard's slide down so the page can glide back out of it.
  assert.deepEqual(chromeRects(), before);
  assert.deepEqual([...phone.styles.keys()].sort(), [KEYBOARD_INSET_VAR, KEYBOARD_SCROLL_ROOM_VAR].sort());
  assert.deepEqual([...phone.attributes.keys()].sort(), [KEYBOARD_OPEN_ATTR, KEYBOARD_SCROLL_ROOM_ATTR].sort());
  assert.equal(phone.styles.get(KEYBOARD_SCROLL_ROOM_VAR), `${KEYBOARD_H}px`);

  controller.dispose();
});

test("the browser's own reveal scroll is undone, so the shell stays pinned", () => {
  const phone = createFakePhone();
  const controller = createKeyboardViewportController({ window: phone.win, root: phone.root });

  // The browser scrolled the document 180px to reveal the focused text box.
  phone.raiseKeyboard(KEYBOARD_H, 180);

  assert.equal(phone.win.scrollY, 0, 'document must be pinned back to the top');
  assert.equal(phone.scrollingElement.scrollTop, 0);
  assert.equal(controller.getInset(), KEYBOARD_H);

  controller.dispose();
});

test('closing the keyboard puts everything back', () => {
  const phone = createFakePhone();
  const controller = createKeyboardViewportController({ window: phone.win, root: phone.root });

  phone.raiseKeyboard(KEYBOARD_H);
  assert.equal(controller.getInset(), KEYBOARD_H);

  phone.lowerKeyboard();
  assert.equal(controller.getInset(), 0);
  assert.equal(phone.styles.get(KEYBOARD_INSET_VAR), '0px');
  assert.equal(phone.attributes.get(KEYBOARD_OPEN_ATTR), undefined);
  // No timers in this fake window: the scroll room goes with the inset.
  assert.equal(phone.styles.has(KEYBOARD_SCROLL_ROOM_VAR), false);
  assert.equal(phone.attributes.has(KEYBOARD_SCROLL_ROOM_ATTR), false);

  controller.dispose();
});

test('the PDF scroll room is held until the keyboard has finished going down', () => {
  const phone = createFakePhone();
  const timers = [];
  let now = 1000;
  phone.win.performance = { now: () => now };
  phone.win.setTimeout = (fn, ms) => { timers.push({ fn, ms }); return timers.length; };
  phone.win.clearTimeout = () => {};
  const controller = createKeyboardViewportController({ window: phone.win, root: phone.root });
  phone.raiseKeyboard(KEYBOARD_H);
  now += 600;
  phone.lowerKeyboard();
  assert.equal(controller.getInset(), 0);
  assert.equal(phone.styles.get(KEYBOARD_SCROLL_ROOM_VAR), `${KEYBOARD_H}px`, 'still there while the keyboard slides down');
  const drop = timers.find((t) => t.ms >= KEYBOARD_MOTION_MS);
  assert.ok(drop, 'dropped when the slide is over');
  drop.fn();
  assert.equal(phone.styles.has(KEYBOARD_SCROLL_ROOM_VAR), false);
  assert.equal(phone.attributes.has(KEYBOARD_SCROLL_ROOM_ATTR), false);
  controller.dispose();
});

test('a native Capacitor keyboard event raises the inset without visualViewport', () => {
  const phone = createFakePhone();
  const nativeListeners = new Map();
  phone.win.addEventListener = (type, fn) => nativeListeners.set(type, fn);
  phone.win.removeEventListener = (type) => nativeListeners.delete(type);

  const controller = createKeyboardViewportController({ window: phone.win, root: phone.root });

  // Keyboard.resize:'none' means the web view is NOT resized, so on a build
  // where visualViewport stays quiet the plugin's height is the only signal.
  nativeListeners.get('keyboardWillShow')?.({ detail: { keyboardHeight: 291 } });
  assert.equal(controller.getInset(), 291);
  assert.equal(phone.attributes.get(KEYBOARD_OPEN_ATTR), 'true');

  nativeListeners.get('keyboardWillHide')?.({});
  assert.equal(controller.getInset(), 0);

  controller.dispose();
});

test('disposing clears the inset so a closed viewer leaves no residue', () => {
  const phone = createFakePhone();
  const controller = createKeyboardViewportController({ window: phone.win, root: phone.root });
  phone.raiseKeyboard(KEYBOARD_H);
  controller.dispose();

  assert.equal(phone.styles.has(KEYBOARD_INSET_VAR), false);
  assert.equal(phone.attributes.has(KEYBOARD_OPEN_ATTR), false);
  assert.equal(phone.styles.has(KEYBOARD_SCROLL_ROOM_VAR), false);
  assert.equal(phone.attributes.has(KEYBOARD_SCROLL_ROOM_ATTR), false);
  assert.equal(getKeyboardClock().phase, null, 'the keyboard clock is reset');
});

test('the mobile shell is pinned so the document has no reveal scroll to give', () => {
  assert.match(
    MOBILE_VIEWER_CSS_SOURCE,
    /html\.survey-viewer-open body \{\s*position: fixed !important;/,
    'body must be pinned to the viewport while the phone viewer is open',
  );
  assert.match(MOBILE_VIEWER_CSS_SOURCE, /--keyboard-inset:\s*0px;/, '--keyboard-inset needs a 0px default');
});

// 2026-09-30 (owner: "the keyboard must NEVER cover what you type into"): the
// inset has exactly these consumers - the PDF scroller's range (below) and
// the bottom sheets. The header, rail and dock still never read it.
// RULED CHANGE 2026-10-01 (owner, iPhone: "When I bring up the keyboard and
// dismiss it, there's this jump of the survey panel ... very flickery"): a
// browse panel ('pad') no longer stands on the keyboard - it stays where it is
// (at Full while you type) and only its content area ends at the keyboard, so
// its edges never move with the keyboard. Only the one-height sheets ('lift')
// still stand on it. This test used to pin the lift for EVERY sheet.
// RULED CHANGE 2026-10-01 (owner, iPhone, after that: "it needs a smoother
// animation when things move up out of the way of the keyboard and come back
// down"): a browse panel's content area no longer ENDS at the keyboard (a
// bottom padding eased per frame - a layout of the whole panel on every frame,
// and an edge moving on its own). Its lists keep their height and get scroll
// room at their end instead (keyboardViewport.js applyRooms), and the PDF
// scroller's room is --keyboard-scroll-room, held until the keyboard is down.
// This test used to pin the eased padding.
test('only the bottom sheets spend the keyboard inset; browse panels get scroll room', () => {
  assert.match(
    MOBILE_VIEWER_CSS_SOURCE,
    /html\.survey-viewer-open\[data-keyboard-scroll-room\] \[data-mobile-pdf-surface='true'\] \[data-pdfjs-content='true'\] \{\s*box-sizing: content-box;\s*padding-bottom: var\(--keyboard-scroll-room, 0px\);/,
    // content-box is load-bearing: the app's global border-box made the padding
    // eat the node's inline height instead of extending its box, and the PDF
    // gained ZERO extra scroll range (measured live 2026-09-22).
  );
  // No browse-panel padding rule any more: the sheet's box never changes.
  assert.doesNotMatch(MOBILE_VIEWER_CSS_SOURCE, /\[data-sheet-keyboard='pad'\] \{/);
  const roomRule = /:is\(\[data-mobile-sheet\], \[role='dialog'\], \[role='alertdialog'\]\) \[data-keyboard-room\]::after \{([^}]*)\}/.exec(MOBILE_VIEWER_CSS_SOURCE);
  assert.ok(roomRule, 'a list in a browse panel gets room at its end');
  assert.match(roomRule[1], /content: '';/);
  assert.match(roomRule[1], /height: var\(--keyboard-room, 0px\);/);
  assert.match(roomRule[1], /flex: none;/);
  // ...and a list sized by its content keeps its height instead of growing.
  assert.match(MOBILE_VIEWER_CSS_SOURCE, /:is\(\[data-mobile-sheet\], \[role='dialog'\], \[role='alertdialog'\]\) \[data-keyboard-room\] \{\s*max-height: var\(--keyboard-room-hold, none\) !important;/);
  const liftRule = /html\[data-keyboard-open='true'\] \[data-mobile-sheet\]:not\(\[data-sheet-keyboard='pad'\]\) \{([^}]*)\}/.exec(MOBILE_VIEWER_CSS_SOURCE);
  assert.ok(liftRule, 'the one-height sheets lift onto the keyboard');
  // A sheet stands on the dock at rest, so with the keyboard up it stands on
  // whichever is higher - the keyboard or the dock's top edge.
  assert.match(liftRule[1], /bottom: max\(var\(--keyboard-inset, 0px\), var\(--mobile-dock-bar-height\)\) !important;/);
  assert.match(liftRule[1], /max-height: calc\(100dvh - max\(var\(--keyboard-inset, 0px\), var\(--mobile-dock-bar-height\)\)/);
  // No CSS transition: the box lands in the focus task so every measurement
  // sees where the sheet is going; what the eye sees is useMobileSheetMotion's
  // glide on the keyboard's clock.
  assert.doesNotMatch(liftRule[1], /transition/);
  // Nothing else may react to it: the header, rail and dock stay put.
  const consumers = MOBILE_VIEWER_CSS_SOURCE.match(/var\(--keyboard-inset/g) || [];
  const inSheetRules = liftRule[1].match(/var\(--keyboard-inset/g) || [];
  assert.equal(consumers.length, inSheetRules.length, 'only the lift rule may read --keyboard-inset');
  // The hook tells the two kinds apart.
  assert.match(SHEET_MOTION_SOURCE, /'data-sheet-keyboard': expandable \? 'pad' : 'lift',/);
});

// 2026-10-13 (Drawboard touch audit K1): the same controller now also runs
// for the desktop layout on a touch device, in its `desktop` mode; the phone
// viewer still gets the phone mode (no options). tests/touchDesktopKeyboard
// covers the desktop mode itself.
test('the phone viewer mounts the keyboard controller and tears it down', () => {
  assert.match(APP_SHELL_SOURCE, /import \{ createKeyboardViewportController \} from '\.\/mobile\/keyboardViewport'/);
  assert.match(
    APP_SHELL_SOURCE,
    /if \(!keyboardMode\) return undefined;\s*\n\s*const controller = createKeyboardViewportController\(keyboardMode === 'phone' \? undefined : \{ desktop: true \}\);\s*\n\s*return \(\) => controller\.dispose\(\);/,
  );
});

test('Capacitor is told not to resize or scroll the web view for the keyboard', () => {
  assert.match(CAPACITOR_CONFIG_SOURCE, /Keyboard: \{/);
  assert.match(CAPACITOR_CONFIG_SOURCE, /resize: 'none'/);
  assert.match(CAPACITOR_CONFIG_SOURCE, /resizeOnFullScreen: false/);
  assert.match(CAPACITOR_CONFIG_SOURCE, /scroll: false/);
  // contentInset 'never' is the existing edge-to-edge ruling; the keyboard fix
  // must not have quietly changed it.
  assert.match(CAPACITOR_CONFIG_SOURCE, /contentInset: 'never'/);
});

// 2026-09-30: the text editor no longer runs its own reveal; the shared
// controller does it for every field. The editor's box names itself as the
// reveal target (with room for the tick/cross) and opts out of the focus-time
// pass, because it focuses before its final on-page box is applied.
test('the text editor uses the shared reveal, a frame after the inset lands', () => {
  assert.match(TEXT_EDIT_OVERLAY_SOURCE, /data-keyboard-reveal-target=""/);
  assert.match(TEXT_EDIT_OVERLAY_SOURCE, /data-keyboard-reveal-defer=""/);
  assert.match(TEXT_EDIT_OVERLAY_SOURCE, /data-keyboard-reveal-margin=\{ACTION_BOX_GAP \+ ACTION_TOUCH_TARGET \+ ACTION_EDGE_MARGIN \+ /);
  assert.doesNotMatch(TEXT_EDIT_OVERLAY_SOURCE, /findScrollableAncestor/);
  const source = readFileSync(new URL('../src/mobile/keyboardViewport.js', import.meta.url), 'utf8');
  // The inset-change reveal is scheduled, not run inside the resize tick.
  assert.match(source, /if \(next > 0\) scheduleReveal\(\);/);
  assert.match(source, /if \(raf\) revealFrame = raf\(reveal\);/);
});

const fakeInput = () => ({ nodeType: 1, tagName: 'INPUT', getAttribute: () => 'text', closest: () => null });

test('a field taking focus lifts for a PREDICTED keyboard in the same task', () => {
  const phone = createFakePhone();
  const listeners = new Map();
  phone.win.addEventListener = (type, fn) => listeners.set(type, fn);
  phone.win.removeEventListener = (type) => listeners.delete(type);
  const controller = createKeyboardViewportController({ window: phone.win, root: phone.root, predict: true });

  // No keyboard yet: the focus alone publishes the guess, synchronously, so
  // the sheets are already clear of the keyboard when WebKit measures the
  // field (no pan, no snap back, no flicker).
  listeners.get('focusin')({ target: fakeInput() });
  const guess = Math.round(PHONE_H * KEYBOARD_PREDICT_FRACTION);
  assert.ok(controller.getInset() === guess || controller.getInset() >= KEYBOARD_MIN_INSET_PX);
  assert.equal(phone.attributes.get(KEYBOARD_OPEN_ATTR), 'true');

  // The real keyboard replaces the guess...
  phone.raiseKeyboard(KEYBOARD_H);
  assert.equal(controller.getInset(), KEYBOARD_H);
  phone.lowerKeyboard();
  assert.equal(controller.getInset(), 0);
  // ...and is the next guess.
  listeners.get('focusin')({ target: fakeInput() });
  assert.equal(controller.getInset(), KEYBOARD_H);
  controller.dispose();
});

test('no prediction without an on-screen keyboard, and never for a button', () => {
  const phone = createFakePhone();
  const listeners = new Map();
  phone.win.addEventListener = (type, fn) => listeners.set(type, fn);
  phone.win.removeEventListener = (type) => listeners.delete(type);
  const controller = createKeyboardViewportController({ window: phone.win, root: phone.root, predict: false });
  listeners.get('focusin')({ target: fakeInput() });
  assert.equal(controller.getInset(), 0);
  controller.dispose();

  const touch = createKeyboardViewportController({ window: phone.win, root: phone.root, predict: true });
  listeners.get('focusin')({ target: { nodeType: 1, tagName: 'BUTTON', getAttribute: () => null } });
  assert.equal(touch.getInset(), 0);
  touch.dispose();
});

test('isKeyboardEditable: text fields and contenteditable, not checkboxes', () => {
  const input = (type, extra = {}) => ({ nodeType: 1, tagName: 'INPUT', getAttribute: () => type, ...extra });
  assert.equal(isKeyboardEditable(input(null)), true);
  assert.equal(isKeyboardEditable(input('search')), true);
  assert.equal(isKeyboardEditable(input('number')), true);
  assert.equal(isKeyboardEditable(input('checkbox')), false);
  assert.equal(isKeyboardEditable(input('range')), false);
  assert.equal(isKeyboardEditable(input('text', { readOnly: true })), false);
  assert.equal(isKeyboardEditable({ nodeType: 1, tagName: 'TEXTAREA' }), true);
  assert.equal(isKeyboardEditable({ nodeType: 1, tagName: 'DIV', isContentEditable: true }), true);
  assert.equal(isKeyboardEditable(null), false);
});

test('revealAboveKeyboard scrolls the field\'s own list by the smallest amount', () => {
  // A list (top 100, bottom 800) whose row sits at 560-600: under a
  // 336px keyboard (visible to 508). It must end with its bottom at 508 - 12.
  const list = {
    scrollTop: 0,
    scrollHeight: 2000,
    clientHeight: 400,
    parentElement: null,
    getBoundingClientRect: () => ({ top: 100, bottom: 800 }),
  };
  const field = {
    parentElement: list,
    closest: () => null,
    getAttribute: () => null,
    getBoundingClientRect: () => ({ top: 560 - list.scrollTop, bottom: 600 - list.scrollTop, height: 40 }),
  };
  const win = {
    innerHeight: PHONE_H,
    getComputedStyle: (el) => ({ overflowY: el === list ? 'auto' : 'visible' }),
    document: { body: {}, documentElement: {}, querySelectorAll: () => [] },
  };
  field.ownerDocument = win.document;
  const moved = revealAboveKeyboard(field, { win, inset: KEYBOARD_H });
  assert.equal(moved, true);
  assert.equal(list.scrollTop, 600 - (PHONE_H - KEYBOARD_H - 12));
  // Already visible: nothing moves.
  assert.equal(revealAboveKeyboard(field, { win, inset: KEYBOARD_H }), false);
});

test('a field in a form comes up with the button that sends it, when both fit (KAL-1018)', () => {
  const list = {
    scrollTop: 0, scrollHeight: 2000, clientHeight: 400, parentElement: null,
    getBoundingClientRect: () => ({ top: 100, bottom: 800 }),
  };
  const at = (top, bottom) => () => ({ top: top - list.scrollTop, bottom: bottom - list.scrollTop, height: bottom - top });
  const win = {
    innerHeight: PHONE_H,
    getComputedStyle: (el) => ({ overflowY: el === list ? 'auto' : 'visible' }),
    document: { body: {}, documentElement: {}, querySelectorAll: () => [] },
  };
  const field = (top, buttonTop) => ({
    parentElement: list, closest: () => null, getAttribute: () => null, ownerDocument: win.document,
    getBoundingClientRect: at(top, top + 40),
    form: { querySelector: () => ({ getBoundingClientRect: at(buttonTop, buttonTop + 44) }) },
  });
  const strip = PHONE_H - KEYBOARD_H - 12;
  revealAboveKeyboard(field(560, 700), { win, inset: KEYBOARD_H });
  assert.equal(list.scrollTop, 744 - strip);
  // Too far apart: the field alone, as before.
  list.scrollTop = 0;
  revealAboveKeyboard(field(560, 1300), { win, inset: KEYBOARD_H });
  assert.equal(list.scrollTop, 600 - strip);
});

/*
 * OWNER 2026-10-01 (iPhone): "tapping the name of a marker, the whole app moves
 * up quickly, even the header ... a whole flicker". WebKit on an iPhone CENTRES
 * a focused text field above the keyboard (forceScroll, because text fields get
 * the accessory bar) and skips that only for a focus made with preventScroll.
 * So on iOS every field focus is made that way: taps are taken over, and
 * focus() calls on fields get preventScroll.
 */
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';

test("a drawer's button stands over its rows: the field stops above it (KAL-1064)", () => {
  let position = 'sticky';
  const foot = { offsetHeight: 56, contains: () => false };
  const list = {
    scrollTop: 0, scrollHeight: 2000, clientHeight: 400, parentElement: null,
    querySelector: (selector) => (selector === '.sheet-actions' ? foot : null),
    getBoundingClientRect: () => ({ top: 60, bottom: PHONE_H - KEYBOARD_H, height: 400 }),
  };
  const win = {
    innerHeight: PHONE_H,
    getComputedStyle: (el) => ({ overflowY: el === list ? 'auto' : 'visible', position: el === foot ? position : 'static' }),
    document: { body: {}, documentElement: {}, querySelectorAll: () => [] },
  };
  const field = {
    parentElement: list, closest: () => null, getAttribute: () => null, ownerDocument: win.document,
    getBoundingClientRect: () => ({ top: 560 - list.scrollTop, bottom: 600 - list.scrollTop, height: 40 }),
  };
  revealAboveKeyboard(field, { win, inset: KEYBOARD_H });
  assert.equal(list.scrollTop, 600 - (PHONE_H - KEYBOARD_H - 56 - 12));
  // On a phone on its side the button scrolls with the rows: nothing to clear.
  position = 'static';
  list.scrollTop = 0;
  revealAboveKeyboard(field, { win, inset: KEYBOARD_H });
  assert.equal(list.scrollTop, 600 - (PHONE_H - KEYBOARD_H - 12));
});

test('turned while typing: the field is looked for again once its sheet has its new size (KAL-1018)', () => {
  const phone = createFakePhone();
  const { win } = phone;
  const vars = new Map();
  let foot = 700; // the list's foot: the sheet takes its new size late
  let shift = 0;
  const list = {
    scrollTop: 0, scrollHeight: 900, parentElement: null, children: [],
    get clientHeight() { return foot - 100; },
    getBoundingClientRect: () => ({ top: 100, bottom: foot, height: foot - 100 }),
    style: { setProperty: (k, v) => vars.set(k, v), removeProperty: (k) => vars.delete(k) },
    setAttribute() {}, removeAttribute() {},
  };
  const sheet = {
    children: [list], style: {},
    hasAttribute: () => false, getClientRects: () => [1], contains: () => true,
    getBoundingClientRect: () => ({ top: 60, bottom: foot, height: foot - 60 }),
  };
  const field = {
    nodeType: 1, tagName: 'TEXTAREA', parentElement: list,
    closest: (selector) => (selector.startsWith('[data-mobile-sheet]') ? sheet : null),
    getAttribute: () => null,
    getBoundingClientRect: () => ({ top: 400 + shift - list.scrollTop, bottom: 440 + shift - list.scrollTop, height: 40 }),
  };
  field.ownerDocument = win.document;
  win.document.activeElement = field;
  win.document.querySelectorAll = () => [sheet];
  win.getComputedStyle = (el) => ({ overflowY: el === list ? 'auto' : 'visible', boxSizing: 'border-box' });
  let frames = [];
  let now = 0;
  win.performance = { now: () => now };
  win.requestAnimationFrame = (fn) => { frames.push(fn); return frames.length; };
  win.cancelAnimationFrame = () => {};
  const run = (count) => { for (let i = 0; i < count; i += 1) { now += 16; const due = frames; frames = []; due.forEach((fn) => fn(now)); } };
  let onResize = null;
  win.addEventListener = (type, fn) => { if (type === 'resize') onResize = fn; };
  const controller = createKeyboardViewportController({ window: win, root: phone.root });
  phone.raiseKeyboard();
  run(60);
  assert.equal(vars.get('--keyboard-room-hold'), '600px');

  win.innerWidth = PHONE_H;
  win.innerHeight = PHONE_W;
  phone.visualViewport.height = 200;
  const settle = (place) => { foot = place; list.scrollTop = 0; shift = 0; };
  onResize();
  // The sheet still slides to its new size: nothing is scrolled yet.
  for (let i = 0; i < 5; i += 1) { shift += 10; run(1); }
  assert.equal(list.scrollTop, 0);
  // Now it is as low as the turned phone: the list is held at its new height,
  // and the field stands under the list's head, over the keys.
  settle(330);
  run(60);
  assert.equal(vars.get('--keyboard-room-hold'), '230px');
  assert.equal(list.scrollTop, 440 - (200 - 12));
  // Laid out again, the field went up behind the list's head: it comes back.
  shift = -300;
  run(60);
  assert.equal(list.scrollTop, 0);
  controller.dispose();
});

test('a chat box that gets smaller when a message is sent keeps standing on the keys (KAL-1018)', () => {
  const phone = createFakePhone();
  const { win } = phone;
  const vars = new Map();
  const bottom = PHONE_H - 62;
  let footH = 300; // six photos and two lines
  const foot = {
    style: {}, isConnected: true, parentElement: null,
    hasAttribute: () => true,
    closest: (selector) => (selector === '[data-mobile-sheet]' ? sheet : base),
    getBoundingClientRect: () => ({ top: bottom - footH + shift(), bottom: bottom + shift(), height: footH }),
  };
  const shift = () => parseFloat(String(foot.style.translate || '0 0').split(' ')[1]) || 0;
  const list = {
    scrollTop: 0, scrollHeight: 900, children: [],
    get clientHeight() { return bottom - footH - 100; },
    getBoundingClientRect: () => ({ top: 100, bottom: bottom - footH, height: bottom - footH - 100 }),
    style: { setProperty: (k, v) => vars.set(k, v), removeProperty: (k) => vars.delete(k) },
    setAttribute() {}, removeAttribute() {},
  };
  const base = { children: [foot] };
  base.parentElement = { children: [list, base] };
  const sheet = { style: {}, children: [], hasAttribute: () => false, getClientRects: () => [1] };
  const field = {
    nodeType: 1, tagName: 'TEXTAREA', parentElement: foot,
    closest: (selector) => (selector.startsWith('[data-keyboard-lift]') ? foot : null),
    getAttribute: () => null,
    getBoundingClientRect: () => ({ top: bottom - 90 + shift(), bottom: bottom - 50 + shift(), height: 40 }),
  };
  field.ownerDocument = win.document;
  win.document.activeElement = field;
  win.document.querySelectorAll = () => [];
  win.getComputedStyle = (el) => ({ overflowY: el === list ? 'auto' : 'visible', translate: el === foot ? foot.style.translate : '' });
  let resized = null;
  win.ResizeObserver = class {
    constructor(fn) { resized = fn; }
    observe(el) { assert.equal(el, foot); }
    disconnect() {}
  };
  const controller = createKeyboardViewportController({ window: win, root: phone.root });
  phone.raiseKeyboard();
  const lifted = `0 -${KEYBOARD_H - 62 + 8}px`;
  assert.equal(foot.style.translate, lifted);
  assert.equal(vars.get('--keyboard-room-hold'), 'none', 'the list may grow into what the box leaves');
  const room = vars.get('--keyboard-room');

  footH = 100; // sent: no input event says so
  resized();
  assert.equal(foot.style.translate, lifted);
  assert.equal(vars.get('--keyboard-room'), room);
  controller.dispose();
});

test('isAppleTouchWebKit: iPhone, iPad and iPadOS desktop mode only', () => {
  assert.equal(isAppleTouchWebKit({ navigator: { userAgent: IPHONE_UA } }), true);
  assert.equal(isAppleTouchWebKit({ navigator: { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15', maxTouchPoints: 5 } }), true);
  assert.equal(isAppleTouchWebKit({ navigator: { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15', maxTouchPoints: 0 } }), false);
  assert.equal(isAppleTouchWebKit({ navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/128 Mobile' } }), false);
});

function iosPhone() {
  const phone = createFakePhone();
  const listeners = new Map();
  phone.win.addEventListener = (type, fn) => listeners.set(type, fn);
  phone.win.removeEventListener = (type) => listeners.delete(type);
  phone.win.navigator = { userAgent: IPHONE_UA, maxTouchPoints: 5 };
  const calls = [];
  class FakeElement {}
  FakeElement.prototype.focus = function focus(options) { calls.push({ el: this, options }); phone.win.document.activeElement = this; };
  phone.win.HTMLElement = FakeElement;
  phone.win.MouseEvent = class { constructor(type, init) { this.type = type; Object.assign(this, init); } };
  return { phone, listeners, calls, FakeElement };
}

test('iOS: a focus() on a field gets preventScroll; a button keeps what it asked', () => {
  const { phone, calls, FakeElement } = iosPhone();
  const original = FakeElement.prototype.focus;
  const controller = createKeyboardViewportController({ window: phone.win, root: phone.root, predict: true });
  const field = Object.assign(new FakeElement(), { nodeType: 1, tagName: 'INPUT', getAttribute: () => 'text' });
  const button = Object.assign(new FakeElement(), { nodeType: 1, tagName: 'BUTTON', getAttribute: () => null });
  field.focus();
  field.focus({ preventScroll: false });
  button.focus();
  assert.deepEqual(calls.map((c) => c.options?.preventScroll), [true, true, undefined]);
  controller.dispose();
  assert.equal(FakeElement.prototype.focus, original, 'dispose restores focus()');
});

test('iOS: a tap on an unfocused field is taken over - preventScroll focus, click replayed', () => {
  const { phone, listeners, calls, FakeElement } = iosPhone();
  const controller = createKeyboardViewportController({ window: phone.win, root: phone.root, predict: true });
  const dispatched = [];
  const field = Object.assign(new FakeElement(), {
    nodeType: 1, tagName: 'INPUT', value: '', isConnected: true,
    getAttribute: () => 'text',
    closest: () => field,
    contains: (n) => n === field,
    dispatchEvent: (e) => dispatched.push(e.type),
  });
  phone.win.document.activeElement = null;
  listeners.get('touchstart')({ touches: [{ clientX: 100, clientY: 600 }], target: field, timeStamp: 0 });
  let prevented = false;
  listeners.get('touchend')({ type: 'touchend', touches: [], changedTouches: [{ clientX: 101, clientY: 600 }], timeStamp: 120, cancelable: true, preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true, 'the native tap (and its focus + page pan) is cancelled');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.preventScroll, true);
  assert.deepEqual(dispatched, ['click']);

  // A drag that starts on a field is a scroll, not a tap: left alone.
  phone.win.document.activeElement = null;
  calls.length = 0;
  listeners.get('touchstart')({ touches: [{ clientX: 100, clientY: 600 }], target: field, timeStamp: 0 });
  listeners.get('touchmove')({ touches: [{ clientX: 100, clientY: 640 }] });
  prevented = false;
  listeners.get('touchend')({ type: 'touchend', touches: [], changedTouches: [{ clientX: 100, clientY: 640 }], timeStamp: 200, cancelable: true, preventDefault: () => { prevented = true; } });
  assert.equal(prevented, false);
  assert.equal(calls.length, 0);
  controller.dispose();
});

test('not iOS: taps and focus() are left to the browser', () => {
  const { phone, listeners, FakeElement } = iosPhone();
  phone.win.navigator = { userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/128 Mobile', maxTouchPoints: 5 };
  const original = FakeElement.prototype.focus;
  const controller = createKeyboardViewportController({ window: phone.win, root: phone.root, predict: true });
  assert.equal(FakeElement.prototype.focus, original);
  assert.equal(listeners.has('touchend'), false);
  controller.dispose();
});

test('leaving the last field starts the sheets down at once, before the viewport reports it', () => {
  const phone = createFakePhone();
  const listeners = new Map();
  phone.win.addEventListener = (type, fn) => listeners.set(type, fn);
  phone.win.removeEventListener = (type) => listeners.delete(type);
  const frames = [];
  phone.win.requestAnimationFrame = (fn) => { frames.push(fn); return frames.length; };
  phone.win.document.activeElement = null;
  const controller = createKeyboardViewportController({ window: phone.win, root: phone.root, predict: true });
  const flush = () => { while (frames.length) frames.shift()(); };
  phone.raiseKeyboard(KEYBOARD_H);
  flush();
  assert.equal(controller.getInset(), KEYBOARD_H);
  // Focus leaves; the visual viewport still says the keyboard is up.
  listeners.get('focusout')({});
  flush();
  assert.equal(controller.getInset(), 0, 'the inset drops with the blur, not after the keyboard is gone');
  phone.lowerKeyboard();
  flush();
  assert.equal(controller.getInset(), 0);
  controller.dispose();
});

test('revealAboveKeyboard with animate glides the list on the keyboard clock', () => {
  const list = {
    scrollTop: 0, scrollHeight: 2000, clientHeight: 400, parentElement: null,
    getBoundingClientRect: () => ({ top: 100, bottom: 800 }),
  };
  const field = {
    parentElement: list, closest: () => null, getAttribute: () => null,
    getBoundingClientRect: () => ({ top: 560 - list.scrollTop, bottom: 600 - list.scrollTop, height: 40 }),
  };
  let now = 0;
  const frames = [];
  const win = {
    innerHeight: PHONE_H,
    performance: { now: () => now },
    requestAnimationFrame: (fn) => { frames.push(fn); return frames.length; },
    cancelAnimationFrame: () => {},
    getComputedStyle: (el) => ({ overflowY: el === list ? 'auto' : 'visible' }),
    document: { body: {}, documentElement: {}, querySelectorAll: () => [] },
  };
  field.ownerDocument = win.document;
  const target = 600 - (PHONE_H - KEYBOARD_H - 12);
  assert.equal(revealAboveKeyboard(field, { win, inset: KEYBOARD_H, animate: true }), true);
  assert.equal(list.scrollTop, 0, 'nothing jumps in the focus task');
  // A second reveal mid-glide measures against the target: no extra scroll.
  now = 100;
  frames.shift()();
  assert.ok(list.scrollTop > 0 && list.scrollTop < target);
  assert.equal(revealAboveKeyboard(field, { win, inset: KEYBOARD_H, animate: true }), false);
  now = KEYBOARD_MOTION_MS + 100;
  while (frames.length) frames.shift()();
  assert.equal(Math.round(list.scrollTop), target);
});

/*
 * OWNER 2026-10-01 (iPhone, third pass): "it needs a smoother animation when
 * things move up out of the way of the keyboard and come back down". One
 * clock for everything that moves for the keyboard: it starts at the focus /
 * blur, runs the keyboard's curve for the keyboard's real duration (~0.5s, not
 * the 0.25s UIKit reports), and a corrected height bends it - never a jump.
 */
test('the keyboard clock: the real curve and length, started by the focus', () => {
  assert.equal(KEYBOARD_MOTION_MS, 500);
  assert.equal(KEYBOARD_MOTION_EASING, 'cubic-bezier(0.38, 0.7, 0.125, 1)');
  const phone = createFakePhone();
  const listeners = new Map();
  let now = 5000;
  phone.win.performance = { now: () => now };
  phone.win.addEventListener = (type, fn) => listeners.set(type, fn);
  phone.win.removeEventListener = (type) => listeners.delete(type);
  const controller = createKeyboardViewportController({ window: phone.win, root: phone.root, predict: true });
  listeners.get('focusin')({ target: fakeInput() });
  const clock = getKeyboardClock();
  assert.equal(clock.phase, 'show');
  assert.equal(clock.start, 5000, 'starts at the focus, before any resize event');
  assert.equal(clock.from, 0);
  assert.equal(clock.to, controller.getInset(), 'heading for the predicted height');
  // The real keyboard is 40px shorter than the guess: same end, no jump.
  now = 5100;
  const before = keyboardClockValue(now);
  phone.raiseKeyboard(clock.to - 40);
  assert.equal(getKeyboardClock().start + getKeyboardClock().ms, 5000 + KEYBOARD_MOTION_MS, 'same end');
  assert.ok(Math.abs(keyboardClockValue(now) - before) < 0.5, 'no jump');
  assert.ok(Math.abs(keyboardClockValue(5000 + KEYBOARD_MOTION_MS) - (clock.to - 40)) < 0.5, 'lands on the real height');
  controller.dispose();
});

test('a late height correction gets a short glide of its own, from where the clock is', () => {
  startKeyboardClock('show', 0, 346, 0);
  // Safari reports the height only when the keyboard has finished.
  retargetKeyboardClock(336, 600);
  const c = getKeyboardClock();
  assert.equal(c.start, 600);
  assert.equal(c.ms, KEYBOARD_RETARGET_MS);
  assert.equal(keyboardClockValue(600), 346);
  assert.equal(keyboardClockValue(600 + KEYBOARD_RETARGET_MS), 336);
  resetKeyboardClock();
});

test('followers land with the keyboard: keyframes on the rest of the clock', () => {
  startKeyboardClock('show', 0, 336, 1000);
  // From the start: the curve itself.
  const fresh = keyboardFollowFrames(0, -266, 1000);
  assert.equal(fresh.ms, KEYBOARD_MOTION_MS);
  assert.equal(fresh.easing, KEYBOARD_MOTION_EASING);
  // Part-way, already moving (a correction): sampled, ending at the same time.
  const mid = keyboardFollowFrames(-100, -250, 1200);
  assert.equal(mid.ms, KEYBOARD_MOTION_MS - 200);
  assert.equal(mid.easing, 'linear');
  assert.equal(mid.points[0].y, -100);
  assert.equal(mid.points.at(-1).y, -250);
  for (let i = 1; i < mid.points.length; i += 1) assert.ok(mid.points[i].y <= mid.points[i - 1].y, 'one direction only');
  // Part-way but still at rest (a busy frame at the blur): the curve's own
  // gentle start, squeezed into what is left - no kick.
  const rest = keyboardFollowFrames(0, -100, 1200, { fromRest: true });
  assert.equal(rest.easing, KEYBOARD_MOTION_EASING);
  assert.equal(rest.ms, KEYBOARD_MOTION_MS - 200);
  // No keyboard motion: nothing to follow.
  assert.equal(keyboardClockRunning(1600), false);
  assert.equal(keyboardFollowFrames(0, 10, 1600), null);
  resetKeyboardClock();
});

test('the blur starts the clock down at once, from where the keyboard is', () => {
  const phone = createFakePhone();
  const listeners = new Map();
  let now = 0;
  phone.win.performance = { now: () => now };
  phone.win.addEventListener = (type, fn) => listeners.set(type, fn);
  phone.win.removeEventListener = (type) => listeners.delete(type);
  const frames = [];
  phone.win.requestAnimationFrame = (fn) => { frames.push(fn); return frames.length; };
  phone.win.document.activeElement = null;
  const controller = createKeyboardViewportController({ window: phone.win, root: phone.root, predict: true });
  const flush = () => { while (frames.length) frames.shift()(); };
  phone.raiseKeyboard(KEYBOARD_H);
  flush();
  now = 2000;
  listeners.get('focusout')({});
  now = 2016;
  flush();
  const c = getKeyboardClock();
  assert.equal(c.phase, 'hide');
  assert.equal(c.start, 2000, 'the clock starts at the blur, not a frame later');
  assert.equal(c.from, KEYBOARD_H);
  assert.equal(c.to, 0);
  controller.dispose();
});
