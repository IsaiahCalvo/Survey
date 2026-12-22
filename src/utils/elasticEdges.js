// Edge "rubber band" + zoom-limit overshoot, shared by the phone (touch) and
// desktop (wheel / trackpad) viewers (owner 2026-10-02, Drawboard PDF iPhone
// parity; desktop added the same day: "I wish the desktop version had the same
// slingshot/spring back effect when scrolling to extents"). Pure math only —
// PdfjsViewerContainer owns the DOM. Renamed from mobileElasticEdges.js.
//
// UX intent: at a document edge, or past the min/max zoom, the page is allowed
// to go a little further under the fingers with growing resistance, and eases
// back after release. Nothing ever jumps. Numbers were measured frame-by-frame
// from the owner's 60fps screen recording of Drawboard PDF on an iPhone
// (scratchpad/edgeBounce, 2026-10-02):
//   - edge pull release: page edge returns like a critically damped spring
//     from rest, omega ~11-14 rad/s (312pt -> 37% at 200ms, 7% at 400ms,
//     1% at 600ms, no bounce-past). We use omega 11, which lands on
//     exactly that: (1 + 11t)e^(-11t) = 35.5% / 6.6% / 1.0% (owner 2026-10-02;
//     it was 13, which left only 27% / 3.4% / 0.4% - firmer than Drawboard).
//   - zoom past max: readout 3005% climbed to 5325% (x1.77) ever slower and
//     flattened there — two separate pinches both levelled off at ~5300%, so
//     the ceiling is real and is approached quickly (x1.49 within 100 ms,
//     x1.70 by 300 ms); past min: 28% fell to 12% (x0.43). A tanh curve in
//     log-zoom fits that fast levelling; the iOS edge curve below never gets
//     near its ceiling. On release the view eased back in ~250 ms with an
//     ease-in-out curve (sine shape).
//   - resistance while dragging: the iOS UIScrollView rubber band
//     offset = (1 - 1 / (x * 0.55 / d + 1)) * d (the finger itself is not
//     visible in the recording, so this curve is iOS's, not a guess).
// Desktop uses the same curve, spring and 30% cap through createWheelOverscroll
// below (wheel events have no finger, so the controller decides what is a push,
// a momentum tail or a mouse notch).

export const ELASTIC_RUBBER_COEFFICIENT = 0.55;
// Zoom overshoot ceilings, in log-scale units (asymptotes of the rubber curve).
export const ELASTIC_ZOOM_OVER_MAX = Math.log(1.8);
export const ELASTIC_ZOOM_UNDER_MIN = Math.log(1 / 0.43);
export const ELASTIC_SPRING_OMEGA = 11;
export const ELASTIC_ZOOM_EASE_MS = 250;
// Immediate Apple/Drawboard rubber-band zoom return decay (1/s): launches at
// full speed on release (no ease-in hang), ~95% home by 215 ms, settled <0.05%
// by ~350 ms, never bounces past the limit.
export const ELASTIC_ZOOM_SPRING_DECAY = 14;
// Mouse-wheel Ctrl+wheel zoom-limit notch bounce: quick, smooth log-scale tap
// (~8% single notch, soft-capped at ~18%), peaking at ~90 ms and home by ~380 ms.
export const ZOOM_NOTCH_OMEGA = 22;
export const ZOOM_NOTCH_SHARE = 0.085;
export const ZOOM_NOTCH_MAX_LOG = Math.log(1.18);
const ZOOM_RAW_CAP_FRACTION = 0.96;
const ZOOM_NOTCH_PULSE_PEAK = 4 * Math.exp(-2);
const ZOOM_NOTCH_PULSE_LIFE_S = 0.45;
// Momentum into an edge: cap the bounce so a hard flick never throws the page
// more than this share of the viewport past the edge.
export const ELASTIC_MAX_BOUNCE_FRACTION = 0.3;

const finite = (value, fallback = 0) => (Number.isFinite(value) ? value : fallback);

/** iOS rubber band: how far the page moves for `excess` px of finger travel past an edge. */
export function rubberBand(excess, dimension, coefficient = ELASTIC_RUBBER_COEFFICIENT) {
  const x = finite(excess);
  const d = Math.max(1e-6, finite(dimension, 1));
  if (x === 0) return 0;
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  return sign * (1 - 1 / ((ax * coefficient) / d + 1)) * d;
}

/** Inverse of rubberBand: the finger excess that produces a shown offset. */
export function inverseRubberBand(offset, dimension, coefficient = ELASTIC_RUBBER_COEFFICIENT) {
  const y = finite(offset);
  const d = Math.max(1e-6, finite(dimension, 1));
  if (y === 0) return 0;
  const sign = y < 0 ? -1 : 1;
  const ay = Math.min(Math.abs(y), d * 0.999);
  return sign * ((d / coefficient) * (1 / (1 - ay / d) - 1));
}

/**
 * How fast the page moves per px of finger travel at `excess` px past an edge
 * (the slope of rubberBand): `coefficient` right at the edge, ever less further out.
 */
export function rubberBandSlope(excess, dimension, coefficient = ELASTIC_RUBBER_COEFFICIENT) {
  const d = Math.max(1e-6, finite(dimension, 1));
  const k = (Math.abs(finite(excess)) * coefficient) / d + 1;
  return coefficient / (k * k);
}

/** Clamp `value` into [min, max], letting what is past either end through with resistance. */
export function rubberClamp(value, min, max, dimension, coefficient = ELASTIC_RUBBER_COEFFICIENT) {
  const v = finite(value);
  const lo = finite(min);
  const hi = Math.max(lo, finite(max, lo));
  if (v < lo) return lo + rubberBand(v - lo, dimension, coefficient);
  if (v > hi) return hi + rubberBand(v - hi, dimension, coefficient);
  return v;
}

/** Saturating resistance: slope `coefficient` at the limit, levelling off at `ceiling`. */
function saturate(excess, ceiling, coefficient) {
  return ceiling * Math.tanh((excess * coefficient) / ceiling);
}

/** Inverse of saturate, safely clamped shy of the asymptote. */
function inverseSaturate(shown, ceiling, coefficient) {
  const c = Math.max(1e-6, finite(ceiling, 1));
  const coeff = Math.max(1e-6, finite(coefficient, ELASTIC_RUBBER_COEFFICIENT));
  const u = Math.max(-ZOOM_RAW_CAP_FRACTION, Math.min(ZOOM_RAW_CAP_FRACTION, shown / c));
  return (c / coeff) * Math.atanh(u);
}

/**
 * Zoom with resistance past [minScale, maxScale] (log space, Drawboard-measured
 * ceilings x1.8 / x0.43). A 2x finger spread past the max shows x1.40, 3x
 * shows x1.57, 5x shows x1.70.
 */
export function rubberScale(requestedScale, minScale, maxScale, {
  coefficient = ELASTIC_RUBBER_COEFFICIENT,
  overMax = ELASTIC_ZOOM_OVER_MAX,
  underMin = ELASTIC_ZOOM_UNDER_MIN,
} = {}) {
  const s = finite(requestedScale, 1);
  const lo = Math.max(1e-6, finite(minScale, 1e-6));
  const hi = Math.max(lo, finite(maxScale, lo));
  if (s > hi) return hi * Math.exp(saturate(Math.log(s / hi), overMax, coefficient));
  if (s < lo && s > 0) return lo * Math.exp(saturate(Math.log(s / lo), underMin, coefficient));
  if (s <= 0) return lo * Math.exp(-underMin);
  return s;
}

/**
 * Inverse of rubberScale (clamped shy of the asymptote so raw scale never
 * grows unboundedly when pushing hard past min/max zoom).
 */
export function inverseRubberScale(shownScale, minScale, maxScale, {
  coefficient = ELASTIC_RUBBER_COEFFICIENT,
  overMax = ELASTIC_ZOOM_OVER_MAX,
  underMin = ELASTIC_ZOOM_UNDER_MIN,
} = {}) {
  const s = Math.max(1e-6, finite(shownScale, 1));
  const lo = Math.max(1e-6, finite(minScale, 1e-6));
  const hi = Math.max(lo, finite(maxScale, lo));
  if (s > hi) return hi * Math.exp(inverseSaturate(Math.log(s / hi), overMax, coefficient));
  if (s < lo) return lo * Math.exp(inverseSaturate(Math.log(s / lo), underMin, coefficient));
  return s;
}

/**
 * Advance a zoom gesture's raw & shown scale across limits without accumulating
 * infinite dead-zone excess: pushing past the asymptote caps raw excess cleanly,
 * and reversing direction while overshot unwinds immediately on the first tick.
 */
export function stepRubberScale(currentRawScale, factor, minScale, maxScale, opts = {}) {
  const coefficient = opts.coefficient ?? ELASTIC_RUBBER_COEFFICIENT;
  const overMax = opts.overMax ?? ELASTIC_ZOOM_OVER_MAX;
  const underMin = opts.underMin ?? ELASTIC_ZOOM_UNDER_MIN;
  const lo = Math.max(1e-6, finite(minScale, 1e-6));
  const hi = Math.max(lo, finite(maxScale, lo));
  const f = Math.max(1e-4, finite(factor, 1));
  const raw = Math.max(1e-6, finite(currentRawScale, lo));
  const maxRawCap = hi * Math.exp((overMax / coefficient) * Math.atanh(ZOOM_RAW_CAP_FRACTION));
  const minRawCap = lo * Math.exp(-(underMin / coefficient) * Math.atanh(ZOOM_RAW_CAP_FRACTION));

  let nextRaw;
  if (raw > hi && f < 1) {
    // Reversing back toward maxScale: unwind directly in visible log space so
    // there is zero "stuck" dead-zone even after pushing hard past the limit.
    const shown = rubberScale(raw, lo, hi, opts);
    const targetShown = shown * f;
    nextRaw = targetShown <= hi ? targetShown : inverseRubberScale(targetShown, lo, hi, opts);
  } else if (raw < lo && f > 1) {
    // Reversing back toward minScale: unwind immediately in visible log space.
    const shown = rubberScale(raw, lo, hi, opts);
    const targetShown = shown * f;
    nextRaw = targetShown >= lo ? targetShown : inverseRubberScale(targetShown, lo, hi, opts);
  } else {
    nextRaw = Math.min(maxRawCap, Math.max(minRawCap, raw * f));
  }
  return {
    rawScale: nextRaw,
    shownScale: rubberScale(nextRaw, lo, hi, opts),
  };
}

/**
 * Immediate Apple / WebKit-style rubber-band return for a zoom-limit overshoot:
 * starts moving at full velocity at t = 0 (no slow ease-in hang), decelerates
 * smoothly to exact scale 1 and offset (0, 0), and never bounces past.
 */
export function zoomLimitSpring(z0, tx0, ty0, t, k = ELASTIC_ZOOM_SPRING_DECAY) {
  const safeZ0 = Math.max(1e-4, finite(z0, 1));
  const logZ0 = Math.log(safeZ0);
  const x0 = finite(tx0);
  const y0 = finite(ty0);
  const time = Math.max(0, finite(t));
  const decay = Math.exp(-Math.max(1, finite(k, ELASTIC_ZOOM_SPRING_DECAY)) * time);
  const logZ = logZ0 * decay;
  const z = Math.exp(logZ);
  const tx = x0 * decay;
  const ty = y0 * decay;
  const done = (Math.abs(logZ) < 5e-4 && Math.hypot(tx, ty) < 0.25) || time >= 1.2;
  return done ? { z: 1, tx: 0, ty: 0, done: true } : { z, tx, ty, done: false };
}

/**
 * Tactile log-scale bounce for mouse-wheel Ctrl+wheel notches hitting min or
 * max zoom: pulses smoothly past the limit and springs home without re-layout.
 */
export function createZoomNotchBounce({ omega = ZOOM_NOTCH_OMEGA } = {}) {
  let pulses = [];
  const logAt = (now) => {
    let total = 0;
    for (const p of pulses) {
      if (p.t0 === null) continue;
      const t = (now - p.t0) / 1000;
      if (t <= 0 || t >= ZOOM_NOTCH_PULSE_LIFE_S) continue;
      const u = omega * t;
      total += p.a * u * u * Math.exp(-u);
    }
    return total;
  };
  return {
    kick({ direction = 1, intensity = 1, now = 0 } = {}) {
      const dir = direction < 0 ? -1 : 1;
      const curLog = logAt(now);
      const headroom = Math.max(0, 1 - Math.abs(curLog) / ZOOM_NOTCH_MAX_LOG);
      const scale = Math.max(0.25, Math.min(1.5, finite(intensity, 1)));
      const peak = ZOOM_NOTCH_SHARE * scale * headroom;
      pulses = pulses.filter((p) => p.t0 === null || (now - p.t0) / 1000 < ZOOM_NOTCH_PULSE_LIFE_S);
      if (peak > 1e-4) {
        pulses.push({ t0: null, a: dir * (peak / ZOOM_NOTCH_PULSE_PEAK) });
      }
    },
    frame(now) {
      if (!pulses.length) return { z: 1, active: false };
      for (const p of pulses) if (p.t0 === null) p.t0 = now;
      pulses = pulses.filter((p) => (now - p.t0) / 1000 < ZOOM_NOTCH_PULSE_LIFE_S);
      if (!pulses.length) return { z: 1, active: false };
      const logZ = logAt(now);
      const clamped = Math.max(-ZOOM_NOTCH_MAX_LOG, Math.min(ZOOM_NOTCH_MAX_LOG, logZ));
      return { z: Math.exp(clamped), active: true };
    },
    active() { return pulses.length > 0; },
    reset() { pulses = []; },
  };
}

/**
 * Critically damped spring toward 0 (no bounce-past): position and velocity
 * after `t` seconds from offset x0 moving at v0 (units / s).
 */
export function criticallyDampedSpring(x0, v0, t, omega = ELASTIC_SPRING_OMEGA) {
  const x = finite(x0);
  const v = finite(v0);
  const time = Math.max(0, finite(t));
  const e = Math.exp(-omega * time);
  const b = v + omega * x;
  return {
    x: (x + b * time) * e,
    v: (b - omega * (x + b * time)) * e,
  };
}

/** Sine ease-in-out on [0, 1] — kept for backwards compatibility and tests. */
export function easeInOutSine(u) {
  const p = Math.min(1, Math.max(0, finite(u)));
  return 0.5 - 0.5 * Math.cos(Math.PI * p);
}

/** Bounce from momentum hitting an edge: initial velocity capped to a fraction of the viewport. */
export function capBounceVelocity(velocity, dimension, omega = ELASTIC_SPRING_OMEGA) {
  const v = finite(velocity);
  // Peak of x(t) = v t e^(-wt) is v / (w e).
  const maxV = Math.max(0, finite(dimension)) * ELASTIC_MAX_BOUNCE_FRACTION * omega * Math.E;
  return Math.max(-maxV, Math.min(maxV, v));
}

export function prefersReducedMotion() {
  try {
    return typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

// ---- one transform on top of another --------------------------------------
// Owner 2026-10-04 ("it gets stuck sometimes ... it's weird"): a new gesture
// that lands while a zoom-limit ease is still running used to cut the ease off
// (the page snapped up to x1.8 in one frame). Now the ease keeps running ON TOP
// of the new gesture's live transform, like OpenSeadragon / react-spring: the
// new input takes over from what is shown, nothing ever jumps.
//
// Both transforms map the content node's own px: p -> o + t + s (p - o), with
// o the transform-origin. Returns the composite { tx, ty, s } for origin `inner.o`.
export function composeElasticTransform(inner, outer) {
  const s1 = finite(inner?.s, 1);
  const z = finite(outer?.s, 1);
  const ix = finite(inner?.ox); const iy = finite(inner?.oy);
  const ox = finite(outer?.ox); const oy = finite(outer?.oy);
  return {
    s: z * s1,
    tx: finite(outer?.tx) + z * finite(inner?.tx) + (1 - z) * (ox - ix),
    ty: finite(outer?.ty) + z * finite(inner?.ty) + (1 - z) * (oy - iy),
  };
}

/**
 * A pinch ends while the previous zoom-limit ease is still running on top of
 * it (review 9 / robust 10): the leftover to ease home must be EXACTLY the
 * picture the last frame showed, i.e. the same nesting the render draws with
 * composeElasticTransform - not foldElasticLeftover's multiply-and-add, which
 * is only that picture when both pivots are the same point (pivots 150 px
 * apart with 8% of a x1.8 bounce left: a ~12 px jump in the release frame).
 *
 * `pinch` is the pinch's own leftover in the committed layout ({ ax, ay, z,
 * tx, ty }, pivot in the new scroll space). `ease` is the running ease
 * ({ ax, ay, z, tx, ty }, pivot in the scroll space of the layout it was
 * drawn over). The ease is the OUTER transform: it acts on the picture as
 * drawn, so its pivot keeps its place on screen - in the new scroll space it
 * moves by the scroll change (`scrollShiftX/Y` = new scroll - old scroll),
 * never by the zoom ratio.
 */
export function composeReleaseLeftover(pinch, ease, { scrollShiftX = 0, scrollShiftY = 0 } = {}) {
  if (!ease) return pinch;
  const out = composeElasticTransform(
    { ox: pinch.ax, oy: pinch.ay, s: pinch.z, tx: pinch.tx, ty: pinch.ty },
    {
      ox: finite(ease.ax) + finite(scrollShiftX),
      oy: finite(ease.ay) + finite(scrollShiftY),
      s: ease.z,
      tx: ease.tx,
      ty: ease.ty,
    },
  );
  return { ...pinch, z: out.s, tx: out.tx, ty: out.ty };
}

// ---- phone: one finger past an edge ---------------------------------------
/**
 * One step of a one-finger pan that may run past an edge, for one axis, in
 * scroll space. `scroll` is the scroller's offset, `max` its scroll range (0
 * for a page that fits the screen), `excess` the finger travel already past an
 * edge, `delta` the finger's move (screen px, up = negative). Returns the new
 * scroll offset, the new excess (positive = past the far end) and the offset
 * to draw (negative = the page moves up, with the finger).
 *
 * A page that fits (max 0) has no scroll to use, so ALL finger travel is
 * excess: pushing up past the bottom edge always moves the page up, pulling
 * down past the top edge always moves it down - never the other way.
 */
export function resolveElasticPanStep({ scroll = 0, max = 0, excess = 0, delta = 0, dimension = 1 } = {}) {
  const hi = Math.max(0, finite(max));
  // Start from the in-range scroll: only finger travel may build up excess,
  // never a whole-pixel scroll offset sitting a hair past a fractional max.
  const free = Math.min(Math.max(0, finite(scroll)), hi) + finite(excess) - finite(delta);
  const next = Math.min(Math.max(0, free), hi);
  let left = free - next;
  if (Math.abs(left) < 0.01) left = 0;
  return { scroll: next, excess: left, shown: left ? -rubberBand(left, dimension) : 0 };
}

/**
 * Letting go while the page is pulled past an edge, for one axis (owner
 * 2026-10-07: "from side to side ... there's this reset ... it gets stuck in
 * the middle"). That axis used to drop the finger's speed: the page stopped
 * dead in the release frame and then crept back from rest, so flicking side
 * to side never swung through. Now the page carries on as fast as it moved:
 *  - heading back in where there is document to scroll: the glide takes the
 *    finger's speed like any other flick, and the stretch springs home on top
 *    of it from rest (so the page only ever speeds up through the edge);
 *  - heading further out, or across a page that fits on this axis (nothing
 *    to scroll): the edge spring starts with the page's own speed (the
 *    finger's times the rubber band's give), so it runs on a little or swings
 *    through the middle, then settles. Capped like a flick into an edge.
 * `shown` is the page's offset past the edge (screen px, + = right / down),
 * `excess` the finger travel behind it, `velocity` the finger's (screen px/ms),
 * `room` whether the document can scroll the way the finger is heading.
 * A drift back in too slow to glide past the stretch on its own (glide
 * distance v * tau under |shown|) springs instead, so a slow let-go still
 * lands exactly on the edge, every time.
 * Returns { glide } (px/ms, for the coast) and { spring } (px/s, edge spring).
 */
export function resolveEdgeRelease({
  shown = 0, excess = 0, velocity = 0, dimension = 1, room = false, glideTauMs = 500,
} = {}) {
  const v = finite(velocity);
  const x = finite(shown);
  if (!x) return { glide: v, spring: 0 };
  if (v && Math.sign(v) !== Math.sign(x) && room && Math.abs(v) * finite(glideTauMs, 500) > Math.abs(x)) {
    return { glide: v, spring: 0 };
  }
  const page = v * rubberBandSlope(excess, dimension) * 1000;
  return { glide: 0, spring: capBounceVelocity(page, dimension) };
}

/**
 * A two-axis edge offset with its own spring (review 9 / robust 10 item 2):
 * a one-finger pan that reaches an edge while a zoom-limit bounce is still
 * easing used to REPLACE the bounce with its edge offset - the zoom snapped
 * back to x1 in one frame. Its edge offset lives here instead, drawn as a
 * plain translation on top of the bounce, so both run to the end on their own
 * clocks. set() while the finger holds it; release(now, { vx, vy }) springs it
 * home on the edge spring, starting at that speed (px/s; from rest when left
 * out); frame(now) -> { x, y, active }.
 */
export function createOffsetSpring({ omega = ELASTIC_SPRING_OMEGA } = {}) {
  let s = { mode: 'idle', x: 0, y: 0, t0: 0, vx: 0, vy: 0 };
  const at = (now) => {
    if (s.mode !== 'spring') return { x: s.x, y: s.y, vx: 0, vy: 0 };
    const t = Math.max(0, finite(now) - s.t0) / 1000;
    const a = criticallyDampedSpring(s.x, s.vx, t, omega);
    const b = criticallyDampedSpring(s.y, s.vy, t, omega);
    return { x: a.x, y: b.x, vx: a.v, vy: b.v };
  };
  return {
    set(x, y) { s = { mode: x || y ? 'held' : 'idle', x: finite(x), y: finite(y), t0: 0, vx: 0, vy: 0 }; },
    release(now, { vx = 0, vy = 0 } = {}) {
      if (s.mode === 'held') s = { ...s, mode: 'spring', t0: finite(now), vx: finite(vx), vy: finite(vy) };
    },
    frame(now) {
      if (s.mode === 'idle') return { x: 0, y: 0, active: false };
      const c = at(now);
      if (s.mode === 'spring' && ((Math.hypot(c.x, c.y) < 0.2 && Math.hypot(c.vx, c.vy) < 6)
        || finite(now) - s.t0 > ELASTIC_SPRING_MAX_MS)) {
        s = { mode: 'idle', x: 0, y: 0, t0: 0, vx: 0, vy: 0 };
        return { x: 0, y: 0, active: false };
      }
      return { x: c.x, y: c.y, active: true };
    },
    active() { return s.mode !== 'idle'; },
    held() { return s.mode === 'held'; },
  };
}

// ---- phone: the viewer changes size under a gesture -----------------------
// Real iPhone (Appetize, iOS 26, 2026-10-06): pushing a page that fits the
// screen past its bottom edge left it sitting ~145 px LOWER, cut off by the
// dock, and it only came back seconds later. A page that fits is centred in
// the scroller, so anything that changes the scroller's height while the
// finger is down (Safari's toolbar collapsing or coming back, the visual
// viewport or safe area settling after the keyboard) moved the centring
// margin by half the change in ONE frame - straight down when the viewer grew,
// against a push up. Now that move is held off while the finger is down (the
// page stays exactly where the finger has it) and glides to the new centre on
// the edge spring after the lift; a change that lands while the page is
// already springing home joins that spring. Nothing jumps, nothing moves
// against the finger.

/**
 * How far a page's resting place moved on screen when the viewer was resized:
 * the change of the fit-centring margin, only when the zoom and the tool-strip
 * room did not change too (those keep the page still on their own).
 */
export function resolveFitCentreShift(prev, next) {
  if (!prev || !next) return 0;
  if (Math.abs(finite(prev.scale, 1) - finite(next.scale, 1)) > 1e-9) return 0;
  if (Math.abs(finite(prev.room) - finite(next.room)) > 0.01) return 0;
  if (Math.abs(finite(prev.height) - finite(next.height)) < 0.5) return 0;
  const shift = finite(next.centerPad) - finite(prev.centerPad);
  return Math.abs(shift) < 0.01 ? 0 : shift;
}

/**
 * The visual offset that hides such a move: absorb(shift) keeps the page where
 * it is on screen; it is held while a finger is down and springs to the new
 * resting place after release(now) (critically damped, ~0.6 s, the edge
 * spring). frame(now) -> { y, active }: what to add to the drawn translate.
 */
export function createLayoutShiftHold({ omega = ELASTIC_SPRING_OMEGA } = {}) {
  const IDLE = { mode: 'idle', y: 0, x0: 0, v0: 0, t0: 0 };
  let s = IDLE;
  const at = (now) => {
    if (s.mode === 'held') return { x: s.y, v: 0 };
    if (s.mode !== 'spring') return { x: 0, v: 0 };
    return criticallyDampedSpring(s.x0, s.v0, Math.max(0, finite(now) - s.t0) / 1000, omega);
  };
  return {
    absorb(shift, now, { held = false } = {}) {
      const d = finite(shift);
      if (!d) return;
      const cur = at(now);
      if (held || s.mode === 'held') s = { mode: 'held', y: cur.x - d, x0: 0, v0: 0, t0: 0 };
      else s = { mode: 'spring', y: 0, x0: cur.x - d, v0: cur.v, t0: finite(now) };
    },
    release(now) {
      if (s.mode === 'held') s = { mode: 'spring', y: 0, x0: s.y, v0: 0, t0: finite(now) };
    },
    frame(now) {
      if (s.mode === 'idle') return { y: 0, active: false };
      const { x, v } = at(now);
      if (s.mode === 'spring'
        && ((Math.abs(x) < 0.2 && Math.abs(v) < 6) || finite(now) - s.t0 > ELASTIC_SPRING_MAX_MS)) {
        s = IDLE;
        return { y: 0, active: false };
      }
      return { y: x, active: true };
    },
    active() { return s.mode !== 'idle'; },
    held() { return s.mode === 'held'; },
    reset() { s = IDLE; },
  };
}

// ---- desktop: wheel / trackpad overscroll ---------------------------------
// A wheel stream has no finger to follow and the browser does not say when the
// fingers lift, so the controller sorts each event (same ideas as
// @use-gesture's wheel engine and iOS UIScrollView, ported, no dependency):
//   - a trackpad push at an edge stretches with the same iOS rubber band as a
//     finger (capped at ELASTIC_MAX_BOUNCE_FRACTION of the view);
//   - the stream "ends" WHEEL_OVERSCROLL_IDLE_MS after its last event (the
//     idle timer, like @use-gesture's 140 ms wheelEnd debounce): a stretch then
//     springs home from rest on the phone's critically damped curve;
//   - the macOS momentum tail after the fingers lift is RELEASE-AND-IGNORE:
//     once the recent deltas (mean of the last 3, so jitter cannot hide the
//     decay) fall under WHEEL_TAIL_DROP of the stream's strongest, the page
//     springs home and the rest of the tail is ignored. It used to need five
//     strictly shrinking deltas in a row; real tails jitter, so the page rode
//     the whole tail (up to ~3 s held past the edge - the "stuck" feel);
//   - a tail that only starts after the idle timer fired (a short gap after
//     the lift) is watched for a few events before it may stretch again:
//     decaying deltas are ignored, steady or growing ones are fingers pushing
//     again and catch the page where it is (never a restart from 0);
//   - a fast stream (a fling's momentum) running into an edge hands its speed
//     to the edge spring, capped like the phone flick. Only a stream that was
//     still scrolling before it got there counts: one that starts AT the edge
//     is fingers pushing, however fast, and stretches under them (owner
//     2026-10-26, item 20: a quick touchpad push at the top used to throw the
//     page out 15 px in one frame and pull it back while the fingers pushed);
//   - a mouse notch gives a small, quick bounce (a pulse that starts and ends
//     at rest, so no frame moves more than ~4 px), never a jump. It peaks at
//     100 ms and is gone by ~500 ms (owner 2026-10-26, item 20: the old pulse
//     peaked at ~180 ms and three quick notches floated ~30 px for a second).
// Every state has a way home even if a timer or event is lost: frame() springs
// a stretch that has had no input for WHEEL_STRETCH_WATCHDOG_MS, and ends any
// spring after ELASTIC_SPRING_MAX_MS.
export const WHEEL_OVERSCROLL_IDLE_MS = 100;
// Tighter idle release for native-bounce trackpad streams (macOS / Windows PTP
// finger events arrive every 8-18 ms, slow-drag max gap is 9 ms; 60 ms cuts the
// perceptible pause after a clean finger lift with no momentum tail).
export const WHEEL_OVERSCROLL_MAC_IDLE_MS = 60;
// Above this speed (px/s) a stream reaching an edge counts as momentum hitting
// it (~10 px per 60 Hz event); slower is a deliberate push.
export const WHEEL_FLING_SPEED = 600;
// A notch shows this share of the rubber band of its overflow (100 px -> ~13 px
// on an 830 px view), as a pulse a·(ωt)²·e^(-ωt) that peaks at t = 2/ω (100 ms).
export const WHEEL_NOTCH_SHARE = 0.25;
export const WHEEL_NOTCH_OMEGA = 20;
export const WHEEL_NOTCH_MAX_FRACTION = 0.03;
// Recent deltas under this share of the stream's strongest = the fingers have
// lifted and this is the momentum tail.
export const WHEEL_TAIL_DROP = 0.65;
export const WHEEL_STRETCH_WATCHDOG_MS = 400;
export const ELASTIC_SPRING_MAX_MS = 1500;
const NOTCH_PULSE_PEAK = 4 * Math.exp(-2);
const NOTCH_PULSE_LIFE_S = 0.5;
const STREAM_GAP_MS = 120;
const RECENT_EVENTS = 3;
const PROBE_MAX_EVENTS = 6;
const TAIL_MEMORY_MS = 400;
const NONE = Object.freeze({ prevent: false, scrollBy: 0 });

function notchPulse(a, t, omega) {
  if (t <= 0) return { x: 0, v: 0 };
  const u = omega * t;
  const e = Math.exp(-u);
  return { x: a * u * u * e, v: a * omega * (2 * u - u * u) * e };
}

const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0);

/**
 * Two-axis overscroll state for wheel input. Offsets are in scroll space:
 * positive = past the far end (bottom / right), negative = before the start.
 * `wheel(axis, input)` returns { prevent, scrollBy }: prevent is true only when
 * the event was cancelable and the controller used it to pull a stretch back
 * in (scrollBy = what is left to scroll natively after the stretch is gone).
 * The controller is the ONE owner of the wheel overscroll offset; the viewer
 * only draws frame(now).
 */
export function createWheelOverscroll({ omega = ELASTIC_SPRING_OMEGA, mac = false } = {}) {
  if (mac) return createMacWheelOverscroll();
  const makeAxis = () => ({
    mode: 'idle', excess: 0, x0: 0, v0: 0, t0: 0, pulses: [], dim: 1,
    lastT: -Infinity, vel: 0, notch: false, hadRoom: false,
    recent: [], peakMean: 0, ignore: false, floor: 0, growth: 0, probe: null,
    tailUntil: -Infinity, tailFloor: 0,
  });
  let axes = { x: makeAxis(), y: makeAxis() };
  const capOf = (s) => s.dim * ELASTIC_MAX_BOUNCE_FRACTION;
  const springAt = (s, now) => criticallyDampedSpring(s.x0, s.v0, Math.max(0, now - s.t0) / 1000, omega);
  const stateAt = (s, now) => {
    if (s.mode === 'stretch') {
      const shown = Math.min(Math.abs(rubberBand(s.excess, s.dim)), capOf(s));
      return { x: s.excess < 0 ? -shown : shown, v: 0 };
    }
    if (s.mode !== 'spring') return { x: 0, v: 0 };
    const out = springAt(s, now);
    let { x, v } = out;
    for (const p of s.pulses) {
      if (p.t0 === null) continue;
      const q = notchPulse(p.a, (now - p.t0) / 1000, WHEEL_NOTCH_OMEGA);
      x += q.x;
      v += q.v;
    }
    return { x, v };
  };
  // Fold whatever is showing (stretch, spring, pulses) into one spring state.
  const toSpring = (s, now) => {
    const { x, v } = stateAt(s, now);
    s.mode = 'spring'; s.x0 = x; s.v0 = v; s.t0 = now; s.pulses = []; s.excess = 0;
  };
  // Catch the page where it is and keep stretching from there.
  const toStretch = (s, now) => {
    const { x } = stateAt(s, now);
    const shown = Math.sign(x) * Math.min(Math.abs(x), capOf(s) * 0.999);
    s.mode = 'stretch'; s.excess = inverseRubberBand(shown, s.dim); s.pulses = [];
  };
  // Spring home now and ignore the rest of this stream unless it clearly grows.
  const releaseAndIgnore = (s, now, level) => {
    toSpring(s, now);
    s.ignore = true; s.floor = level; s.growth = 0; s.probe = null;
  };

  function wheelAxis(name, { delta = 0, room = 0, dimension = 1, notch = false, cancelable = false, now = 0 } = {}) {
    const s = axes[name];
    const d = finite(delta);
    s.dim = Math.max(1, finite(dimension, 1));
    const dt = now - s.lastT;
    if (!(dt < STREAM_GAP_MS)) {
      // A new stream: whether it is a mouse wheel is decided by its first
      // event. One that starts while the page is still springing home may be
      // the momentum tail of the push that just ended, so it is watched first.
      // A tail that was being ignored stays ignored across a short hiccup in
      // the event stream (a busy main thread can delay events > 120 ms).
      const springing = s.mode === 'spring' && Math.abs(stateAt(s, now).x) > 0.5;
      const tailGoesOn = now < s.tailUntil && !notch;
      s.notch = Boolean(notch);
      s.hadRoom = false;
      s.vel = d * 60;
      s.recent = []; s.peakMean = 0; s.growth = 0;
      s.ignore = tailGoesOn; s.floor = tailGoesOn ? s.tailFloor : 0;
      s.tailUntil = -Infinity;
      s.probe = !tailGoesOn && springing && !s.notch ? [] : null;
    } else {
      s.vel = 0.5 * s.vel + 0.5 * (d / Math.max(4, dt)) * 1000;
    }
    s.lastT = now;
    const dir = Math.sign(d);
    if (!dir) return NONE;
    const abs = Math.abs(d);
    if (room > 0.5) s.hadRoom = true;
    s.recent.push(abs);
    if (s.recent.length > RECENT_EVENTS) s.recent.shift();
    const level = mean(s.recent);
    s.peakMean = Math.max(s.peakMean, level);
    const cur = stateAt(s, now).x;
    const over = Math.abs(cur) > 0.01;
    if (over && Math.sign(cur) !== dir) {
      // Scrolling back in while past the edge: undo the stretch first, like a
      // finger dragging back. If the browser will scroll anyway (event not
      // cancelable), let the edge spring home instead of moving twice.
      s.ignore = false; s.probe = null;
      if (s.mode === 'stretch' && cancelable) {
        const next = s.excess + d;
        if (Math.sign(next) === Math.sign(s.excess)) { s.excess = next; return { prevent: true, scrollBy: 0 }; }
        s.excess = 0; s.mode = 'idle';
        return { prevent: true, scrollBy: next };
      }
      if (s.mode === 'stretch') toSpring(s, now);
      return NONE;
    }
    const overflow = over ? d : (abs > room ? d - dir * Math.max(0, room) : 0);
    if (!overflow) return NONE;
    if (s.notch) {
      if (s.mode !== 'spring') toSpring(s, now);
      // Quick notches add up, but never past a few percent of the view.
      const headroom = Math.max(0, 1 - Math.abs(cur) / (s.dim * WHEEL_NOTCH_MAX_FRACTION));
      const peak = WHEEL_NOTCH_SHARE * Math.abs(rubberBand(overflow, s.dim)) * headroom;
      s.pulses = s.pulses.filter((p) => p.t0 === null || (now - p.t0) / 1000 < NOTCH_PULSE_LIFE_S);
      // t0 is set by the first frame that draws it: an event that waited in
      // the queue must not start its bounce part-way up (that showed as a step).
      s.pulses.push({ t0: null, a: Math.sign(overflow) * (peak / NOTCH_PULSE_PEAK) });
      return NONE;
    }
    if (s.ignore) {
      // The momentum tail after a bounce or a release: ignored while it
      // decays. Three clearly bigger deltas in a row are fingers pushing again.
      s.floor = Math.min(s.floor, level);
      s.growth = abs > s.floor * 1.5 + 2 ? s.growth + 1 : 0;
      if (s.growth < 3) return NONE;
      s.ignore = false; s.growth = 0; s.peakMean = level;
      toStretch(s, now);
      s.excess += overflow;
      return NONE;
    }
    if (s.probe) {
      s.probe.push(abs);
      const n = s.probe.length;
      if (n < 4) return NONE;
      const first = (s.probe[0] + s.probe[1]) / 2;
      const last = (s.probe[n - 2] + s.probe[n - 1]) / 2;
      if (last < first * 0.9) { releaseAndIgnore(s, now, level); return NONE; }
      if (last <= first * 1.1 && n < PROBE_MAX_EVENTS) return NONE;
      // Steady or growing: fingers pushing again. Catch the page where it is.
      s.probe = null;
    }
    if (s.mode !== 'stretch' && s.hadRoom && Math.abs(s.vel) > WHEEL_FLING_SPEED && Math.sign(s.vel) === dir) {
      // Momentum hitting the edge: bounce with the stream's speed, capped like
      // the phone flick so the page never travels past 30% of the view.
      toSpring(s, now);
      s.v0 = capBounceVelocity(s.v0 + s.vel, s.dim, omega);
      s.ignore = true; s.floor = level; s.growth = 0;
      return NONE;
    }
    if (s.mode !== 'stretch') toStretch(s, now);
    s.excess += overflow;
    if (s.recent.length >= RECENT_EVENTS && s.peakMean >= 2 && level < s.peakMean * WHEEL_TAIL_DROP) {
      // The deltas have dropped well below the stream's strongest: the fingers
      // lifted and this is the momentum tail. Go home now instead of riding it.
      releaseAndIgnore(s, now, level);
    }
    return NONE;
  }

  // The stream stopped (or the window lost focus, the tab was hidden, a zoom
  // took over): a stretch springs home from rest; a spring keeps going.
  function release(now) {
    for (const s of Object.values(axes)) {
      if (s.mode === 'stretch') { toSpring(s, now); s.v0 = 0; }
      if (s.ignore) { s.tailUntil = s.lastT + TAIL_MEMORY_MS; s.tailFloor = s.floor; }
      s.ignore = false; s.probe = null; s.growth = 0;
      s.lastT = -Infinity;
    }
  }

  return {
    wheel: wheelAxis,
    idle: release,
    release,
    // Offsets to draw at `now`; active is false once both axes are home.
    frame(now) {
      const out = { x: 0, y: 0, active: false };
      for (const name of ['x', 'y']) {
        const s = axes[name];
        if (s.mode === 'idle') continue;
        // Watchdog: a stretch nobody is feeding goes home even if the idle
        // timer was lost.
        if (s.mode === 'stretch' && now - s.lastT > WHEEL_STRETCH_WATCHDOG_MS) { toSpring(s, now); s.v0 = 0; }
        for (const p of s.pulses) if (p.t0 === null) p.t0 = now;
        const { x, v } = stateAt(s, now);
        if (s.mode === 'spring') {
          const pulsesLive = s.pulses.some((p) => (now - p.t0) / 1000 < NOTCH_PULSE_LIFE_S);
          const settled = Math.abs(x) < 0.2 && Math.abs(v) < 6;
          if (!pulsesLive && (settled || now - s.t0 > ELASTIC_SPRING_MAX_MS)) {
            s.mode = 'idle';
            s.pulses = [];
            continue;
          }
        }
        out[name] = x;
        out.active = true;
      }
      return out;
    },
    active() { return axes.x.mode !== 'idle' || axes.y.mode !== 'idle'; },
    reset() { axes = { x: makeAxis(), y: makeAxis() }; },
  };
}

// ---- desktop, Nightly flag `native-bounce`: the Mac trackpad, done the
// Safari / Chrome way ---------------------------------------------------------
// Owner 2026-11-25: "the page spring-back is not 100% like Drawboard ... This
// should be some native thing." Replaying real macOS trackpad recordings
// (Safari and Chrome, from the MIT-licensed wheel-gestures test fixtures, in
// tests/fixtures/mac-trackpad/) through createWheelOverscroll above showed why
// it felt off next to a native app:
//   - a normal swipe at an edge drove the page into the 30% cap and held it
//     there flat, like hitting a wall, for 150-250 ms;
//   - after the fingers lifted it rode the momentum tail and only went home
//     ~240 ms late (the tail detector waits for the deltas to drop to 65% of
//     the stream's strongest, and the first momentum event is the strongest);
//   - a slow pull whose deltas wobble down read as "fingers lifted", so the
//     page sprang home under the fingers.
// The browser's own rubber band (WebKit ScrollingEffectsController.mm, Blink
// elastic_overscroll_controller*.cc) knows when the fingers lift from the
// wheel phases, springs home at once with the fingers' speed, and ignores the
// momentum after that. Pages do not get the phases, but every recording shows
// the lift: the fingers' events (every 8-11 ms) stop, ~24 ms pass, and the
// first momentum event is clearly bigger (it carries the speed at 60 Hz).
// This controller watches for that, and for a smooth decay as a backup.
//   - Stretch: the iOS rubber band of the pushed px (wheel px count half,
//     since trackpad deltas are accelerated), with a soft cap at 30% of the
//     view that it nears ever more slowly and never sits flat against.
//   - Release: Blink / WebKit's Mac curve x(t) = (x0 + 0.31 v t) e^(-12.5 t):
//     the page starts home the instant the fingers lift (no slow start), and
//     a lift that was still moving runs on a little first.
//   - Momentum into an edge: the same curve from the edge with the stream's
//     speed, a small bounce like Safari's (3600 px/s peaks at ~33 px).
// Mouse notches keep the quick pulse from the controller above.
export const MAC_RUBBERBAND_DECAY = 20 / 1.6; // Blink kRubberbandStiffness / kRubberbandPeriod
export const MAC_RUBBERBAND_AMPLITUDE = 0.31; // Blink kRubberbandAmplitude
export const MAC_WHEEL_STRETCH_SCALE = 0.5;
const MAC_FLING_BOUNCE_FRACTION = 0.12;
const MAC_LIFT_GAP_MS = 18;
const MAC_LIFT_GAP_RATIO = 1.4;
const MAC_LIFT_JUMP = 1.15;
const MAC_DECAY_EVENTS = 6;
const MAC_DECAY_MIN_INTERVAL_MS = 13;

/** Blink / WebKit's Mac rubber band return: offset at t s from x0, launched with b = 0.31 v (px/s). */
export function macRubberBandSpring(x0, b, t, k = MAC_RUBBERBAND_DECAY) {
  const x = finite(x0);
  const bb = finite(b);
  const time = Math.max(0, finite(t));
  const e = Math.exp(-k * time);
  return { x: (x + bb * time) * e, v: (bb - k * (x + bb * time)) * e };
}

const sortedOf = (list) => [...list].sort((a, b) => a - b);
const median = (list) => (list.length ? sortedOf(list)[Math.floor(list.length / 2)] : 0);
// The fingers' pace: Chrome mixes 8 ms and 16 ms events, so the lower middle.
const lowerMedian = (list) => (list.length ? sortedOf(list)[Math.floor((list.length - 1) / 2)] : 0);

export function createMacWheelOverscroll() {
  const k = MAC_RUBBERBAND_DECAY;
  const makeAxis = () => ({
    mode: 'idle', force: 0, x0: 0, b: 0, t0: 0, pulses: [], dim: 1,
    lastT: -Infinity, vel: 0, notch: false, hadRoom: false, momentum: false,
    gaps: [], deltas: [], ignore: false, floor: 0, growth: 0,
    tailUntil: -Infinity, tailFloor: 0,
  });
  let axes = { x: makeAxis(), y: makeAxis() };
  // The last frame drawn (#2336). A wheel event's timeStamp can be older than
  // that frame (it waited while the frame painted): a change of motion that
  // started there would already be part of a frame along when first drawn and
  // drop a few px more than the curve allows. Each one starts no earlier.
  let lastFrame = -Infinity;
  const notBeforeFrame = (now) => Math.max(now, lastFrame);
  const capOf = (s) => s.dim * ELASTIC_MAX_BOUNCE_FRACTION;
  const shownFor = (s, force) => {
    const cap = capOf(s);
    const rb = Math.abs(rubberBand(force * MAC_WHEEL_STRETCH_SCALE, s.dim));
    return Math.sign(force) * cap * Math.tanh(rb / cap);
  };
  const forceFor = (s, shown) => {
    const cap = capOf(s);
    const u = Math.min(Math.abs(shown) / cap, 0.999);
    const rb = cap * Math.atanh(u);
    return (Math.sign(shown) * Math.abs(inverseRubberBand(rb, s.dim))) / MAC_WHEEL_STRETCH_SCALE;
  };
  const stateAt = (s, now) => {
    if (s.mode === 'stretch') return { x: shownFor(s, s.force), v: 0 };
    if (s.mode !== 'spring') return { x: 0, v: 0 };
    let { x, v } = macRubberBandSpring(s.x0, s.b, (now - s.t0) / 1000, k);
    for (const p of s.pulses) {
      if (p.t0 === null) continue;
      const q = notchPulse(p.a, (now - p.t0) / 1000, WHEEL_NOTCH_OMEGA);
      x += q.x;
      v += q.v;
    }
    return { x, v };
  };
  // Keep whatever is showing, moving as it moves (no jump, no change of speed).
  const toSpring = (s, at) => {
    const now = notBeforeFrame(at);
    const { x, v } = stateAt(s, now);
    s.mode = 'spring'; s.x0 = x; s.b = v + k * x; s.t0 = now; s.pulses = []; s.force = 0;
  };
  // Fingers lifted (or stopped): home from here at once, carrying `velocity`
  // (px/s, + = further past the far edge) like Blink's momentum-animated state.
  // Running on is capped so the page never goes past the soft cap.
  const springHome = (s, at, velocity = 0) => {
    const now = notBeforeFrame(at);
    const { x } = stateAt(s, now);
    let b = MAC_RUBBERBAND_AMPLITUDE * finite(velocity);
    const room = Math.max(0, capOf(s) - Math.abs(x));
    const maxB = room * k * Math.E;
    if (Math.sign(b) === Math.sign(x) || !x) b = Math.sign(b) * Math.min(Math.abs(b), maxB);
    s.mode = 'spring'; s.x0 = x; s.b = b; s.t0 = now; s.pulses = []; s.force = 0;
  };
  const toStretch = (s, at) => {
    const { x } = stateAt(s, notBeforeFrame(at));
    s.mode = 'stretch'; s.force = x ? forceFor(s, x) : 0; s.pulses = [];
  };
  const ignoreRest = (s, level) => { s.ignore = true; s.floor = level; s.growth = 0; };
  // A smooth run of shrinking deltas at the momentum's 60 Hz pace: the fingers
  // have lifted even though the recording showed no clear gap.
  const decaying = (s, n = MAC_DECAY_EVENTS) => {
    const d = s.deltas;
    if (d.length < n || median(s.gaps) < MAC_DECAY_MIN_INTERVAL_MS) return false;
    const run = d.slice(-n);
    for (let i = 1; i < run.length; i += 1) if (run[i] > run[i - 1] * 1.2 + 0.5) return false;
    const half = Math.floor(n / 2);
    return mean(run.slice(half)) < 0.85 * mean(run.slice(0, half));
  };

  function wheelAxis(name, { delta = 0, room = 0, dimension = 1, notch = false, cancelable = false, now = 0 } = {}) {
    const s = axes[name];
    const d = finite(delta);
    // An empty event (the lift, below) says nothing about the view's size.
    if (d) s.dim = Math.max(1, finite(dimension, 1));
    const dt = now - s.lastT;
    const abs = Math.abs(d);
    let lifted = false;
    if (!(dt < STREAM_GAP_MS)) {
      const tailGoesOn = now < s.tailUntil && !notch;
      s.notch = Boolean(notch);
      s.hadRoom = false;
      s.momentum = tailGoesOn;
      s.vel = d * 60;
      s.gaps = []; s.deltas = []; s.growth = 0;
      s.ignore = tailGoesOn; s.floor = tailGoesOn ? s.tailFloor : 0;
      s.tailUntil = -Infinity;
    } else if (abs) {
      // The fingers lifting: a pause well past the fingers' own pace, then a
      // clearly bigger delta (the first momentum event, at 60 Hz).
      if (!s.momentum && s.gaps.length >= 2 && s.deltas.length >= 2
        && dt >= MAC_LIFT_GAP_MS && dt >= MAC_LIFT_GAP_RATIO * lowerMedian(s.gaps.slice(-4))
        && abs >= 3 && abs >= MAC_LIFT_JUMP * mean(s.deltas.slice(-2))) {
        s.momentum = true;
        lifted = true;
      }
      // Speed as Blink keeps it: each event's delta over its time, except the
      // jump into momentum (it would read as a far faster finger).
      if (!lifted) s.vel = (d / Math.max(4, dt)) * 1000;
      s.gaps.push(dt);
      if (s.gaps.length > 8) s.gaps.shift();
    }
    s.lastT = now;
    const dir = Math.sign(d);
    if (!dir) {
      // Chrome on Windows sends one empty event when the fingers lift off a
      // precision touchpad (its wheel phase "ended"): the same lift, said outright.
      if (dt < STREAM_GAP_MS && s.deltas.length >= 2 && !s.momentum && !s.notch) {
        s.momentum = true;
        if (s.mode === 'stretch') {
          springHome(s, now, Math.sign(s.force) === Math.sign(s.vel) ? s.vel : 0);
          // The momentum starts bigger than the slowing fingers: its own first
          // event sets the level it is watched against.
          ignoreRest(s, 0);
        }
      }
      return NONE;
    }
    if (room > 0.5) s.hadRoom = true;
    s.deltas.push(abs);
    if (s.deltas.length > 8) s.deltas.shift();
    const level = mean(s.deltas.slice(-RECENT_EVENTS));
    if (!s.momentum && decaying(s)) s.momentum = true;
    const cur = stateAt(s, now).x;
    const over = Math.abs(cur) > 0.01;
    if (over && Math.sign(cur) !== dir) {
      // Back in while past the edge: undo the stretch first, like a finger.
      s.ignore = false;
      if (s.mode === 'stretch' && cancelable) {
        const next = s.force + d;
        if (Math.sign(next) === Math.sign(s.force)) { s.force = next; return { prevent: true, scrollBy: 0 }; }
        s.force = 0; s.mode = 'idle';
        return { prevent: true, scrollBy: next };
      }
      if (s.mode === 'stretch') springHome(s, now);
      return NONE;
    }
    const overflow = over ? d : (abs > room ? d - dir * Math.max(0, room) : 0);
    if (!overflow) return NONE;
    if (s.notch) {
      if (s.mode !== 'spring') toSpring(s, now);
      const headroom = Math.max(0, 1 - Math.abs(cur) / (s.dim * WHEEL_NOTCH_MAX_FRACTION));
      const peak = WHEEL_NOTCH_SHARE * Math.abs(rubberBand(overflow, s.dim)) * headroom;
      s.pulses = s.pulses.filter((p) => p.t0 === null || (now - p.t0) / 1000 < NOTCH_PULSE_LIFE_S);
      s.pulses.push({ t0: null, a: Math.sign(overflow) * (peak / NOTCH_PULSE_PEAK) });
      return NONE;
    }
    if (s.ignore) {
      // The rest of the momentum: ignored while it decays. Three clearly
      // faster events in a row are fingers pushing again. Speed per 60 Hz
      // frame, so two events the browser merged into one never look faster.
      const rate = (abs * (1000 / 60)) / Math.min(50, Math.max(1000 / 60, dt < STREAM_GAP_MS ? dt : 0));
      s.floor = Math.min(s.floor || rate, rate);
      s.growth = rate > s.floor * 1.5 + 2 ? s.growth + 1 : 0;
      if (s.growth < 3) return NONE;
      s.ignore = false; s.growth = 0; s.momentum = false;
      toStretch(s, now);
      s.force += overflow;
      return NONE;
    }
    if (s.momentum) {
      if (s.mode === 'stretch') {
        // The fingers lifted while stretched: home now with their speed.
        springHome(s, now, Math.sign(s.force) === Math.sign(s.vel) ? s.vel : 0);
      } else if (s.hadRoom) {
        // Momentum running into the edge: a small bounce with its speed.
        // Kept to a small bounce (at most 12% of the view), like Safari's.
        toSpring(s, now);
        s.b += MAC_RUBBERBAND_AMPLITUDE * (Math.sign(s.vel) === dir ? s.vel : d * 60);
        const maxB = s.dim * MAC_FLING_BOUNCE_FRACTION * k * Math.E;
        s.b = Math.max(-maxB, Math.min(maxB, s.b));
      }
      ignoreRest(s, abs);
      return NONE;
    }
    if (s.mode !== 'stretch') toStretch(s, now);
    s.force += overflow;
    return NONE;
  }

  function release(now) {
    for (const s of Object.values(axes)) {
      if (s.mode === 'stretch') springHome(s, now);
      if (s.ignore) { s.tailUntil = s.lastT + TAIL_MEMORY_MS; s.tailFloor = s.floor; }
      s.ignore = false; s.growth = 0; s.momentum = false;
      s.lastT = -Infinity;
    }
  }

  return {
    wheel: wheelAxis,
    idle: release,
    release,
    frame(now) {
      lastFrame = Math.max(lastFrame, now);
      const out = { x: 0, y: 0, active: false };
      for (const name of ['x', 'y']) {
        const s = axes[name];
        if (s.mode === 'idle') continue;
        if (s.mode === 'stretch' && now - s.lastT > WHEEL_STRETCH_WATCHDOG_MS) springHome(s, now);
        for (const p of s.pulses) if (p.t0 === null) p.t0 = now;
        const { x, v } = stateAt(s, now);
        if (s.mode === 'spring') {
          const pulsesLive = s.pulses.some((p) => (now - p.t0) / 1000 < NOTCH_PULSE_LIFE_S);
          const settled = Math.abs(x) < 0.2 && Math.abs(v) < 6;
          if (!pulsesLive && (settled || now - s.t0 > ELASTIC_SPRING_MAX_MS)) {
            s.mode = 'idle';
            s.pulses = [];
            continue;
          }
        }
        out[name] = x;
        out.active = true;
      }
      return out;
    },
    active() { return axes.x.mode !== 'idle' || axes.y.mode !== 'idle'; },
    reset() { axes = { x: makeAxis(), y: makeAxis() }; lastFrame = -Infinity; },
  };
}
