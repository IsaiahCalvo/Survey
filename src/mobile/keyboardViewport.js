/**
 * On-screen keyboard viewport controller (phone web + Capacitor WKWebView).
 *
 * OWNER BUG 2026-09-22: "on the phone, when you type into a text box or callout
 * on the page, the on-screen keyboard pushes/scrolls the WHOLE app shell up
 * (header, rail and dock move) instead of only the PDF page scrolling so the
 * text stays visible."
 *
 * Root cause: when a field takes focus, the browser reveals it by scrolling the
 * DOCUMENT (iOS Safari also offsets the visual viewport inside the layout
 * viewport; Chrome Android resizes the layout viewport). Our chrome — header,
 * tool rail, dock — lives in that document, so the whole shell rides up and the
 * user loses the toolbar along with the caret.
 *
 * Intended UX (Drawboard PDF parity): the chrome never moves. The keyboard
 * covers the bottom of the PDF area, the page scrolls the caret back above it,
 * and everything returns when the keyboard closes.
 *
 * How this file delivers that:
 *   1. The shell is pinned (`position: fixed` lock in mobilePdfViewer.css) so
 *      the document has NO scroll range for the browser's reveal to use.
 *   2. This controller measures the keyboard from `window.visualViewport` (and
 *      from the Capacitor Keyboard plugin's DOM events when a native shell
 *      publishes them) and writes the height to `--keyboard-inset` on <html>,
 *      plus a `data-keyboard-open` marker for CSS to key off.
 *   3. It re-pins the document to 0,0 on every viewport event, so any reveal
 *      WebKit still manages to start is undone in the same frame.
 *
 * The inset is what gives the PDF scroller the extra scroll range a caret near
 * the bottom of the last page needs, and (since 2026-09-30) what lifts the
 * bottom sheets above the keyboard. It is exactly 0 whenever the keyboard is
 * down, so nothing moves at rest.
 *
 * OWNER RULING 2026-09-30: "the keyboard must NEVER cover what you type into"
 * (renaming a space: the keyboard came up with a flicker, then covered the row).
 * What was wrong:
 *   - the sheets are `position: fixed; bottom: 0`, i.e. BEHIND the keyboard, and
 *     nothing lifted them - only the PDF scroller spent the inset;
 *   - the flicker: WebKit reveals a covered field by panning the visual viewport
 *     up (the whole app rides up), and step 3 above snapped it back a frame
 *     later - up, down, then the row sat under the keyboard.
 * So this controller is now also the ONE reveal mechanism for every field:
 *   4. The moment an editable field takes focus on a touch device it publishes
 *      a PREDICTED inset (the last real keyboard height, or 41% of the screen)
 *      in the same task - before WebKit measures the field for its own reveal.
 *      The sheets lift in that same layout (mobilePdfViewer.css), so the field
 *      is already clear of where the keyboard will land and WebKit has nothing
 *      to pan: no pan, no snap-back, no flicker. The real measurement replaces
 *      the guess as soon as visualViewport reports it; if no keyboard ever
 *      comes (a hardware keyboard) the guess is dropped after a second.
 *   5. revealAboveKeyboard() then scrolls the field's own scroll containers
 *      (a sheet's list, the PDF scroller) by the smallest amount that puts it
 *      above the keyboard and above any bottom sheet that does not hold it. It
 *      runs on focus, on every inset change, while typing (a growing callout),
 *      and when a transition around the field ends (a sheet growing to full
 *      height). A field can name a bigger target / margin with
 *      data-keyboard-reveal-target / data-keyboard-reveal-margin (the PDF text
 *      editor does, so its tick/cross stay visible too).
 *
 * OWNER 2026-10-01 (iPhone): "whenever the keyboard comes up it needs to come
 * up smooth ... in the Survey panel, tapping the name of a marker, the whole
 * app moves up quickly, even the header ... a whole flicker."
 * Why step 4 did not stop it (read in WebKit's source, WKWebViewIOS.mm
 * -_zoomToFocusRect and WKContentViewInteraction.mm
 * -_zoomToRevealFocusedElement): on an iPhone a text field always has the form
 * accessory bar, which makes WebKit pass forceScroll, so it does NOT stop at
 * "the field is already visible" - it CENTRES the field in the strip above the
 * keyboard. Any field below the middle of that strip (a marker name at y=325
 * on an 844pt screen is enough) pans the whole web view up, header included,
 * over 0.25s; step 3 then snapped it back - the flicker. The one thing that
 * method honours is a focus made with preventScroll, so:
 *   6. On iOS this controller makes every field focus that way: a tap on a
 *      field that is not focused yet is taken over (its touchend default is
 *      prevented, the field is focused with preventScroll at the tapped
 *      character, and the tap's click is replayed), and any focus() call on a
 *      field from our own code (rename, autoFocus, search) gets preventScroll.
 *      WebKit then never pans; the keyboard is ours to follow.
 *   7. Everything that follows the keyboard moves ON the keyboard's own clock
 *      (KEYBOARD_MOTION_MS / _EASING): the reveal scroll in step 5 glides
 *      instead of jumping, and so does what the sheets do with the inset
 *      (useMobileSheetMotion). Closing drops the inset the frame focus leaves
 *      the last field, so that starts down with the keyboard instead of
 *      waiting for it.
 *
 * OWNER 2026-10-01 (iPhone, after step 7): "When I bring up the keyboard and
 * dismiss it, there's this jump of the survey panel ... very flickery". A
 * browse panel no longer rides the keyboard at all (mobilePdfViewer.css, the
 * 'pad' keyboard rule): it is at Full while you type, the keyboard slides over
 * its lower part, and only its content area ends at the keyboard. Nothing of
 * the sheet moves on open or dismiss, so there is nothing to drift from the
 * real keyboard. The one-height sheets (colour, tool, text, Active users)
 * still stand on the keyboard.
 *
 * OWNER 2026-10-01 (iPhone, after that: "definitely better, but ... it needs
 * a smoother animation when things move up out of the way of the keyboard
 * and come back down"). What was still rough, and step 8:
 *   - everything followed a 0.25s copy of a keyboard that really takes ~0.5s
 *     (see THE KEYBOARD CLOCK below), so it all raced ahead of the keyboard;
 *   - each mover had its own clock, restarted by whichever event reached it
 *     (focus, the resize, a timer at 180 / 420ms), so a cold keyboard height
 *     or a panel rising to Full meant a second, separate move;
 *   - the list scroll ran on the main thread (stutters with the React render
 *     at focus), and a browse panel's padding was eased per frame (a layout of
 *     the whole panel per frame);
 *   - on dismiss, a list or page scrolled into the keyboard's room snapped
 *     back in one frame when the room vanished at the blur.
 * Now: ONE clock from focus / blur; the reveal runs once, a frame after the
 * focus, against the layout the focus produced; lists move by compositor
 * FLIP; browse panels get scroll room instead of padding; and the dismiss
 * gives back exactly what the reveal took, on the same clock.
 *
 * OWNER 2026-10-13 (Drawboard touch audit, K1 / chunk E): iPads and touch
 * laptops use the DESKTOP layout now (src/utils/layoutMode.js), so their
 * on-screen keyboard could cover a text box low on the page, a Survey Marker's
 * name low in the right rail, or a dialog's field. The same controller now
 * runs there too (AppShell mounts it with `desktop: true` on a touch device;
 * never on a mouse-only desktop or in Electron). What differs, and why:
 *   - no PREDICTED inset (step 4): an iPad may have a hardware keyboard, and
 *     then no on-screen keyboard ever comes - a guess would lift things for a
 *     second for nothing. The lift waits for the real keyboard (the visual
 *     viewport shrinking by 80px or more), so a hardware keyboard - whose
 *     shortcut bar is well under 80px - changes nothing at all;
 *   - iOS taps on a field are still focused with preventScroll (step 6) so
 *     WebKit never pans the whole app up, and so are focus() calls from our
 *     own code on a field already wholly on screen; a field focused OFF
 *     screen keeps the browser's scroll into view, because with a hardware
 *     keyboard nothing else would bring it there;
 *   - the field's own lists get the keyboard's room at their end (the right
 *     rail's Survey list), like a phone browse panel's lists do;
 *   - a dialog or another small fixed holder whose field is still covered
 *     once its lists have moved is lifted above the keyboard on its clock,
 *     and goes back down with it (liftHolders below);
 *   - a pinch-zoomed page (visualViewport.scale > 1) is never a keyboard, and
 *     the document is not re-pinned under a pinch.
 *
 * 2026-12-22 (KAL-966, measured on iPhone Safari): Home and the sign-in form
 * had no controller, so WebKit slid the whole app up 68px on the way from
 * Email to Password. AppShell now mounts the `desktop` mode there too, on a
 * phone as well as an iPad.
 */

export const KEYBOARD_INSET_VAR = '--keyboard-inset';
export const KEYBOARD_OPEN_ATTR = 'data-keyboard-open';
// The PDF page area's extra scroll range for the keyboard (step 8): set with
// the inset, but held until the keyboard is down so the page can glide back
// out of it first.
export const KEYBOARD_SCROLL_ROOM_VAR = '--keyboard-scroll-room';
export const KEYBOARD_SCROLL_ROOM_ATTR = 'data-keyboard-scroll-room';

/**
 * A browser URL bar collapsing, or a rounding wobble in the reported viewport,
 * is not a keyboard. 80px is well under the shortest iPhone keyboard (~216pt)
 * and well over any chrome-collapse delta. Shared with the tick/cross clamp in
 * src/components/TextEditOverlay.jsx, which uses the same test.
 */
export const KEYBOARD_MIN_INSET_PX = 80;

/**
 * Height the on-screen keyboard is covering, in CSS pixels, or 0 when it is
 * down. Pure: it reads a window-like object and nothing else, so the tests can
 * hand it a plain object (tests/mobileKeyboardViewport.test.mjs).
 */
export function measureKeyboardInset(win) {
  const vv = win?.visualViewport;
  if (!vv) return 0;
  const layoutHeight = Number(win.innerHeight) || 0;
  const visibleHeight = Number(vv.height) || 0;
  const offsetTop = Number(vv.offsetTop) || 0;
  const covered = layoutHeight - (visibleHeight + offsetTop);
  if (!Number.isFinite(covered) || covered < KEYBOARD_MIN_INSET_PX) return 0;
  return Math.round(covered);
}

/**
 * Before the keyboard has ever opened, guess 41% of the screen: an iPhone
 * keyboard with its suggestion bar is 336 of 844 (40%), 260 of 667 on an SE.
 * Guessing a little high only lifts the field a little higher than needed for
 * the few frames until the real height lands.
 */
export const KEYBOARD_PREDICT_FRACTION = 0.41;
// No keyboard within this long after a focus = no on-screen keyboard (a
// hardware keyboard, or a desktop-width phone emulator): drop the guess.
export const KEYBOARD_PREDICT_TIMEOUT_MS = 1200;
const KEYBOARD_MEMORY_KEY = 'survey.keyboardInset.v1';
const REVEAL_MARGIN_PX = 12;
export const KEYBOARD_REVEAL_TARGET_ATTR = 'data-keyboard-reveal-target';
export const KEYBOARD_REVEAL_MARGIN_ATTR = 'data-keyboard-reveal-margin';
// A field whose on-screen box is placed a frame AFTER it takes focus (the PDF
// text editor) opts out of the synchronous focus-time reveal; it still gets
// every later one.
export const KEYBOARD_REVEAL_DEFER_ATTR = 'data-keyboard-reveal-defer';

/*
 * THE KEYBOARD CLOCK (owner 2026-10-01, iPhone, after two rounds: "it needs a
 * smoother animation when things move up out of the way of the keyboard and
 * come back down").
 *
 * What the iOS keyboard actually does (researched 2026-10-01):
 *  - UIKit reports duration 0.25s and animation curve 7 in keyboardWillShow /
 *    WillHide, but curve 7 is not a plain curve: UIKit ignores the duration
 *    and runs a spring that takes ~0.5s on screen. The CAMediaTimingFunction
 *    people reverse-engineered for it, (0.38, 0.7, 0.125, 1), only matches the
 *    real keyboard with the duration DOUBLED to 0.5s (Apple developer forums
 *    thread 48088: "needed to double the CATransaction duration"; the spring
 *    there is also given a 0.5s duration). Rounds 1-2 ran that curve over
 *    0.25s, i.e. everything that followed the keyboard ran about twice as fast
 *    as the keyboard and arrived long before it - one source of "not smooth".
 *  - visualViewport: in a WKWebView with no Safari bars (our Expo / Capacitor
 *    shell, and home-screen web apps) it is resized ONCE, at keyboardWillShow,
 *    straight to the final height; in Safari with the bottom address bar it is
 *    resized only when the keyboard has FINISHED (WebKit bug 265578, iOS 17);
 *    some builds report steps. So the resize event cannot be the start signal.
 *
 * So everything that moves for the keyboard runs on ONE clock owned by this
 * file: it starts the moment a field takes focus (show) or focus leaves the
 * last field (hide) - not at the first resize event - and runs the keyboard's
 * curve over KEYBOARD_MOTION_MS toward the PREDICTED keyboard height (the last
 * real one, or 41% of the screen the first time). When the real height lands
 * and differs, the clock is retargeted in place (same end time, continuous
 * position) or, if it is nearly done, gets a short tail - never a jump and
 * never a second, separate move. Consumers (useMobileSheetMotion, the reveal
 * scroll below) ask keyboardFollowFrames() for keyframes that carry them from
 * where they are now to where they are going on the remaining part of that
 * clock, so a sheet, a list and the field all land together with the keyboard.
 */
export const KEYBOARD_MOTION_MS = 500;
export const KEYBOARD_MOTION_EASING = 'cubic-bezier(0.38, 0.7, 0.125, 1)';
// A height correction that arrives with less than this left on the clock (or
// after it ran out - Safari's late resize) glides over this long instead.
export const KEYBOARD_RETARGET_MS = 240;
const FRAME_MS = 1000 / 60;
// While a sheet moves (useMobileSheetMotion), this attribute pins it to its
// resting box for a measurement: mobilePdfViewer.css drops the hook's
// translate and its height hold for that instant.
export const SHEET_AT_REST_ATTR = 'data-sheet-at-rest';

function cubicBezier(x1, y1, x2, y2) {
  const cx = 3 * x1; const bx = 3 * (x2 - x1) - cx; const ax = 1 - cx - bx;
  const cy = 3 * y1; const by = 3 * (y2 - y1) - cy; const ay = 1 - cy - by;
  const xAt = (t) => ((ax * t + bx) * t + cx) * t;
  const yAt = (t) => ((ay * t + by) * t + cy) * t;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let lo = 0; let hi = 1; let t = x;
    for (let i = 0; i < 20; i += 1) {
      const v = xAt(t);
      if (Math.abs(v - x) < 1e-4) break;
      if (v < x) lo = t; else hi = t;
      t = (lo + hi) / 2;
    }
    return yAt(t);
  };
}
export const keyboardEase = cubicBezier(0.38, 0.7, 0.125, 1);

// ------------------------------------------------------------ the one clock
// { phase: 'show' | 'hide' | null, start, ms, from, to } in performance.now()
// time and keyboard-inset px. Module state: there is one keyboard.
const keyboardClock = { phase: null, start: 0, ms: 0, from: 0, to: 0 };
const nowOf = (win) => (win?.performance?.now ? win.performance.now() : Date.now());
const clockProgress = (c, t) => (c.ms > 0 ? Math.min(1, Math.max(0, (t - c.start) / c.ms)) : 1);

export function getKeyboardClock() {
  return { ...keyboardClock };
}

/** True while the keyboard is (believed to be) moving. */
export function keyboardClockRunning(now) {
  const c = keyboardClock;
  return Boolean(c.phase) && now >= c.start - 1 && now < c.start + c.ms - 1;
}

/** Where the keyboard is on its way (inset px), or null with no clock. */
export function keyboardClockValue(now) {
  const c = keyboardClock;
  if (!c.phase) return null;
  return c.from + (c.to - c.from) * keyboardEase(clockProgress(c, now));
}

export function startKeyboardClock(phase, from, to, now, ms = KEYBOARD_MOTION_MS) {
  Object.assign(keyboardClock, { phase, start: now, ms, from, to });
}

/**
 * The real keyboard height differs from the one the clock is heading to.
 * Keep the clock's end and its current position and only change where it
 * lands; late in the motion (or after it) glide the difference over
 * KEYBOARD_RETARGET_MS instead, so it is never a jump.
 */
export function retargetKeyboardClock(to, now) {
  const c = keyboardClock;
  if (!c.phase || to === c.to) return;
  const e = keyboardEase(clockProgress(c, now));
  const value = c.from + (c.to - c.from) * e;
  if (c.start + c.ms - now >= KEYBOARD_RETARGET_MS && e < 0.9) {
    c.from = (value - to * e) / (1 - e);
    c.to = to;
    return;
  }
  startKeyboardClock(c.phase, value, to, now, KEYBOARD_RETARGET_MS);
}

export function resetKeyboardClock() {
  keyboardClock.phase = null;
}

/*
 * Keyframes ({ y, offset } points, plus ms and easing for the Web Animations
 * API) that take something from `fromY` now to `toY` exactly when clock `c`
 * ends, on the remaining part of the keyboard's curve. From the very start of
 * the clock that is just the curve itself; part-way it is sampled per frame
 * (linear between samples) so the motion keeps the keyboard's shape.
 */
function followFrames(c, fromY, toY, now, fromRest = false) {
  const remaining = c.start + c.ms - now;
  if (!(remaining >= 1) && !fromRest) return null;
  const p0 = clockProgress(c, now);
  // Something still at rest starts on the curve's own beginning, squeezed
  // into what is left of the clock: joining the keyboard's curve part-way
  // (after a busy frame or two at the blur) would make it leave at full speed
  // - a visible kick. It still lands with the keyboard.
  if (p0 <= 0.002 || fromRest) {
    const ms = Math.max(remaining, fromRest ? KEYBOARD_RETARGET_MS : 1);
    return { ms, easing: KEYBOARD_MOTION_EASING, points: [{ y: fromY, offset: 0 }, { y: toY, offset: 1 }] };
  }
  const e0 = keyboardEase(p0);
  const span = 1 - e0;
  if (span < 1e-4) return null;
  const count = Math.max(2, Math.ceil(remaining / FRAME_MS));
  const points = [];
  for (let i = 0; i <= count; i += 1) {
    const g = i === count ? 1 : (keyboardEase(clockProgress(c, now + (remaining * i) / count)) - e0) / span;
    points.push({ y: Math.round((fromY + (toY - fromY) * g) * 100) / 100, offset: i / count });
  }
  return { ms: remaining, easing: 'linear', points };
}

/**
 * Keyframes that carry a moving part from `fromY` to `toY` on the keyboard's
 * clock, landing with the keyboard - or null when the keyboard is not moving.
 */
export function keyboardFollowFrames(fromY, toY, now, { fromRest = false } = {}) {
  if (!keyboardClockRunning(now)) return null;
  return followFrames(keyboardClock, fromY, toY, now, fromRest);
}

// The keyboard clock if it is running, else a fresh one of the same length
// (a field-to-field reveal while the keyboard stays up).
const motionClock = (now) => (keyboardClockRunning(now)
  ? { ...keyboardClock }
  : { start: now, ms: KEYBOARD_MOTION_MS });

function prefersReducedMotion(win) {
  try {
    return Boolean(win?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  } catch {
    return false;
  }
}

/**
 * Run `measure` with every gliding sheet laid out at its resting box, so a
 * reveal measures where the field WILL be, not a frame of the glide. The
 * attributes go back before anything paints.
 */
export function withSheetsAtRest(doc, measure) {
  const moving = doc?.querySelectorAll
    ? [...doc.querySelectorAll('[data-mobile-sheet]')].filter((sheet) => (
      sheet.hasAttribute('data-sheet-hold')
      || Boolean(sheet.style?.translate)
      || Boolean(sheet.getAnimations?.().length)
    ))
    : [];
  moving.forEach((sheet) => sheet.setAttribute(SHEET_AT_REST_ATTR, ''));
  try {
    return measure();
  } finally {
    moving.forEach((sheet) => sheet.removeAttribute(SHEET_AT_REST_ATTR));
  }
}

/*
 * MOVING A LIST FOR THE KEYBOARD. Two ways, both on the keyboard's clock:
 *  - a list inside a bottom sheet (the Survey list, Search results,
 *    Bookmarks, Spaces) and the PDF page area are scrolled to their target in
 *    ONE step and their rows (the pdf.js content node) are carried from where
 *    they were to where they now are with a `translate` Web Animation (a
 *    FLIP): it runs on the compositor, so a React render at focus or blur
 *    time cannot make it stutter, and it costs no layout per frame;
 *  - any other scroller has its scrollTop moved per frame, sampled from the
 *    same clock.
 * A second reveal while either runs starts from where the rows are on screen,
 * so it bends the motion instead of starting a new one.
 */
// JS glides: el -> { to, frame, last }.
const scrollGlides = new WeakMap();
// FLIP glides: el -> { anims, field }.
const scrollFlips = new WeakMap();
// Lists a reveal moved while the keyboard is up: el -> { from, to }, so the
// dismiss can give back exactly what the reveal took (step 8 in the header).
const revealedScrollers = new Map();
export const KEYBOARD_ROOM_ATTR = 'data-keyboard-room';
export const KEYBOARD_ROOM_VAR = '--keyboard-room';
export const KEYBOARD_ROOM_HOLD_VAR = '--keyboard-room-hold';
// Hides the native caret while its field slides (WebKit draws the iOS caret
// from the field's last laid-out box, so it would not ride a compositor
// animation); mobilePdfViewer.css.
export const KEYBOARD_GLIDING_ATTR = 'data-keyboard-gliding';
const scrollTargetOf = (el) => scrollGlides.get(el)?.to ?? el.scrollTop;

function glideScrollTop(win, el, to) {
  const previous = scrollGlides.get(el);
  if (previous) win.cancelAnimationFrame?.(previous.frame);
  scrollGlides.delete(el);
  const from = el.scrollTop;
  if (typeof win.requestAnimationFrame !== 'function' || prefersReducedMotion(win) || Math.abs(to - from) < 1) {
    el.scrollTop = to;
    return;
  }
  const now = nowOf(win);
  let c = motionClock(now);
  // From rest, the curve's own beginning, squeezed into what is left of the
  // clock (see followFrames); mid-glide, the rest of the clock's curve.
  if (!previous) c = { start: now, ms: Math.max(c.start + c.ms - now, KEYBOARD_RETARGET_MS) };
  const e0 = keyboardEase(clockProgress(c, now));
  const span = Math.max(1e-4, 1 - e0);
  const glide = { to, frame: 0, last: from };
  const step = () => {
    // A finger (or anything else) moved the list meanwhile: it is theirs now.
    if (Math.abs(el.scrollTop - glide.last) > 1) { scrollGlides.delete(el); return; }
    const p = clockProgress(c, nowOf(win));
    const g = p >= 1 ? 1 : Math.max(0, (keyboardEase(p) - e0) / span);
    el.scrollTop = from + (to - from) * g;
    glide.last = el.scrollTop;
    if (p < 1) glide.frame = win.requestAnimationFrame(step);
    else scrollGlides.delete(el);
  };
  scrollGlides.set(el, glide);
  glide.frame = win.requestAnimationFrame(step);
}

// How far below their resting place a FLIP is showing `el`'s rows right now.
function flipOffsetOf(win, el) {
  const record = scrollFlips.get(el);
  const anim = record?.anims.find((a) => a.playState !== 'finished' && a.playState !== 'idle');
  if (!anim) return 0;
  const value = win.getComputedStyle(anim.effect.target).translate;
  if (!value || value === 'none') return 0;
  return parseFloat(String(value).split(' ')[1]) || 0;
}

function stopFlip(el) {
  const record = scrollFlips.get(el);
  if (!record) return;
  scrollFlips.delete(el);
  record.anims.forEach((a) => { a.onfinish = null; a.cancel(); });
  record.field?.removeAttribute?.(KEYBOARD_GLIDING_ATTR);
}

// A sheet's list, or the PDF page area (its one child is the pdf.js content
// node; `translate` composes with the live-zoom `transform` pdf.js sets on it).
const canFlip = (win, el) => (
  typeof el?.closest === 'function'
  && (Boolean(el.closest('[data-mobile-sheet]')) || Boolean(el.querySelector?.(':scope > [data-pdfjs-content="true"]')))
  && typeof el.firstElementChild?.animate === 'function'
  && !prefersReducedMotion(win)
);

/*
 * Scroll `el` to `to` at once and carry its rows there on the keyboard's
 * clock (see above). Returns how far the scroll position moved.
 */
function flipScrollTop(win, el, to, fromTop) {
  const offset = flipOffsetOf(win, el);
  stopFlip(el);
  // `fromTop`: where the rows were shown before the caller changed the list
  // (taking its keyboard room away can clamp scrollTop before we get here).
  const from = fromTop ?? el.scrollTop;
  el.scrollTop = to;
  const moved = el.scrollTop - from;
  const startY = offset + moved;
  if (Math.abs(startY) < 0.5) return moved;
  const now = nowOf(win);
  const follow = followFrames(motionClock(now), startY, 0, now, Math.abs(offset) < 0.5);
  if (!follow) return moved;
  const box = el.getBoundingClientRect();
  const reach = Math.abs(startY) + 2;
  const rows = [...el.children].filter((child) => {
    const position = win.getComputedStyle(child).position;
    if (position === 'sticky' || position === 'fixed') return false;
    const r = child.getBoundingClientRect();
    return (r.height || r.width) && r.bottom > box.top - reach && r.top < box.bottom + reach;
  });
  if (!rows.length) return moved;
  const frames = follow.points.map(({ y, offset: at }) => ({ translate: `0 ${y}px`, offset: at }));
  const anims = rows.map((row) => row.animate(frames, { duration: follow.ms, easing: follow.easing }));
  const active = el.ownerDocument?.activeElement;
  const field = isAppleTouchWebKit(win) && active && el.contains(active) && isKeyboardEditable(active) ? active : null;
  field?.setAttribute(KEYBOARD_GLIDING_ATTR, '');
  const record = { anims, field };
  scrollFlips.set(el, record);
  anims[anims.length - 1].onfinish = () => {
    if (scrollFlips.get(el) !== record) return;
    scrollFlips.delete(el);
    field?.removeAttribute(KEYBOARD_GLIDING_ATTR);
  };
  return moved;
}

// Move a list for the keyboard, the way that suits it; remember a reveal.
function moveScroller(win, el, to, { reveal = false, fromTop } = {}) {
  const from = scrollTargetOf(el);
  if (canFlip(win, el)) flipScrollTop(win, el, to, fromTop);
  else glideScrollTop(win, el, to);
  if (reveal) {
    const previous = revealedScrollers.get(el);
    revealedScrollers.set(el, { from: previous ? previous.from : from, to: scrollTargetOf(el) });
  }
}

let rememberedInset = 0;

function readRememberedInset(win) {
  if (rememberedInset) return rememberedInset;
  try {
    const stored = Number(win?.localStorage?.getItem?.(KEYBOARD_MEMORY_KEY));
    if (Number.isFinite(stored) && stored >= KEYBOARD_MIN_INSET_PX) rememberedInset = stored;
  } catch { /* storage blocked: fall back to the fraction */ }
  return rememberedInset;
}

function rememberInset(win, px) {
  if (!(px >= KEYBOARD_MIN_INSET_PX) || px === rememberedInset) return;
  rememberedInset = px;
  try { win?.localStorage?.setItem?.(KEYBOARD_MEMORY_KEY, String(px)); } catch { /* ignore */ }
}

/** The keyboard height to lift for before the real one is known. Pure-ish. */
export function predictKeyboardInset(win) {
  const remembered = readRememberedInset(win);
  if (remembered >= KEYBOARD_MIN_INSET_PX) return remembered;
  const height = Number(win?.innerHeight) || 0;
  return height ? Math.round(height * KEYBOARD_PREDICT_FRACTION) : 0;
}

const TEXT_INPUT_TYPES = /^(|text|search|email|number|tel|url|password)$/i;

/** True for a field that raises the on-screen keyboard when focused. */
export function isKeyboardEditable(el) {
  if (!el || el.nodeType !== 1) return false;
  if (el.isContentEditable) return true;
  if (el.disabled || el.readOnly) return false;
  if (el.tagName === 'TEXTAREA') return true;
  if (el.tagName === 'INPUT') return TEXT_INPUT_TYPES.test(el.getAttribute?.('type') || '');
  return false;
}

/**
 * KAL-461: end the typing in a phone sheet or a dialog (its field saves when
 * you leave it). Used when the app goes to the background and when the
 * viewer is left. Typing on the page itself (the PDF text box) is left alone:
 * it has its own commit rules. Returns true when it ended something.
 */
export function commitPanelTyping(doc = typeof document !== 'undefined' ? document : null) {
  const active = doc?.activeElement;
  if (!isKeyboardEditable(active)) return false;
  if (!active.closest?.('[data-mobile-sheet], [role="dialog"], [role="alertdialog"]')) return false;
  active.blur?.();
  return true;
}

function hasOnScreenKeyboard(win) {
  try {
    if (Number(win?.navigator?.maxTouchPoints) > 0) return true;
    return Boolean(win?.matchMedia?.('(pointer: coarse), (hover: none)')?.matches);
  } catch {
    return false;
  }
}

/** iPhone / iPad WebKit (Safari, WKWebView, the Expo and Capacitor shells). */
export function isAppleTouchWebKit(win) {
  try {
    const nav = win?.navigator;
    const ua = String(nav?.userAgent || '');
    if (/iPhone|iPad|iPod/.test(ua)) return true;
    // iPadOS asks for the desktop site: a "Macintosh" with a touch screen.
    return /Macintosh/.test(ua) && Number(nav?.maxTouchPoints) > 1;
  } catch {
    return false;
  }
}

// The field a touch landed in: the input / textarea itself, the root of a
// contentEditable, or the control of a <label>.
function editableFromTarget(target) {
  let el = target?.nodeType === 1 ? target : target?.parentElement;
  if (!el) return null;
  if (el.tagName === 'LABEL' && el.control) el = el.control;
  if (el.isContentEditable) {
    while (el.parentElement?.isContentEditable) el = el.parentElement;
    return el;
  }
  const field = el.closest?.('input, textarea');
  return isKeyboardEditable(field) ? field : null;
}

const MIRROR_STYLE_PROPS = [
  'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
  'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth',
  'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontVariant', 'fontStretch',
  'letterSpacing', 'wordSpacing', 'lineHeight', 'textIndent', 'textTransform',
  'textAlign', 'tabSize', 'direction',
];

/**
 * The character offset under (x, y) in an input / textarea, or null. A tap we
 * take over (step 6) must still put the caret where the finger landed, and a
 * form control's text cannot be hit-tested, so a same-styled copy of it is
 * laid over it for one synchronous measurement and removed again.
 */
export function textOffsetAtPoint(win, field, x, y) {
  const doc = field?.ownerDocument;
  const value = String(field?.value ?? '');
  if (!doc?.body || !value) return value ? null : 0;
  if (String(field.type).toLowerCase() === 'password') return value.length;
  const caretAt = doc.caretPositionFromPoint
    ? (px, py) => { const pos = doc.caretPositionFromPoint(px, py); return pos ? { node: pos.offsetNode, offset: pos.offset } : null; }
    : doc.caretRangeFromPoint
      ? (px, py) => { const range = doc.caretRangeFromPoint(px, py); return range ? { node: range.startContainer, offset: range.startOffset } : null; }
      : null;
  if (!caretAt) return null;
  const rect = field.getBoundingClientRect();
  if (!(x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom)) return null;
  const computed = win.getComputedStyle(field);
  const single = field.tagName === 'INPUT';
  const mirror = doc.createElement('div');
  const style = mirror.style;
  MIRROR_STYLE_PROPS.forEach((prop) => { style[prop] = computed[prop]; });
  Object.assign(style, {
    position: 'fixed',
    left: `${rect.left}px`,
    top: `${rect.top}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    boxSizing: 'border-box',
    margin: '0',
    borderStyle: 'solid',
    borderColor: 'transparent',
    overflow: 'hidden',
    whiteSpace: single ? 'pre' : 'pre-wrap',
    overflowWrap: single ? 'normal' : 'break-word',
    opacity: '0',
    pointerEvents: 'auto',
    zIndex: '2147483647',
  });
  if (single) {
    // ...and an input's one line sits in the middle of its box.
    const px = (prop) => parseFloat(computed[prop]) || 0;
    const inner = rect.height - px('paddingTop') - px('paddingBottom') - px('borderTopWidth') - px('borderBottomWidth');
    if (inner > 0) style.lineHeight = `${inner}px`;
  }
  const text = doc.createTextNode(value);
  mirror.appendChild(text);
  doc.body.appendChild(mirror);
  let offset = null;
  try {
    mirror.scrollTop = field.scrollTop;
    mirror.scrollLeft = field.scrollLeft;
    // An input centres its one line; read the caret on that line.
    const point = caretAt(x, single ? rect.top + rect.height / 2 : y);
    if (point?.node === text) offset = point.offset;
    else if (point?.node === mirror) offset = point.offset > 0 ? value.length : 0;
  } catch {
    offset = null;
  } finally {
    mirror.remove();
  }
  return offset == null ? null : Math.max(0, Math.min(value.length, offset));
}

/**
 * Focus `field` the way a tap would, minus WebKit's page pan: preventScroll,
 * with the caret at the tapped point.
 */
function focusFieldAt(win, field, x, y) {
  const doc = field.ownerDocument;
  if (field.isContentEditable) {
    field.focus({ preventScroll: true });
    try {
      const range = doc.caretRangeFromPoint?.(x, y);
      if (range && field.contains(range.startContainer)) {
        const selection = win.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
      }
    } catch { /* the browser's own caret stands */ }
    return;
  }
  const offset = textOffsetAtPoint(win, field, x, y);
  const place = () => {
    if (offset == null) return;
    try {
      if (field.selectionStart !== offset || field.selectionEnd !== offset) field.setSelectionRange(offset, offset);
    } catch { /* email / number fields have no selection API */ }
  };
  // Set before focusing too: WebKit restores a field's cached selection on a
  // script focus, and would otherwise select all of its text.
  place();
  field.focus({ preventScroll: true });
  place();
}

/**
 * True when `el` is wholly on screen: inside the window and inside every box
 * that clips it. Pure enough to test with plain objects.
 */
export function fullyInView(win, el) {
  try {
    const rect = el.getBoundingClientRect();
    if (!(rect.width || rect.height)) return false;
    if (rect.top < 0 || rect.left < 0 || rect.bottom > (Number(win.innerHeight) || 0) || rect.right > (Number(win.innerWidth) || 0)) return false;
    const doc = el.ownerDocument || win.document;
    for (let node = el.parentElement; node && node !== doc?.body && node !== doc?.documentElement; node = node.parentElement) {
      const style = win.getComputedStyle(node);
      if (style.overflowY === 'visible' && style.overflowX === 'visible') continue;
      const box = node.getBoundingClientRect();
      if (rect.top < box.top - 1 || rect.bottom > box.bottom + 1 || rect.left < box.left - 1 || rect.right > box.right + 1) return false;
    }
    return true;
  } catch {
    return false;
  }
}

function isVerticalScroller(win, el) {
  const overflowY = win.getComputedStyle(el).overflowY;
  return (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay')
    && el.scrollHeight > el.clientHeight + 1;
}

function caretRectIn(win, host) {
  try {
    const selection = win.getSelection?.();
    if (!selection?.rangeCount) return null;
    const range = selection.getRangeAt(0);
    if (!host.contains(range.endContainer)) return null;
    const rects = range.getClientRects();
    const rect = rects.length ? rects[rects.length - 1] : range.getBoundingClientRect();
    return rect && (rect.height || rect.width) ? rect : null;
  } catch {
    return null;
  }
}

/**
 * Scroll `field` (or its data-keyboard-reveal-target ancestor) into the part of
 * the screen the user can see: above the keyboard (`inset`) and above any open
 * bottom sheet that does not contain it. Only the field's own scroll containers
 * move - never the document, which is pinned. Moves by the smallest amount; a
 * target taller than the room left keeps its top (or, for a text editor, the
 * caret is revealed instead) in view. Returns true when anything scrolled.
 *
 * With `animate`, the scroll glides on the keyboard's clock (step 7) instead
 * of jumping, and it is measured against where everything is going: gliding
 * sheets at their resting box, gliding scrollers at their target.
 */
export function revealAboveKeyboard(field, { win = typeof window !== 'undefined' ? window : null, inset = 0, animate = false, back = false } = {}) {
  if (!win?.getComputedStyle || !field?.getBoundingClientRect) return false;
  const doc = field.ownerDocument || win.document;
  if (animate) return withSheetsAtRest(doc, () => revealNow(field, win, doc, inset, true, back));
  return revealNow(field, win, doc, inset, false, back);
}

/** The foot of the button that sends the form `field` is in; 0 with none on screen, or when `scroller` can't move it (it stands under the list, as in Add signature). */
function formButtonBottom(field, scroller) {
  const button = field.form?.querySelector?.('button[type="submit"], button:not([type]), input[type="submit"]');
  if (scroller?.contains?.(button) === false) return 0;
  const rect = button?.getBoundingClientRect?.();
  return rect?.height > 0 ? rect.bottom : 0;
}

/** How much of a drawer's list its button covers: it stands over the rows (SheetForm.css). */
function buttonOver(win, scroller, target) {
  const foot = scroller.querySelector?.('.sheet-actions');
  return foot && !foot.contains(target) && win.getComputedStyle(foot).position === 'sticky' ? foot.offsetHeight : 0;
}

function revealNow(field, win, doc, inset, animate, back) {
  const target = field.closest?.(`[${KEYBOARD_REVEAL_TARGET_ATTR}]`) || field;
  // A target too tall for the room left keeps the field and what is under it
  // (its button) in sight; when even that is too tall, the field alone.
  // In a plain form that is the button that sends it, when both fit.
  const targetRect = (room, scroller) => {
    const rect = target.getBoundingClientRect();
    if (target === field) {
      const foot = formButtonBottom(field, scroller);
      return foot > rect.bottom && foot - rect.top <= room
        ? { top: rect.top, bottom: foot, height: foot - rect.top }
        : rect;
    }
    if (rect.height <= room) return rect;
    const own = field.getBoundingClientRect();
    return rect.bottom - own.top <= room
      ? { top: own.top, bottom: rect.bottom, height: rect.bottom - own.top }
      : own;
  };
  const margin = Number(target.getAttribute?.(KEYBOARD_REVEAL_MARGIN_ATTR)) || REVEAL_MARGIN_PX;
  const viewportHeight = Number(win.innerHeight) || 0;
  let visibleBottom = viewportHeight - Math.max(0, inset);
  doc?.querySelectorAll?.('[data-mobile-sheet]').forEach((sheet) => {
    if (sheet.contains(target)) return;
    const rect = sheet.getBoundingClientRect();
    // A sheet taller than three quarters of the screen leaves no page to
    // reveal into; do not let it swallow the whole visible strip.
    if (!rect.height || rect.top <= viewportHeight * 0.25) return;
    visibleBottom = Math.min(visibleBottom, rect.top);
  });
  let moved = false;
  let el = target.parentElement;
  while (el && el !== doc?.body && el !== doc?.documentElement) {
    if (isVerticalScroller(win, el)) {
      const box = el.getBoundingClientRect();
      const top = Math.max(box.top, 0) + 4;
      const bottom = Math.min(box.bottom - buttonOver(win, el, target), visibleBottom) - margin;
      let rect = targetRect(bottom - top, el);
      if (rect.height > bottom - top && field.isContentEditable) {
        rect = caretRectIn(win, field) || rect;
      }
      // Where the field will be once this scroller's own glide lands (a JS
      // glide still has scrolling to do; a FLIP still shows its rows lower).
      const pending = animate ? (scrollTargetOf(el) - el.scrollTop) + flipOffsetOf(win, el) : 0;
      if (pending) rect = { top: rect.top - pending, bottom: rect.bottom - pending, height: rect.height };
      // Only ever scroll a covered field UP into view, and never so far that
      // its top leaves the visible strip. A field whose top is already hidden
      // is left alone ("opening an editor never moves the page" - the reveal
      // is for the keyboard, not a general scroll-into-view).
      let delta = 0;
      if (rect.bottom > bottom) {
        delta = Math.max(0, Math.min(rect.bottom - bottom, rect.top - top));
      } else if (back && rect.top < top) {
        // The turned phone laid the page out again and took the field up
        // behind the bars: it goes back to where a covered field would stand.
        delta = Math.min(rect.bottom - bottom, rect.top - top);
      }
      if (Math.abs(delta) >= 1 && animate) {
        const from = scrollTargetOf(el);
        const to = Math.max(0, Math.min(from + delta, Math.max(0, el.scrollHeight - el.clientHeight)));
        if (Math.abs(to - from) >= 1) {
          moveScroller(win, el, to, { reveal: true });
          moved = true;
        }
      } else if (Math.abs(delta) >= 1) {
        const before = el.scrollTop;
        el.scrollTop = before + delta;
        if (el.scrollTop !== before) moved = true;
      }
    }
    el = el.parentElement;
  }
  return moved;
}

const NOOP_CONTROLLER = {
  update: () => 0,
  dispose: () => {},
  getInset: () => 0,
};

/**
 * Install the controller. Returns { update, dispose, getInset }.
 *
 * `update()` is the whole behaviour in one call — the tests drive it directly
 * to simulate a keyboard opening, because a headless browser cannot raise a
 * real one.
 */
/**
 * Step 6 on its own, for any page that keeps a field above the keyboard its
 * own way (Walkthru mirrors this file, KAL-966): on iOS, a tap on a field
 * that is not focused yet, and a focus() from the page's own code on a field,
 * focus with preventScroll, so WebKit never pans the whole page to centre the
 * field. Returns { dispose }. `desktop`: the desktop layout on a touch device
 * (a field off screen is still scrolled into view on a script focus).
 * `takeOverFocus` (default true): also wrap HTMLElement.prototype.focus.
 */
export function installFocusWithoutPan(win, { desktop = false, takeOverFocus = true } = {}) {
  if (!win) return { dispose() {} };
  let disposed = false;
  // Step 6. A tap on a field that is not focused yet: iOS would focus it from
  // the tap and then pan the whole page to centre it. Take the tap over -
  // touchend's default (the synthetic mouse events, the native focus) is
  // prevented, the field is focused with preventScroll at the tapped point,
  // and the click the tap would have produced is replayed on the field.
  // A drag, a second finger or a long press (iOS's loupe) is left alone, and
  // a tap in a field that already has focus is native (caret moves, a
  // double tap selects a word).
  const TAP_SLOP_PX = 10;
  const TAP_MAX_MS = 450;
  let tap = null;
  const onTouchStart = (event) => {
    tap = null;
    if (disposed || event.touches?.length !== 1) return;
    const field = editableFromTarget(event.target);
    const active = win.document?.activeElement;
    if (!field || field === active || field.contains?.(active)) return;
    const touch = event.touches[0];
    tap = { field, x: touch.clientX, y: touch.clientY, at: event.timeStamp };
  };
  const onTouchMove = (event) => {
    if (!tap) return;
    const touch = event.touches?.[0];
    if (!touch || event.touches.length > 1 || Math.hypot(touch.clientX - tap.x, touch.clientY - tap.y) > TAP_SLOP_PX) tap = null;
  };
  const onTouchEnd = (event) => {
    const pending = tap;
    tap = null;
    if (!pending || disposed || event.type !== 'touchend' || event.touches?.length) return;
    if (event.timeStamp - pending.at > TAP_MAX_MS) return;
    const { field } = pending;
    if (!field.isConnected || !isKeyboardEditable(field) || win.document?.activeElement === field) return;
    const touch = event.changedTouches?.[0];
    const x = touch ? touch.clientX : pending.x;
    const y = touch ? touch.clientY : pending.y;
    if (event.cancelable === false) return;
    event.preventDefault();
    focusFieldAt(win, field, x, y);
    if (typeof win.MouseEvent === 'function') {
      field.dispatchEvent(new win.MouseEvent('click', {
        bubbles: true, cancelable: true, view: win, detail: 1, clientX: x, clientY: y,
      }));
    }
  };

  // ...and a focus() from our own code on a field (a rename that opens with
  // its field focused, React autoFocus, Search focusing its box) gets
  // preventScroll, for the same reason. Fields only; a button or a dialog
  // focusing keeps whatever it asked for.
  let restoreFocusMethod = null;
  if (takeOverFocus) {
    const proto = win.HTMLElement?.prototype;
    const original = proto?.focus;
    if (typeof original === 'function') {
      const focusWithoutPan = function focus(focusOptions) {
        if (!isKeyboardEditable(this)) return original.call(this, focusOptions);
        // Desktop layout: a field off screen (in its list or the window) is
        // still scrolled into view - with a hardware keyboard nothing else
        // would bring it there. One already in view gains nothing from that
        // scroll but WebKit's pan of the whole app.
        if (desktop && !fullyInView(win, this)) return original.call(this, focusOptions);
        const base = focusOptions && typeof focusOptions === 'object' ? focusOptions : {};
        return original.call(this, { ...base, preventScroll: true });
      };
      proto.focus = focusWithoutPan;
      restoreFocusMethod = () => { if (proto.focus === focusWithoutPan) proto.focus = original; };
    }
  }

  win.addEventListener?.('touchstart', onTouchStart, { capture: true, passive: true });
  win.addEventListener?.('touchmove', onTouchMove, { capture: true, passive: true });
  win.addEventListener?.('touchend', onTouchEnd, { capture: true, passive: false });
  win.addEventListener?.('touchcancel', onTouchEnd, { capture: true, passive: true });
  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      restoreFocusMethod?.();
      restoreFocusMethod = null;
      win.removeEventListener?.('touchstart', onTouchStart, { capture: true });
      win.removeEventListener?.('touchmove', onTouchMove, { capture: true });
      win.removeEventListener?.('touchend', onTouchEnd, { capture: true });
      win.removeEventListener?.('touchcancel', onTouchEnd, { capture: true });
    },
  };
}

export function createKeyboardViewportController(options = {}) {
  const win = options.window
    || (typeof window !== 'undefined' ? window : null);
  const root = options.root
    || win?.document?.documentElement
    || null;
  if (!win || !root?.style) return NOOP_CONTROLLER;

  const onInsetChange = typeof options.onInsetChange === 'function'
    ? options.onInsetChange
    : null;

  let inset = 0;
  let nativeInset = 0;
  let predictedInset = 0;
  let predictTimer = 0;
  // Focus has left every field: the keyboard is on its way down, whatever the
  // viewport still reports, until it reports it gone (or this times out).
  let hiding = false;
  let hideTimer = 0;
  let frame = 0;
  let revealFrame = 0;
  let focusOutFrame = 0;
  const revealTimers = new Set();
  let disposed = false;
  // The desktop layout on a touch device (iPad, touch laptop): see the header.
  const desktop = Boolean(options.desktop);
  const predicts = options.predict ?? (!desktop && hasOnScreenKeyboard(win));
  // Step 6 (iOS only): focus every field with preventScroll. On the desktop
  // layout a focus() call from our own code keeps its scroll when the field
  // is not fully on screen yet (see focusWithoutPan).
  const takesOverTaps = options.preventFocusPan ?? (
    desktop ? isAppleTouchWebKit(win) : (predicts && isAppleTouchWebKit(win))
  );
  const takesOverFocus = takesOverTaps;
  // Focus leaving the last field starts the keyboard's way down at once.
  // On the desktop layout the inset is only ever a real keyboard, so this
  // holds whenever there is one.
  const hidesOnBlur = predicts || desktop;
  // Pinch zoom shrinks the visual viewport too; on the desktop layout a page
  // can be pinch-zoomed by the browser, and that is not a keyboard.
  const pinched = () => desktop && Number(win.visualViewport?.scale || 1) > 1.01;
  const raf = typeof win.requestAnimationFrame === 'function'
    ? (fn) => win.requestAnimationFrame(fn) || 1
    : null;
  const caf = (id) => { if (id && typeof win.cancelAnimationFrame === 'function') win.cancelAnimationFrame(id); };
  const setTimer = typeof win.setTimeout === 'function' ? win.setTimeout.bind(win) : null;
  const clearTimer = typeof win.clearTimeout === 'function' ? win.clearTimeout.bind(win) : () => {};

  const activeEditable = () => {
    const active = win.document?.activeElement;
    return isKeyboardEditable(active) ? active : null;
  };

  /*
   * SCROLL ROOM (step 8 in the header). A browse panel does not move for the
   * keyboard and its lists keep their height - the keyboard simply covers
   * their lower part - so each list in it gets extra room at its end, exactly
   * as tall as the part the keyboard covers (an empty ::after, see
   * mobilePdfViewer.css). Every row can then be scrolled above the keyboard,
   * and nothing on screen changes when the room appears or goes. The PDF page
   * area has the same room as padding (--keyboard-scroll-room), held until the
   * keyboard is down so the page can glide back first.
   */
  const rooms = new Map();
  // Give list `el` (box `box`) `need` px of room at its end - see above.
  const giveRoom = (el, box, need) => {
    // A list sized by its content (the Survey list) would GROW by its room
    // instead of scrolling into it: it is held at the height it has, so its
    // box does not change at all.
    if (!rooms.has(el)) {
      const style = win.getComputedStyle(el);
      const hold = style.boxSizing === 'content-box'
        ? el.clientHeight - (parseFloat(style.paddingTop) || 0) - (parseFloat(style.paddingBottom) || 0)
        : box.height;
      el.style.setProperty(KEYBOARD_ROOM_HOLD_VAR, `${hold}px`);
    }
    rooms.set(el, need);
    el.style.setProperty(KEYBOARD_ROOM_VAR, `${need}px`);
    el.setAttribute(KEYBOARD_ROOM_ATTR, '');
  };
  let scrollRoom = 0;
  let scrollRoomTimer = 0;
  const holdScrollRoom = (px) => {
    if (scrollRoomTimer) { clearTimer(scrollRoomTimer); scrollRoomTimer = 0; }
    if (!(px > scrollRoom)) return;
    scrollRoom = px;
    root.style.setProperty(KEYBOARD_SCROLL_ROOM_VAR, `${px}px`);
    root.setAttribute(KEYBOARD_SCROLL_ROOM_ATTR, '');
  };
  const dropScrollRoom = () => {
    if (scrollRoomTimer) { clearTimer(scrollRoomTimer); scrollRoomTimer = 0; }
    if (!scrollRoom) return;
    scrollRoom = 0;
    root.style.removeProperty(KEYBOARD_SCROLL_ROOM_VAR);
    root.removeAttribute(KEYBOARD_SCROLL_ROOM_ATTR);
  };
  const applyRooms = (px) => {
    const doc = win.document;
    if (!doc?.querySelectorAll || !(px > 0)) return;
    const keyboardTop = (Number(win.innerHeight) || 0) - px;
    withSheetsAtRest(doc, () => {
      doc.querySelectorAll('[data-mobile-sheet][data-sheet-keyboard="pad"]').forEach((sheet) => {
        if (!sheet.getClientRects?.().length) return;
        // The lists of a panel sit a few levels down; their rows are not
        // walked.
        const visit = (node, depth) => {
          for (const el of node.children) {
            const overflowY = win.getComputedStyle(el).overflowY;
            if ((overflowY === 'auto' || overflowY === 'scroll') && el.clientHeight > 40) {
              const box = el.getBoundingClientRect();
              const need = Math.ceil(box.bottom - keyboardTop);
              // A list showing a growing filler that does not overflow (the
              // centred "No results" of Search / Bookmarks) has nothing to
              // scroll to, and room would squeeze the filler - its message
              // would jump. Looked at again when the list changes (onInput).
              const filler = el.scrollHeight <= el.clientHeight + 1
                && [...el.children].some((child) => parseFloat(win.getComputedStyle(child).flexGrow) > 0);
              if (!filler && need > (rooms.get(el) || 0)) giveRoom(el, box, need);
            } else if (depth < 8) {
              visit(el, depth + 1);
            }
          }
        };
        visit(sheet, 0);
      });
    });
  };
  const dropRoom = (el) => {
    rooms.delete(el);
    el.removeAttribute?.(KEYBOARD_ROOM_ATTR);
    el.style?.removeProperty?.(KEYBOARD_ROOM_VAR);
    el.style?.removeProperty?.(KEYBOARD_ROOM_HOLD_VAR);
  };
  const pdfScroller = () => {
    // The phone's page area, or the desktop layout's (data-mobile-pdf-surface
    // is "false" there).
    const surface = desktop ? '[data-mobile-pdf-surface]' : '[data-mobile-pdf-surface="true"]';
    let el = win.document?.querySelector?.(`${surface} [data-pdfjs-content="true"]`)?.parentElement;
    while (el && el !== win.document.body) {
      if (isVerticalScroller(win, el)) return el;
      el = el.parentElement;
    }
    return null;
  };
  /*
   * The keyboard is going down: every list it moved goes back - on the same
   * clock, the exact reverse of the reveal - unless you scrolled it yourself
   * meanwhile; then it only comes back out of the room that is going away.
   */
  const returnScrollers = () => {
    const scrollers = new Set([...rooms.keys(), ...revealedScrollers.keys()]);
    const page = scrollRoom ? pdfScroller() : null;
    if (page) scrollers.add(page);
    scrollers.forEach((el) => {
      const revealed = revealedScrollers.get(el);
      const room = el === page ? scrollRoom : (rooms.get(el) || 0);
      if (!el.isConnected || !el.getClientRects?.().length) {
        if (rooms.has(el)) dropRoom(el);
        return;
      }
      const at = scrollTargetOf(el);
      const shownAt = el.scrollTop;
      let to = revealed && Math.abs(at - revealed.to) < 2 ? revealed.from : at;
      to = Math.max(0, Math.min(to, el.scrollHeight - room - el.clientHeight));
      if (rooms.has(el)) dropRoom(el);
      if (Math.abs(to - at) >= 1 || flipOffsetOf(win, el)) moveScroller(win, el, to, { fromTop: shownAt });
    });
    revealedScrollers.clear();
  };

  /*
   * DESKTOP LAYOUT (iPad, touch laptop). There are no bottom sheets; a field
   * sits in a list (the right rail's Survey list, a side panel), on the page,
   * or in a dialog. Each list that holds the field gets the keyboard's room at
   * its end, exactly as a phone browse panel's lists do, so a row low in the
   * rail can be scrolled above the keyboard even when the list is short. The
   * page area is left out: it has its own room (--keyboard-scroll-room).
   */
  const applyFieldRooms = (field, px) => {
    const doc = win.document;
    if (!doc || !field || !(px > 0)) return;
    const keyboardTop = (Number(win.innerHeight) || 0) - px;
    let el = field.parentElement;
    while (el && el !== doc.body && el !== doc.documentElement) {
      const overflowY = win.getComputedStyle(el).overflowY;
      if ((overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay')
        && el.clientHeight > 40
        && !el.querySelector?.(':scope > [data-pdfjs-content]')) {
        const box = el.getBoundingClientRect();
        const need = Math.ceil(box.bottom - keyboardTop);
        if (need > (rooms.get(el) || 0)) giveRoom(el, box, need);
      }
      el = el.parentElement;
    }
    applyResultsRooms(field, keyboardTop);
  };
  // The list a window's search is over stands under the field, not round it
  // (the file window). Its last rows need the same room, or no finger can bring
  // them out from under the keys. Full or not: what a search finds fills it later.
  const applyResultsRooms = (field, keyboardTop) => {
    const dialog = field.closest?.('[role="dialog"], [role="alertdialog"]');
    if (!dialog?.children || dialog.closest?.('[data-mobile-sheet]')) return;
    const visit = (node, depth) => {
      for (const el of node.children) {
        if (el.contains?.(field) || !/auto|scroll|overlay/.test(win.getComputedStyle(el).overflowY)
          || el.tagName === 'TEXTAREA') {
          if (depth < 8) visit(el, depth + 1);
          continue;
        }
        const strip = el.scrollWidth > el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1;
        if (strip || el.clientHeight <= 40) continue;
        const box = el.getBoundingClientRect();
        const need = Math.ceil(box.bottom - keyboardTop);
        if (need > (rooms.get(el) || 0)) giveRoom(el, box, need);
      }
    };
    visit(dialog, 0);
  };

  /*
   * DESKTOP LAYOUT: a dialog (or a small fixed bar or popover) that holds the
   * field and is still covered once its lists have moved stands ON the
   * keyboard: it is lifted by the least amount that clears it (never past
   * the top of the screen), on the keyboard's own clock, and goes back down
   * with the keyboard. Panel-sized holders never move. A holder can opt in
   * with data-keyboard-lift.
   */
  const LIFT_TOP_GAP_PX = 8;
  const LIFT_MAX_SHARE = 0.7;
  const LIFT_LABEL_PX = 32;
  const lifts = new Map(); // holder -> px lifted (its resting translate)
  const liftAnims = new Map();
  const liftOffsetOf = (holder) => {
    const value = win.getComputedStyle(holder).translate;
    if (!value || value === 'none') return 0;
    return parseFloat(String(value).split(' ')[1]) || 0;
  };
  const liftHolderOf = (field) => {
    const doc = win.document;
    const marked = field.closest?.('[data-keyboard-lift], [role="dialog"], [role="alertdialog"]');
    let holder = marked || null;
    if (!holder) {
      let el = field.parentElement;
      while (el && el !== doc?.body && el !== doc?.documentElement) {
        if (win.getComputedStyle(el).position === 'fixed') { holder = el; break; }
        el = el.parentElement;
      }
    }
    if (!holder) return null;
    // Of a phone's sheet only a foot that asks for it moves (inSheetFoot).
    if (holder.closest?.('[data-mobile-sheet]') && !holder.hasAttribute('data-keyboard-lift')) return null;
    // A comment's card keeps itself above the keyboard, beside its pin.
    if (field.closest?.('[data-pin-card], [data-pin-composer]')) return null;
    const height = holder.getBoundingClientRect().height;
    if (!(height > 0) || height > (Number(win.innerHeight) || 0) * LIFT_MAX_SHARE) return null;
    // Something else already places it with `translate` (not ours): leave it.
    if (!lifts.has(holder) && liftOffsetOf(holder)) return null;
    return holder;
  };
  const animateLift = (holder, to, onDone) => {
    const from = liftOffsetOf(holder);
    liftAnims.get(holder)?.cancel();
    liftAnims.delete(holder);
    holder.style.translate = to ? `0 ${to}px` : '';
    const now = nowOf(win);
    const follow = Math.abs(to - from) >= 0.5 && typeof holder.animate === 'function' && !prefersReducedMotion(win)
      ? followFrames(motionClock(now), from, to, now, Math.abs(from) < 0.5)
      : null;
    if (!follow) { onDone?.(); return; }
    const anim = holder.animate(
      follow.points.map(({ y, offset }) => ({ translate: `0 ${y}px`, offset })),
      { duration: follow.ms, easing: follow.easing },
    );
    liftAnims.set(holder, anim);
    anim.onfinish = () => {
      if (liftAnims.get(holder) !== anim) return;
      liftAnims.delete(holder);
      onDone?.();
    };
  };
  const dropLift = (holder) => {
    lifts.delete(holder);
    if (!holder.isConnected) { liftAnims.get(holder)?.cancel(); liftAnims.delete(holder); holder.style.translate = ''; return; }
    animateLift(holder, 0);
  };
  const dropLifts = (keep = null) => {
    [...lifts.keys()].forEach((holder) => { if (holder !== keep) dropLift(holder); });
  };
  // A window that fits above the keyboard whole is only lifted: how far it has
  // still to go. Its lists used to scroll first, which cut the row over the
  // field in half (Apply to pages, KAL-1018). So is one a little too tall, when
  // its title may leave by the top with the field still in sight (Add signature
  // on a small phone: its list scrolled too, and left a gap over the buttons).
  // 0 when the lift can't do it alone.
  const wholeLiftLeft = (field) => {
    const holder = liftHolderOf(field);
    if (!holder) return 0;
    const box = holder.getBoundingClientRect();
    const visibleBottom = (Number(win.innerHeight) || 0) - Math.max(0, inset);
    const left = Math.max(0, box.bottom + LIFT_TOP_GAP_PX - visibleBottom);
    const whole = box.height + 2 * LIFT_TOP_GAP_PX <= visibleBottom;
    return whole || left <= field.getBoundingClientRect().top - LIFT_LABEL_PX ? left : 0;
  };
  const liftHolders = (field) => {
    const holder = liftHolderOf(field);
    dropLifts(holder);
    if (!holder) return;
    // Where the holder and the field are at rest: without our lift, and
    // with the lists they sit in already where the reveal is taking them.
    const shown = liftOffsetOf(holder);
    let pending = 0;
    for (let el = field.parentElement; el && el !== holder; el = el.parentElement) {
      if (scrollGlides.has(el) || scrollFlips.has(el)) pending += (scrollTargetOf(el) - el.scrollTop) + flipOffsetOf(win, el);
    }
    const box = holder.getBoundingClientRect();
    const rect = field.getBoundingClientRect();
    const holderTop = box.top - shown;
    const holderBottom = box.bottom - shown;
    const fieldBottom = rect.bottom - shown - pending;
    const visibleBottom = (Number(win.innerHeight) || 0) - Math.max(0, inset);
    const margin = Number(field.getAttribute?.(KEYBOARD_REVEAL_MARGIN_ATTR)) || REVEAL_MARGIN_PX;
    // The whole holder above the keyboard when it fits (a dialog keeps its
    // buttons in sight); at the least, the field.
    const want = Math.max(holderBottom + LIFT_TOP_GAP_PX, fieldBottom + margin) - visibleBottom;
    // Too tall for the room left (a small phone): the title may leave by the
    // top when that keeps the field and the button under it both in sight.
    const most = holderTop - LIFT_TOP_GAP_PX;
    const fits = want <= rect.top - shown - pending - LIFT_LABEL_PX;
    const lift = Math.round(Math.max(0, fits ? want : Math.min(want, most)));
    if (lift < 1) {
      if (lifts.has(holder)) dropLift(holder);
      return;
    }
    if (lifts.get(holder) === lift) return;
    lifts.set(holder, lift);
    animateLift(holder, -lift);
  };

  /*
   * A tall window whose buttons stand under its list (Project settings on a
   * small phone) rises until they stand on the keyboard, as far as its field
   * can go up; its title may leave by the top. False when that would leave the
   * field covered, or when the field shows and the buttons can't come up: then
   * the list scrolls, as before. Walkthru's raiseToFoot is the same (KAL-1018).
   */
  const FOOT_PX = 40; // less than this under the list is its padding, not buttons
  const TALL_FIELD_PX = 64; // as much of a tall text box as must show
  const raiseToFoot = (field) => {
    const holder = field.closest?.('[role="dialog"], [role="alertdialog"]');
    if (!holder || field.closest('[data-pin-card], [data-pin-composer]')) return false;
    const box = holder.getBoundingClientRect();
    if (box.height <= (Number(win.innerHeight) || 0) * LIFT_MAX_SHARE) return false;
    const shown = liftOffsetOf(holder);
    if (shown && !lifts.has(holder)) return false;
    let list = field.parentElement;
    while (list && list !== holder && !/auto|scroll|overlay/.test(win.getComputedStyle(list).overflowY)) list = list.parentElement;
    if (!list || list === holder || box.bottom - list.getBoundingClientRect().bottom < FOOT_PX) return false;
    revealAboveKeyboard(field, { win, inset: 0, animate: true }); // out from under the list's foot
    const rect = field.getBoundingClientRect();
    const top = rect.top - shown - (scrollTargetOf(list) - list.scrollTop) - flipOffsetOf(win, list);
    const visibleBottom = (Number(win.innerHeight) || 0) - Math.max(0, inset);
    const want = Math.round(box.bottom - shown + LIFT_TOP_GAP_PX - visibleBottom);
    const lift = Math.round(Math.max(0, Math.min(want, top - LIFT_LABEL_PX - LIFT_TOP_GAP_PX)));
    if (lift < want && top + rect.height + LIFT_TOP_GAP_PX <= visibleBottom) return false;
    if (top + Math.min(rect.height, TALL_FIELD_PX) - lift + LIFT_TOP_GAP_PX > visibleBottom) return false;
    dropLifts(holder);
    if (lift < 1 || lifts.get(holder) === lift) return true;
    lifts.set(holder, lift);
    animateLift(holder, -lift);
    return true;
  };

  // PHONE: a window in the middle of the screen (Share, New hyperlink) is no
  // bottom sheet, so nothing raised it: the guest link's password and the
  // "Create" button sat under the keys (KAL-1018). It takes the desktop
  // layout's room and lift.
  const inPhoneWindow = (field) => Boolean(field.closest?.('[role="dialog"], [role="alertdialog"]'))
    && !field.closest('[data-mobile-sheet]');

  // A chat's box to type in stands at the foot of its panel, under the list and
  // not in it, so no list can bring it up: the Survey agent's sat wholly under
  // the keys (KAL-1018). The foot is lifted onto the keyboard, and the list over
  // it gets that much more room. A list that shows its end keeps showing it.
  const sheetFootOf = (field) => {
    const foot = field.closest?.('[data-keyboard-lift]');
    return foot?.closest('[data-mobile-sheet]') ? foot : null;
  };
  const applyFootRoom = (foot) => {
    const keyboardTop = (Number(win.innerHeight) || 0) - inset;
    const box = foot.getBoundingClientRect();
    const covered = Math.ceil(box.bottom - liftOffsetOf(foot) + LIFT_TOP_GAP_PX - keyboardTop);
    if (covered < 1) return;
    const base = foot.closest('[data-sheet-foot]') || foot;
    [...(base.parentElement?.children || [])].forEach((el) => {
      if (el === base || !/auto|scroll|overlay/.test(win.getComputedStyle(el).overflowY)) return;
      const room = rooms.get(el) || 0;
      const atEnd = el.scrollTop > 0 && scrollTargetOf(el) + el.clientHeight >= el.scrollHeight - room - 2;
      const need = Math.ceil(el.getBoundingClientRect().bottom - box.top + liftOffsetOf(foot)) + covered;
      if (need !== room) giveRoom(el, el.getBoundingClientRect(), need);
      // It fills what the foot leaves. Held at a height, it left the foot
      // hanging over the keys once the foot got smaller.
      el.style.setProperty(KEYBOARD_ROOM_HOLD_VAR, 'none');
      if (atEnd && need > room) moveScroller(win, el, el.scrollHeight - el.clientHeight, { reveal: true });
    });
  };
  const liftFoot = (field, foot) => {
    watchFoot(foot);
    withSheetsAtRest(win.document, () => {
      applyFootRoom(foot);
      liftHolders(field);
    });
  };
  // The foot changes size with no typing: a photo is added, a message is sent.
  let footWatch = null;
  let footWatched = null;
  const watchFoot = (foot) => {
    if (foot === footWatched || !win.ResizeObserver) return;
    footWatch ||= new win.ResizeObserver(() => scheduleReveal());
    footWatch.disconnect();
    footWatched = foot;
    if (foot) footWatch.observe(foot);
  };

  let turning = false; // see onWindowResize
  let turned = false;
  const reveal = () => {
    revealFrame = 0;
    if (disposed || turning) return;
    const field = activeEditable();
    if (!field || !(inset > 0)) return;
    const foot = desktop ? null : sheetFootOf(field);
    if (foot) { liftFoot(field, foot); return; }
    applyRooms(inset);
    const raises = desktop || inPhoneWindow(field);
    if (raises && raiseToFoot(field)) return;
    // The lift does this much of the way by itself; its lists do the rest.
    const listInset = raises ? inset - wholeLiftLeft(field) : inset;
    if (raises) applyFieldRooms(field, listInset);
    revealAboveKeyboard(field, { win, inset: listInset, animate: true, back: turned });
    if (raises) liftHolders(field);
    else dropLifts();
  };
  const scheduleReveal = () => {
    if (revealFrame || disposed) return;
    if (raf) revealFrame = raf(reveal);
    else reveal();
  };
  // A sheet growing to its full height (useMobileSheetMotion), or the lift
  // settling, moves the field after the first reveal: look again once those
  // transitions are done.
  const revealLater = (ms) => {
    if (!setTimer) return;
    const id = setTimer(() => { revealTimers.delete(id); reveal(); }, ms);
    revealTimers.add(id);
  };

  /*
   * The phone is turned while you type. The keyboard has a new height, and
   * what holds the field takes its new place some frames after the window
   * does: a sheet its new height, the page its new size. A reveal in between
   * leaves the field under the keys, or pushes it up behind the bars
   * (KAL-1018). So nothing moves until the field stands still, and it is looked
   * for again each time it comes to rest. The lists' room is measured afresh:
   * it holds a list at the height it had.
   */
  const TURN_SETTLES_MS = 1500;
  const STILL_FRAMES = 3;
  let lastWidth = Number(win.innerWidth) || 0;
  let turnFrame = 0;
  const endTurn = () => {
    if (turnFrame) win.cancelAnimationFrame?.(turnFrame);
    turnFrame = 0;
    turning = false;
    turned = false;
  };
  const refit = () => {
    const at = [...rooms.keys()].map((el) => [el, el.scrollTop]);
    at.forEach(([el]) => dropRoom(el));
    applyRooms(inset);
    const field = activeEditable();
    if (desktop || inPhoneWindow(field)) applyFieldRooms(field, inset);
    at.forEach(([el, top]) => { if (rooms.has(el)) el.scrollTop = top; });
    reveal();
  };
  const watchTurn = () => {
    const until = nowOf(win) + TURN_SETTLES_MS;
    let last = '';
    let shownFor = '';
    let still = 0;
    turning = true;
    turned = true;
    const look = () => {
      turnFrame = 0;
      const field = disposed ? null : activeEditable();
      if (!field || !(inset > 0)) { endTurn(); return; }
      const rect = field.getBoundingClientRect();
      const place = [rect.top, rect.height, inset].map(Math.round).join();
      still = place === last ? still + 1 : 0;
      last = place;
      const over = nowOf(win) >= until;
      if ((still === STILL_FRAMES || over) && place !== shownFor) {
        shownFor = place;
        turning = false;
        refit();
      }
      if (over) endTurn();
      else turnFrame = raf(look);
    };
    turnFrame = raf(look);
  };
  const onWindowResize = () => {
    const width = Number(win.innerWidth) || 0;
    if (width !== lastWidth) {
      lastWidth = width;
      endTurn();
      if (raf && inset > 0 && activeEditable()) watchTurn();
    }
    schedule();
  };

  // When focus left the last field (the hide's clock starts there, a frame
  // before the controller is sure no other field took it).
  let hideStartAt = null;
  const moveClock = (next) => {
    const now = nowOf(win);
    const current = keyboardClockRunning(now) ? keyboardClockValue(now) : inset;
    if (next > 0) {
      // The real height correcting the guess (or a taller keyboard, emoji):
      // the running rise bends to it. Anything else starts a rise.
      if (keyboardClock.phase === 'show' && inset > 0) retargetKeyboardClock(next, now);
      else startKeyboardClock('show', current, next, now);
    } else {
      startKeyboardClock('hide', current, 0, Math.min(now, hideStartAt ?? now));
    }
  };

  const writeInset = (next) => {
    if (next === inset) return inset;
    moveClock(next);
    // Going down: the lists the reveal moved go back first, measured while
    // their room still exists.
    if (next === 0) { returnScrollers(); dropLifts(); }
    inset = next;
    root.style.setProperty(KEYBOARD_INSET_VAR, `${next}px`);
    if (next > 0) root.setAttribute(KEYBOARD_OPEN_ATTR, 'true');
    else root.removeAttribute(KEYBOARD_OPEN_ATTR);
    if (next > 0) {
      holdScrollRoom(next);
    } else if (scrollRoom && setTimer) {
      // The page keeps its room until it has glided back out of it.
      if (scrollRoomTimer) clearTimer(scrollRoomTimer);
      const left = keyboardClock.start + keyboardClock.ms - nowOf(win);
      scrollRoomTimer = setTimer(() => { scrollRoomTimer = 0; dropScrollRoom(); }, Math.max(0, left) + 40);
    } else {
      dropScrollRoom();
    }
    onInsetChange?.(next);
    // Deferred one frame: the inset has to land in layout (sheet lift, PDF
    // scroll range) and React has to commit what the focus changed (a browse
    // panel rising to Full) before the field can be measured against it.
    if (next > 0) scheduleReveal();
    return inset;
  };

  const clearPrediction = () => {
    predictedInset = 0;
    if (predictTimer) clearTimer(predictTimer);
    predictTimer = 0;
  };
  const endHide = () => {
    hiding = false;
    if (hideTimer) clearTimer(hideTimer);
    hideTimer = 0;
  };

  // Undo the browser's own "scroll the document so the focused field shows".
  // With the shell pinned there is normally nothing to undo; WebKit can still
  // offset the visual viewport inside the layout viewport, and that is what
  // drags the fixed chrome off the top of the screen.
  const pinDocument = () => {
    const vv = win.visualViewport;
    const pageY = Number(win.scrollY ?? win.pageYOffset ?? 0) || 0;
    const pageX = Number(win.scrollX ?? win.pageXOffset ?? 0) || 0;
    const offsetTop = Number(vv?.offsetTop) || 0;
    const offsetLeft = Number(vv?.offsetLeft) || 0;
    if (!pageY && !pageX && !offsetTop && !offsetLeft) return;
    win.scrollTo?.(0, 0);
    const doc = win.document;
    const scroller = doc?.scrollingElement || doc?.documentElement;
    if (scroller) { scroller.scrollTop = 0; scroller.scrollLeft = 0; }
    if (doc?.body) { doc.body.scrollTop = 0; doc.body.scrollLeft = 0; }
  };

  const update = () => {
    frame = 0;
    if (disposed) return inset;
    const pinch = pinched();
    if (!pinch) pinDocument();
    // A native plugin height wins only when it is the larger of the two: with
    // `Keyboard.resize: "none"` the webview is not resized, and visualViewport
    // is still the honest measure in every WKWebView build we ship to.
    let measured = Math.max(pinch ? 0 : measureKeyboardInset(win), nativeInset);
    if (hiding) {
      if (measured > 0) measured = 0;
      else endHide();
    }
    if (measured > 0) {
      // The real keyboard replaces the guess, and becomes the next guess.
      clearPrediction();
      rememberInset(win, measured);
    }
    return writeInset(measured || predictedInset);
  };

  const schedule = () => {
    if (frame || disposed) return;
    if (raf) {
      frame = raf(update);
      return;
    }
    update();
  };

  // Step 4 in the header: runs synchronously inside the focus dispatch, i.e.
  // before WebKit measures the field to decide whether to pan the page. The
  // keyboard clock starts here (writeInset), not at the first resize event.
  const onFocusIn = (event) => {
    const field = isKeyboardEditable(event?.target) ? event.target : null;
    if (field && !disposed) {
      if (focusOutFrame) { caf(focusOutFrame); focusOutFrame = 0; }
      if (hiding) { endHide(); update(); }
      if (predicts && inset === 0) {
        predictedInset = predictKeyboardInset(win);
        if (predictTimer) clearTimer(predictTimer);
        predictTimer = setTimer
          ? setTimer(() => { predictTimer = 0; predictedInset = 0; update(); }, KEYBOARD_PREDICT_TIMEOUT_MS)
          : 0;
        writeInset(predictedInset);
      }
      // The reveal itself waits for the next frame (scheduleReveal, also run
      // by writeInset): it moves on the keyboard's clock from there, in one
      // motion, against the layout the focus produced. Measuring now would
      // see a browse panel still at Standard and need a second move later.
      // On iOS WebKit's own pan is already off (step 6), so nothing is lost.
      if (!raf && !field.closest?.(`[${KEYBOARD_REVEAL_DEFER_ATTR}]`)) {
        revealAboveKeyboard(field, { win, inset, animate: true });
      }
      scheduleReveal();
      // Safety net once the keyboard has landed: only moves if something
      // (an editor placing its box late) still leaves the field covered.
      revealLater(KEYBOARD_MOTION_MS + 30);
    }
    schedule();
  };

  const onFocusOut = () => {
    if (disposed) return;
    // Focus moving field to field keeps the keyboard up: decide a frame later.
    // Left for good: the keyboard starts down now, so everything that follows
    // it starts down with it - on a clock that started at the blur - instead
    // of a frame-or-more later when the viewport catches up.
    if (inset > 0 && raf && !focusOutFrame) {
      const blurAt = nowOf(win);
      focusOutFrame = raf(() => {
        focusOutFrame = 0;
        if (activeEditable()) return;
        clearPrediction();
        if (hidesOnBlur && !hiding) {
          hiding = true;
          hideTimer = setTimer ? setTimer(() => { hideTimer = 0; hiding = false; update(); }, KEYBOARD_PREDICT_TIMEOUT_MS) : 0;
        }
        hideStartAt = blurAt;
        update();
        hideStartAt = null;
      });
    }
    schedule();
  };

  // Step 6: iOS taps on a field, and focus() calls from our own code, focus
  // with preventScroll (installFocusWithoutPan below).
  const focusTakeover = takesOverTaps
    ? installFocusWithoutPan(win, { desktop, takeOverFocus: takesOverFocus })
    : null;

  // Typing can grow the field (a callout wrapping onto a new line) down under
  // the keyboard: follow it.
  // ...and what you type can change a list (Search results arrive a moment
  // later): look at the lists' room again once they have settled.
  let roomTimer = 0;
  const onInput = () => {
    if (inset <= 0) return;
    scheduleReveal();
    if (!setTimer) return;
    if (roomTimer) clearTimer(roomTimer);
    roomTimer = setTimer(() => { roomTimer = 0; if (inset > 0 && !disposed) applyRooms(inset); }, 600);
  };
  const onTransitionEnd = (event) => {
    if (inset <= 0) return;
    const field = activeEditable();
    if (field && event?.target?.contains?.(field)) scheduleReveal();
  };

  // Capacitor's @capacitor/keyboard plugin publishes these on window. They are
  // plain DOM events, so listening costs nothing when the plugin is absent —
  // which it is today; visualViewport carries the whole job in that case.
  const onNativeShow = (event) => {
    const height = Number(event?.detail?.keyboardHeight);
    nativeInset = Number.isFinite(height) && height >= KEYBOARD_MIN_INSET_PX
      ? Math.round(height)
      : 0;
    schedule();
  };
  const onNativeHide = () => {
    nativeInset = 0;
    schedule();
  };

  // KAL-461: leaving the app (home swipe, app switcher, a call) ends the typing
  // in a sheet or a dialog, so a field that saves when you leave it (a Survey
  // Marker's name, a space or region name) saves now. iOS may close a page that
  // sits in the background - the Expo shell then reloads it - and an unsaved
  // field would be gone. Typing on the page itself (the PDF text box) is left
  // alone: it has its own commit rules.
  // On the desktop layout only iOS can close a page in the background; a
  // touch laptop switching windows keeps its field focused as before.
  const commitsWhenHidden = !desktop || isAppleTouchWebKit(win);
  const onAppHidden = (event) => {
    if (!commitsWhenHidden) return;
    if (event?.type === 'visibilitychange' && win.document?.visibilityState !== 'hidden') return;
    commitPanelTyping(win.document);
  };
  win.document?.addEventListener?.('visibilitychange', onAppHidden);
  win.addEventListener?.('pagehide', onAppHidden);

  const vv = win.visualViewport || null;
  vv?.addEventListener?.('resize', schedule);
  vv?.addEventListener?.('scroll', schedule);
  win.addEventListener?.('resize', onWindowResize);
  win.addEventListener?.('orientationchange', schedule);
  win.addEventListener?.('scroll', schedule, true);
  win.addEventListener?.('focusin', onFocusIn);
  win.addEventListener?.('focusout', onFocusOut);
  win.addEventListener?.('input', onInput, true);
  win.addEventListener?.('transitionend', onTransitionEnd, true);
  win.addEventListener?.('keyboardWillShow', onNativeShow);
  win.addEventListener?.('keyboardDidShow', onNativeShow);
  win.addEventListener?.('keyboardWillHide', onNativeHide);
  win.addEventListener?.('keyboardDidHide', onNativeHide);

  update();

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    footWatch?.disconnect();
    caf(frame);
    caf(revealFrame);
    caf(focusOutFrame);
    frame = 0;
    revealFrame = 0;
    focusOutFrame = 0;
    clearPrediction();
    endHide();
    focusTakeover?.dispose();
    revealTimers.forEach((id) => clearTimer(id));
    revealTimers.clear();
    if (roomTimer) clearTimer(roomTimer);
    [...rooms.keys()].forEach(dropRoom);
    revealedScrollers.clear();
    liftAnims.forEach((anim) => anim.cancel());
    liftAnims.clear();
    lifts.forEach((px, holder) => { holder.style.translate = ''; });
    lifts.clear();
    dropScrollRoom();
    resetKeyboardClock();
    win.document?.removeEventListener?.('visibilitychange', onAppHidden);
    win.removeEventListener?.('pagehide', onAppHidden);
    vv?.removeEventListener?.('resize', schedule);
    vv?.removeEventListener?.('scroll', schedule);
    win.removeEventListener?.('resize', onWindowResize);
    endTurn();
    win.removeEventListener?.('orientationchange', schedule);
    win.removeEventListener?.('scroll', schedule, true);
    win.removeEventListener?.('focusin', onFocusIn);
    win.removeEventListener?.('focusout', onFocusOut);
    win.removeEventListener?.('input', onInput, true);
    win.removeEventListener?.('transitionend', onTransitionEnd, true);
    win.removeEventListener?.('keyboardWillShow', onNativeShow);
    win.removeEventListener?.('keyboardDidShow', onNativeShow);
    win.removeEventListener?.('keyboardWillHide', onNativeHide);
    win.removeEventListener?.('keyboardDidHide', onNativeHide);
    root.style.removeProperty(KEYBOARD_INSET_VAR);
    root.removeAttribute(KEYBOARD_OPEN_ATTR);
    inset = 0;
  };

  return {
    update,
    dispose,
    getInset: () => inset,
  };
}
