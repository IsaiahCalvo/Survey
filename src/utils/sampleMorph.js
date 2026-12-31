/**
 * One drawing turns into the next (KAL-1064).
 *
 * Owner 2026-12-30, on the drawers' samples, line styles, endings and hatches:
 * "Create cool transitional animations between all these kinds of things, same
 * as how we have it with the morph icons when you change tool groups ... I want
 * it to be all perfectly smooth animations between all these."
 *
 * iconMorph.js does that for the tool icons, one stroke weight at a time. A
 * sample has more to change, so this reads what an svg shows (outlines, dashes,
 * weights, colours, fills, words, hatch lines) and draws the steps between:
 *   - an outline flows into the next one, point by point;
 *   - a dash pattern opens, closes or stretches, and its ends round off;
 *   - hatch lines turn about the middle of the shape, always cut at its edge.
 *     A second set of lines grows out from the middle of each line;
 *   - words glide and grow to their new place, and cross over if they are set
 *     differently;
 *   - what is new grows from its own spot, what goes shrinks back into it.
 * At rest the real drawing is shown, untouched. A change in the middle of a
 * change starts from what is on screen. Reduce motion: no steps at all.
 *
 * What a drawing can say about itself (all optional):
 *   data-m="line"      pairs with the same name in the other drawing
 *   data-at="12 40"    the spot it grows from and shrinks into
 *   data-d="M…"        a stroked line's own outline, to turn into a filled shape
 *   data-hx="[[a,[…]]]" hatch lines: angle in degrees, offsets from the middle
 *                      of the shape named data-m="edge"
 *   data-rail="M…" data-span="0.2 0.6 7"  a band along a line: from and to as
 *                      shares of its length, and half its width. It slides
 *                      along the line rather than across the bends. A fourth
 *                      number, 1, means its two long sides only, not its ends
 */
import { flattenPath, parseTransform, resample } from './iconMorph.js';

export const SAMPLE_MORPH_MS = 300;
const DRAWN = 'path,circle,ellipse,rect,line,polyline,polygon,text';
const NOT_OURS = 'image,use,foreignObject,mask,linearGradient,radialGradient,pattern';

const mixN = (a, b, t) => a + (b - a) * t;
const r2 = (n) => Math.round(n * 100) / 100;
const rgba = (text) => {
  if (!text || text === 'none' || text === 'transparent') return null;
  const n = String(text).match(/[\d.]+/g)?.map(Number);
  return n && n.length >= 3 ? [n[0], n[1], n[2], n[3] ?? 1] : null;
};
const css = (c) => `rgba(${c.slice(0, 3).map(Math.round).join(',')},${r2(Math.max(0, c[3]))})`;
/** A paint as attributes. An icon drawn in the text colour stays in it, so it follows its button. */
const paint = (name, c, live) => (live ? `${name}="currentColor" ${name}-opacity="${r2(Math.max(0, c[3]))}"` : `${name}="${css(c)}"`);
const mixC = (a, b, t) => a.map((v, i) => mixN(v, b[i], t));
const clear = (c) => [c[0], c[1], c[2], 0];

/** Ease in and out, as the tool icons do (0.4, 0, 0.2, 1 near enough). */
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2);

// ---------------------------------------------------------------------------
// Reading a drawing.
// ---------------------------------------------------------------------------

const num = (n, name) => parseFloat(n.getAttribute(name)) || 0;
function outlineOf(n) {
  const own = n.getAttribute('data-d');
  if (own) return own;
  switch (n.nodeName.toLowerCase()) {
    case 'path': return n.getAttribute('d') || '';
    case 'line': return `M${num(n, 'x1')} ${num(n, 'y1')}L${num(n, 'x2')} ${num(n, 'y2')}`;
    case 'polyline': return `M${n.getAttribute('points')}`;
    case 'polygon': return `M${n.getAttribute('points')}z`;
    case 'circle':
    case 'ellipse': {
      const [x, y] = [num(n, 'cx'), num(n, 'cy')];
      const rx = num(n, 'r') || num(n, 'rx');
      const ry = num(n, 'r') || num(n, 'ry');
      return `M${x - rx} ${y}A${rx} ${ry} 0 1 1 ${x + rx} ${y}A${rx} ${ry} 0 1 1 ${x - rx} ${y}z`;
    }
    default: {
      const [x, y, w, h] = ['x', 'y', 'width', 'height'].map((k) => num(n, k));
      return `M${x} ${y}H${x + w}V${y + h}H${x}z`;
    }
  }
}

const dashOf = (style, w) => {
  const cap = style.strokeLinecap === 'round' ? w : 0;
  let d = style.strokeDasharray === 'none' ? [] : (style.strokeDasharray.match(/[\d.]+/g) || []).map(Number);
  if (d.length % 2) d = d.concat(d);
  if (!d.length) return { v: null, butt: cap ? 0 : 1 };
  if (d.length === 2) d = d.concat(d);
  // What the eye sees: a round end adds to the dash and takes from the gap.
  return { v: d.map((n, i) => (i % 2 ? n - cap : n + cap)), butt: cap ? 0 : 1 };
};

/** Every piece the svg shows now, or null when it holds something we can't redraw. */
export function readDrawing(svg) {
  if (svg.querySelector(NOT_OURS)) return null;
  const pieces = [];
  const seen = {};
  const groups = new Map();
  const root = svg.getScreenCTM?.()?.inverse?.();
  for (const n of svg.querySelectorAll(DRAWN)) {
    if (n.closest('clipPath,defs')) continue;
    const style = getComputedStyle(n);
    if (style.display === 'none') continue;
    const ctm = root && n.getScreenCTM();
    const m = ctm ? root.multiply(ctm) : null;
    const at = m ? [m.a, m.b, m.c, m.d, m.e, m.f] : parseTransform(n.getAttribute('transform') || '');
    const put = ([x, y]) => [at[0] * x + at[2] * y + at[4], at[1] * x + at[3] * y + at[5]];
    const zoom = Math.sqrt(Math.abs(at[0] * at[3] - at[1] * at[2])) || 1;
    let set = 1;
    let g = null;
    for (let p = n.parentNode; p && p !== svg; p = p.parentNode) {
      const o = parseFloat(getComputedStyle(p).opacity);
      if (o < 1) { set *= o; g = p; }
    }
    if (g && !groups.has(g)) groups.set(g, groups.size + 1);
    const base = n.getAttribute('data-m') || (n.nodeName.toLowerCase() === 'text' ? 'text' : 'shape');
    seen[base] = (seen[base] || 0) + 1;
    const piece = {
      key: `${base}|${seen[base]}`, o: parseFloat(style.opacity), set, g: g ? groups.get(g) : 0,
      rim: n.classList.contains('rim') || Boolean(n.closest('.rim')), scale: 1,
      live: [n.getAttribute('stroke'), n.getAttribute('fill')].includes('currentColor'),
    };
    if (n.nodeName.toLowerCase() === 'text') {
      const b = n.getBBox();
      if (!b.width) continue;
      const [cx, cy] = put([b.x + b.width / 2, b.y + b.height / 2]);
      const copy = n.cloneNode(true);
      copy.removeAttribute('opacity');
      const clip = n.closest('[clip-path]')?.getAttribute('clip-path') || '';
      const size = parseFloat(style.fontSize) * zoom;
      pieces.push({
        ...piece, kind: 'text', html: copy.outerHTML, ref: [cx, cy, size], m: at, clip,
        cx, cy, size, ink: rgba(style.fill) || [0, 0, 0, 0],
        look: [n.textContent, style.fontFamily, style.fontWeight, style.fontStyle, n.getAttribute('text-decoration')].join('|'),
      });
      continue;
    }
    const spot = n.closest('[data-at]')?.getAttribute('data-at').split(/[\s,]+/).map(Number) || null;
    const hatch = n.getAttribute('data-hx');
    const own = n.getAttribute('data-d');
    const w = parseFloat(style.strokeWidth) * zoom || 0;
    const stroke = rgba(style.stroke);
    const fill = rgba(style.fill);
    const ink = stroke || fill || [0, 0, 0, 0];
    if (hatch) {
      pieces.push({ ...piece, kind: 'hatch', sets: JSON.parse(hatch).map(([a, at2]) => ({ a, at: at2, grow: 1 })), ink, w });
      continue;
    }
    const d = outlineOf(n);
    const subs = flattenPath(d).map((s) => ({ closed: s.closed, pts: s.pts.map(put) }));
    if (!subs.length) continue;
    const fa = parseFloat(style.fillOpacity);
    const span = n.getAttribute('data-span')?.split(' ').map(Number);
    pieces.push({
      ...piece, kind: 'shape', subs, spot, rail: span ? { d: n.getAttribute('data-rail'), span } : null,
      cmds: d.replace(/[^a-z]/gi, ''),
      ink: own ? clear(ink) : (stroke || clear(ink)), w: stroke && !own ? w : 0,
      fill: own ? ink : (fill ? [fill[0], fill[1], fill[2], fill[3] * fa] : clear(ink)),
      dash: dashOf(style, w),
    });
  }
  const defs = [...svg.querySelectorAll('clipPath')].map((n) => n.outerHTML).join('');
  return { pieces, defs };
}

// ---------------------------------------------------------------------------
// Pairing two drawings.
// ---------------------------------------------------------------------------

const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const lengthOf = (pts) => pts.reduce((sum, p, i) => (i ? sum + far(pts[i - 1], p) : 0), 0);
const travel = (a, b) => a.reduce((sum, p, i) => sum + far(p, b[i]), 0);
const middleOf = (pts) => {
  const x = pts.map((p) => p[0]); const y = pts.map((p) => p[1]);
  return [(Math.min(...x) + Math.max(...x)) / 2, (Math.min(...y) + Math.max(...y)) / 2];
};

/** The same count of points on both, in the order that moves them least. */
function pairPoints(a, b, same) {
  if (same && a.pts.length === b.pts.length && a.closed === b.closed) return [a.pts, b.pts];
  const n = Math.min(900, Math.max(48, Math.ceil(Math.max(lengthOf(a.pts), lengthOf(b.pts)) / 1.1)));
  const from = resample(a.pts, n);
  let to = resample(b.pts, n);
  let best = travel(from, to);
  let out = [from, to];
  const tryIt = (p, q) => { const d = travel(p, q); if (d < best - 0.01) { best = d; out = [p, q]; } };
  const turnable = b.closed ? 'to' : a.closed ? 'from' : null;
  tryIt(from, to.slice().reverse());
  if (turnable) {
    const ring = (turnable === 'to' ? to : from).slice(0, -1);
    const still = turnable === 'to' ? from : to;
    const step = Math.max(1, Math.round(ring.length / 60));
    for (const r of [ring, ring.slice().reverse()]) {
      for (let k = 0; k < r.length; k += step) {
        const turned = r.slice(k).concat(r.slice(0, k + 1));
        if (turnable === 'to') tryIt(still, turned); else tryIt(turned, still);
      }
    }
  }
  return out;
}

/** A band along `line` from share `a` to share `b`, `half` wide each side, with round ends. */
function bandOf(line, a, b, half, sides) {
  const n = line.length - 1;
  const at = (i) => { const k = Math.min(n - 1, Math.max(0, Math.floor(i))); const u = i - k; return [0, 1].map((j) => mixN(line[k][j], line[k + 1][j], u)); };
  const [left, right] = [[], []];
  let first; let last;
  for (let k = 0; k <= 80; k += 1) {
    const i = mixN(a, b, k / 80) * n;
    const [p, q] = [at(Math.max(0, i - 0.5)), at(Math.min(n, i + 0.5))];
    const long = far(p, q) || 1;
    const go = [(q[0] - p[0]) / long, (q[1] - p[1]) / long];
    const c = at(i);
    left.push([c[0] + go[1] * half, c[1] - go[0] * half]);
    right.unshift([c[0] - go[1] * half, c[1] + go[0] * half]);
    if (!k) first = { c, go }; last = { c, go };
  }
  if (sides) return [left, right].map((pts) => ({ closed: false, pts }));
  const cap = ({ c, go }, s) => Array.from({ length: 11 }, (_, k) => {
    const t = (Math.PI * (k + 1)) / 12;
    return [c[0] + s * half * (Math.cos(t) * go[1] + Math.sin(t) * go[0]), c[1] + s * half * (-Math.cos(t) * go[0] + Math.sin(t) * go[1])];
  });
  return [{ closed: true, pts: [...left, ...cap(last, 1), ...right, ...cap(first, -1), left[0]] }];
}

function pairDash(a, b) {
  const open = (d) => d.v && [d.v[0] + d.v[1], 0, d.v[2] + d.v[3], 0];
  return {
    from: a.v || open(b), to: b.v || open(a), solid: [!a.v, !b.v], butt: [a.butt, b.butt],
  };
}

/** Hatch lines turn the short way round. A set with no partner grows. */
function pairHatch(a, b, middleGap) {
  const turn = (p, q) => { let d = (q - p) % 180; if (d > 90) d -= 180; if (d < -90) d += 180; return d; };
  const left = b.sets.slice();
  const out = [];
  const pick = a.sets.slice().map((s) => ({ s, d: Math.min(...left.map((q) => Math.abs(turn(s.a, q.a)))) }));
  pick.sort((p, q) => p.d - q.d);
  for (const { s } of pick) {
    left.sort((p, q) => Math.abs(turn(s.a, p.a)) - Math.abs(turn(s.a, q.a)));
    const q = left.shift();
    if (!q) { out.push([s, { ...s, grow: 0 }]); continue; }
    const by = turn(s.a, q.a);
    const flipped = Math.abs((((s.a + by - q.a) % 360) + 360) % 360 - 180) < 1;
    let to = flipped ? q.at.map((v) => -v).reverse() : q.at.slice();
    let from = s.at.slice();
    // The spare lines wait outside the shape, one gap further out each time.
    const spread = (list, n) => {
      const gap = list.length > 1 ? (list[list.length - 1] - list[0]) / (list.length - 1) : middleGap;
      const l = list.slice();
      while (l.length < n) { if ((n - l.length) % 2) l.push(l[l.length - 1] + gap); else l.unshift(l[0] - gap); }
      return l;
    };
    const n = Math.max(from.length, to.length);
    from = spread(from, n); to = spread(to, n);
    out.push([{ ...s, at: from }, { a: s.a + by, at: to, grow: q.grow }]);
  }
  for (const q of left) out.push([{ ...q, grow: 0 }, q]);
  return out;
}

const small = (p) => ({ ...p, scale: 0, ...(p.kind === 'hatch' ? { sets: p.sets.map((s) => ({ ...s, grow: 0 })), scale: 1 } : { o: p.spot ? p.o : 0, scale: p.spot ? 0 : 1 }) });

export function planDrawing(a, b) {
  const was = new Map(a.pieces.map((p) => [p.key, p]));
  const pairs = [];
  const names = new Set();
  for (const p of b.pieces) {
    const q = was.get(p.key);
    names.add(p.key);
    if (q && q.kind === p.kind && !(p.kind === 'text' && q.look !== p.look)) pairs.push([q, p]);
    else if (q && p.kind === 'text') {
      // The same spot, set another way: both glide there while they cross over.
      pairs.push([q, { ...q, key: `${q.key}-`, cx: p.cx, cy: p.cy, size: p.size, o: 0 }]);
      pairs.push([{ ...p, cx: q.cx, cy: q.cy, size: q.size, o: 0 }, p]);
    } else { if (q) pairs.push([q, { ...small(q), key: `${q.key}-` }]); pairs.push([small(p), p]); }
  }
  // What goes keeps its place under what stays.
  for (const p of a.pieces) if (!names.has(p.key)) pairs.unshift([p, { ...small(p), key: p.key }]);
  return {
    defs: b.defs,
    pairs: pairs.map(([p, q]) => {
      const plan = { p, q };
      if (p.kind === 'shape') {
        const same = p.cmds && p.cmds === q.cmds;
        const n = Math.max(p.subs.length, q.subs.length);
        const dot = (s) => { const m = middleOf(s.pts); return { closed: s.closed, pts: s.pts.map(() => m) }; };
        plan.subs = Array.from({ length: n }, (_, i) => {
          const [s, t] = [p.subs[i] || dot(q.subs[i]), q.subs[i] || dot(p.subs[i])];
          return { pts: pairPoints(s, t, same || !p.subs[i] || !q.subs[i]), closed: [s.closed, t.closed] };
        });
        plan.dash = pairDash(p.dash, q.dash);
        if (p.rail && p.rail.d === q.rail?.d) plan.rail = resample(flattenPath(p.rail.d)[0].pts, 240);
      } else if (p.kind === 'hatch') plan.sets = pairHatch(p, q, 9);
      return plan;
    }),
  };
}

// ---------------------------------------------------------------------------
// One step between them.
// ---------------------------------------------------------------------------

export function stepDrawing(plan, t) {
  return {
    defs: plan.defs,
    pieces: plan.pairs.map(({ p, q, subs, dash, sets, rail }) => {
      const out = {
        ...q, o: mixN(p.o, q.o, t), set: mixN(p.set, q.set, t), scale: mixN(p.scale, q.scale, t), ink: mixC(p.ink, q.ink, t),
      };
      if (p.kind === 'text') return { ...out, cx: mixN(p.cx, q.cx, t), cy: mixN(p.cy, q.cy, t), size: mixN(p.size, q.size, t) };
      out.w = mixN(p.w, q.w, t);
      if (p.kind === 'hatch') {
        out.sets = sets.map(([a, b]) => ({ a: mixN(a.a, b.a, t), grow: mixN(a.grow, b.grow, t), at: a.at.map((v, i) => mixN(v, b.at[i], t)) }));
        return out;
      }
      out.fill = mixC(p.fill, q.fill, t);
      // A line shape turning solid, or back: the solid comes in under a line
      // that thins out, so the ink never goes faint on the way.
      if (Boolean(p.w) !== Boolean(q.w) && p.scale === q.scale) {
        out.ink[3] = Math.max(p.ink[3], q.ink[3]);
        out.fill[3] = mixN(p.fill[3], q.fill[3], p.w ? Math.min(1, t * 1.8) : Math.max(0, (t - 0.45) * 1.8));
      }
      if (rail) {
        const span = p.rail.span.map((v, i) => mixN(v, q.rail.span[i], t));
        out.rail = { d: q.rail.d, span };
        out.subs = bandOf(rail, ...span);
      } else out.subs = subs.map(({ pts: [a, b], closed }) => ({
        closed: t < 1 ? closed[0] && closed[1] : closed[1],
        pts: a.map((v, i) => [mixN(v[0], b[i][0], t), mixN(v[1], b[i][1], t)]),
      }));
      out.cmds = '';
      const solid = !dash.from || (dash.solid[0] && t === 0) || (dash.solid[1] && t === 1);
      out.dash = { v: solid ? null : dash.from.map((v, i) => mixN(v, dash.to[i], t)), butt: mixN(dash.butt[0], dash.butt[1], t) };
      return out;
    }),
  };
}

/** Lines at one angle, cut where they cross the ring. */
function cutLines(ring, set, middle) {
  const a = (set.a * Math.PI) / 180;
  const [dx, dy] = [Math.cos(a), Math.sin(a)];
  let out = '';
  const across = ring.map((p) => (p[1] - middle[1]) * dx - (p[0] - middle[0]) * dy);
  for (const t of set.at) {
    const hits = [];
    for (let i = 0; i < ring.length; i += 1) {
      const j = (i + 1) % ring.length;
      const [e, f] = [across[i] - t, across[j] - t];
      if ((e < 0) !== (f < 0)) {
        const u = e / (e - f);
        const x = ring[i][0] + (ring[j][0] - ring[i][0]) * u; const y = ring[i][1] + (ring[j][1] - ring[i][1]) * u;
        hits.push((x - middle[0]) * dx + (y - middle[1]) * dy);
      }
    }
    hits.sort((p, q) => p - q);
    for (let i = 0; i + 1 < hits.length; i += 2) {
      const mid = (hits[i] + hits[i + 1]) / 2;
      const half = ((hits[i + 1] - hits[i]) / 2) * set.grow;
      if (half < 0.05) continue;
      const at = (s) => `${r2(middle[0] + s * dx - t * dy)} ${r2(middle[1] + s * dy + t * dx)}`;
      out += `M${at(mid - half)}L${at(mid + half)}`;
    }
  }
  return out;
}

export function drawingMarkup({ pieces, defs }) {
  const edge = pieces.find((p) => p.key === 'edge|1');
  let html = defs || '';
  let open = 0;
  for (const p of pieces) {
    if (open && open !== p.g) { html += '</g>'; open = 0; }
    if (p.g && open !== p.g) { html += `<g opacity="${r2(p.set)}">`; open = p.g; }
    const o = ` opacity="${r2(p.g ? p.o : p.o * p.set)}"`;
    const rim = p.rim ? ' class="rim"' : '';
    if (p.kind === 'text') {
      const k = p.size / p.ref[2];
      const move = `translate(${r2(p.cx - p.ref[0] * k)} ${r2(p.cy - p.ref[1] * k)}) scale(${r2(k * 100) / 100}) matrix(${p.m.map((n) => Math.round(n * 1e4) / 1e4).join(' ')})`;
      const body = p.html.replace(/^<text/, `<text style="fill:${css(p.ink)}"`).replace(/ transform="[^"]*"/, '');
      html += `<g${p.clip ? ` clip-path="${p.clip.replace(/"/g, "'")}"` : ''}><g${o} transform="${move}">${body}</g></g>`;
      continue;
    }
    if (p.kind === 'hatch') {
      if (!edge) continue;
      const ring = edge.subs[0].pts;
      const mid = middleOf(ring);
      html += `<path d="${p.sets.map((s) => cutLines(ring, s, mid)).join('')}" fill="none" ${paint('stroke', p.ink, p.live)} stroke-width="${r2(p.w)}"${o}/>`;
      continue;
    }
    if (p.scale < 0.01) continue;
    const d = p.subs.map((s) => `M${s.pts.map((q) => `${r2(q[0])} ${r2(q[1])}`).join('L')}${s.closed ? 'z' : ''}`).join('');
    const grow = p.scale !== 1 && p.spot ? ` transform="translate(${r2(p.spot[0] * (1 - p.scale))} ${r2(p.spot[1] * (1 - p.scale))}) scale(${r2(p.scale)})"` : '';
    if (p.fill[3] > 0.004) html += `<path d="${d}" ${paint('fill', p.fill, p.live)} stroke="none"${o}${rim}${grow}/>`;
    if (p.w > 0.02 && p.ink[3] > 0.004) {
      const line = (cap, extra, dim) => `<path d="${d}" fill="none" ${paint('stroke', p.ink, p.live)} stroke-width="${r2(p.w)}" stroke-linejoin="round" stroke-linecap="${cap}"${extra}${dim < 1 ? ` opacity="${r2(dim)}"` : ''}/>`;
      const { v, butt } = p.dash;
      // Square ends and round ends of the same dash, one laid over the other:
      // only the corners change as one fades.
      const flat = v ? ` stroke-dasharray="${v.map((n) => r2(Math.max(0, n))).join(' ')}"` : '';
      const soft = v ? ` stroke-dasharray="${v.map((n, i) => r2(Math.max(0.01, i % 2 ? n + p.w : n - p.w))).join(' ')}" stroke-dashoffset="${r2((-p.w / 2) * butt)}"` : '';
      // On a thin line the corners are too small to see: one line, no overlay.
      const ends = v && p.w <= 4 ? Math.round(butt) : butt;
      html += `<g${o}${rim}${grow}>${ends < 1 ? line('round', soft, v ? 1 : 1 - ends) : ''}${ends > 0 ? line('butt', flat, v ? ends : 1) : ''}</g>`;
    }
  }
  return html + (open ? '</g>' : '');
}

// ---------------------------------------------------------------------------
// Playing it.
// ---------------------------------------------------------------------------

const playing = new WeakMap(); // svg -> { now, frame, stop }

/** What an svg shows this moment: the step it is on, or the drawing at rest. */
export const drawingNow = (svg) => playing.get(svg)?.now || readDrawing(svg);

/** Stop a change where it is. The caller puts the next drawing in. */
export function stopDrawing(svg) {
  const run = playing.get(svg);
  if (!run) return;
  cancelAnimationFrame(run.frame);
  playing.delete(svg);
}

/**
 * Play the steps from one read drawing to another in `svg`. False when there is
 * nothing to play. `done` runs in the frame that would have shown the last step.
 */
export function playDrawing(svg, from, to, { ms = SAMPLE_MORPH_MS, draw = (html) => { svg.innerHTML = html; }, done } = {}) {
  stopDrawing(svg);
  const count = from && to ? from.pieces.length + to.pieces.length : 0;
  if (!count || count > 80) return false;
  const plan = planDrawing(from, to);
  const run = { now: from, frame: 0 };
  playing.set(svg, run);
  let start = 0;
  const step = (time) => {
    if (playing.get(svg) !== run) return;
    start = start || time;
    const t = Math.min(1, (time - start) / ms);
    if (t >= 1 || !svg.isConnected) { playing.delete(svg); done?.(); return; }
    run.now = stepDrawing(plan, ease(t));
    draw(drawingMarkup(run.now));
    run.frame = requestAnimationFrame(step);
  };
  draw(drawingMarkup(stepDrawing(plan, 0)));
  run.frame = requestAnimationFrame(step);
  return true;
}

/**
 * Turn what `svg` shows into `markup` (the inside of an svg). Returns false,
 * with the new drawing in place, when there is nothing to play.
 */
export function morphDrawing(svg, markup, { from = drawingNow(svg), ms = SAMPLE_MORPH_MS, still = false, draw = (html) => { svg.innerHTML = html; }, done } = {}) {
  stopDrawing(svg);
  draw(markup);
  const end = () => { draw(markup); done?.(); };
  if (!still && playDrawing(svg, from, readDrawing(svg), { ms, draw, done: end })) return true;
  done?.();
  return false;
}
