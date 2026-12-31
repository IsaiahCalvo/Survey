/**
 * The on-screen keyboard on the DESKTOP layout of a touch device (owner
 * 2026-10-13, Drawboard touch audit K1 / chunk E).
 *
 * iPads and touch laptops show the desktop layout (src/utils/layoutMode.js),
 * so their on-screen keyboard could cover a text box low on the page, a
 * Survey Marker's name low in the right rail, or a dialog's field. AppShell
 * now mounts the phone's keyboard controller there too, in its `desktop`
 * mode. Pinned here:
 *   - the mount: phone viewer OR (touch device AND desktop viewer AND not
 *     Electron) - never a mouse-only desktop;
 *   - a hardware keyboard changes nothing (no predicted keyboard; a shortcut
 *     bar under 80px is not a keyboard);
 *   - a real keyboard publishes the inset, and leaving the field starts it
 *     down at once;
 *   - a pinch-zoomed page is not a keyboard and is not re-pinned;
 *   - iOS: taps are taken over, focus() gets preventScroll only for a field
 *     already on screen; a touch laptop's browser is left alone;
 *   - a dialog still covered stands on the keyboard and goes back down;
 *   - the desktop CSS: the page area's scroll room and the lists' room,
 *     inside the desktop-layout media query.
 * A headless runner cannot raise a real keyboard; the visual viewport is
 * shrunk by hand, as tests/mobileKeyboardViewport.test.mjs does for the phone.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  KEYBOARD_INSET_VAR,
  KEYBOARD_OPEN_ATTR,
  createKeyboardViewportController,
  fullyInView,
} from '../src/mobile/keyboardViewport.js';
import { DESKTOP_LAYOUT_MEDIA } from '../src/utils/layoutMode.js';

const APP_SHELL_SOURCE = readFileSync(new URL('../src/AppShell.jsx', import.meta.url), 'utf8');
const MOBILE_VIEWER_CSS_SOURCE = readFileSync(new URL('../src/mobile/mobilePdfViewer.css', import.meta.url), 'utf8');

// An iPad Pro 12.9" upright, and its keyboard with the shortcut bar.
const W = 1024;
const H = 1366;
const KEYBOARD_H = 380;
const IPAD_UA = 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const WINDOWS_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36';

function createFakeTablet({ ua = IPAD_UA, height = H } = {}) {
  const listeners = new Map();
  const vvListeners = new Map();
  const docListeners = new Map();
  const styles = new Map();
  const attributes = new Map();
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
    width: W, height, offsetTop: 0, offsetLeft: 0, scale: 1,
    addEventListener: (type, fn) => vvListeners.set(type, fn),
    removeEventListener: (type) => vvListeners.delete(type),
  };
  const calls = [];
  class FakeElement {}
  FakeElement.prototype.focus = function focus(options) { calls.push({ el: this, options }); win.document.activeElement = this; };
  const scrolls = [];
  const win = {
    innerWidth: W,
    innerHeight: height,
    scrollX: 0,
    scrollY: 0,
    visualViewport,
    navigator: { userAgent: ua, maxTouchPoints: 5 },
    HTMLElement: FakeElement,
    document: {
      documentElement: root,
      body: {},
      scrollingElement: { scrollTop: 0, scrollLeft: 0 },
      activeElement: null,
      visibilityState: 'visible',
      querySelectorAll: () => [],
      querySelector: () => null,
      addEventListener: (type, fn) => docListeners.set(type, fn),
      removeEventListener: (type) => docListeners.delete(type),
    },
    requestAnimationFrame: null,
    cancelAnimationFrame: () => {},
    getComputedStyle: (el) => el.computed || { overflowY: 'visible', overflowX: 'visible', position: 'static', translate: el.style?.translate || 'none' },
    addEventListener: (type, fn) => listeners.set(type, fn),
    removeEventListener: (type) => listeners.delete(type),
    scrollTo: (x, y) => { scrolls.push([x, y]); win.scrollX = x; win.scrollY = y; },
  };
  return {
    win, root, styles, attributes, listeners, docListeners, calls, scrolls, FakeElement, visualViewport,
    keyboard(px) { visualViewport.height = height - px; vvListeners.get('resize')?.(); },
  };
}

const fakeInput = (extra = {}) => ({ nodeType: 1, tagName: 'INPUT', getAttribute: () => 'text', closest: () => null, ...extra });

test('AppShell mounts it on every touch device, never on a mouse-only desktop or in Electron', () => {
  assert.match(APP_SHELL_SOURCE, /import \{ hasTouchInput, isElectronApp \} from '\.\/utils\/layoutMode\.js';/);
  assert.match(APP_SHELL_SOURCE, /const \[touchDesktop\] = useState\(\(\) => hasTouchInput\(\) && !isElectronApp\(\)\);/);
  // Home and the sign-in form have it too, on an iPad and on a phone (KAL-966).
  assert.match(APP_SHELL_SOURCE, /const keyboardMode = isMobileViewer \? 'phone' : touchDesktop \? 'desktop' : null;/);
  assert.match(APP_SHELL_SOURCE, /createKeyboardViewportController\(keyboardMode === 'phone' \? undefined : \{ desktop: true \}\)/);
  // The right rail's zoom / page stack sits where an iPad keyboard lands: it
  // stands on the keyboard while its field is typed in.
  assert.match(APP_SHELL_SOURCE, /<div data-chrome-rail="true" data-keyboard-lift="" style=/);
  // A template's Entities card stands wholly behind an iPad's keyboard: it
  // rises onto it while an entity is renamed (KAL-1018).
  assert.match(readFileSync(new URL('../src/home/TemplatesEditor.jsx', import.meta.url), 'utf8'), /<aside data-keyboard-lift="" /);
  // The tab strip's dialog layer is not a `#root > div` (the phone sizes
  // those to the full screen, which pushed the viewer off it).
  // The tab-strip dialog host stays out of the page flow (absolute, no width),
  // so the phone frame rule cannot make it a full screen tall.
  assert.match(APP_SHELL_SOURCE, /<div data-tab-strip-dialogs="" style=\{\{ position: 'absolute', top: 0, left: 0, width: 0, zIndex: 6500 \}\}>/);
});

test('a hardware keyboard changes nothing: no predicted keyboard, a shortcut bar is not one', () => {
  const t = createFakeTablet();
  const controller = createKeyboardViewportController({ window: t.win, root: t.root, desktop: true });
  t.listeners.get('focusin')({ target: fakeInput() });
  assert.equal(controller.getInset(), 0, 'no guess on focus');
  assert.equal(t.attributes.has(KEYBOARD_OPEN_ATTR), false);
  // iPadOS with a Magic Keyboard: a ~55px shortcut bar at the bottom.
  t.keyboard(55);
  assert.equal(controller.getInset(), 0);
  assert.equal(t.attributes.has(KEYBOARD_OPEN_ATTR), false);
  controller.dispose();
});

test('the real on-screen keyboard publishes the inset; leaving the field starts it down at once', () => {
  const t = createFakeTablet();
  const frames = [];
  t.win.requestAnimationFrame = (fn) => { frames.push(fn); return frames.length; };
  const flush = () => { while (frames.length) frames.shift()(); };
  const controller = createKeyboardViewportController({ window: t.win, root: t.root, desktop: true });
  t.keyboard(KEYBOARD_H);
  flush();
  assert.equal(controller.getInset(), KEYBOARD_H);
  assert.equal(t.styles.get(KEYBOARD_INSET_VAR), `${KEYBOARD_H}px`);
  assert.equal(t.attributes.get(KEYBOARD_OPEN_ATTR), 'true');
  t.listeners.get('focusout')({});
  flush();
  assert.equal(controller.getInset(), 0, 'down with the blur, before the viewport reports it');
  t.keyboard(0);
  flush();
  assert.equal(controller.getInset(), 0);
  controller.dispose();
  assert.equal(t.styles.has(KEYBOARD_INSET_VAR), false);
});

test('a pinch-zoomed page is not a keyboard, and is not re-pinned', () => {
  const t = createFakeTablet();
  const controller = createKeyboardViewportController({ window: t.win, root: t.root, desktop: true });
  t.visualViewport.scale = 2;
  t.visualViewport.offsetTop = 300;
  t.keyboard(H / 2);
  assert.equal(controller.getInset(), 0);
  assert.deepEqual(t.scrolls, [], 'the pinch is the user\'s; nothing scrolls it back');
  controller.dispose();
});

test('iOS: taps are taken over; focus() gets preventScroll only for a field already on screen', () => {
  const t = createFakeTablet();
  const original = t.FakeElement.prototype.focus;
  const controller = createKeyboardViewportController({ window: t.win, root: t.root, desktop: true });
  assert.equal(t.listeners.has('touchend'), true, 'taps are taken over (no WebKit pan of the whole app)');
  const onScreen = Object.assign(new t.FakeElement(), fakeInput({
    getBoundingClientRect: () => ({ top: 600, bottom: 640, left: 100, right: 300, width: 200, height: 40 }),
    parentElement: null,
  }));
  const offScreen = Object.assign(new t.FakeElement(), fakeInput({
    getBoundingClientRect: () => ({ top: 1500, bottom: 1540, left: 100, right: 300, width: 200, height: 40 }),
    parentElement: null,
  }));
  onScreen.focus();
  offScreen.focus();
  assert.equal(t.calls[0].options.preventScroll, true);
  assert.equal(t.calls[1].options, undefined, 'an off-screen field still scrolls into view');
  controller.dispose();
  assert.equal(t.FakeElement.prototype.focus, original, 'dispose restores focus()');
});

test('a touch laptop\'s browser keeps its own taps, focus and background behaviour', () => {
  const t = createFakeTablet({ ua: WINDOWS_UA });
  const original = t.FakeElement.prototype.focus;
  const controller = createKeyboardViewportController({ window: t.win, root: t.root, desktop: true });
  assert.equal(t.listeners.has('touchend'), false);
  assert.equal(t.FakeElement.prototype.focus, original);
  // Switching windows does not end the typing in a dialog there.
  let blurred = false;
  t.win.document.activeElement = fakeInput({ closest: () => ({}), blur: () => { blurred = true; } });
  t.win.document.visibilityState = 'hidden';
  t.docListeners.get('visibilitychange')({ type: 'visibilitychange' });
  assert.equal(blurred, false);
  controller.dispose();
});

test('fullyInView: inside the window and inside every clipping box', () => {
  const win = {
    innerWidth: W,
    innerHeight: H,
    getComputedStyle: (el) => el.computed || { overflowY: 'visible', overflowX: 'visible' },
  };
  const list = {
    computed: { overflowY: 'auto', overflowX: 'hidden' },
    getBoundingClientRect: () => ({ top: 100, bottom: 500, left: 0, right: 400 }),
    parentElement: null,
  };
  const rowAt = (top) => ({ getBoundingClientRect: () => ({ top, bottom: top + 30, left: 10, right: 300, width: 290, height: 30 }), parentElement: list });
  assert.equal(fullyInView(win, rowAt(200)), true);
  assert.equal(fullyInView(win, rowAt(480)), false, 'clipped by its list');
  assert.equal(fullyInView(win, { getBoundingClientRect: () => ({ top: 1400, bottom: 1430, left: 0, right: 10, width: 10, height: 30 }), parentElement: null }), false);
  assert.equal(fullyInView(win, { getBoundingClientRect: () => ({ top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 }), parentElement: null }), false);
});

test('a dialog still covered stands on the keyboard, and goes back down with it', () => {
  // Landscape iPad: 1024 tall, a 420px keyboard leaves 604px. A dialog card
  // from 380 to 640 with its field at 450-494.
  const t = createFakeTablet({ height: 1024 });
  const dialog = {
    style: { translate: '' },
    getBoundingClientRect: () => ({ top: 380, bottom: 640, height: 260 }),
    closest: () => null,
  };
  const field = fakeInput({
    getBoundingClientRect: () => ({ top: 450, bottom: 494, height: 44 }),
    closest: (selector) => (selector.includes('role="dialog"') ? dialog : null),
    parentElement: null,
  });
  field.ownerDocument = t.win.document;
  t.win.document.activeElement = field;
  const controller = createKeyboardViewportController({ window: t.win, root: t.root, desktop: true, preventFocusPan: false });
  t.keyboard(420);
  assert.equal(controller.getInset(), 420);
  // The whole card clears the keyboard by 8px: 640 + 8 - 604 = 44.
  assert.equal(dialog.style.translate, '0 -44px');
  t.keyboard(0);
  assert.equal(controller.getInset(), 0);
  assert.equal(dialog.style.translate, '', 'back down with the keyboard');
  controller.dispose();
});

test('a phone raises a window that is no bottom sheet too; a sheet is left alone (KAL-1018)', () => {
  for (const inSheet of [false, true]) {
    const t = createFakeTablet({ height: 800 });
    const dialog = {
      style: { translate: '' },
      getBoundingClientRect: () => ({ top: 200, bottom: 600, height: 400 }),
      closest: (selector) => (inSheet && selector.includes('data-mobile-sheet') ? {} : null),
    };
    const field = fakeInput({
      getBoundingClientRect: () => ({ top: 350, bottom: 394, height: 44 }),
      closest: (selector) => {
        if (selector.includes('role="dialog"')) return dialog;
        return inSheet && selector.includes('data-mobile-sheet') ? {} : null;
      },
      parentElement: null,
    });
    field.ownerDocument = t.win.document;
    t.win.document.activeElement = field;
    const controller = createKeyboardViewportController({ window: t.win, root: t.root, preventFocusPan: false });
    t.keyboard(336);
    // Whole, with its buttons: 600 + 8 - (800 - 336) = 144.
    assert.equal(dialog.style.translate, inSheet ? '' : '0 -144px');
    t.keyboard(0);
    assert.equal(dialog.style.translate, '');
    controller.dispose();
  }
});

test("a window's results under its search get room for their last rows (the file window, KAL-1018)", () => {
  const t = createFakeTablet({ height: 852 });
  const styles = new Map();
  const scrolls = (extra) => ({
    tagName: 'DIV', children: [], contains: () => false, computed: { overflowY: 'auto', boxSizing: 'border-box' },
    style: { setProperty: (name, value) => styles.set(name, value), removeProperty: (name) => styles.delete(name) },
    setAttribute() {}, removeAttribute() {}, scrollTop: 0, isConnected: true, getClientRects: () => [1], getAnimations: () => [], ...extra,
  });
  const list = scrolls({ clientHeight: 359, scrollHeight: 1600, clientWidth: 300, scrollWidth: 300, getBoundingClientRect: () => ({ top: 319, bottom: 678, height: 359 }) });
  // The places over it scroll sideways only: no list.
  const strip = scrolls({ clientHeight: 52, scrollHeight: 52, clientWidth: 300, scrollWidth: 600, style: { setProperty: () => assert.fail('a strip gets no room') }, getBoundingClientRect: () => ({ top: 620, bottom: 672, height: 52 }) });
  const dialog = {
    style: { translate: '' }, children: [{ children: [strip, list], contains: () => false }],
    getBoundingClientRect: () => ({ top: 105, bottom: 748, height: 643 }), closest: () => null, contains: () => true,
  };
  const field = fakeInput({
    getBoundingClientRect: () => ({ top: 162, bottom: 206, height: 44 }),
    closest: (selector) => (selector.includes('role="dialog"') ? dialog : null),
    parentElement: null,
  });
  field.ownerDocument = t.win.document;
  t.win.document.activeElement = field;
  const controller = createKeyboardViewportController({ window: t.win, root: t.root, preventFocusPan: false });
  t.keyboard(336);
  assert.equal(styles.get('--keyboard-room'), '162px');
  t.keyboard(0);
  assert.equal(styles.has('--keyboard-room'), false, 'given back with the keyboard');
  controller.dispose();
});

test("a chat's box under its list stands on the phone's keyboard, and the list shows its end over it (KAL-1018)", () => {
  // The Survey agent on a phone: the list ends where its box begins, at 600.
  const t = createFakeTablet({ height: 793 });
  const sheet = {};
  const vars = new Map();
  const list = {
    computed: { overflowY: 'auto', boxSizing: 'border-box' },
    style: { setProperty: (k, v) => vars.set(k, v), removeProperty: (k) => vars.delete(k) },
    clientHeight: 400,
    get scrollHeight() { return 1000 + (parseFloat(vars.get('--keyboard-room')) || 0); },
    scrollTop: 600,
    children: [],
    isConnected: true,
    closest: () => null,
    querySelector: () => null,
    getClientRects: () => [{}],
    getBoundingClientRect: () => ({ top: 200, bottom: 600, height: 400 }),
    setAttribute() {}, removeAttribute() {},
  };
  const base = {};
  base.parentElement = { children: [list, base] };
  const foot = {
    style: { translate: '' },
    isConnected: true,
    hasAttribute: (name) => name === 'data-keyboard-lift',
    closest: (selector) => ({ '[data-mobile-sheet]': sheet, '[data-sheet-foot]': base })[selector] || null,
    getBoundingClientRect: () => {
      const up = parseFloat(foot.style.translate.split(' ')[1]) || 0;
      return { top: 600 + up, bottom: 714 + up, height: 114 };
    },
  };
  const field = fakeInput({
    getBoundingClientRect: () => ({ top: 609, bottom: 649, height: 40 }),
    closest: (selector) => (selector.includes('data-keyboard-lift') ? foot : null),
    parentElement: foot,
  });
  field.ownerDocument = t.win.document;
  t.win.document.activeElement = field;
  const computed = t.win.getComputedStyle;
  t.win.getComputedStyle = (el) => el.computed || (el === foot ? { translate: foot.style.translate } : computed(el));
  const controller = createKeyboardViewportController({ window: t.win, root: t.root, preventFocusPan: false });
  t.keyboard(336);
  // 714 + 8 - (793 - 336) = 265, and as much more room under the last message.
  assert.equal(foot.style.translate, '0 -265px');
  assert.equal(vars.get('--keyboard-room'), '265px');
  assert.equal(list.scrollTop, 865);
  t.keyboard(0);
  assert.equal(foot.style.translate, '');
  assert.equal(vars.has('--keyboard-room'), false);
  assert.equal(list.scrollTop, 600);
  controller.dispose();
});

test('a window the lift alone can bring over the keyboard is only lifted: its list is not scrolled', () => {
  for (const at of [
    // Fits above the keyboard whole.
    { height: 800, keyboard: 336, dialog: [200, 600], list: [290, 540], field: [480, 524], lift: '0 -144px' },
    // Add signature on an iPhone SE: a little too tall, so its title leaves by
    // the top. Its list scrolled too, and left a gap over the buttons.
    { height: 667, keyboard: 260, dialog: [120, 547], list: [172, 488], field: [445, 477], lift: '0 -148px' },
  ]) {
    const box = ([top, bottom]) => ({ top, bottom, height: bottom - top });
    const t = createFakeTablet({ height: at.height });
    const dialog = {
      style: { translate: '' },
      getBoundingClientRect: () => box(at.dialog),
      closest: () => null,
    };
    const attrs = new Set();
    const list = {
      computed: { overflowY: 'auto' },
      style: { setProperty() {}, removeProperty() {} },
      clientHeight: box(at.list).height, scrollHeight: box(at.list).height, scrollTop: 0,
      getBoundingClientRect: () => box(at.list),
      getClientRects: () => [{}],
      querySelector: () => null,
      setAttribute: (name) => attrs.add(name),
      removeAttribute: (name) => attrs.delete(name),
      parentElement: null,
    };
    const field = fakeInput({
      getBoundingClientRect: () => box(at.field),
      closest: (selector) => (selector.includes('role="dialog"') ? dialog : null),
      parentElement: list,
    });
    field.ownerDocument = t.win.document;
    t.win.document.activeElement = field;
    const base = t.win.getComputedStyle;
    t.win.getComputedStyle = (el) => el.computed || base(el);
    const controller = createKeyboardViewportController({ window: t.win, root: t.root, preventFocusPan: false });
    t.keyboard(at.keyboard);
    assert.equal(dialog.style.translate, at.lift);
    assert.equal(attrs.has('data-keyboard-room'), false, 'no room, so nothing to scroll into');
    assert.equal(list.scrollTop, 0);
    controller.dispose();
  }
});

test('a tall window with its buttons under its list rises onto the keyboard when the field allows it (KAL-1018)', () => {
  // Project settings on an iPhone SE: 16 to 648 of 667, its list to 596.
  const open = (top, height) => {
    const t = createFakeTablet({ height: 667 });
    const dialog = {
      style: { translate: '' },
      getBoundingClientRect: () => ({ top: 16, bottom: 648, height: 632 }),
      closest: () => null,
    };
    const list = {
      computed: { overflowY: 'auto' },
      style: { setProperty() {}, removeProperty() {} },
      clientHeight: 530, scrollHeight: 530, scrollTop: 0,
      getBoundingClientRect: () => ({ top: 66, bottom: 596, height: 530 }),
      getClientRects: () => [{}], querySelector: () => null, setAttribute() {}, removeAttribute() {}, parentElement: dialog,
    };
    const field = fakeInput({
      getBoundingClientRect: () => ({ top, bottom: top + height, height }),
      closest: (selector) => (selector.includes('role="dialog"') ? dialog : null),
      parentElement: list,
    });
    field.ownerDocument = t.win.document;
    t.win.document.activeElement = field;
    const base = t.win.getComputedStyle;
    t.win.getComputedStyle = (el) => el.computed || base(el);
    const controller = createKeyboardViewportController({ window: t.win, root: t.root, preventFocusPan: false });
    t.keyboard(260);
    const lifted = dialog.style.translate;
    t.keyboard(0);
    assert.equal(dialog.style.translate, '');
    controller.dispose();
    return lifted;
  };
  assert.equal(open(305, 90), '0 -249px', 'the description: its foot stands 8px over the keys');
  assert.equal(open(237, 44), '', 'the name shows already and the foot can not come up: the title stays');
});

test('a Save button under the list is not scrolled for: the window rises instead (Add signature, Type, KAL-1018)', () => {
  const t = createFakeTablet({ height: 667 });
  const dialog = {
    style: { translate: '' },
    getBoundingClientRect: () => ({ top: 76, bottom: 590, height: 514 }),
    closest: () => null,
  };
  const save = { getBoundingClientRect: () => ({ top: 550, bottom: 578, height: 28 }) };
  const list = {
    computed: { overflowY: 'auto' },
    style: { setProperty() {}, removeProperty() {} },
    clientHeight: 404, scrollHeight: 460, scrollTop: 0,
    contains: (el) => el !== save,
    getBoundingClientRect: () => ({ top: 133, bottom: 537, height: 404 }),
    getClientRects: () => [{}], querySelector: () => null, setAttribute() {}, removeAttribute() {}, parentElement: dialog,
  };
  const field = fakeInput({
    getBoundingClientRect: () => ({ top: 243, bottom: 275, height: 32 }),
    closest: (selector) => (selector.includes('role="dialog"') ? dialog : null),
    parentElement: list,
  });
  field.form = { querySelector: () => save };
  field.ownerDocument = t.win.document;
  t.win.document.activeElement = field;
  const base = t.win.getComputedStyle;
  t.win.getComputedStyle = (el) => el.computed || base(el);
  const controller = createKeyboardViewportController({ window: t.win, root: t.root, preventFocusPan: false });
  t.keyboard(260);
  assert.equal(list.scrollTop, 0, 'the Draw and Type tabs stay where they are');
  assert.equal(dialog.style.translate, '0 -191px', 'Save stands 8px over the keys');
  controller.dispose();
});

test('a panel-sized holder never moves', () => {
  const t = createFakeTablet({ height: 1024 });
  const panel = {
    style: { translate: '' },
    getBoundingClientRect: () => ({ top: 100, bottom: 1024, height: 924 }),
    closest: () => null,
  };
  const field = fakeInput({
    getBoundingClientRect: () => ({ top: 900, bottom: 930, height: 30 }),
    closest: (selector) => (selector.includes('role="dialog"') ? panel : null),
    parentElement: null,
  });
  field.ownerDocument = t.win.document;
  t.win.document.activeElement = field;
  const controller = createKeyboardViewportController({ window: t.win, root: t.root, desktop: true, preventFocusPan: false });
  t.keyboard(420);
  assert.equal(panel.style.translate, '');
  controller.dispose();
});

test('the desktop CSS: page scroll room and list room, only in the desktop layout', () => {
  const at = MOBILE_VIEWER_CSS_SOURCE.indexOf(`@media ${DESKTOP_LAYOUT_MEDIA} {`);
  assert.ok(at > 0, 'a desktop-layout block');
  const block = MOBILE_VIEWER_CSS_SOURCE.slice(at, MOBILE_VIEWER_CSS_SOURCE.indexOf('\n}\n', at));
  assert.match(block, /html\.survey-viewer-open\[data-keyboard-scroll-room\] \[data-mobile-pdf-surface='false'\] \[data-pdfjs-content='true'\] \{\s*box-sizing: content-box;\s*padding-bottom: var\(--keyboard-scroll-room, 0px\);/);
  assert.match(block, /html\.survey-viewer-open \[data-keyboard-room\] \{\s*max-height: var\(--keyboard-room-hold, none\) !important;/);
  assert.match(block, /html\.survey-viewer-open \[data-keyboard-room\]::after \{[^}]*height: var\(--keyboard-room, 0px\);/);
  // Nothing in it reads the inset itself: what moves is room, not chrome.
  assert.doesNotMatch(block, /--keyboard-inset/);
});

test('an iPad turned while typing: a short list keeps its room, and the field stays over the keys (KAL-1018)', () => {
  const t = createFakeTablet({ height: 1180 });
  const { win } = t;
  win.innerWidth = 820;
  const vars = new Map();
  let bottom = 1140; // the panel's foot
  let top = 0;
  const room = () => parseFloat(vars.get('--keyboard-room')) || 0;
  const list = {
    computed: { overflowY: 'auto', boxSizing: 'border-box' },
    style: { setProperty: (k, v) => vars.set(k, v), removeProperty: (k) => vars.delete(k) },
    // Four rows: only the keyboard's room makes it a list that scrolls.
    get clientHeight() { return bottom - 120; },
    get scrollHeight() { return Math.max(this.clientHeight, 500 + room()); },
    get scrollTop() { top = Math.min(top, this.scrollHeight - this.clientHeight); return top; },
    set scrollTop(value) { top = Math.max(0, Math.min(Math.round(value), this.scrollHeight - this.clientHeight)); },
    children: [], isConnected: true, parentElement: null,
    closest: () => null, querySelector: () => null, getClientRects: () => [{}],
    // A browser lays the list out here, and a list grown shorter goes up.
    getBoundingClientRect: () => { void list.scrollTop; return { top: 120, bottom, height: bottom - 120 }; },
    setAttribute() {}, removeAttribute() {},
  };
  const field = fakeInput({
    parentElement: list,
    getAttribute: () => null,
    getBoundingClientRect: () => ({ top: 540 - list.scrollTop, bottom: 564 - list.scrollTop, height: 24 }),
  });
  field.ownerDocument = win.document;
  win.document.activeElement = field;
  let frames = [];
  let now = 0;
  win.performance = { now: () => now };
  win.requestAnimationFrame = (fn) => { frames.push(fn); return frames.length; };
  const run = (count) => { for (let i = 0; i < count; i += 1) { now += 16; const due = frames; frames = []; due.forEach((fn) => fn(now)); } };
  const controller = createKeyboardViewportController({ window: win, root: t.root, desktop: true });
  t.keyboard(318);
  run(60);
  assert.equal(list.scrollTop, 0, 'upright, the field is well over the keys');

  win.innerWidth = 1180;
  win.innerHeight = 820;
  bottom = 780;
  t.visualViewport.height = 820 - 318;
  t.listeners.get('resize')();
  // The keyboard says how tall it is now a moment after the window has turned.
  run(5);
  t.keyboard(1180 - 412);
  let lowest = 0;
  for (let i = 0; i < 120; i += 1) {
    run(1);
    assert.ok(list.scrollTop >= lowest, `the list jumped back from ${lowest} to ${list.scrollTop}`);
    lowest = list.scrollTop;
  }
  assert.equal(room(), 780 - 412);
  assert.ok(field.getBoundingClientRect().bottom <= 412, `the field ends at ${field.getBoundingClientRect().bottom}`);
  controller.dispose();
});
