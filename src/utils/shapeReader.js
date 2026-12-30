// Reads a pen stroke as the shape it looks like: a line, an arrow, a box, an
// oval, a triangle or a straight-sided figure of up to six corners, at any
// turn. Plain geometry: no model, no download, nothing sent anywhere, and about
// a millisecond a stroke on a computer (KAL-1062).
//
// Survey holds the source (src/utils/shapeReader.js). Walkthru and Plot carry
// it byte for byte, so the three apps read the same strokes the same way.
// Scores on real hand-drawn strokes: tests/shapeReader.test.mjs.
//
// How it reads a closed stroke:
//   1. drop the tremble and the rest at the end, and space the points evenly;
//   2. cut the overlap where the stroke ran past its own start;
//   3. fit an oval (from the area it covers) and the best 3, 4, 5 and 6 sided
//      figure (least squares sides, so a rounded or missed corner still lands
//      where the sides meet);
//   4. keep the simplest one that lies on the ink, or none;
//   5. tidy it: a near circle is a circle, a near level side is level.

/** Smallest stroke read as a shape, in screen px (handwriting is smaller). */
export const SHAPE_MIN_PX = 20;
const SHAPE_MIN_SIDE_PX = 12;
const EVEN_POINTS = 96;
const LOOP_POINTS = 64;
const MAX_SIDES = 6;
/** How far the ink may lie from the shape, as a share of the shape's size. */
const POLYGON_FIT = 0.075;
const OVAL_FIT = 0.075;
/** What each extra corner must earn, and an oval's place on the same scale. */
const SIDE_COST = 0.17;
const OVAL_COST = 0.05;
const NOISE = 0.012;
const ODD_COST = 0.2;
const SQUARE_GAIN = 0.15;
const WIDEST_OF_FOUR = 135;


const SQUARE_CORNER_DEG = 24;
// What a hand means by a circle, a square and a level side. Half the circles
// people drew were 1.2 times longer one way, and one square in ten leaned 8.
const EVEN_OVAL = 1.22;
const EVEN_SIDES = 1.15;
const LEVEL_LINE_DEG = 3;
const LEVEL_BOX_DEG = 9;

const DEG = 180 / Math.PI;
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const turnTo = (deg, step) => Math.round(deg / step) * step - deg;

function pathLength(points) {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) total += distance(points[i - 1], points[i]);
  return total;
}

function boundsOf(points) {
  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}

/** The stroke without its tremble: each kept point is at least `step` from the last. */
function steady(points, step) {
  const out = [];
  for (const p of points) {
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    if (!out.length || distance(out[out.length - 1], p) >= step) out.push({ x: p.x, y: p.y });
  }
  return out;
}

/** `count` points evenly spaced along the path, both ends kept. */
function evenly(points, count) {
  const step = pathLength(points) / (count - 1);
  const out = [points[0]];
  let walked = 0;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    const run = distance(a, b);
    while (run > 0 && out.length < count - 1 && out.length * step <= walked + run) {
      const t = (out.length * step - walked) / run;
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
    walked += run;
  }
  while (out.length < count) out.push(points[points.length - 1]);
  return out;
}

/** The furthest any point lies from the line through a and b. */
function bowOf(points, a, b) {
  const long = distance(a, b) || 1;
  let most = 0;
  for (const p of points) {
    most = Math.max(most, Math.abs((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) / long);
  }
  return most;
}

const turnAbout = (p, c, deg) => {
  const cos = Math.cos(deg / DEG);
  const sin = Math.sin(deg / DEG);
  return { x: c.x + (p.x - c.x) * cos - (p.y - c.y) * sin, y: c.y + (p.x - c.x) * sin + (p.y - c.y) * cos };
};

/** Turn a line's end so a line that is nearly level, plumb or at 45 is exactly so. */
function levelTurn(start, end) {
  const deg = Math.atan2(end.y - start.y, end.x - start.x) * DEG;
  const by = turnTo(deg, 45);
  return Math.abs(by) <= LEVEL_LINE_DEG ? by : 0;
}

function readLine(points, length, px) {
  const start = points[0];
  const end = points[points.length - 1];
  const chord = distance(start, end);
  if (chord < SHAPE_MIN_PX * px || length > chord * 1.2) return null;
  if (bowOf(points, start, end) > Math.max(4 * px, chord * 0.06)) return null;
  return { kind: 'line', start, end: turnAbout(end, start, levelTurn(start, end)) };
}

// One stroke: along the shaft to the tip, then out to each side of the head.
function readArrow(points, px) {
  const start = points[0];
  let far = 0;
  for (const p of points) far = Math.max(far, distance(start, p));
  if (far < SHAPE_MIN_PX * 1.5 * px) return null;
  // The tip is where the straight first run ends: far out, where the pen first turns back.
  const back = Math.max(3 * px, far * 0.012);
  let tipAt = 0;
  for (let i = 1; i < points.length; i += 1) {
    const out = distance(start, points[i]);
    const most = distance(start, points[tipAt]);
    if (out > most) tipAt = i;
    else if (most > far * 0.75 && out < most - back) break;
  }
  const tip = points[tipAt];
  const shaft = distance(start, tip);
  const head = points.slice(tipAt);
  const run = pathLength(steady(points.slice(0, tipAt + 1), Math.max(3 * px, shaft * 0.04)));
  if (head.length < 3) return null;
  if (run > shaft * 1.12) return null;
  if (bowOf(points.slice(0, tipAt + 1), start, tip) > Math.max(3 * px, shaft * 0.08)) return null;
  // The head is judged against the way the shaft runs into it: a hand's shaft bends.
  const lead = points.slice(0, tipAt).reverse().find((p) => distance(p, tip) >= shaft * 0.3) || start;
  const reach = distance(lead, tip);
  let ux = (tip.x - lead.x) / reach;
  let uy = (tip.y - lead.y) / reach;
  let left = { side: 0, back: 0 };
  let right = { side: 0, back: 0 };
  for (const p of head) {
    const x = p.x - tip.x;
    const y = p.y - tip.y;
    const behind = -(x * ux + y * uy);
    const side = x * uy - y * ux;
    if (behind > shaft * 0.62 || behind < -shaft * 0.15) return null;
    if (side > left.side) left = { side, back: behind };
    if (-side > right.side) right = { side: -side, back: behind };
  }
  const wide = Math.max(left.side, right.side);
  const narrow = Math.min(left.side, right.side);
  if (narrow < 3.2 * px || narrow < wide * 0.2) return null;
  if ([left, right].some((w) => w.back < w.side * 0.35 || w.back > w.side * 4)) return null;
  // The head is a few straight runs, not a scribble.
  const wing = Math.hypot((left.side + right.side) / 2, (left.back + right.back) / 2);
  if (pathLength(steady(head, 2.5 * px)) > wing * 6.5) return null;
  ux = (tip.x - start.x) / shaft;
  uy = (tip.y - start.y) / shaft;
  const by = levelTurn(start, tip);
  const across = (left.side + right.side) / 2;
  const behind = (left.back + right.back) / 2;
  const at = (sign) => turnAbout({
    x: tip.x - ux * behind + uy * across * sign, y: tip.y - uy * behind - ux * across * sign,
  }, start, by);
  return { kind: 'arrow', start, end: turnAbout(tip, start, by), wings: [at(1), at(-1)] };
}

/** The stroke cut to one trip round: the overlap past its own start goes. */
function closeLoop(points, size) {
  const reach = Math.floor(points.length * 0.28);
  const last = points.length - 1;
  const step = pathLength(points) / last;
  let best = { cost: Infinity, i: 0, j: last };
  for (let i = 0; i <= reach; i += 1) {
    for (let j = last; j >= last - reach; j -= 1) {
      const cost = distance(points[i], points[j]) + (i + last - j) * step * 0.12;
      if (cost < best.cost) best = { cost, i, j };
    }
  }
  if (distance(points[best.i], points[best.j]) > size * 0.3) return null;
  return points.slice(best.i, best.j + 1);
}

function hullLength(points) {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const half = (list) => {
    const out = [];
    for (const p of list) {
      while (out.length > 1) {
        const a = out[out.length - 2];
        const b = out[out.length - 1];
        if ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) > 0) break;
        out.pop();
      }
      out.push(p);
    }
    return out;
  };
  return pathLength(half(sorted)) + pathLength(half(sorted.reverse()));
}

/** The oval with the same area, centre and spread as the loop. */
function readOval(loop) {
  let area = 0; let cx = 0; let cy = 0; let xx = 0; let yy = 0; let xy = 0;
  const o = loop[0];
  for (let i = 0; i < loop.length; i += 1) {
    const a = { x: loop[i].x - o.x, y: loop[i].y - o.y };
    const n = loop[(i + 1) % loop.length];
    const b = { x: n.x - o.x, y: n.y - o.y };
    const w = a.x * b.y - b.x * a.y;
    area += w / 2;
    cx += (a.x + b.x) * w / 6;
    cy += (a.y + b.y) * w / 6;
    xx += (a.x * a.x + a.x * b.x + b.x * b.x) * w / 12;
    yy += (a.y * a.y + a.y * b.y + b.y * b.y) * w / 12;
    xy += (a.x * b.y + 2 * a.x * a.y + 2 * b.x * b.y + b.x * a.y) * w / 24;
  }
  if (!area) return null;
  cx /= area; cy /= area;
  xx = xx / area - cx * cx; yy = yy / area - cy * cy; xy = xy / area - cx * cy;
  const mid = (xx + yy) / 2;
  const off = Math.hypot((xx - yy) / 2, xy);
  if (!(mid - off > 0)) return null;
  const a = 2 * Math.sqrt(mid + off);
  const b = 2 * Math.sqrt(mid - off);
  const turn = Math.atan2(2 * xy, xx - yy) / 2;
  const center = { x: cx + o.x, y: cy + o.y };
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  let sum = 0;
  for (const p of loop) {
    const x = (p.x - center.x) * cos + (p.y - center.y) * sin;
    const y = -(p.x - center.x) * sin + (p.y - center.y) * cos;
    const r = Math.hypot(x / a, y / b);
    // The distance to the oval, near enough: the miss over the slope there.
    const slope = Math.hypot(x / (a * a), y / (b * b)) / (r || 1);
    sum += slope ? ((r - 1) / slope) ** 2 : Math.min(a, b) ** 2;
  }
  return { center, a, b, deg: turn * DEG, miss: Math.sqrt(sum / loop.length), area: Math.abs(area) };
}

// The best closed figure of 3 to MAX_SIDES straight sides, by least squares.
// cost(i, n) is how badly one straight side fits the n + 1 points from i on.
function readPolygons(loop) {
  const m = loop.length;
  const o = loop[0];
  const sums = [[0, 0, 0, 0, 0]];
  for (let i = 0; i < m * 2 + 1; i += 1) {
    const x = loop[i % m].x - o.x;
    const y = loop[i % m].y - o.y;
    const s = sums[i];
    sums.push([s[0] + x, s[1] + y, s[2] + x * x, s[3] + y * y, s[4] + x * y]);
  }
  const side = (i, n) => {
    const a = sums[i];
    const b = sums[i + n + 1];
    const c = n + 1;
    const x = (b[0] - a[0]) / c;
    const y = (b[1] - a[1]) / c;
    return { x, y, xx: (b[2] - a[2]) / c - x * x, yy: (b[3] - a[3]) / c - y * y, xy: (b[4] - a[4]) / c - x * y, c };
  };
  const costs = new Float64Array(m * m);
  for (let i = 0; i < m; i += 1) {
    for (let n = 1; n < m; n += 1) {
      const s = side(i, n);
      costs[i * m + n] = Math.max(0, (s.xx + s.yy) / 2 - Math.hypot((s.xx - s.yy) / 2, s.xy)) * s.c;
    }
  }
  const least = 4; // points a side needs
  const best = [];
  for (let first = 0; first < Math.ceil(m / 3); first += 1) {
    let row = new Float64Array(m + 1).fill(Infinity);
    row[0] = 0;
    const from = [];
    for (let k = 1; k <= MAX_SIDES; k += 1) {
      const next = new Float64Array(m + 1).fill(Infinity);
      const back = new Int16Array(m + 1);
      for (let end = k * least; end <= m; end += 1) {
        for (let prev = (k - 1) * least; prev <= end - least; prev += 1) {
          if (row[prev] === Infinity || end - prev >= m) continue;
          const c = row[prev] + costs[((first + prev) % m) * m + end - prev];
          if (c < next[end]) { next[end] = c; back[end] = prev; }
        }
      }
      from.push(back);
      row = next;
      if (k >= 3 && row[m] < (best[k]?.cost ?? Infinity)) {
        const cuts = [];
        for (let at = m, j = k - 1; j >= 0; j -= 1) { const p = from[j][at]; cuts.unshift([p, at - p]); at = p; }
        best[k] = { cost: row[m], cuts: cuts.map(([p, n]) => [(first + p) % m, n]) };
      }
    }
  }
  const out = [];
  for (let k = 3; k <= MAX_SIDES; k += 1) {
    if (!best[k]) continue;
    const lines = best[k].cuts.map(([i, n]) => {
      // The ends of a side bend into its corners: fit its middle.
      const trim = n >= 8 ? Math.floor(n * 0.15) : 0;
      const s = side((i + trim) % m, n - trim * 2);
      const turn = Math.atan2(2 * s.xy, s.xx - s.yy) / 2;
      return { x: s.x + o.x, y: s.y + o.y, dx: Math.cos(turn), dy: Math.sin(turn) };
    });
    const vertices = lines.map((b, j) => {
      const a = lines[(j + k - 1) % k];
      const cross = a.dx * b.dy - a.dy * b.dx;
      if (Math.abs(cross) < 0.2) return null;
      const t = ((b.x - a.x) * b.dy - (b.y - a.y) * b.dx) / cross;
      return { x: a.x + a.dx * t, y: a.y + a.dy * t };
    });
    if (vertices.some((v) => !v)) continue;
    // Every corner sits where the ink turns, and all turn the same way.
    let sign = 0;
    const size = boundsOf(loop);
    const near = Math.max(size.width, size.height) * 0.22;
    const good = vertices.every((v, j) => {
      const a = vertices[(j + k - 1) % k];
      const b = vertices[(j + 1) % k];
      const cross = (v.x - a.x) * (b.y - v.y) - (v.y - a.y) * (b.x - v.x);
      if (!cross || (sign && Math.sign(cross) !== sign)) return false;
      sign = Math.sign(cross);
      return distance(v, loop[best[k].cuts[j][0]]) <= near;
    });
    if (!good) continue;
    // How far the ink lies from the finished figure, corners and all.
    let sum = 0;
    for (const p of loop) {
      let low = Infinity;
      for (let j = 0; j < k; j += 1) {
        const a = vertices[j];
        const b = vertices[(j + 1) % k];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
        low = Math.min(low, (p.x - a.x - t * dx) ** 2 + (p.y - a.y - t * dy) ** 2);
      }
      sum += low;
    }
    out.push({ vertices, miss: Math.sqrt(sum / m) });
  }
  return out;
}

const centerOf = (points) => ({
  x: points.reduce((s, p) => s + p.x, 0) / points.length, y: points.reduce((s, p) => s + p.y, 0) / points.length,
});

function boxFit(kind, center, width, height, deg) {
  const fit = {
    kind,
    start: { x: center.x - width / 2, y: center.y - height / 2 },
    end: { x: center.x + width / 2, y: center.y + height / 2 },
  };
  const angle = Math.round((((deg % 180) + 180) % 180) * 100) / 100;
  if (angle) fit.angle = angle;
  return fit;
}

function tidyOval({ center, a, b, deg }) {
  if (a / b <= EVEN_OVAL) return boxFit('ellipse', center, a + b, a + b, 0);
  // Which way a nearly round oval leans is a guess, so it is set level sooner.
  const by = turnTo(deg, 90);
  const level = Math.abs(by) <= (a / b < 1.35 ? 18 : 9);
  let turn = level ? deg + by : deg;
  let [w, h] = [a * 2, b * 2];
  if (Math.abs(Math.round(turn / 90)) % 2 === 1 && level) { [w, h] = [h, w]; turn = 0; }
  return boxFit('ellipse', center, w, h, level ? 0 : turn);
}

const angleAt = (vertices, j) => {
  const k = vertices.length;
  const a = vertices[(j + k - 1) % k];
  const v = vertices[j];
  const b = vertices[(j + 1) % k];
  const turn = Math.abs(Math.atan2((a.x - v.x) * (b.y - v.y) - (a.y - v.y) * (b.x - v.x), (a.x - v.x) * (b.x - v.x) + (a.y - v.y) * (b.y - v.y)));
  return turn * DEG;
};

function tidyBox(v) {
  // The turn of its sides, longest counting most, measured from the first.
  const first = Math.atan2(v[1].y - v[0].y, v[1].x - v[0].x) * DEG;
  let sum = 0;
  let long = 0;
  for (let j = 0; j < 4; j += 1) {
    const b = v[(j + 1) % 4];
    const len = distance(v[j], b);
    const deg = Math.atan2(b.y - v[j].y, b.x - v[j].x) * DEG - first;
    sum -= turnTo(deg, 90) * len;
    long += len;
  }
  let deg = first + sum / long;
  let w = (distance(v[0], v[1]) + distance(v[2], v[3])) / 2;
  let h = (distance(v[1], v[2]) + distance(v[3], v[0])) / 2;
  const quarter = Math.round(deg / 90);
  if (Math.abs(turnTo(deg, 90)) <= LEVEL_BOX_DEG) deg = quarter * 90;
  // Written as the smallest turn, so a level box carries none.
  deg -= quarter * 90;
  if (quarter % 2) [w, h] = [h, w];
  if (Math.max(w, h) / Math.min(w, h) <= EVEN_SIDES) { w = (w + h) / 2; h = w; if (Math.abs(turnTo(deg, 45)) <= LEVEL_BOX_DEG) deg += turnTo(deg, 45); }
  return boxFit('rect', centerOf(v), w, h, deg);
}

function tidyTriangle(vertices) {
  const c = centerOf(vertices);
  let v = vertices;
  let by = Infinity;
  let base = 0;
  for (let j = 0; j < 3; j += 1) {
    const b = v[(j + 1) % 3];
    const turn = turnTo(Math.atan2(b.y - v[j].y, b.x - v[j].x) * DEG, 90);
    if (Math.abs(turn) < Math.abs(by)) { by = turn; base = j; }
  }
  if (Math.abs(by) > LEVEL_BOX_DEG) return { kind: 'triangle', vertices: v };
  v = v.map((p) => turnAbout(p, c, by));
  const a = v[base];
  const b = v[(base + 1) % 3];
  const top = v[(base + 2) % 3];
  const across = Math.abs(b.x - a.x) > Math.abs(b.y - a.y) ? 'x' : 'y';
  const span = Math.abs(b[across] - a[across]);
  const middle = (a[across] + b[across]) / 2;
  // Its point over the middle of the base, or square over one end.
  for (const spot of [middle, a[across], b[across]]) {
    if (Math.abs(top[across] - spot) <= span * 0.08) { top[across] = spot; break; }
  }
  return { kind: 'triangle', vertices: v };
}

/** Near enough the same length and corner all round. */
function isEven(v) {
  const k = v.length;
  const c = centerOf(v);
  const radii = v.map((p) => distance(p, c));
  const mean = radii.reduce((s, r) => s + r, 0) / k;
  return radii.every((r) => Math.abs(r - mean) <= mean * 0.2) && v.every((_, j) => Math.abs(angleAt(v, j) - 180 + 360 / k) <= 18);
}

/** A diamond stands on its point: its corners sit on one level and one plumb line. */
function tidyDiamond(v) {
  const one = Math.atan2(v[2].y - v[0].y, v[2].x - v[0].x) * DEG;
  const two = Math.atan2(v[3].y - v[1].y, v[3].x - v[1].x) * DEG;
  const p = distance(v[0], v[2]) / 2;
  const q = distance(v[1], v[3]) / 2;
  if (Math.max(p, q) / Math.min(p, q) <= EVEN_SIDES) return null; // a square on its point
  const cross = { x: (v[0].x + v[1].x + v[2].x + v[3].x) / 4, y: (v[0].y + v[1].y + v[2].y + v[3].y) / 4 };
  const evenly = distance({ x: (v[0].x + v[2].x) / 2, y: (v[0].y + v[2].y) / 2 }, { x: (v[1].x + v[3].x) / 2, y: (v[1].y + v[3].y) / 2 }) <= Math.min(p, q) * 0.3;
  if (evenly && Math.abs(turnTo(one, 90)) <= 10 && Math.abs(turnTo(two, 90)) <= 10
    && Math.round(one / 90) % 2 !== Math.round(two / 90) % 2) {
    const at = (deg, r) => ({ x: cross.x + r * Math.cos(Math.round(deg / 90) * 90 / DEG), y: cross.y + r * Math.sin(Math.round(deg / 90) * 90 / DEG) });
    return { kind: 'polygon', vertices: [at(one + 180, p), at(two + 180, q), at(one, p), at(two, q)] };
  }
  return null;
}

function tidyPolygon(v) {
  const k = v.length;
  const c = centerOf(v);
  if (k > 4 && isEven(v)) {
    const mean = v.reduce((s, p) => s + distance(p, c), 0) / k;
    // A regular figure, level when nearly level.
    const way = Math.sign((v[1].x - v[0].x) * (v[2].y - v[1].y) - (v[1].y - v[0].y) * (v[2].x - v[1].x));
    let sum = 0;
    const first = Math.atan2(v[0].y - c.y, v[0].x - c.x) * DEG;
    for (let j = 0; j < k; j += 1) {
      const deg = Math.atan2(v[j].y - c.y, v[j].x - c.x) * DEG - first - way * j * 360 / k;
      sum -= turnTo(deg, 360);
    }
    let start = first + sum / k;
    const by = turnTo(start - 90, 180 / k);
    if (Math.abs(by) <= LEVEL_BOX_DEG) start += by;
    return { kind: 'polygon', vertices: v.map((_, j) => ({
      x: c.x + mean * Math.cos((start + way * j * 360 / k) / DEG), y: c.y + mean * Math.sin((start + way * j * 360 / k) / DEG),
    })) };
  }
  return (k === 4 && tidyDiamond(v)) || { kind: 'polygon', vertices: v };
}

function readClosed(points, length, px) {
  const b = boundsOf(points);
  const size = Math.max(b.width, b.height);
  if (Math.min(b.width, b.height) < SHAPE_MIN_SIDE_PX * px) return null;
  const cut = closeLoop(points, size);
  if (!cut) return null;
  // Round more than once, or in and out like a cloud: ink.
  const loop = evenly([...cut, cut[0]], LOOP_POINTS + 1).slice(0, -1);
  const around = pathLength([...loop, loop[0]]);
  const hull = hullLength(loop);
  if (length > hull * 1.45 || around > hull * 1.09 || around < hull * 0.9) return null;
  const oval = readOval(loop);
  if (!oval) return null;
  const unit = Math.sqrt(oval.area);
  let best = null;
  const weigh = (miss, limit, cost, make) => {
    const share = miss / unit;
    if (share > limit) return;
    const score = Math.log(share + NOISE) + cost;
    if (!best || score < best.score) best = { score, make };
  };
  weigh(oval.miss, OVAL_FIT, OVAL_COST, () => tidyOval(oval));
  for (const { vertices, miss } of readPolygons(loop)) {
    const k = vertices.length;
    const angles = vertices.map((_, j) => angleAt(vertices, j));
    const sides = vertices.map((v, j) => distance(v, vertices[(j + 1) % k]));
    const side = sides.reduce((s, d) => s + d, 0) / k;
    if (angles.some((deg) => deg < 15 || deg > (k === 4 ? WIDEST_OF_FOUR : 150))) continue;
    // A short side between two wide corners is one corner the hand rounded off.
    if (k > 3 && sides.some((d, j) => d < side * 0.55 && angles[j] + angles[(j + 1) % k] > 235)) continue;
    const square = k === 4 && angles.every((deg) => Math.abs(deg - 90) <= SQUARE_CORNER_DEG);
    // Five and six sides are read when they are even, or drawn with care.
    const odd = k > 4 && !isEven(vertices);
    weigh(miss, POLYGON_FIT, SIDE_COST * (k - 3) + (odd ? ODD_COST : 0) - (square ? SQUARE_GAIN : 0), () => (
      k === 3 ? tidyTriangle(vertices) : square ? tidyDiamond(vertices) || tidyBox(vertices) : tidyPolygon(vertices)));
  }
  return best ? best.make() : null;
}

/**
 * The shape a stroke looks like, or null to keep it as ink.
 * `scale` is screen px per unit of the points, so what is too small to be a
 * shape is judged by what the hand drew, at any zoom.
 *   line            { start, end }
 *   arrow           { start, end, wings: [point, point] }
 *   rect, ellipse   { start, end, angle? }: its box, turned `angle` degrees about the middle
 *   triangle, polygon   { vertices }
 */
export function readShape(points, { scale = 1, lineOnly = false } = {}) {
  if (!Array.isArray(points) || points.length < 2) return null;
  const px = 1 / (scale > 0 ? scale : 1);
  const real = steady(points, 0);
  const rough = boundsOf(real);
  const step = Math.max(1.5 * px, Math.max(rough.width, rough.height) * 0.012);
  const clean = steady(real, step);
  if (clean.length < 2) return null;
  const length = pathLength(clean);
  if (length < SHAPE_MIN_PX * px) return null;
  if (lineOnly) return readLine(clean, length, px);
  return readArrow(steady(real, 1.5 * px), px) || readLine(clean, length, px) || readClosed(evenly(clean, EVEN_POINTS), length, px);
}
