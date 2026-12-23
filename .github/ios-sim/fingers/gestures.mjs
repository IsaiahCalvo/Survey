// What the fingers do, and how the page's answer is scored. A finger is a list
// of points [ms, x, y]: down at the first, up at the last.
//
// The targets come from films of Drawboard on an iPhone (project files,
// phone-polish-eval/zoom-flick/drawboard) and from the iPhone's own scrolling,
// which those films matched.

// XCTest drops steps that are too short, so run.mjs first tries which step the
// simulator keeps (see `trial`).
let STEP = 16;
export const setStep = (ms) => { STEP = ms; };
// One finger down for a tenth of a second, then 200 points up in 480 ms.
export const trial = ({ x, y }) => [[0, x, y + 100], ...line(100, 480, [x, y + 100], [x, y - 100])];
// One finger from a to b in `ms`, at an even speed, starting at `at`.
const line = (at, ms, a, b) => {
  const steps = Math.max(1, Math.round(ms / STEP));
  return Array.from({ length: steps + 1 }, (_, i) => [at + (ms * i) / steps, a[0] + ((b[0] - a[0]) * i) / steps, a[1] + ((b[1] - a[1]) * i) / steps]);
};
// Slow at both ends, as a hand is.
const ease = (t) => (1 - Math.cos(Math.PI * t)) / 2;

// Two fingers about (x, y), going from `from` to `to` points apart. They sit on
// a slant, clear of the screen's edges, where Safari has swipes of its own.
const pinch = ({ at = 0, ms, x, y, from, to, moveY = 0, hold = 0, even = false }) => {
  const steps = Math.max(2, Math.round(ms / STEP));
  const fingers = [[], []];
  for (let i = 0; i <= steps; i += 1) {
    const t = even ? i / steps : ease(i / steps);
    const apart = from + (to - from) * t;
    const cy = y + moveY * t;
    fingers[0].push([at + (ms * i) / steps, x - apart * 0.25, cy - apart * 0.433]);
    fingers[1].push([at + (ms * i) / steps, x + apart * 0.25, cy + apart * 0.433]);
  }
  if (hold) for (const finger of fingers) finger.push([at + ms + hold, ...finger.at(-1).slice(1)]);
  return fingers;
};
// A flick at `speed` points a ms: a short rest, then an even pull.
const flick = (x, y, speed, travel, at = 0) => [[at, x, y], ...line(at + 60, Math.abs(travel) / speed, [x, y], [x, y + travel])];

// In order: each leaves the page where the next one needs it. `app` ones are
// left out on the plain page: Safari would open its tabs on a pinch in.
export const gestures = ({ x, y }) => [
  { name: "flick, soft", target: "flick", fingers: [flick(x, y + 120, 0.65, -130)] },
  { name: "flick, medium", target: "flick", fingers: [flick(x, y + 150, 1.3, -210)] },
  { name: "back up", fingers: [flick(x, y - 150, 2.5, 330)] },
  { name: "back to the top", fingers: [flick(x, y - 150, 2.5, 330)] },
  { name: "pull past the top", target: "edge", app: true, fingers: [[...line(0, 500, [x, y - 150], [x, y + 100]), [700, x, y + 100]]] },
  { name: "pinch out to twice", target: "pinch", fingers: pinch({ ms: 600, x, y, from: 120, to: 240, hold: 250 }) },
  { name: "flick at twice", target: "flick", fingers: [flick(x, y + 150, 1.3, -210)] },
  { name: "pinch back", target: "pinch", fingers: pinch({ ms: 600, x, y, from: 240, to: 130, hold: 250 }) },
  // Out again, both fingers up, and one of them flicks a tenth of a second later.
  {
    name: "pinch, then a flick at once",
    target: "flick",
    fingers: [...pinch({ ms: 400, x, y, from: 120, to: 220, hold: 60 }), flick(x, y + 150, 1.3, -210, 580)],
  },
  // One finger lifts part way and the other goes on.
  (() => {
    const [a, b] = pinch({ ms: 400, x, y: y + 60, from: 160, to: 200 });
    const [, ax, ay] = a.at(-1);
    return { name: "one finger lifts, the other goes on", target: "follow", fingers: [[...a, ...line(560, 320, [ax, ay], [ax, ay - 120]), [1100, ax, ay - 120]], b] };
  })(),
  { name: "two fingers move and let go", target: "flick", fingers: pinch({ ms: 176, x, y: y + 110, from: 130, to: 130, moveY: -220, even: true }) },
  { name: "quick pinch, let go still opening", target: "stops", fingers: pinch({ ms: 160, x, y, from: 120, to: 200, even: true }) },
  { name: "out to the largest", fingers: pinch({ ms: 500, x, y, from: 80, to: 420, hold: 100 }) },
  { name: "out to the largest again", fingers: pinch({ ms: 500, x, y, from: 80, to: 420, hold: 100 }) },
  { name: "past the largest", target: "limit", fingers: pinch({ ms: 500, x, y, from: 150, to: 330, hold: 150 }) },
  { name: "in to the smallest", app: true, fingers: pinch({ ms: 500, x, y, from: 420, to: 60, hold: 100 }) },
  { name: "in to the smallest again", app: true, fingers: pinch({ ms: 500, x, y, from: 420, to: 60, hold: 100 }) },
  { name: "past the smallest", target: "limit", app: true, fingers: pinch({ ms: 500, x, y, from: 330, to: 150, hold: 150 }) },
];

const mean = (values) => values.reduce((a, b) => a + b, 0) / values.length;
const middle = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const round = (value, places = 1) => (Number.isFinite(value) ? Number(value.toFixed(places)) : null);
const centre = (fingers) => [mean(fingers.map((f) => f[1])), mean(fingers.map((f) => f[2]))];
const apart = ([a, b]) => Math.hypot(a[1] - b[1], a[2] - b[2]);

// frames: [ms, left, top, width, page, touch events heard by then]
// touches: [ms, start | move | end | cancel, [[finger, x, y], ...]]
export function score({ frames, touches }, planned) {
  const out = { frames: frames.length, moves: touches.filter((t) => t[1] === "move").length };
  const lasted = touches.at(-1)[0];
  if (planned) out.fingersTook = `${round(lasted, 0)} of ${round(planned, 0)} ms`;
  const gaps = frames.slice(1).map((f, i) => f[0] - frames[i][0]);
  out.frameMs = round(middle(gaps));
  out.slowestFrameMs = round(Math.max(...gaps));
  if (touches.some((t) => t[1] === "cancel")) out.cancelled = true;

  // Two fingers: the spot under their middle stays there, and the page grows
  // as much as they part.
  const two = frames.filter((f) => touches[f[5] - 1]?.[2].length === 2);
  const first = touches.find((t) => t[2].length === 2);
  if (two.length > 3 && first) {
    const [x0, y0] = centre(first[2]);
    const start = two[0];
    const spot = [(x0 - start[1]) / start[3], (y0 - start[2]) / start[3]];
    const off = two.map((f) => {
      const [x, y] = centre(touches[f[5] - 1][2]);
      return Math.hypot(f[1] + spot[0] * f[3] - x, f[2] + spot[1] * f[3] - y);
    });
    out.driftPx = round(middle(off));
    out.driftMostPx = round(Math.max(...off));
    out.zoomed = round(two.at(-1)[3] / start[3], 3);
    out.fingersOpened = round(apart(touches[two.at(-1)[5] - 1][2]) / apart(first[2]), 3);
    // How old the fingers' place is that a frame shows: 0 when it shows the
    // newest one the page had heard of, 16 when it is a frame behind.
    const opened = touches.filter((t) => t[2].length === 2).map((t) => [t[0], apart(t[2]) / apart(first[2])]);
    const late = [];
    for (const f of two) {
      const heard = opened.findLastIndex((o) => o[0] <= touches[f[5] - 1][0]);
      const size = f[3] / start[3];
      // Only while they part or close quickly enough to tell one from the next.
      if (heard < 1 || Math.abs(opened[heard][1] / opened[heard - 1][1] - 1) < 0.004) continue;
      let shown = heard;
      while (shown > 0 && Math.abs(opened[shown - 1][1] - size) < Math.abs(opened[shown][1] - size)) shown -= 1;
      late.push(opened[heard][0] - opened[shown][0]);
    }
    if (late.length) out.lateMs = round(mean(late));
  }

  // After the last finger is up.
  const lift = touches.findLastIndex((t) => t[1] === "end");
  if (lift < 0) return out;
  const upAt = touches[lift][0];
  const before = frames.findLast((f) => f[5] <= lift) || frames[0];
  const rest = frames.at(-1);
  const later = frames.filter((f) => f[5] > lift);
  const place = (f) => [f[1] + f[3] / 2, f[2], f[3]];
  const [bx, by, bw] = place(before);
  const [rx, ry, rw] = place(rest);
  out.widthAtLift = round(bw);
  out.widthAtRest = round(rw);
  out.glidePx = round(Math.hypot(rx - bx, ry - by), 0);
  const moving = later.findLast((f) => Math.hypot(place(f)[0] - rx, f[2] - ry, f[3] - rw) > 0.5);
  out.restMs = moving ? round(moving[0] - upAt, 0) : 0;

  // How fast the hand left, over its last 50 ms, and how the glide died down.
  const last = touches.slice(0, lift).findLast((t) => t[1] === "move");
  if (last) {
    const then = touches.slice(0, lift).findLast((t) => t[2].length === last[2].length && t[0] <= last[0] - 48);
    if (then) {
      const [ax, ay] = centre(then[2]);
      const [zx, zy] = centre(last[2]);
      const speed = Math.hypot(zx - ax, zy - ay) / (last[0] - then[0]);
      out.speed = round(speed, 2);
      out.heldMs = round(upAt - last[0], 0);
      if (speed > 0.3 && out.glidePx > 40) out.glideShare = round(out.glidePx / (speed * 499.5), 2);
    }
  }
  if (out.glidePx > 40) {
    const left = later.map((f) => [f[0] - upAt, Math.hypot(place(f)[0] - rx, f[2] - ry) / Math.hypot(rx - bx, ry - by)]);
    const at = (share) => left.find((l) => l[1] <= share)?.[0];
    if (at(0.9) !== undefined && at(0.2) !== undefined) out.tauMs = round((at(0.2) - at(0.9)) / Math.log(4.5), 0);
    out.leftPct = [200, 400, 600].map((ms) => round((left.find((l) => l[0] >= ms)?.[1] ?? 0) * 100));
  }
  if (Math.abs(rw / bw - 1) > 0.005) {
    const left = later.map((f) => [f[0] - upAt, Math.abs((f[3] - rw) / (bw - rw))]);
    out.sizeRestMs = round(left.find((l, i) => left.slice(i).every((m) => m[1] < 0.01))?.[0], 0);
    out.sizeLeftPct = [50, 100, 200, 300].map((ms) => round((left.find((l) => l[0] >= ms)?.[1] ?? 0) * 100));
    out.overBy = round((bw / rw - 1) * 100);
  }

  // One finger left on the glass after two.
  const alone = touches.findIndex((t, i) => t[1] === "end" && t[2].length === 1 && i < lift && upAt - t[0] > 150);
  if (alone >= 0) {
    const a = frames.findLast((f) => f[5] === alone + 1) || frames.find((f) => f[5] > alone);
    const from = touches[alone][2][0];
    const to = last?.[2][0];
    if (a && to) out.followedPct = round(((before[2] - a[2]) / (to[2] - from[2])) * 100);
  }
  return out;
}

const within = (value, low, high) => value !== null && value !== undefined && value >= low && value <= high;
// The numbers each kind must meet. Drawboard's flicks: glide = speed x 500 ms.
export const checks = {
  pinch: (s) => ({ "spot stays under the fingers (2 px)": s.driftPx <= 2, "page grows as much as the fingers part (1%)": Math.abs(s.zoomed / s.fingersOpened - 1) <= 0.01, "keeps up with the fingers (8 ms)": s.lateMs <= 8, "no step on letting go (2 px)": s.glidePx <= 2 && Math.abs(s.widthAtRest - s.widthAtLift) <= 1 }),
  flick: (s) => ({ "glide = speed x 500 ms (20%)": within(s.glideShare, 0.8, 1.2), "slows like Drawboard (425 to 575 ms)": within(s.tauMs, 425, 575) }),
  follow: (s) => ({ "page follows the finger left (95%)": within(s.followedPct, 95, 105) }),
  stops: (s) => ({ "zoom stops where the fingers let go (1%)": Math.abs(s.widthAtRest / s.widthAtLift - 1) <= 0.01 }),
  limit: (s) => ({ "gives past the limit": Math.abs(s.overBy ?? 0) > 1, "settles in 280 to 420 ms": within(s.sizeRestMs, 280, 420) }),
  edge: (s) => ({ "springs back like Drawboard (35.5 / 6.6 / 1.0%, 5 points)": Boolean(s.leftPct) && [35.5, 6.6, 1].every((want, i) => Math.abs(s.leftPct[i] - want) <= 5) }),
};
