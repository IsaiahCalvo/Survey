/*
 * The eraser's sample (KAL-1064). Owner 2026-12-30: the cut must make sense at
 * every width. So what goes is exactly as wide as the circle: a circle thinner
 * than the stroke leaves a groove in it, a wider one cuts it through, with ends
 * that follow the circle.
 */
const HALF = 7; // half the sample stroke
const STEPS = 180;
const [X0, X1] = [52, 293];
const [FROM, TO] = [68, 112]; // the rub, in steps
const r1 = (v) => Math.round(v * 10) / 10;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

const MIDDLE = Array.from({ length: STEPS + 1 }, (_, i) => {
  const u = i / STEPS;
  return [X0 + (X1 - X0) * u, 48 - Math.sin(u * Math.PI * 2) * 34 * (1 - 0.25 * u)];
});
const NORMAL = MIDDLE.map((_, i) => {
  const [a, b] = [MIDDLE[Math.max(0, i - 1)], MIDDLE[Math.min(STEPS, i + 1)]];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return [-(b[1] - a[1]) / len, (b[0] - a[0]) / len];
});
/** The point `out` to the side of step `i`. */
const beside = (i, out) => {
  const k = Math.min(STEPS - 1, Math.floor(clamp(i, 0, STEPS)));
  const u = clamp(i, 0, STEPS) - k;
  const mix = (list, j) => list[k][j] + (list[k + 1][j] - list[k][j]) * u;
  return [0, 1].map((j) => mix(MIDDLE, j) + out * mix(NORMAL, j));
};
const side = (a, b, out) => {
  const n = Math.max(1, Math.ceil(Math.abs(b - a) / 1.5));
  return Array.from({ length: n + 1 }, (_, k) => beside(a + ((b - a) * k) / n, out));
};
const roundEnd = (i, way) => Array.from({ length: 13 }, (_, k) => {
  const t = (Math.PI * k) / 12;
  const along = [NORMAL[i][1], -NORMAL[i][0]];
  return [0, 1].map((j) => MIDDLE[i][j] + way * (-HALF * Math.cos(t) * NORMAL[i][j] + HALF * Math.sin(t) * along[j]));
});
const open = (pts) => `M${pts.map((p) => `${r1(p[0])} ${r1(p[1])}`).join('L')}`;
const shut = (pts) => `${open(pts)}z`;

const LENGTH = [0];
for (let i = 1; i <= STEPS; i += 1) LENGTH.push(LENGTH[i - 1] + Math.hypot(MIDDLE[i][0] - MIDDLE[i - 1][0], MIDDLE[i][1] - MIDDLE[i - 1][1]));
const share = (i) => {
  const k = Math.min(STEPS - 1, Math.floor(i));
  return (LENGTH[k] + (LENGTH[k + 1] - LENGTH[k]) * (i - k)) / LENGTH[STEPS];
};

export const ERASER_RAIL = open(MIDDLE);
const BAND = [...side(0, STEPS, -HALF), ...roundEnd(STEPS, 1), ...side(STEPS, 0, HALF), ...roundEnd(0, -1)];

/**
 * What a circle of radius `r` takes: `rest` stays, `cut` goes, `sides` and
 * `ends` are the dashed outline of what goes. `span` says where the cut sits
 * along ERASER_RAIL, so it can slide there. `entire` takes the whole stroke.
 */
export function eraserRub(r, entire = false) {
  const ring = MIDDLE[TO];
  if (entire) {
    return {
      ring, rest: null, cut: shut(BAND), dash: 1.5, span: `0 1 ${HALF}`,
      sides: open(side(0, STEPS, -HALF)) + open(side(STEPS, 0, HALF)),
      ends: open(roundEnd(STEPS, 1)) + open(roundEnd(0, -1)),
    };
  }
  const rubbed = MIDDLE.slice(FROM, TO + 1);
  const away = (p) => Math.min(...rubbed.map((q) => Math.hypot(p[0] - q[0], p[1] - q[1])));
  const half = Math.min(r, HALF);
  const edge = (way) => Array.from({ length: 25 }, (_, k) => {
    const out = (-1 + k / 12) * half * (r <= HALF ? 0.9995 : 1);
    let i = way > 0 ? TO : FROM;
    while (i > 0 && i < STEPS && away(beside(i, out)) < r) i += way * 0.2;
    return [clamp(i, 0, STEPS), out];
  });
  const [head, tail] = [edge(-1), edge(1)];
  const points = (list) => list.map(([i, out]) => beside(i, out));
  const last = 24;
  const cut = [...side(head[0][0], tail[0][0], -half), ...points(tail), ...side(tail[last][0], head[last][0], half), ...points(head).reverse()];
  const rest = r < HALF
    ? shut(BAND) + shut(cut.slice().reverse())
    : shut([...side(0, head[0][0], -HALF), ...points(head), ...side(head[last][0], 0, HALF), ...roundEnd(0, -1)])
      + shut([...side(tail[0][0], STEPS, -HALF), ...roundEnd(STEPS, 1), ...side(STEPS, tail[last][0], HALF), ...points(tail).reverse()]);
  const inset = half / LENGTH[STEPS];
  const at = (n) => Math.round(n * 1e4) / 1e4;
  return {
    ring, rest, cut: shut(cut), ends: null,
    // No dashes in a groove: its own edges show it.
    dash: r1(clamp(r - 5.5, 0, 1.5)),
    sides: open(side(head[0][0] + 1, tail[0][0], -half)) + open(side(tail[last][0], head[last][0] + 1, half)),
    span: `${at(share(head[last / 2][0]) + inset)} ${at(share(tail[last / 2][0]) - inset)} ${r1(half)}`,
  };
}
