import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  KEYBOARD_MOTION_EASING,
  KEYBOARD_MOTION_MS,
  SHEET_AT_REST_ATTR,
  isKeyboardEditable,
  keyboardClockRunning,
  keyboardFollowFrames,
} from './keyboardViewport.js';

/*
 * Mobile bottom-sheet motion system — one motion source per sheet.
 *
 * OWNER RULING 2026-09-17: "the animation of it panning up and coming down
 * sucks." What was actually wrong, and what changed:
 *
 *  1. TWO engines fought over the same element. The entrance was a CSS keyframe
 *     (`mobilePdfSheetIn`, 180ms ease-out) while drag/close were inline
 *     transforms from this hook. A running keyframe outranks an inline
 *     transform, so grabbing or closing a sheet inside the first 180ms was
 *     simply ignored, and the two clocks read as a stutter.
 *  2. The entrance did not slide up. The keyframe travelled 24px and faded in,
 *     i.e. a pop, not a sheet rising off the bottom edge.
 *  3. The exit faded while it slid (opacity -> 0 over 170ms), so the sheet
 *     vanished in mid-travel instead of finishing its slide.
 *  4. 170-180ms ease-out at phone scale reads as abrupt.
 *
 * Now the hook owns the whole arc, and it only ever moves the sheet with
 * `transform` (open / close, from React) and `translate` (drag, settle, height
 * glides - written straight to the element, see the MOTION ENGINE below):
 *  - open: parked at translateY(100%) for one frame, then a single slide to 0
 *    over SHEET_OPEN_MS with an iOS-style decelerating curve.
 *  - close: one slide to translateY(100%) over SHEET_CLOSE_MS, at full opacity,
 *    and the real unmount/collapse fires only after that finishes.
 *  - drag: the sheet's top edge stays under the finger, up and down; release
 *    settles to the nearest height with the finger's speed (below).
 *  - prefers-reduced-motion short-circuits every easing. Finger-follow drag is
 *    direct manipulation, so it stays.
 */

// demo SurveySetupSheet.tsx:51-96 — drag-dismiss thresholds
export const SHEET_DISMISS_DY = 82; // px of downward travel
export const SHEET_DISMISS_VY = 0.65; // px/ms flick velocity
// Entrance: one slide from fully offscreen on the iOS sheet ease (fast out of
// the gate, long gentle settle), so it lands instead of stopping dead.
// OWNER 2026-12-21 (KAL-969, picked on a card): match Drawboard's phone
// sheets, filmed settling in 450-500ms on the iOS spring. This replaces the
// 2026-10-01 240-280ms window. Closing stays at SHEET_CLOSE_MS, which already
// matches Drawboard's ~250ms.
export const SHEET_OPEN_MS = 450;
export const SHEET_OPEN_EASING = 'cubic-bezier(0.32, 0.72, 0, 1)';
// Exit: slightly quicker than the entrance so dismissing feels responsive.
// OWNER 2026-10-01 ("open and close equally polished, same curve family"): the
// exit was an in-cubic, which spends its first half barely moving and then
// snaps off the edge - next to the decelerating entrance it read as a lag and
// a pop. It now uses the entrance's own iOS sheet curve, so a close leaves at
// once and eases out of sight behind the dock, the way a UIKit sheet dismisses.
export const SHEET_CLOSE_MS = 220;
export const SHEET_CLOSE_EASING = SHEET_OPEN_EASING;
// Small buffer so the final frame of the close paints before the real unmount.
export const SHEET_CLOSE_UNMOUNT_MS = SHEET_CLOSE_MS + 30;

/*
 * TWO HEIGHTS (owner 2026-10-01, iPhone: "We have three different heights for
 * the bottom panel; I think we can get away with two: the small one and the big
 * one"). Supersedes PASS 7's Standard / Expanded (70%) / Full.
 *
 *   Standard   448px + the bottom safe area. Every browse panel opens here.
 *   Full       the app area below the status bar, down to the dock.
 *
 * A browse panel (Pages, Search, Bookmarks, Spaces, Version history, Survey)
 * passes `expandable` and can be pulled between the two; starting to type in
 * one takes it to Full. A SETTINGS sheet (colour, tool "...", text formatting)
 * and Active users have one height and never grow.
 *
 * A release lands on the NEAREST of the two heights to where the throw would
 * carry the sheet (its top edge plus SHEET_PROJECT_MS of the finger's speed),
 * and a firm flick (SHEET_DISMISS_VY) always goes the way it was thrown. A pull
 * down past SHEET_DISMISS_DY (or a downward flick) from Standard closes the
 * sheet; from Full it steps down to Standard - however hard the flick - so
 * from Full it takes two swipes to close (owner 2026-10-01: "the first swipe
 * down should drop the panel to its small size, and a second swipe down should
 * close it. The Spaces panel already works this way."). Every sheet works this
 * way; the Survey panel's one-swipe close (`pullDownCloses`) is gone.
 *
 * WHEN A SHEET CHANGES HEIGHT ON ITS OWN (owner 2026-10-01: "Expanding a
 * category with a single item sent the panel all the way to full height,
 * though the one item was already perfectly visible"). One rule, here:
 *  - It GROWS (Standard -> Full) for two reasons only:
 *      typing   - a field in it takes the focus (the keyboard must never
 *                 cover what you type into);
 *      revealing - something you opened (revealInSheet) would not fit in the
 *                 part of the list you can see. If it fits, nothing moves. If
 *                 a short scroll of the list shows all of it without pushing
 *                 the row you tapped off the top, the list scrolls and the
 *                 sheet stays. Only otherwise does it grow to Full (and the
 *                 list scrolls as far as it then needs, the tapped row kept
 *                 in view). Content already in view never grows it.
 *  - It SHRINKS back on its own only when every reason it grew for is gone
 *    (you finished typing; you closed what you opened - endSheetReveal) and
 *    only to the height it had before. If you moved the sheet yourself in
 *    the meantime, it stays where you put it. An explicit control
 *    (setDetent - e.g. the Survey "Locate" button) always wins.
 */
export const SHEET_DETENT_STANDARD = 0;
export const SHEET_DETENT_FULL = 1;
// How far ahead (ms of the finger's speed) a release looks to pick the nearest
// height - a gentle throw carries past the half-way mark, a drag that stops
// does not.
export const SHEET_PROJECT_MS = 180;
// Upward travel that alone (a slow pull) is still "nearest Standard". Kept for
// the guard tests' vocabulary; the nearest-height rule above decides.
export const SHEET_EXPAND_DY = 48;

/*
 * REVEAL (see WHEN A SHEET CHANGES HEIGHT ON ITS OWN above). A panel that has
 * just opened something calls revealInSheet(block, { anchor }) - `block` is
 * the opened thing (the row and what it revealed), `anchor` the row that was
 * tapped - and endSheetReveal(anyElementInTheSheet) once it has closed it all
 * again. Both are DOM events that bubble to the sheet, so a panel needs no
 * props from the hook.
 */
export const SHEET_REVEAL_EVENT = 'mobilesheetreveal';
export function revealInSheet(block, { anchor = block, scroll = true } = {}) {
  if (!block || typeof CustomEvent !== 'function') return;
  block.dispatchEvent(new CustomEvent(SHEET_REVEAL_EVENT, { bubbles: true, detail: { block, anchor, scroll } }));
}
export function endSheetReveal(el) {
  if (!el || typeof CustomEvent !== 'function') return;
  el.dispatchEvent(new CustomEvent(SHEET_REVEAL_EVENT, { bubbles: true, detail: { end: true } }));
}

/*
 * The reveal rule as numbers (screen px, + is down). `viewTop` / `viewBottom`
 * bound the part of the list you can see now; `anchorTop` is the tapped row's
 * top, `blockBottom` the opened block's bottom once laid out; `scrollRoom` is
 * how much further the list can scroll; `fullGain` how much taller the visible
 * part gets at Full (0 when the sheet cannot grow). Returns { grow, scrollBy }.
 */
export function planSheetReveal({ viewTop, viewBottom, anchorTop, blockBottom, scrollRoom = 0, fullGain = 0 }) {
  const hidden = blockBottom - viewBottom;
  if (!(hidden > 1)) return { grow: false, scrollBy: 0 };
  // Scrolling further than this would push the tapped row off the top.
  const keepAnchor = Math.max(0, anchorTop - viewTop);
  const room = Math.max(0, scrollRoom);
  if (hidden <= Math.min(keepAnchor, room) + 1) return { grow: false, scrollBy: Math.ceil(hidden) };
  if (fullGain > 1) {
    const stillHidden = hidden - fullGain;
    // At Full the list shows fullGain more px, so it has that much less room.
    const scrollBy = stillHidden > 1 ? Math.min(stillHidden, keepAnchor, Math.max(0, room - fullGain)) : 0;
    return { grow: true, scrollBy: Math.max(0, Math.ceil(scrollBy)) };
  }
  return { grow: false, scrollBy: Math.ceil(Math.min(hidden, keepAnchor, room)) };
}

/*
 * SETTLE (owner 2026-10-01: "when I swipe up and down to make it grow, that
 * animation needs to be way smoother"). After a release the sheet runs a
 * critically damped spring from where the finger left it, starting at the
 * finger's own speed, so there is no speed step at the hand-off and no bounce
 * at the end. SHEET_SPRING_OMEGA (rad/s) puts a 270px Standard <-> Full move at
 * ~300ms; shorter moves finish sooner. The spring is precomputed into
 * keyframes for the Web Animations API, so it runs on the compositor - no
 * layout and no React render per frame.
 */
export const SHEET_SPRING_OMEGA = 27;
export const SHEET_SPRING_MIN_MS = 140;
export const SHEET_SPRING_MAX_MS = 420;
// The old CSS spring-back, still what a plain glide falls back to under the
// resize clock (SHEET_RESIZE_*).
export const SHEET_SPRING_MS = 260;
export const SHEET_SPRING_EASING = 'cubic-bezier(0.22, 1.15, 0.36, 1)';

/*
 * HEIGHT GLIDE (owner 2026-10-01: "tapping into the search input makes the
 * sheet SNAP to a larger size"). Whatever changes a sheet's resting box - its
 * height class, --mobile-sheet-height, the keyboard lift of a settings sheet,
 * or its own content - the new box is laid out at once and the sheet then
 * GLIDES there with `translate` only (a FLIP): it is moved back to where its
 * top edge was and slides to rest. Getting SHORTER, the old height is held
 * (data-sheet-hold) for the slide so the bottom edge never lifts off the dock,
 * and is let go on the last frame, when the two boxes coincide on screen. No
 * height animates, so nothing inside the sheet is laid out per frame.
 */
export const SHEET_RESIZE_MS = 260;
export const SHEET_RESIZE_EASING = SHEET_OPEN_EASING;

/*
 * PANEL TO PANEL (owner 2026-10-01: "switching from one panel to another via the
 * dock should also look intentional"). The dock is the phone's tab bar, so a
 * switch behaves like a tab switch under an iOS sheet (Find My, Maps): the
 * sheet STAYS where it is and its content fades through to the new panel
 * (SHEET_SWAP_MS); if the new panel stands at another height, the top edge
 * glides there (the height glide). The dim behind it never changes. A drop and
 * a rise would read as two separate events, take twice as long, and flash the
 * page between them; a fade-through keeps the place and the context.
 * - One sheet element (Pages / Search / Bookmarks <-> Spaces <-> History in
 *   PDFSidebar): the caller passes `contentKey`; a new key while open fades the
 *   content in.
 * - Two sheet elements (Survey <-> the hub, Active users <-> anything): a sheet
 *   that starts closing in the same frame another starts opening hands over -
 *   the old one leaves at once and the new one appears in its place, at the old
 *   one's height, and fades its content in. Either order of the two calls works
 *   (the registry below).
 * Under reduced motion both are instant, like every other sheet motion.
 */
export const SHEET_SWAP_MS = 200;
// How long the two halves of a switch wait for each other. The new sheet waits
// offscreen (so nothing shows), the old one holds still in place; if the other
// half never comes, each falls back to its own plain slide.
const SHEET_HANDOVER_OPEN_WAIT_MS = 160;
const SHEET_HANDOVER_CLOSE_WAIT_MS = 300;

// The sheet's height hold (see HEIGHT GLIDE and the drag): 'full' | 'standard'
// lay it out at that named height, 'px' at --sheet-hold-height. CSS in
// mobilePdfViewer.css; data-sheet-at-rest lifts it for a measurement.
const SHEET_HOLD_ATTR = 'data-sheet-hold';
// While the sheet glides with its bottom edge above where it will rest (a
// settings sheet coming down off the keyboard), paint the sheet's colour under
// it so the page never shows through behind the falling keyboard.
const SHEET_FILL_ATTR = 'data-sheet-fill';

// Every mounted sheet, for the hand-over above.
const sheetRegistry = new Set();
// One "tick" per animation frame: a close and an open in the same tick are one
// switch, not two separate events.
let sheetTick = 0;
let sheetTickArmed = false;
function currentSheetTick() {
  if (!sheetTickArmed && typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
    sheetTickArmed = true;
    window.requestAnimationFrame(() => {
      sheetTick += 1;
      sheetTickArmed = false;
    });
  }
  return sheetTick;
}

// The vertical part of the sheet's React-owned transform (open / close).
function transformY(el) {
  try {
    const transform = el.ownerDocument?.defaultView?.getComputedStyle?.(el).transform;
    if (transform && transform !== 'none') return new DOMMatrixReadOnly(transform).m42 || 0;
  } catch {
    return 0;
  }
  return 0;
}

// The vertical part of the engine's own `translate` (inline or animated).
function translateY(el) {
  const value = el.ownerDocument?.defaultView?.getComputedStyle?.(el).translate;
  if (!value || value === 'none') return 0;
  return parseFloat(String(value).split(' ')[1]) || 0;
}

/*
 * A critically damped spring from `from` to `to`, starting at `velocity`
 * (px/ms, same sign as the motion), sampled into Web Animations keyframes for
 * `translate` (and as plain { y, offset } points). No frame goes below `min`:
 * a held-tall sheet may never rise past Full, or its foot would lift off the
 * dock.
 */
export function springKeyframes(from, to, velocity = 0, { omega = SHEET_SPRING_OMEGA, min = -Infinity } = {}) {
  const w = omega / 1000; // per ms
  const x0 = from - to;
  const v0 = Number.isFinite(velocity) ? velocity : 0;
  const at = (t) => (x0 + (v0 + w * x0) * t) * Math.exp(-w * t);
  const speed = (t) => (v0 - w * (v0 + w * x0) * t) * Math.exp(-w * t);
  const step = 1000 / 60;
  let end = SHEET_SPRING_MIN_MS;
  for (let t = step; t <= SHEET_SPRING_MAX_MS; t += step) {
    end = t;
    if (Math.abs(at(t)) < 0.5 && Math.abs(speed(t)) < 0.05 && t >= SHEET_SPRING_MIN_MS) break;
  }
  const count = Math.max(2, Math.round(end / step));
  const points = [];
  for (let i = 0; i <= count; i += 1) {
    const t = (end * i) / count;
    const y = i === count ? to : Math.max(min, to + at(t));
    points.push({ y: Math.round(y * 100) / 100, offset: i / count });
  }
  const frames = points.map(({ y, offset }) => ({ translate: `0 ${y}px`, offset }));
  return { frames, points, ms: Math.round(end) };
}

// Sheets live in the browser only; useLayoutEffect keeps the parked frame from
// ever painting at translateY(0), but must not warn if this is ever imported
// somewhere without a DOM.
const useSheetLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

/*
 * KAL-461 (a sheet never loses what you typed): closing a sheet - a tap
 * outside, a swipe down, Done, a dock button, another panel taking over -
 * first ends the typing in it. On an iPhone a tap on the dim or a swipe does
 * not take the focus from the field, so a field that saves when you leave it
 * (a Survey Marker's name, a space or region name, a note) never heard that
 * you left: the sheet slid away and the words went with it. Ending the typing
 * here fires the field's own save, the same as tapping Done on the keyboard.
 * Returns true when it ended something.
 */
export function commitTypingIn(container) {
  if (!container || typeof document === 'undefined') return false;
  const active = document.activeElement;
  if (!active || active === document.body || !container.contains?.(active)) return false;
  if (!isKeyboardEditable(active)) return false;
  active.blur();
  return true;
}

function prefersReducedMotion() {
  return (
    typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/*
 * SWIPE DOWN ANYWHERE (owner 2026-09-30, "like Drawboard"): a downward swipe
 * that starts ANYWHERE on a sheet - a row, a button, the header - drags the
 * sheet, not only one that starts on the grab handle. The gesture is read off
 * native listeners on the sheet element (sheetProps.ref) so the move can be
 * preventDefault-ed once the sheet owns it (React's touch props are passive).
 * What it must never break, and how:
 *   - a tap stays a tap: nothing engages until the finger travels SHEET_SLOP_PX,
 *     and a click that follows a real drag is swallowed;
 *   - list scrolling: a pull inside a list that is scrolled down scrolls the
 *     list; the moment the list reaches its top while the finger keeps pulling,
 *     the sheet takes over from there (the hand-over), and the lists do not
 *     rubber-band (overscroll-behavior in mobilePdfViewer.css);
 *   - sideways moves (a horizontal strip, a slider) are never a dismiss;
 *   - a touch that starts on a drag grip, a slider, the focused text field, or
 *     anything that set `touch-action: none` for its own gesture belongs to
 *     that control - a reorder from a grip is never a dismiss.
 * Upward: a pull up that starts outside a scrolling list lifts an expandable
 * sheet toward Full, as the handle always did.
 *
 * OWNER 2026-10-01 ("way smoother"): what made the drag lag was a React render
 * of the whole panel (PDFSidebar, the Survey rail) on every touchmove, and a
 * pull UP that did not move the sheet at all until the finger lifted - then the
 * sheet's height animated, re-laying out every row on every frame. Now a drag
 * writes one `translate` to the sheet per move and nothing else: no React
 * state, no layout. An expandable sheet is laid out at Full for the drag
 * (data-sheet-hold, one layout when the drag takes hold) and pushed down to
 * where it stands, so pulling it up only reveals more of it from behind the
 * dock. The release springs (SETTLE above) and the hold is let go on the last
 * frame, where the held and the resting box coincide on screen.
 */
export const SHEET_SLOP_PX = 8;
// Starts at slope 3, so a close of `ms = 3 * distance / velocity` leaves the
// finger at exactly the velocity it was released with. KAL-969 (Drawboard
// filmed 2026-12-21): a swipe close is gone ~170ms after the finger lifts, so
// the slide is held to 140-200ms; a slow release leaves a little faster than
// the finger, as an iOS sheet does.
export const SHEET_FLING_EASING = 'cubic-bezier(0.2, 0.6, 0.35, 1)';
const SHEET_FLING_MIN_MS = 140;
const SHEET_FLING_MAX_MS = 200;
// A finger that stopped before lifting has no velocity to carry.
const SHEET_VELOCITY_STALE_MS = 90;

// Controls with a drag gesture of their own. A touch that starts on one of
// these (inside the sheet) is theirs, never the sheet's.
const FOREIGN_GESTURE_SELECTOR = [
  '[data-drag-rearrange-handle]',
  '[data-drag-handle]',
  '[aria-roledescription="sortable"]',
  '.mobile-bookmark-grip',
  '[data-sheet-no-drag]',
  'input[type="range"]',
  '[role="slider"]',
].join(',');

const BACKDROP_SELECTOR = '.mobile-pdf-sheet-backdrop, .mobile-pdf-colorpicker-backdrop';

function nowMs(event) {
  return event?.timeStamp || (typeof performance !== 'undefined' ? performance.now() : Date.now());
}

function isForeignGesture(target, sheet) {
  if (!target || !sheet) return true;
  const doc = sheet.ownerDocument;
  if (doc?.body?.classList?.contains('drag-rearrange-dragging')) return true;
  const foreign = target.closest?.(FOREIGN_GESTURE_SELECTOR);
  if (foreign && sheet.contains(foreign)) return true;
  // Moving a finger on the field you are typing in moves the caret.
  if (target === doc?.activeElement && isKeyboardEditable(target)) return true;
  const view = doc?.defaultView;
  for (let el = target; el && el !== sheet; el = el.parentElement) {
    if (el.classList?.contains('mobile-pdf-sheet__handle')) break;
    if (view?.getComputedStyle?.(el).touchAction === 'none') return true;
  }
  return false;
}

function scrollersBetween(target, sheet) {
  const view = sheet?.ownerDocument?.defaultView;
  const list = [];
  for (let el = target; el && el !== sheet; el = el.parentElement) {
    const overflowY = view?.getComputedStyle?.(el).overflowY;
    if ((overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay')
      && el.scrollHeight > el.clientHeight + 1) list.push(el);
  }
  return list;
}

function suppressNextClick(doc) {
  if (!doc) return;
  const until = (typeof performance !== 'undefined' ? performance.now() : Date.now()) + 450;
  const swallow = (event) => {
    doc.removeEventListener('click', swallow, true);
    if ((typeof performance !== 'undefined' ? performance.now() : Date.now()) > until) return;
    event.stopPropagation();
    event.preventDefault();
  };
  doc.addEventListener('click', swallow, true);
  setTimeout(() => doc.removeEventListener('click', swallow, true), 500);
}

/**
 * @param {() => void} onClose  the real collapse/unmount setter; called AFTER
 *                              the slide-down completes (or immediately under
 *                              reduced motion).
 * @param {object} [options]
 * @param {(event: TouchEvent) => boolean} [options.canStartDrag]  extra guard:
 *   return false to keep a touch from ever dragging the sheet.
 * @param {boolean} [options.expandable]  a browse panel: it can be pulled from
 *   Standard up to Full, and rises to Full when you type in it.
 * @param {boolean} [options.fullscreenable]  accepted for older callers; with
 *   two heights an expandable sheet's taller height IS Full.
 * (`pullDownCloses` is gone - owner 2026-10-01: every sheet steps down from
 *   Full to Standard first, like Spaces.)
 * @param {boolean} [options.open]  whether the sheet is currently shown. Drives
 *   the slide-up entrance. Sheets that mount only while open can leave this at
 *   its default; sheets that stay mounted and toggle a collapsed class (the hub
 *   tray, the survey rail) must pass their real open state.
 * @param {string} [options.contentKey]  which panel the sheet shows, for a
 *   sheet that holds several (PDFSidebar). A new key while the sheet is open
 *   fades the new content in (PANEL TO PANEL above); a new key while it is
 *   sliding shut brings it back up.
 *
 * Spread the returned `sheetProps` on the sheet's root element: it attaches
 * the swipe-anywhere gesture and marks the sheet (data-mobile-sheet) for the
 * keyboard rules in mobilePdfViewer.css.
 */
export function useMobileSheetMotion(onClose, options = {}) {
  const { canStartDrag, contentKey, expandable = false, open = true } = options;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const closeTimerRef = useRef(0);
  const requestCloseRef = useRef(null);
  // Bumped per panel-to-panel swap so the content fade restarts (see sheetProps).
  const [swapSeq, setSwapSeq] = useState(0);
  // True while a sheet that took over from another stays open (backdropStyle).
  const [backdropInstant, setBackdropInstant] = useState(false);
  // The MOTION ENGINE (installed with the sheet element, below): drag, settle,
  // height glides - everything that moves the sheet with `translate`.
  const engineRef = useRef(null);
  // This sheet's entry in the hand-over registry. Stable object; its methods
  // are refreshed every render so they always see the latest state setters.
  const registryRef = useRef(null);
  if (!registryRef.current) registryRef.current = { openTick: -1, closeTick: -1, closeFromTop: null };
  const [closing, setClosing] = useState(false);
  // { ms, easing } of a velocity-matched close, or null for the plain slide.
  const [closeMotion, setCloseMotion] = useState(null);
  // 0 Standard | 1 Full. `expanded` / `fullscreen` below are kept as the
  // booleans existing callers read; with two heights both mean "at Full".
  const [detent, setDetent] = useState(SHEET_DETENT_STANDARD);
  const maxDetent = expandable ? SHEET_DETENT_FULL : SHEET_DETENT_STANDARD;
  // null = idle | 'parked' = held offscreen for one frame | 'settling' = sliding up
  const [enterPhase, setEnterPhase] = useState(() => (
    open && !prefersReducedMotion() ? 'parked' : null
  ));
  const wasOpenRef = useRef(open);
  const [sheetEl, setSheetEl] = useState(null);
  const sheetElRef = useRef(null);
  const sheetRef = useCallback((el) => {
    sheetElRef.current = el;
    setSheetEl(el);
  }, []);
  // KAL-461: a sheet taken away without its own close (its owner unmounted
  // it) still ends the typing in it first, while the field is in the page.
  useSheetLayoutEffect(() => () => { commitTypingIn(sheetElRef.current); }, []);
  const gestureRef = useRef({ mode: null });
  // Why the sheet stands taller than it was (WHEN A SHEET CHANGES HEIGHT ON
  // ITS OWN, header): `reasons` holds 'typing' / 'reveal' while they last,
  // `from` the height to settle back to once they are all gone. Empty when the
  // height is the user's own choice.
  const growRef = useRef({ from: null, reasons: new Set() });
  const forgetGrow = () => {
    growRef.current.reasons.clear();
    growRef.current.from = null;
  };
  const setDetentByHand = useCallback((next) => {
    growRef.current.reasons.clear();
    growRef.current.from = null;
    setDetent(next);
  }, []);
  // Grow to Full for `reason`. A sheet already at Full for another of our
  // reasons notes this one too; one the user put at Full is left alone.
  const raiseFor = (reason) => {
    const grow = growRef.current;
    const live = liveRef.current || {};
    if (grow.reasons.size) {
      grow.reasons.add(reason);
      return true;
    }
    if (!live.open || !live.expandable || live.detent >= live.maxDetent) return false;
    grow.from = live.detent;
    grow.reasons.add(reason);
    setDetent(live.maxDetent);
    return true;
  };
  // `reason` is over: once nothing holds the sheet up, back to where it was.
  const lowerFor = (reason) => {
    const grow = growRef.current;
    if (!grow.reasons.delete(reason) || grow.reasons.size) return;
    const { from } = grow;
    grow.from = null;
    // Closing (the tap that closed it also took the focus): it slides off at
    // the height it has, and reopens at Standard anyway.
    if (from === null || liveRef.current?.closing) return;
    setDetent((current) => (current === SHEET_DETENT_FULL ? from : current));
  };

  // PANEL TO PANEL hand-over (see the header). `registry` is this sheet's entry.
  const registry = registryRef.current;
  // Only sheets that report their open state take part (the browse panels and
  // Active users); a sheet that simply mounts over another (the colour sheet
  // over a tool sheet) keeps its own slide.
  const tracksOpen = Object.prototype.hasOwnProperty.call(options, 'open');
  // The old sheet of a swap: gone at once, with no slide, and its real close
  // fires now (its backdrop goes with it, so the dim never doubles or blinks).
  const finishCloseNow = () => {
    commitTypingIn(sheetElRef.current);
    window.clearTimeout(closeTimerRef.current);
    registry.closeTick = -1;
    registry.closeFromTop = null;
    registry.handingOver = false;
    engineRef.current?.reset();
    setClosing(false);
    setCloseMotion(null);
    setDetent(SHEET_DETENT_STANDARD);
    forgetGrow();
    setEnterPhase(null);
    onCloseRef.current?.();
  };
  // The new sheet of a swap: stands in place (no slide), its top edge glides
  // from the old sheet's, and its content fades in.
  const beginSwapIn = (fromTop) => {
    // awaitingHandover stays set until the swap has rendered (the effect on
    // enterPhase below clears it): the swap's own render can land a frame or
    // two after this call, and the backdrop must stay clear until it does.
    registry.openTick = -1;
    setEnterPhase('swap');
    setSwapSeq((n) => n + 1);
    setBackdropInstant(true);
    engineRef.current?.glideFrom(fromTop);
  };
  registry.vanish = finishCloseNow;
  registry.swapIn = beginSwapIn;
  registry.tracksOpen = tracksOpen;
  registry.isOpen = () => liveRef.current?.open !== false;
  registry.isLeaving = () => Boolean(liveRef.current?.closing || registry.handingOver);
  useEffect(() => {
    sheetRegistry.add(registry);
    return () => { sheetRegistry.delete(registry); };
  }, [registry]);
  // A sheet that has just started to open takes over from one that is leaving
  // in this same tick, or is holding still for a hand-over (requestClose with
  // { handover: true }). Otherwise it marks itself: a close in the same tick
  // hands over to it, and while another browse sheet is still up it waits a
  // moment offscreen for that sheet's close (the dock closes the old panel a
  // render or two after it opens the new one).
  const claimSwap = () => {
    if (!tracksOpen || prefersReducedMotion()) return false;
    const tick = currentSheetTick();
    for (const other of sheetRegistry) {
      if (other !== registry && (other.closeTick === tick || other.handingOver)) {
        const fromTop = other.closeFromTop;
        other.vanish?.();
        beginSwapIn(fromTop);
        return true;
      }
    }
    registry.openTick = tick;
    registry.awaitingHandover = [...sheetRegistry].some((other) => (
      other !== registry && other.tracksOpen && other.isOpen?.() && !other.isLeaving?.()
    ));
    return false;
  };

  // A sheet that mounts already open (Active users) can be the new half of a
  // swap too.
  useSheetLayoutEffect(() => {
    if (open) claimSwap();
    // Mount only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A new panel in the same sheet (PANEL TO PANEL): fade the content in. Runs
  // before the open effect below, so wasOpenRef still says whether the sheet
  // was already up before this render.
  const contentKeyRef = useRef(contentKey);
  useSheetLayoutEffect(() => {
    if (contentKeyRef.current === contentKey) return;
    contentKeyRef.current = contentKey;
    if (!open || !wasOpenRef.current || prefersReducedMotion()) return;
    if (closing) {
      // Asked for another panel while this one was sliding shut: stop the
      // close and bring the sheet back up from where it is.
      window.clearTimeout(closeTimerRef.current);
      registry.closeTick = -1;
      registry.closeFromTop = null;
      setClosing(false);
      setCloseMotion(null);
      setEnterPhase('settling');
      return;
    }
    if (enterPhase === null || enterPhase === 'swap') {
      setEnterPhase('swap');
      setSwapSeq((n) => n + 1);
    }
    // Only a key change starts this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contentKey]);

  // Park before paint on the frame the sheet becomes visible, so the entrance
  // always starts from fully offscreen (a passive effect here would let the
  // browser paint one frame at rest first — that was visible as a flash).
  useSheetLayoutEffect(() => {
    if (open === wasOpenRef.current) return;
    wasOpenRef.current = open;
    engineRef.current?.reset();
    forgetGrow();
    if (!open) {
      registry.openTick = -1;
      registry.awaitingHandover = false;
      setEnterPhase(null);
      setBackdropInstant(false);
      return;
    }
    // Replacing a sheet that is leaving in this same tick: take its place.
    if (claimSwap()) return;
    setEnterPhase(prefersReducedMotion() ? null : 'parked');
    // claimSwap reads the registry, not React state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // A sheet that is no longer parked is not waiting for a hand-over any more.
  useSheetLayoutEffect(() => {
    if (enterPhase !== 'parked') registry.awaitingHandover = false;
  }, [enterPhase, registry]);

  // parked -> settling on the next frame (the transition needs a painted start
  // value to animate away from).
  useEffect(() => {
    if (enterPhase !== 'parked') return undefined;
    // Functional: a swap that took over in the meantime must not be undone by
    // a frame callback queued for the slide.
    const toSettling = () => setEnterPhase((phase) => (phase === 'parked' ? 'settling' : phase));
    // Owner 2026-12-08 ("needs to be smoother"): the slide used to wait for
    // the re-render that sets 'settling', so on a busy frame the dim faded in
    // ~100ms before the sheet moved and the sheet then jumped most of the way
    // in one frame. The slide is written onto the sheet in the same frame
    // callback, so it starts on the next paint whatever React is doing; the
    // 'settling' render sets the same values and changes nothing.
    //
    // iOS check (PR 2441): the sheet still showed most of the way up on its
    // first frame. A transition's clock starts when its style is set, and the
    // first frame that lays out the sheet's content can take 100ms+ on a
    // phone, so a slide set before that frame was painted had mostly run by
    // the time anything showed. The slide now starts one frame AFTER the
    // parked frame is on screen (two frame callbacks), from a style that was
    // read first, so all of it is seen.
    const settle = () => {
      const sheet = sheetElRef.current;
      // Still parked (offscreen, no transition): a swap or a close that took
      // over in the meantime has written its own style, which stays.
      const parked = sheet?.style.transform === 'translateY(100%)' && sheet.style.transition === 'none';
      if (parked && !prefersReducedMotion()) {
        // The parked value must be the computed start, or WebKit has no
        // "from" and jumps to the end.
        void sheet.getBoundingClientRect();
        sheet.style.transition = `transform ${SHEET_OPEN_MS}ms ${SHEET_OPEN_EASING}`;
        sheet.style.transform = 'translateY(0)';
      }
      toSettling();
    };
    if (registry.awaitingHandover) {
      // Another browse sheet is still up: give the dock's close of it a moment
      // to arrive and hand over (claimSwap), then slide up on our own.
      const timer = window.setTimeout(() => {
        registry.awaitingHandover = false;
        settle();
      }, SHEET_HANDOVER_OPEN_WAIT_MS);
      return () => window.clearTimeout(timer);
    }
    // The first callback runs before the parked frame paints; the second
    // runs once it has.
    let raf = window.requestAnimationFrame(() => {
      raf = window.requestAnimationFrame(settle);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [enterPhase, registry]);

  // settling -> idle once the slide is done, so a drag right after the entrance
  // tracks the finger 1:1 with no leftover transition. A swap's content fade
  // ends the same way.
  useEffect(() => {
    if (enterPhase !== 'settling' && enterPhase !== 'swap') return undefined;
    const phase = enterPhase;
    const timer = window.setTimeout(
      () => setEnterPhase((current) => (current === phase ? null : current)),
      phase === 'swap' ? SHEET_SWAP_MS : SHEET_OPEN_MS,
    );
    return () => window.clearTimeout(timer);
  }, [enterPhase, swapSeq]);

  /**
   * Slide the sheet off and then fire the real close. Buttons and backdrops
   * call it bare (their click event is ignored); a released drag passes
   * { velocity } so the slide continues at the speed of the flick.
   */
  const requestClose = useCallback((fling) => {
    if (closing || registry.handingOver) return;
    // KAL-461: what you were typing is saved before the sheet goes.
    commitTypingIn(sheetElRef.current);
    // Already down (a dock button closing "whatever is open"): just collapse.
    // Sliding an invisible sheet would only delay the close and would read as
    // a leaving sheet to a swap in the same tick.
    if (!open) {
      onClose?.();
      return;
    }
    if (prefersReducedMotion()) {
      engineRef.current?.reset();
      setDetent(SHEET_DETENT_STANDARD);
      forgetGrow();
      onClose?.();
      return;
    }
    const sheet = sheetElRef.current;
    const tick = currentSheetTick();
    // A released drag passes { velocity }; a dock switch may pass
    // { handover: true }; buttons pass their click event (ignored).
    const dragged = typeof fling?.velocity === 'number';
    if (!dragged && tracksOpen) {
      // Another sheet is opening right now: hand over to it (PANEL TO PANEL)
      // instead of sliding down under it.
      for (const other of sheetRegistry) {
        if (other !== registry && other.isOpen?.()
          && (other.openTick === tick || other.awaitingHandover)) {
          const fromTop = sheet?.getBoundingClientRect?.().top ?? null;
          finishCloseNow();
          other.swapIn?.(fromTop);
          return;
        }
      }
      registry.closeTick = tick;
      registry.closeFromTop = sheet?.getBoundingClientRect?.().top ?? null;
      if (fling?.handover === true) {
        // The caller is opening another panel that has not rendered yet: hold
        // still in place until it takes over (claimSwap), or slide down after
        // a moment if it never does.
        registry.handingOver = true;
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = window.setTimeout(() => {
          registry.handingOver = false;
          requestCloseRef.current?.();
        }, SHEET_HANDOVER_CLOSE_WAIT_MS);
        return;
      }
    }
    let motion = null;
    const velocity = typeof fling?.velocity === 'number' ? fling.velocity : 0;
    // The close slides the sheet by its own laid-out height (translateY(100%)
    // on top of wherever the drag left it).
    const height = sheet?.offsetHeight || 0;
    if (velocity > 0 && height > 0) {
      const ms = Math.round(Math.min(SHEET_FLING_MAX_MS, Math.max(
        SHEET_FLING_MIN_MS,
        (3 * height) / Math.max(velocity, 0.5),
      )));
      motion = { ms, easing: SHEET_FLING_EASING };
    }
    // keep the sheet mounted + slide it down, then fire the real close
    engineRef.current?.stopForClose();
    setEnterPhase(null);
    setCloseMotion(motion);
    setClosing(true);
    window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = window.setTimeout(() => {
      registry.closeTick = -1;
      registry.closeFromTop = null;
      engineRef.current?.reset();
      setClosing(false);
      setCloseMotion(null);
      setDetent(SHEET_DETENT_STANDARD);
      forgetGrow();
      onClose?.();
    }, motion ? motion.ms + (SHEET_CLOSE_UNMOUNT_MS - SHEET_CLOSE_MS) : SHEET_CLOSE_UNMOUNT_MS);
    // finishCloseNow / registry only touch refs and state setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closing, onClose, open, tracksOpen]);
  requestCloseRef.current = requestClose;

  /*
   * Where a released drag goes. `drag` is the engine's record of the drag:
   * the start height, the resting tops of Standard / Full, and where the top
   * edge is now. Returns 'close' or a detent.
   */
  const chooseRelease = useCallback((drag, vy) => {
    const restTop = drag.start === SHEET_DETENT_FULL ? drag.topFull : drag.topStandard;
    const travel = drag.top - restTop; // + is down
    // From Full a pull down (even a hard flick) only steps down to Standard;
    // the next one closes (owner 2026-10-01, every sheet like Spaces).
    const canClose = !expandable || drag.start === SHEET_DETENT_STANDARD;
    const pushedBack = vy < -0.25;
    if (canClose && travel > 0 && !pushedBack && (travel > SHEET_DISMISS_DY || vy > SHEET_DISMISS_VY)) return 'close';
    if (!expandable) return SHEET_DETENT_STANDARD;
    if (-vy > SHEET_DISMISS_VY) return SHEET_DETENT_FULL;
    if (vy > SHEET_DISMISS_VY) return SHEET_DETENT_STANDARD;
    // Nearest height to where the throw is heading.
    const projected = drag.top + Math.max(-3, Math.min(3, vy)) * SHEET_PROJECT_MS;
    return Math.abs(projected - drag.topFull) < Math.abs(projected - drag.topStandard)
      ? SHEET_DETENT_FULL
      : SHEET_DETENT_STANDARD;
  }, [expandable]);

  const release = useCallback((vy, cancelled) => {
    const engine = engineRef.current;
    const drag = engine?.dragState();
    if (!engine || !drag) return;
    // You moved the sheet yourself: it stays where you put it after typing.
    if (Math.abs(drag.top - drag.startTop) >= 1) forgetGrow();
    const choice = cancelled ? drag.start : chooseRelease(drag, vy);
    if (choice === 'close') {
      engine.endDragForClose();
      requestClose({ velocity: vy });
      return;
    }
    if (choice !== detent) setDetent(choice);
    engine.settle(choice, cancelled ? 0 : vy);
  }, [chooseRelease, detent, requestClose]);

  // Everything the native listeners read, fresh every render.
  const liveRef = useRef(null);
  liveRef.current = { canStartDrag, closing, detent, enterPhase, expandable, maxDetent, open, release };

  // ---------------------------------------------------------------- the gesture
  useEffect(() => {
    const sheet = sheetEl;
    if (!sheet) return undefined;
    const g = gestureRef.current;

    const onTouchStart = (event) => {
      const live = liveRef.current;
      g.mode = null;
      if (live.closing || event.touches?.length !== 1) return;
      if (typeof live.canStartDrag === 'function' && !live.canStartDrag(event)) return;
      if (isForeignGesture(event.target, sheet)) return;
      const touch = event.touches[0];
      g.mode = 'pending';
      g.x0 = touch.clientX;
      g.y0 = touch.clientY;
      g.anchorY = touch.clientY;
      g.lastY = touch.clientY;
      g.lastT = nowMs(event);
      g.vy = 0;
      g.scrollers = scrollersBetween(event.target, sheet);
    };

    const engage = (y) => {
      g.mode = 'drag';
      g.anchorY = y;
      engineRef.current?.beginDrag();
      // A grab during the entrance takes over immediately (the engine has
      // already folded the entrance's transform into its own translate).
      if (liveRef.current.enterPhase) setEnterPhase(null);
    };

    const onTouchMove = (event) => {
      if (!g.mode || g.mode === 'ignore') return;
      // A press held on a page card became a reorder (Pages sheet: the card
      // lifts after a still hold): from here on the finger is the drag's.
      if (g.mode !== 'drag' && sheet.ownerDocument?.body?.classList?.contains('drag-rearrange-dragging')) {
        g.mode = 'ignore';
        return;
      }
      const touch = event.touches?.[0];
      if (!touch) return;
      const live = liveRef.current;
      const y = touch.clientY;
      const prevY = g.lastY;
      const now = nowMs(event);
      const rawDt = now - g.lastT;
      if (rawDt > 0) {
        const dt = Math.max(rawDt, 8);
        g.vy = (0.7 * ((y - prevY) / dt)) + (0.3 * g.vy);
      }
      g.lastY = y;
      g.lastT = now;

      if (g.mode === 'pending') {
        const dx = touch.clientX - g.x0;
        const dy = y - g.y0;
        if (Math.abs(dx) < SHEET_SLOP_PX && Math.abs(dy) < SHEET_SLOP_PX) return;
        if (Math.abs(dx) > Math.abs(dy)) {
          g.mode = 'ignore';
          return;
        }
        if (dy > 0) {
          if (g.scrollers.some((el) => el.scrollTop > 0)) {
            g.mode = 'watch';
            return;
          }
        } else if (!(live.expandable && live.detent < live.maxDetent && g.scrollers.length === 0)) {
          g.mode = 'ignore';
          return;
        }
        // Anchor just past the slop threshold so a slow pull does not jump AND
        // a fast or coarse first move keeps its full travel (#1768).
        engage(g.y0 + (Math.sign(dy) * SHEET_SLOP_PX));
      }

      if (g.mode === 'watch') {
        // The hand-over: the list has reached its top and the finger is still
        // pulling down - from here on the sheet follows it.
        if (y > prevY && g.scrollers.every((el) => el.scrollTop <= 0)) engage(y);
        else return;
      }

      if (event.cancelable) event.preventDefault();
      engineRef.current?.dragBy(y - g.anchorY);
    };

    const onTouchEnd = (event) => {
      const mode = g.mode;
      g.mode = null;
      if (mode !== 'drag') return;
      const vy = nowMs(event) - g.lastT > SHEET_VELOCITY_STALE_MS ? 0 : g.vy;
      suppressNextClick(sheet.ownerDocument);
      liveRef.current.release(vy, event.type === 'touchcancel');
    };

    // Mouse / pen drags on the grab handle (desktop narrow viewport or pointer
    // emulation without touch events): capture the pointer so dragging past the
    // narrow 20px handle never drops the gesture (#1768). Touch pointers stay on
    // the native touch listeners above so they are never double-handled.
    let activePointerId = null;
    const onPointerDown = (event) => {
      if (event.pointerType === 'touch' || event.button !== 0) return;
      const handle = event.target?.closest?.('.mobile-pdf-sheet__handle');
      if (!handle || !sheet.contains(handle)) return;
      const live = liveRef.current;
      g.mode = null;
      if (live.closing) return;
      if (typeof live.canStartDrag === 'function' && !live.canStartDrag(event)) return;
      activePointerId = event.pointerId;
      g.mode = 'pending';
      g.x0 = event.clientX;
      g.y0 = event.clientY;
      g.anchorY = event.clientY;
      g.lastY = event.clientY;
      g.lastT = nowMs(event);
      g.vy = 0;
      g.scrollers = [];
      try { sheet.setPointerCapture?.(event.pointerId); } catch { /* synthetic events may lack capture */ }
    };
    const onPointerMove = (event) => {
      if (activePointerId === null || event.pointerId !== activePointerId) return;
      if (!g.mode || g.mode === 'ignore') return;
      const live = liveRef.current;
      const y = event.clientY;
      const prevY = g.lastY;
      const now = nowMs(event);
      const rawDt = now - g.lastT;
      if (rawDt > 0) {
        const dt = Math.max(rawDt, 8);
        g.vy = (0.7 * ((y - prevY) / dt)) + (0.3 * g.vy);
      }
      g.lastY = y;
      g.lastT = now;

      if (g.mode === 'pending') {
        const dx = event.clientX - g.x0;
        const dy = y - g.y0;
        if (Math.abs(dx) < SHEET_SLOP_PX && Math.abs(dy) < SHEET_SLOP_PX) return;
        if (Math.abs(dx) > Math.abs(dy)) {
          g.mode = 'ignore';
          return;
        }
        if (dy < 0 && !(live.expandable && live.detent < live.maxDetent)) {
          g.mode = 'ignore';
          return;
        }
        engage(g.y0 + (Math.sign(dy) * SHEET_SLOP_PX));
      }

      if (event.cancelable) event.preventDefault();
      engineRef.current?.dragBy(y - g.anchorY);
    };
    const onPointerEnd = (event) => {
      if (activePointerId === null || event.pointerId !== activePointerId) return;
      const pointerId = activePointerId;
      activePointerId = null;
      try { if (sheet.hasPointerCapture?.(pointerId)) sheet.releasePointerCapture?.(pointerId); } catch { /* ignore */ }
      const mode = g.mode;
      g.mode = null;
      if (mode !== 'drag') return;
      const vy = nowMs(event) - g.lastT > SHEET_VELOCITY_STALE_MS ? 0 : g.vy;
      suppressNextClick(sheet.ownerDocument);
      liveRef.current.release(vy, event.type === 'pointercancel');
    };

    // Owner 2026-09-30: start typing in a browse sheet and it rises to Full, so
    // the field and its list sit in all the room left above the keyboard
    // (keyboardViewport.js scrolls the field into view).
    const onFocusIn = (event) => {
      if (!isKeyboardEditable(event.target)) return;
      raiseFor('typing');
    };
    // ...and once you are done typing (focus left every field in the sheet),
    // it settles back to the height it had, unless you moved it meanwhile or
    // something you opened still needs the room (lowerFor).
    let focusOutFrame = 0;
    const onFocusOut = () => {
      if (!growRef.current.reasons.has('typing')) return;
      window.cancelAnimationFrame(focusOutFrame);
      focusOutFrame = window.requestAnimationFrame(() => {
        const active = sheet.ownerDocument?.activeElement;
        if (sheet.contains(active) && isKeyboardEditable(active)) return;
        lowerFor('typing');
      });
    };

    // REVEAL (WHEN A SHEET CHANGES HEIGHT ON ITS OWN, header). Measured two
    // frames after the call, once what was opened is laid out (and after a
    // panel's own scroll-into-place for it, which runs in the next frame).
    let revealFrame = 0;
    const view = sheet.ownerDocument?.defaultView;
    const scrollerOf = (el) => {
      for (let node = el?.parentElement; node && node !== sheet; node = node.parentElement) {
        const overflowY = view?.getComputedStyle?.(node).overflowY;
        if (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') return node;
      }
      return null;
    };
    // The lowest the list's visible part can reach: a list sized by its
    // content (the Survey list) grows into the empty space under it before it
    // scrolls, so it is measured stretched (flex-grow, undone before paint).
    const listBand = (scroller) => {
      const kept = scroller.scrollTop;
      const held = [];
      for (let node = scroller; node && node !== sheet; node = node.parentElement) {
        held.push([node, node.style.flexGrow]);
        node.style.flexGrow = '1';
      }
      try {
        const rect = scroller.getBoundingClientRect();
        return { top: rect.top, bottom: rect.bottom, clientHeight: scroller.clientHeight };
      } finally {
        held.forEach(([node, value]) => { node.style.flexGrow = value; });
        if (scroller.scrollTop !== kept) scroller.scrollTop = kept;
      }
    };
    const measureReveal = (detail) => {
      const live = liveRef.current || {};
      const { block } = detail;
      if (!live.open || live.closing || !block?.isConnected || !sheet.contains(block)) return;
      const engine = engineRef.current;
      if (!engine || engine.dragState()) return;
      const anchor = detail.anchor?.isConnected ? detail.anchor : block;
      const scroller = scrollerOf(block);
      const canGrow = live.expandable && live.detent < live.maxDetent;
      // Read first: it lays the sheet out at both heights for a moment, and a
      // list that fits at Full is scrolled back to its top by the browser
      // while it does - put the list back where it was, before any paint.
      const keptScroll = scroller?.scrollTop ?? 0;
      const fullGain = canGrow ? engine.fullGain() : 0;
      if (scroller && scroller.scrollTop !== keptScroll) scroller.scrollTop = keptScroll;
      const sheetRect = sheet.getBoundingClientRect();
      const blockRect = block.getBoundingClientRect();
      // A block that is still unfolding (an expand animation) is measured at
      // the height it is unfolding to.
      // That covers a block clipping its own content and any part of it that
      // runs a measured-height slide (an inline px height while it unfolds,
      // e.g. the Survey Marker body).
      let growth = Math.max(0, block.scrollHeight - blockRect.height);
      block.querySelectorAll?.('[style*="height"]').forEach((el) => {
        const h = el.style.height;
        if (!h || h === 'auto' || !h.endsWith('px')) return;
        growth += Math.max(0, el.scrollHeight - el.clientHeight);
      });
      const band = scroller ? listBand(scroller) : { top: sheetRect.top, bottom: sheetRect.bottom, clientHeight: 0 };
      let viewBottom = Math.min(band.bottom, sheetRect.bottom);
      const root = sheet.ownerDocument.documentElement;
      if (root.getAttribute('data-keyboard-open') === 'true') {
        const inset = parseFloat(root.style.getPropertyValue('--keyboard-inset')) || 0;
        if (inset > 0) viewBottom = Math.min(viewBottom, view.innerHeight - inset);
      }
      const plan = planSheetReveal({
        viewTop: Math.max(band.top, sheetRect.top),
        viewBottom,
        anchorTop: anchor.getBoundingClientRect().top,
        blockBottom: blockRect.bottom + growth,
        scrollRoom: scroller ? scroller.scrollHeight + growth - band.clientHeight - scroller.scrollTop : 0,
        fullGain,
      });
      if (plan.grow) raiseFor('reveal');
      if (!plan.scrollBy || !scroller || detail.scroll === false) return;
      // Grown: the list scrolls once the sheet has its Full box (until then
      // the list could not scroll that far).
      let waits = 0;
      const scrollList = () => {
        if (plan.grow && !sheet.classList.contains('is-fullscreen') && waits < 12) {
          waits += 1;
          revealFrame = window.requestAnimationFrame(scrollList);
          return;
        }
        const top = scroller.scrollTop + plan.scrollBy;
        if (typeof scroller.scrollTo === 'function' && !prefersReducedMotion()) scroller.scrollTo({ top, behavior: 'smooth' });
        else scroller.scrollTop = top;
      };
      scrollList();
    };
    const onReveal = (event) => {
      const detail = event.detail || {};
      event.stopPropagation();
      window.cancelAnimationFrame(revealFrame);
      if (detail.end) {
        lowerFor('reveal');
        return;
      }
      revealFrame = window.requestAnimationFrame(() => {
        revealFrame = window.requestAnimationFrame(() => measureReveal(detail));
      });
    };

    sheet.addEventListener('touchstart', onTouchStart, { passive: true });
    sheet.addEventListener('touchmove', onTouchMove, { passive: false });
    sheet.addEventListener('touchend', onTouchEnd);
    sheet.addEventListener('touchcancel', onTouchEnd);
    sheet.addEventListener('pointerdown', onPointerDown);
    sheet.addEventListener('pointermove', onPointerMove);
    sheet.addEventListener('pointerup', onPointerEnd);
    sheet.addEventListener('pointercancel', onPointerEnd);
    sheet.addEventListener('focusin', onFocusIn);
    sheet.addEventListener('focusout', onFocusOut);
    sheet.addEventListener(SHEET_REVEAL_EVENT, onReveal);
    return () => {
      window.cancelAnimationFrame(focusOutFrame);
      window.cancelAnimationFrame(revealFrame);
      sheet.removeEventListener(SHEET_REVEAL_EVENT, onReveal);
      sheet.removeEventListener('focusout', onFocusOut);
      sheet.removeEventListener('touchstart', onTouchStart, { passive: true });
      sheet.removeEventListener('touchmove', onTouchMove, { passive: false });
      sheet.removeEventListener('touchend', onTouchEnd);
      sheet.removeEventListener('touchcancel', onTouchEnd);
      sheet.removeEventListener('pointerdown', onPointerDown);
      sheet.removeEventListener('pointermove', onPointerMove);
      sheet.removeEventListener('pointerup', onPointerEnd);
      sheet.removeEventListener('pointercancel', onPointerEnd);
      sheet.removeEventListener('focusin', onFocusIn);
      activePointerId = null;
      g.mode = null;
    };
  }, [sheetEl]);

  /*
   * ------------------------------------------------------------ MOTION ENGINE
   * Owns the sheet's `translate` (never `transform`, which is React's open /
   * close slide - the two add up), the height hold, the backdrop's dim during a
   * drag, and the keyboard padding of an expandable sheet. All of it is
   * written straight to the elements: a drag frame costs one style write and a
   * composite, never a React render or a layout.
   *
   * `box` is the laid-out box the current translate is measured from - the
   * resting box when idle - so a glide that starts while another runs picks
   * up from where the top edge is on screen.
   */
  useEffect(() => {
    const el = sheetEl;
    const doc = el?.ownerDocument;
    const view = doc?.defaultView;
    if (!el || !view) {
      engineRef.current = null;
      return undefined;
    }
    const root = doc.documentElement;
    const canAnimate = typeof el.animate === 'function';
    let mode = 'idle'; // 'idle' | 'glide' | 'drag' | 'settle'
    let anim = null;
    let box = null;
    let drag = null;
    let backdrop = null;
    let backdropAnim = null;
    let finishFrame = 0;
    let pinned = [];
    let pinnedAnims = [];
    let signature = '';
    let keyboardSignature = '';

    // The laid-out box, ignoring every transform and translate (offset* are
    // layout values; a fixed sheet's offsetTop is its distance from the top of
    // the viewport).
    const layoutBox = () => {
      const top = el.offsetTop;
      const height = el.offsetHeight;
      return { top, bottom: top + height, height };
    };
    const withHold = (hold, read) => {
      const previous = el.getAttribute(SHEET_HOLD_ATTR);
      if (hold) el.setAttribute(SHEET_HOLD_ATTR, hold);
      else el.removeAttribute(SHEET_HOLD_ATTR);
      try { return read(); } finally {
        if (previous) el.setAttribute(SHEET_HOLD_ATTR, previous);
        else el.removeAttribute(SHEET_HOLD_ATTR);
      }
    };
    const naturalBox = () => withHold(null, layoutBox);
    const setHold = (hold, px) => {
      if (hold === 'px') el.style.setProperty('--sheet-hold-height', `${px}px`);
      else el.style.removeProperty('--sheet-hold-height');
      if (hold) el.setAttribute(SHEET_HOLD_ATTR, hold);
      else el.removeAttribute(SHEET_HOLD_ATTR);
    };
    const setTranslate = (y) => {
      el.style.translate = Math.abs(y) < 0.01 ? '' : `0 ${Math.round(y * 100) / 100}px`;
    };
    // Where the top / bottom edges are on screen, leaving out React's
    // open / close transform.
    const visibleBox = () => {
      const base = box || layoutBox();
      const ty = translateY(el);
      return { top: base.top + ty, bottom: base.bottom + ty };
    };
    /*
     * BOTTOM BARS. While the sheet is laid out taller than it shows (a held
     * drag, a glide), its foot is down behind the dock - and so is anything
     * pinned to its bottom edge (the Pages "+ Add / Paste / Select" bar). Such
     * a bar is found once per motion (a full-width element, not in a list,
     * ending on the sheet's content bottom) and carried back up by the amount
     * the sheet hangs below its foot, so it stays exactly where it stood.
     */
    const findPinned = () => {
      const rect = el.getBoundingClientRect();
      const computed = view.getComputedStyle(el);
      const contentBottom = rect.bottom - (parseFloat(computed.paddingBottom) || 0) - (parseFloat(computed.borderBottomWidth) || 0);
      const found = [];
      const visit = (node, depth) => {
        for (const child of node.children) {
          const r = child.getBoundingClientRect();
          if (!r.height || r.bottom < contentBottom - 1.5 || r.top >= contentBottom) continue;
          const overflowY = view.getComputedStyle(child).overflowY;
          if (overflowY === 'auto' || overflowY === 'scroll') continue;
          if (Math.abs(r.bottom - contentBottom) < 1.5 && r.height < 120 && r.width > rect.width * 0.5) {
            found.push(child);
          } else if (depth < 5) {
            visit(child, depth + 1);
          }
        }
      };
      visit(el, 0);
      return found;
    };
    const setPinned = (y) => {
      pinned.forEach((bar) => { bar.style.translate = y > 0.01 ? `0 ${-Math.round(y * 100) / 100}px` : ''; });
    };
    const clearPinned = () => {
      pinnedAnims.forEach((a) => a.cancel());
      pinnedAnims = [];
      pinned.forEach((bar) => bar.style.removeProperty('translate'));
      pinned = [];
    };
    const stopAnim = () => {
      pinnedAnims.forEach((a) => a.cancel());
      pinnedAnims = [];
      if (!anim) return;
      const done = anim;
      anim = null;
      done.onfinish = null;
      done.cancel();
    };
    const findBackdrop = () => {
      const prev = el.previousElementSibling;
      return prev?.matches?.(BACKDROP_SELECTOR) ? prev : null;
    };
    const clearBackdrop = () => {
      backdropAnim?.cancel();
      backdropAnim = null;
      if (backdrop) {
        backdrop.style.removeProperty('opacity');
        backdrop.style.removeProperty('transition');
      }
      backdrop = null;
    };
    // Back to rest: no translate, no hold, no fill.
    const settleToRest = () => {
      window.cancelAnimationFrame(finishFrame);
      finishFrame = 0;
      stopAnim();
      clearPinned();
      setHold(null);
      setTranslate(0);
      el.removeAttribute(SHEET_FILL_ATTR);
      mode = 'idle';
      drag = null;
      box = naturalBox();
    };

    // A translate run through `points` ([{ y, offset }], y against the
    // laid-out box) - the sheet, and its bottom bars counter to it; `done`
    // runs on the last frame.
    const run = (points, ms, easing, done) => {
      stopAnim();
      if (!canAnimate || ms <= 0) {
        done();
        return;
      }
      const at = (y) => `0 ${Math.round(y * 100) / 100}px`;
      const next = el.animate(points.map(({ y, offset }) => ({ translate: at(y), offset })), { duration: ms, easing, fill: 'forwards' });
      setTranslate(0);
      if (pinned.length && points.some(({ y }) => y > 0.01)) {
        const counter = points.map(({ y, offset }) => ({ translate: at(-Math.max(0, y)), offset }));
        pinnedAnims = pinned.map((bar) => bar.animate(counter, { duration: ms, easing, fill: 'forwards' }));
        setPinned(0);
      }
      anim = next;
      next.onfinish = () => {
        if (anim !== next) return;
        done();
      };
    };

    // HEIGHT GLIDE (see the header): from the edges on screen now to the
    // resting box the sheet's CSS gives it now.
    const glide = (from, natural, timing) => {
      window.cancelAnimationFrame(finishFrame);
      // Already gliding: the new glide continues the motion; from rest it
      // starts at the curve's own beginning (keyboardFollowFrames).
      const fromRest = !anim;
      stopAnim();
      if (!from || !natural
        || (Math.abs(from.top - natural.top) < 1 && Math.abs(from.bottom - natural.bottom) < 1)) {
        settleToRest();
        return;
      }
      const fromHeight = from.bottom - from.top;
      // Getting shorter: keep the old height for the slide, so the foot of the
      // sheet stays down on the dock (or behind the keyboard) the whole way.
      const hold = natural.height < fromHeight - 0.5;
      setHold(hold ? 'px' : null, fromHeight);
      const base = hold
        ? { top: natural.bottom - fromHeight, bottom: natural.bottom, height: fromHeight }
        : natural;
      box = base;
      const y0 = from.top - base.top;
      const y1 = natural.top - base.top;
      if (from.bottom < natural.bottom - 1) el.setAttribute(SHEET_FILL_ATTR, '');
      else el.removeAttribute(SHEET_FILL_ATTR);
      mode = 'glide';
      clearPinned();
      pinned = findPinned();
      // While the keyboard moves, every glide rides ITS clock (one clock for
      // the keyboard, the sheets and the lists - keyboardViewport.js): from
      // where the top edge is now to rest, landing with the keyboard. A
      // correction of the keyboard's height mid-way starts here again from
      // the edge's current place, so it bends the motion instead of adding a
      // second one.
      const follow = timing.keyboard ? keyboardFollowFrames(y0, y1, view.performance.now(), { fromRest }) : null;
      if (follow) {
        run(follow.points, follow.ms, follow.easing, settleToRest);
        return;
      }
      run(
        [{ y: y0, offset: 0 }, { y: y1, offset: 1 }],
        timing.ms,
        timing.easing,
        settleToRest,
      );
    };

    const readKeyboardSignature = () => `${root.getAttribute('data-keyboard-open') || ''}|${root.style.getPropertyValue('--keyboard-inset')}`;
    const readSignature = () => [
      el.className,
      el.style.getPropertyValue('--mobile-sheet-height'),
      readKeyboardSignature(),
    ].join('|');

    // KEYBOARD (mobilePdfViewer.css, keyboardViewport.js): an expandable
    // sheet does not move for the keyboard at all - the keyboard slides over
    // its lower part and its lists get scroll room at their end, so nothing
    // in it is laid out again per frame. A one-height sheet stands on the
    // keyboard: its box lands at once and the glide below carries it there.
    const handle = (source) => {
      if (source === 'resize' && (anim || mode === 'drag')) return; // our own hold
      const nextSignature = readSignature();
      if (source === 'mutation' && nextSignature === signature) return;
      signature = nextSignature;
      const nextKeyboard = readKeyboardSignature();
      const keyboardMoved = nextKeyboard !== keyboardSignature;
      keyboardSignature = nextKeyboard;
      // A drag or its settle owns the sheet; it lets go of the hold itself.
      if (mode === 'drag' || mode === 'settle') return;
      const live = liveRef.current || {};
      // Sliding shut: the close carries the sheet from where it is, at the
      // height it had (a field losing focus to the tap that closes it must
      // not drop a Full sheet to Standard under the slide).
      if (live.closing) {
        const was = box;
        const now = naturalBox();
        if (was && now.height < was.height - 0.5) {
          setHold('px', was.height);
          box = layoutBox();
        }
        return;
      }
      if (!live.open || live.enterPhase === 'parked' || prefersReducedMotion()) {
        settleToRest();
        return;
      }
      const from = visibleBox();
      const natural = naturalBox();
      if (from.bottom - from.top < 1 || natural.height < 1) {
        settleToRest();
        return;
      }
      // Anything that changes while the keyboard moves was caused by it (the
      // lift, a browse panel rising to Full as you start typing, settling
      // back as you finish): it all goes on the keyboard's clock.
      const timing = keyboardMoved || keyboardClockRunning(view.performance.now())
        ? { ms: KEYBOARD_MOTION_MS, easing: KEYBOARD_MOTION_EASING, keyboard: true }
        : { ms: SHEET_RESIZE_MS, easing: SHEET_RESIZE_EASING };
      glide(from, natural, timing);
    };

    const engine = {
      // PANEL TO PANEL: stand where the old sheet's top edge was, then glide.
      glideFrom: (fromTop) => {
        signature = readSignature();
        const natural = naturalBox();
        if (typeof fromTop !== 'number' || prefersReducedMotion()) {
          settleToRest();
          return;
        }
        glide({ top: fromTop, bottom: natural.bottom }, natural, { ms: SHEET_RESIZE_MS, easing: SHEET_RESIZE_EASING });
      },

      // The finger took the sheet. Everything on screen stays exactly where
      // it is: a running glide / settle / entrance is folded into one
      // translate, and an expandable sheet is laid out at Full and pushed down
      // to where it stands.
      beginDrag: () => {
        window.cancelAnimationFrame(finishFrame);
        finishFrame = 0;
        const live = liveRef.current || {};
        const visualTop = el.getBoundingClientRect().top;
        stopAnim();
        clearBackdrop();
        // React's entrance transform, if a grab lands mid-slide.
        el.style.transition = 'none';
        el.style.transform = 'none';
        el.removeAttribute(SHEET_FILL_ATTR);
        const start = live.detent === SHEET_DETENT_FULL ? SHEET_DETENT_FULL : SHEET_DETENT_STANDARD;
        let topStandard;
        let topFull;
        if (live.expandable) {
          topStandard = withHold('standard', layoutBox).top;
          topFull = withHold('full', layoutBox).top;
          setHold('full');
        } else {
          setHold(null);
          topStandard = layoutBox().top;
          topFull = topStandard;
        }
        box = layoutBox();
        const startY = visualTop - box.top;
        setTranslate(startY);
        clearPinned();
        pinned = findPinned();
        setPinned(startY);
        backdrop = findBackdrop();
        if (backdrop) backdrop.style.transition = 'none';
        drag = { start, startY, y: startY, top: visualTop, startTop: visualTop, topStandard, topFull };
        mode = 'drag';
      },

      // Follow the finger: `dy` px from where the drag took hold. Never above
      // the tallest resting top (the foot would lift off the dock).
      dragBy: (dy) => {
        if (mode !== 'drag' || !drag) return;
        const y = Math.max(0, drag.startY + dy);
        drag.y = y;
        drag.top = box.top + y;
        setTranslate(y);
        setPinned(y);
        if (backdrop) {
          // The dim lightens as the sheet heads off the bottom from
          // Standard, the last height before closed.
          const from = drag.topStandard;
          const span = Math.max(1, box.bottom - from);
          const opacity = Math.max(0, Math.min(1, 1 - ((drag.top - from) / span)));
          backdrop.style.opacity = String(Math.round(opacity * 1000) / 1000);
        }
      },

      dragState: () => (mode === 'drag' && drag ? { ...drag } : null),

      // How much taller an expandable sheet stands at Full than at Standard
      // (REVEAL). Read with the named holds, like a drag does.
      fullGain: () => {
        if (mode === 'drag') return 0;
        const standard = withHold('standard', layoutBox);
        const full = withHold('full', layoutBox);
        return Math.max(0, standard.top - full.top);
      },

      // Released toward a height: spring there from the finger's speed, then
      // let go of the hold on the frame where both boxes coincide.
      settle: (target, velocity) => {
        if (!drag) return;
        const targetTop = target === SHEET_DETENT_FULL ? drag.topFull : drag.topStandard;
        const fromY = drag.y;
        const toY = targetTop - box.top;
        const fade = backdrop;
        backdrop = null;
        drag = null;
        mode = 'settle';
        // The detent's class / --mobile-sheet-height must have landed before
        // the hold goes, or the sheet would show its old height for a frame.
        const wantsFull = target === SHEET_DETENT_FULL;
        let waits = 0;
        const finish = () => {
          const isFull = el.classList.contains('is-fullscreen');
          if (liveRef.current?.expandable && isFull !== wantsFull && waits < 12) {
            waits += 1;
            finishFrame = window.requestAnimationFrame(finish);
            return;
          }
          settleToRest();
          signature = readSignature();
        };
        if (fade) {
          const opacity = parseFloat(fade.style.opacity);
          fade.style.removeProperty('opacity');
          fade.style.removeProperty('transition');
          if (canAnimate && Number.isFinite(opacity) && opacity < 0.999 && !prefersReducedMotion()) {
            backdropAnim = fade.animate([{ opacity }, { opacity: 1 }], { duration: 260, easing: SHEET_OPEN_EASING });
          }
        }
        if (prefersReducedMotion()) {
          finish();
          return;
        }
        // Never above the box's own top: that would lift its foot off the dock.
        const { points, ms } = springKeyframes(fromY, toY, velocity, { min: 0 });
        run(points, ms, 'linear', finish);
      },

      // A released drag that closes the sheet: React's close slide takes it
      // from here, on top of where the finger left it (translate stays).
      endDragForClose: () => {
        drag = null;
        mode = 'settle';
        if (backdrop) {
          backdrop.style.removeProperty('transition');
          backdrop = null;
        }
      },
      // Any close: stop gliding where the sheet is; the close slide carries it.
      stopForClose: () => {
        if (mode === 'glide' && anim) {
          const ty = translateY(el);
          stopAnim();
          setTranslate(ty);
          setPinned(ty);
        }
        el.removeAttribute(SHEET_FILL_ATTR);
      },
      // The sheet closed or (re)opened: nothing of the engine may linger.
      reset: () => {
        clearBackdrop();
        settleToRest();
        signature = readSignature();
        keyboardSignature = readKeyboardSignature();
      },
    };
    engineRef.current = engine;

    signature = readSignature();
    keyboardSignature = readKeyboardSignature();
    box = naturalBox();
    const mutations = new MutationObserver(() => handle('mutation'));
    mutations.observe(el, { attributes: true, attributeFilter: ['class', 'style'] });
    mutations.observe(root, { attributes: true, attributeFilter: ['class', 'style', 'data-keyboard-open'] });
    // border-box: only the sheet's own box counts as a resize.
    const resizes = typeof ResizeObserver === 'function' ? new ResizeObserver(() => handle('resize')) : null;
    resizes?.observe(el, { box: 'border-box' });
    return () => {
      mutations.disconnect();
      resizes?.disconnect();
      window.cancelAnimationFrame(finishFrame);
      clearBackdrop();
      stopAnim();
      setHold(null);
      setTranslate(0);
      el.removeAttribute(SHEET_FILL_ATTR);
      if (engineRef.current === engine) engineRef.current = null;
    };
  }, [sheetEl]);

  // Merge into the sheet element's inline style: React's part of the motion is
  // the open / close slide, transform + transition only, so it never
  // invalidates layout for the pdf.js render. (Drag, settle and height glides
  // are the engine's `translate`, above.)
  let motionStyle = null;
  if (closing) {
    motionStyle = prefersReducedMotion()
      ? null
      : {
        transform: 'translateY(100%)',
        transition: closeMotion
          ? `transform ${closeMotion.ms}ms ${closeMotion.easing}`
          : `transform ${SHEET_CLOSE_MS}ms ${SHEET_CLOSE_EASING}`,
      };
  } else if (enterPhase === 'parked') {
    motionStyle = { transform: 'translateY(100%)', transition: 'none' };
  } else if (enterPhase === 'settling') {
    motionStyle = {
      transform: 'translateY(0)',
      transition: `transform ${SHEET_OPEN_MS}ms ${SHEET_OPEN_EASING}`,
    };
  } else if (enterPhase === 'swap') {
    // Standing in for the sheet it replaced: no slide at all.
    motionStyle = { transform: 'translateY(0)', transition: 'none' };
  }

  /*
   * OWNER 2026-10-01 ("once it's collapsed, its collapsed version refreshes"):
   * the dim behind a sheet stayed at full strength for the whole slide down and
   * was then removed in one frame together with the sheet, so the entire screen
   * brightened in a single step right as the sheet landed - read as the page
   * and the dock "refreshing". The backdrop now goes with the sheet: it lightens
   * as a drag pulls the sheet down (the engine, written straight to the
   * backdrop), fades out on the sheet's own close curve (same duration and
   * easing, so the dim always matches how far the sheet has left), and is
   * already clear on the frame the real close unmounts it.
   * Spread on the sheet's backdrop element's style. Opacity only - no layout.
   */
  // #1955: a closing backdrop takes no taps, so the next tap goes to the
  // drawing while the dim fades (it unmounts a little after the slide ends).
  let backdropStyle = null;
  if (closing) {
    backdropStyle = prefersReducedMotion()
      ? { pointerEvents: 'none' }
      : {
        opacity: 0,
        pointerEvents: 'none',
        transition: closeMotion
          ? `opacity ${closeMotion.ms}ms ${closeMotion.easing}`
          : `opacity ${SHEET_CLOSE_MS}ms ${SHEET_CLOSE_EASING}`,
      };
  } else if (enterPhase === 'parked' && registry.awaitingHandover) {
    // Waiting offscreen to take over from the sheet still up: its dim is the
    // one showing, so this one stays clear (no double dim for those frames).
    backdropStyle = { opacity: 0, animation: 'none', visibility: 'hidden' };
  } else if (enterPhase === 'settling') {
    // A close called back mid-way (contentKey) brings the dim back with it.
    backdropStyle = { opacity: 1, transition: `opacity ${SHEET_OPEN_MS}ms ${SHEET_OPEN_EASING}` };
  }

  // PANEL TO PANEL: a sheet that took over from another opened under a dim
  // that was already there, so its backdrop skips the fade-in for as long as
  // it stays open (dropping the override later would restart the keyframe).
  if (backdropInstant) backdropStyle = { animation: 'none', ...(backdropStyle || {}) };

  return {
    motionStyle: motionStyle || {},
    backdropStyle: backdropStyle || undefined,
    // Spread on the sheet's root element. data-sheet-swap runs the PANEL TO
    // PANEL content fade (mobilePdfViewer.css); it alternates a/b so a second
    // swap inside the fade restarts it. data-sheet-keyboard says how the
    // keyboard treats the sheet (mobilePdfViewer.css): a browse panel stays put
    // and pads its content ('pad'), a one-height sheet stands on it ('lift').
    // A closing sheet is on its way out: hidden and inert while it slides,
    // so the viewer's open-modal key gate (PDFViewer, "Only a closing /
    // hidden / inert exit copy is ignored") lets shortcuts such as Ctrl/Cmd+=
    // through at once instead of swallowing them for the whole slide. Not
    // data-motion-state="closing": motion.css would run the dialog fade and
    // scale on it, which would fight the slide's own transform.
    sheetProps: {
      ref: sheetRef,
      'data-mobile-sheet': 'true',
      'aria-hidden': closing ? 'true' : undefined,
      inert: closing || undefined,
      'data-sheet-keyboard': expandable ? 'pad' : 'lift',
      'data-sheet-swap': enterPhase === 'swap' ? (swapSeq % 2 ? 'a' : 'b') : undefined,
    },
    requestClose,
    closing,
    // `expanded` / `fullscreen` stay the booleans they always were for the
    // callers; with two heights both mean "at Full".
    expanded: detent > SHEET_DETENT_STANDARD,
    fullscreen: detent >= SHEET_DETENT_FULL,
    detent,
    // An explicit height from the panel (a button) - the user's choice, so
    // nothing settles it back afterwards.
    setDetent: setDetentByHand,
    setExpanded: (next) => setDetentByHand(next ? SHEET_DETENT_FULL : SHEET_DETENT_STANDARD),
  };
}
