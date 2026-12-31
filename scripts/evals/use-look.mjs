// What a hand sees while it uses a mark: where the handles stand, what covers
// them, how an arrow is drawn, what an open drawer shows. The rules know
// nothing of Survey: an app hands in its selectors (SURVEY below), so Walkthru
// and Plot are judged by the same ones.
import { PNG, wait } from './lib.mjs';

/** Where Survey keeps each thing. */
export const SURVEY = {
  view: '.survey-pdfjs-viewer',
  page: '.survey-pdfjs-page-div',
  frame: '.svg-selection-overlay > rect[stroke-dasharray], .svg-selection-overlay > [data-pick-wash]',
  size: '[data-resize-handle]',
  turn: '[data-rotation-handle] > circle, [data-counter-rotate-grabber] > circle, circle[data-counter-rotate-grabber]',
  move: '[data-box-move-grip] > circle',
  point: '[data-handle], [data-line-grabber], [data-callout-grabber]',
  bar: '[data-selection-quick-bar][data-visible="true"]',
  sheet: '.mobile-tool-sheet, [role=dialog], [role=menu], [role=listbox], .survey-surface-in, [data-floating]',
};

/** A finger, as Chromium's own touch events. Other engines can only tap. */
export async function finger(page) {
  if (page.context().browser()?.browserType().name() !== 'chromium') return { tap: async (x, y, after = 420) => { await page.touchscreen.tap(x, y); await wait(after); } };
  const cdp = await page.context().newCDPSession(page);
  const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id, radiusX: 8, radiusY: 8 })) });
  const tap = async (x, y, after = 420) => { await send('touchStart', [[x, y]]); await wait(35); await send('touchEnd', []); await wait(after); };
  const drag = async (a, b, { steps = 10, ms = 14, during = null, after = 420 } = {}) => {
    await send('touchStart', [a]);
    for (let i = 1; i <= steps; i += 1) { await send('touchMove', [[a[0] + ((b[0] - a[0]) * i) / steps, a[1] + ((b[1] - a[1]) * i) / steps]]); await wait(ms); }
    const seen = during ? await during() : null;
    await send('touchEnd', []); await wait(after); return seen;
  };
  const pinch = async ([x, y], from, to) => {
    const two = (d) => [[x - d, y], [x + d, y]];
    await send('touchStart', two(from));
    for (let i = 1; i <= 12; i += 1) { await send('touchMove', two(from + ((to - from) * i) / 12)); await wait(16); }
    await wait(60); await send('touchEnd', []); await wait(700);
  };
  return { tap, drag, pinch };
}

/** The picked mark, its handles and the bar, as they stand on screen now. */
export const snap = (page, where = SURVEY) => page.evaluate((w) => {
  const box = (e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map((n) => Math.round(n * 10) / 10); };
  const on = (e) => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && e.checkVisibility({ visibilityProperty: true, opacityProperty: true }); };
  const all = (sel) => (sel ? [...document.querySelectorAll(sel)].filter(on) : []);
  const viewer = all(w.view).sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0];
  // What is left of the view: a strip that lies right across one side of it (the settings row, a foot bar) is its edge.
  const view = box(viewer); view[0] = Math.max(view[0], 0); view[1] = Math.max(view[1], 0); view[2] = Math.min(view[2], innerWidth); view[3] = Math.min(view[3], innerHeight);
  const bare = (x, y) => { const t = document.elementFromPoint(x, y); return !t || viewer.contains(t); };
  const across = (y) => [0.03, 0.25, 0.5, 0.75, 0.97].every((k) => !bare(view[0] + (view[2] - view[0]) * k, y));
  while (view[1] < view[3] - 50 && across(view[1] + 1)) view[1] += 1;
  while (view[3] > view[1] + 50 && across(view[3] - 1)) view[3] -= 1;
  const called = (e) => { const n = e.closest('[aria-label]'); return (n?.getAttribute('aria-label') || e.className?.baseVal || e.className || e.tagName).toString().slice(0, 40); };
  const handles = ['size', 'turn', 'move', 'point'].flatMap((kind) => all(w[kind]).filter((e) => !(e.tagName === 'circle' && /^(none|transparent|rgba\(.*, 0\))$/.test(getComputedStyle(e).fill))).map((e) => { // a clear circle is only a finger's pad
    const r = box(e); const x = (r[0] + r[2]) / 2; const y = (r[1] + r[3]) / 2;
    const top = document.elementFromPoint(x, y);
    const own = e.closest('[data-rotation-handle],[data-box-move-grip]') || e;
    return { kind, name: e.getAttribute('data-resize-handle') || e.getAttribute('data-handle') || kind, box: r, x, y,
      under: top && !top.closest(w.page) ? called(top) : null,
      hit: !!top && (own.contains(top) || top === e || !!top.closest('[data-handle-hit-pad],[data-resize-handle],[data-rotation-handle],[data-box-move-grip],[data-handle]')) };
  }));
  const frame = all(w.frame).map(box)[0] || null;
  // What floats over the picked mark: a grid of spots on the part of it in view.
  const over = {}; let spots = 0;
  if (frame) for (let i = 0; i <= 8; i += 1) for (let j = 0; j <= 8; j += 1) {
    const x = frame[0] + ((frame[2] - frame[0]) * i) / 8; const y = frame[1] + ((frame[3] - frame[1]) * j) / 8;
    if (x <= view[0] || x >= view[2] || y <= view[1] || y >= view[3]) continue;
    spots += 1; if (!bare(x, y)) { const n = called(document.elementFromPoint(x, y)); over[n] = (over[n] || 0) + 1; }
  }
  return { view, frame, over: spots ? Object.keys(over) : [], handles, bar: all(w.bar).map(box)[0] || null };
}, where);

const inside = (a, b, pad = 0) => a[0] >= b[0] - pad && a[1] >= b[1] - pad && a[2] <= b[2] + pad && a[3] <= b[3] + pad;
const meet = (a, b) => Math.min(Math.min(a[2], b[2]) - Math.max(a[0], b[0]), Math.min(a[3], b[3]) - Math.max(a[1], b[1]));

/** What is wrong with a snap, in words. `box` is the mark's own ink on screen. */
export function judge({ view, frame, over = [], handles, bar }, { box = frame } = {}) {
  const faults = [];
  const turn = handles.find((h) => h.kind === 'turn'); const move = handles.find((h) => h.kind === 'move');
  const seen = handles.filter((h) => h.x > view[0] && h.x < view[2] && h.y > view[1] && h.y < view[3]);
  const whole = box && inside(box, view);
  if (!handles.length) faults.push('no handles');
  if (turn && move) {
    // Beside each other: close, not touching, on one line.
    const dx = Math.abs(turn.x - move.x); const dy = Math.abs(turn.y - move.y); const far = Math.hypot(dx, dy); const wide = turn.box[2] - turn.box[0];
    if (far > wide * 2.2 + 12) faults.push(`move and turn apart (${Math.round(far)} px)`);
    else if (Math.min(dx, dy) > 2 && !turn.turned) faults.push(`move and turn not in line (${Math.round(Math.min(dx, dy))} px off)`);
    if (Math.abs((turn.box[2] - turn.box[0]) - (move.box[2] - move.box[0])) > 1) faults.push('move and turn differ in size');
  }
  for (const h of seen) if (h.under) faults.push(`${h.kind} handle ${h.name} under "${h.under}"`);
  if (whole) for (const h of [turn, move]) if (h && !inside(h.box, view, 1)) faults.push(`${h.kind} handle ${seen.includes(h) ? 'cut by the edge of the view' : 'off the view'}`);
  for (let i = 0; i < handles.length; i += 1) for (let j = i + 1; j < handles.length; j += 1) {
    const [a, b] = [handles[i], handles[j]];
    if (a.name === b.name && a.kind === b.kind) continue;
    if (meet(a.box, b.box) > 3) faults.push(`handles ${a.name} and ${b.name} on top of each other`);
  }
  if (bar && whole && meet(bar, box) > 0) faults.push('its own bar covers the mark');
  else if (whole && over.length) faults.push(`the mark is partly under "${over.join('", "')}"`);
  if (bar && !inside(bar, [0, 0, 1e5, 1e5], 0)) faults.push('its bar runs off the screen');
  return [...new Set(faults)];
}

/**
 * An arrow as painted: a picture of it lying from a to b ([x, y] in the
 * picture's dots), its line `line` dots thick. Gives the head's length and
 * width and the whole length, in dots. Only red ink counts.
 */
export function readArrow(png, a, b, line) {
  const { width, height, data } = PNG.sync.read(png);
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]); const u = [(b[0] - a[0]) / long, (b[1] - a[1]) / long]; const v = [-u[1], u[0]];
  const red = (x, y) => { const i = (Math.round(y) * width + Math.round(x)) * 4; return x >= 0 && y >= 0 && x < width && y < height && data[i] > 150 && data[i + 1] < 140 && data[i + 2] < 140; };
  const reach = Math.max(26, line * 4); const spread = [];
  for (let s = -reach; s <= long + reach; s += 1) {
    let lo = null; let hi = null;
    for (let d = -reach; d <= reach; d += 0.5) if (red(a[0] + u[0] * s + v[0] * d, a[1] + u[1] * s + v[1] * d)) { lo ??= d; hi = d; }
    spread.push({ s, w: lo == null ? 0 : hi - lo + 0.5 });
  }
  const ink = spread.filter((p) => p.w > 0); if (!ink.length) return null;
  const widest = Math.max(...ink.map((p) => p.w)); const head = ink.filter((p) => p.w > line * 1.6 + 1);
  return { long: ink.at(-1).s - ink[0].s, line, headWide: widest, headLong: head.length ? head.at(-1).s - head[0].s : 0 };
}
/** A head stays smaller than its arrow, and is never lost on the line. */
export function judgeArrow(a) {
  if (!a) return ['no arrow painted'];
  if (a.long < a.line * 5) return []; // a stub: no head can be both clear of its line and shorter than its arrow
  const faults = [];
  if (a.headLong > a.long * 0.5) faults.push(`head is ${Math.round((100 * a.headLong) / a.long)}% of the arrow's length`);
  if (a.headWide > a.long * 0.6) faults.push(`head is ${Math.round((100 * a.headWide) / a.long)}% as wide as the arrow is long`);
  if (a.headWide < a.line * 2) faults.push('head is lost on its line');
  return faults;
}

/** An open drawer or menu: no choice twice, rows that fill it, no bright slab in the dark. */
export const drawer = (page, where = SURVEY) => page.evaluate((w) => {
  const faults = [];
  const on = (e) => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && e.checkVisibility({ visibilityProperty: true, opacityProperty: true }); };
  const roots = [...document.querySelectorAll(w.sheet)].filter(on); const outer = roots.filter((r) => !roots.some((o) => o !== r && o.contains(r)));
  if (!outer.length) return { open: 0, faults: ['nothing opened'] };
  const name = (e) => (e.getAttribute('aria-label') || e.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 40);
  for (const root of outer) {
    const R = root.getBoundingClientRect(); const title = name(root).slice(0, 24);
    // A list inside a card that scrolls is cut by the card, not by the screen.
    let box = root.parentElement; while (box && !/auto|scroll/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
    const scrolls = box && box !== document.body && box !== document.documentElement && box.getBoundingClientRect().bottom <= innerHeight + 1;
    if (R.left < -1 || R.right > innerWidth + 1 || (!scrolls && (R.top < -1 || R.bottom > innerHeight + 1))) faults.push(`${title}: runs off the screen`);
    const items = [...root.querySelectorAll('button,[role=radio],[role=option],[role=menuitem],[role=menuitemradio]')].filter(on);
    const twice = {}; for (const e of items) { const n = name(e); if (n) twice[n] = (twice[n] || 0) + 1; }
    const again = Object.entries(twice).filter(([k, n]) => n > 1 && !/#[0-9a-f]{3,8}$/i.test(k)) // a colour may stand in the quick row and in the grid
      .map(([n]) => n);
    if (again.length) faults.push(`${title}: shown twice: ${again.join(', ')}`);
    // Rows of like tiles: the last full row ends where the drawer's content ends.
    const left = Math.min(...items.map((e) => e.getBoundingClientRect().left)); const inner = R.right - Math.max(8, left - R.left);
    const groups = new Map(); for (const e of items) { if (!groups.has(e.parentElement)) groups.set(e.parentElement, []); groups.get(e.parentElement).push(e.getBoundingClientRect()); }
    for (const [parent, list] of groups) {
      if (list.length < 4 || Math.max(...list.map((r) => r.width)) > 90) continue;
      const rows = {}; for (const r of list) (rows[Math.round(r.top)] ||= []).push(r);
      const right = Math.max(...list.map((r) => r.right)); const from = Math.min(...list.map((r) => r.left)); const tile = list[0].width;
      const P = parent.parentElement.getBoundingClientRect(); const end = Math.min(inner, P.right);
      if (end - right > tile * 0.6 && from - Math.max(left, P.left) < tile) faults.push(`${title}: "${name(items.find((e) => e.parentElement === parent))}…" row stops ${Math.round(end - right)} px short`);
      for (const row of Object.values(rows)) { const gaps = row.slice(1).map((r, i) => r.left - row[i].right); if (gaps.length > 1 && Math.max(...gaps) - Math.min(...gaps) > 2) { faults.push(`${title}: uneven gaps in a row`); break; } }
    }
    if (document.documentElement.dataset.theme !== 'light') for (const e of root.querySelectorAll('*')) {
      const r = e.getBoundingClientRect(); if (r.width < 100 || r.height < 30 || !on(e)) continue;
      const c = getComputedStyle(e).backgroundColor.match(/[\d.]+/g)?.map(Number); if (!c || (c[3] ?? 1) < 0.9) continue;
      if (Math.min(c[0], c[1], c[2]) > 200) { faults.push(`${title}: a bright box in the dark drawer (${Math.round(r.width)} by ${Math.round(r.height)})`); break; }
    }
  }
  return { open: outer.length, faults: [...new Set(faults)] };
}, where);

/** Every mark on a page: its id, kind, box on screen and spots of its ink. */
export const inkOf = (page, n = 1) => page.evaluate((num) => {
  const el = [...document.querySelectorAll(`.survey-pdfjs-page-div[data-page-number="${num}"]`)].find((e) => e.checkVisibility({ visibilityProperty: true }));
  const list = [...el.querySelectorAll('svg[data-svg-annotation-layer] :is([data-annotation-id][data-annotation-index],[data-callout-id])')].filter((g) => !g.parentElement.closest('[data-callout-id],[data-annotation-index]'));
  const byId = new Map();
  for (const g of list) {
    const id = g.getAttribute('data-annotation-id') || g.getAttribute('data-callout-id');
    const at = byId.get(id) || { id, kind: g.hasAttribute('data-callout-id') ? 'callout' : '', spots: [], box: [1e9, 1e9, -1e9, -1e9] };
    for (const e of g.querySelectorAll('path,line,rect,ellipse,polygon,polyline,circle')) {
      const paint = getComputedStyle(e); const m = e.getScreenCTM(); if (!m || !e.getTotalLength) continue;
      if (paint.stroke === 'none' && paint.fill === 'none') continue;
      const clear = (c) => /^rgba\(.*, 0\)$/.test(c) || c === 'none'; if (clear(paint.stroke) && clear(paint.fill)) continue;
      const long = e.getTotalLength();
      for (let i = 0; i < 24; i += 1) { const p = e.getPointAtLength((long * (i + 0.5)) / 24).matrixTransform(m); at.spots.push([p.x, p.y]); at.box = [Math.min(at.box[0], p.x), Math.min(at.box[1], p.y), Math.max(at.box[2], p.x), Math.max(at.box[3], p.y)]; }
    }
    const line = g.querySelector('line'); if (line) { const m = line.getScreenCTM(); at.ends = [['x1', 'y1'], ['x2', 'y2']].map(([x, y]) => { const p = new DOMPoint(+line.getAttribute(x), +line.getAttribute(y)).matrixTransform(m); return [p.x, p.y]; }); }
    byId.set(id, at);
  }
  const o = el.getBoundingClientRect();
  return [...byId.values()].filter((m) => m.spots.length).map((m) => ({ ...m, onPage: [m.box[0] - o.left, m.box[1] - o.top, m.box[2] - o.left, m.box[3] - o.top] }));
}, n);

/** Brings a screen spot to another one by scrolling the view, as far as it goes. */
export const bring = async (page, [x, y], [tx, ty], where = SURVEY) => {
  await page.evaluate(([sel, dx, dy]) => { const v = [...document.querySelectorAll(sel)].find((e) => e.checkVisibility()); v.scrollLeft += dx; v.scrollTop += dy; }, [where.view, x - tx, y - ty]); await wait(220);
};

/** Picks a mark by its ink with `press(x, y)`. False when none of its ink can be pressed. */
export async function pick(page, id, press, where = SURVEY, n = 1) {
  // Never within 12 px of the top bar: a finger there presses the bar.
  const mark = (await inkOf(page, n)).find((m) => m.id === id); if (!mark) return null;
  const spot = await page.evaluate(([spots, sel, pageSel, mid]) => {
    const v = [...document.querySelectorAll(sel)].find((e) => e.checkVisibility()).getBoundingClientRect();
    return spots.find(([x, y]) => { if (x < v.left + 14 || x > v.right - 14 || y < v.top + 14 || y > v.bottom - 14) return false; const t = document.elementFromPoint(x, y); return t?.closest(pageSel) && t.closest(`[data-annotation-id="${mid}"],[data-callout-id="${mid}"]`); })
      || spots.find(([x, y]) => x > v.left + 6 && x < v.right - 6 && y > v.top + 12 && y < v.bottom - 6 && document.elementFromPoint(x, y)?.closest(pageSel)) || null;
  }, [mark.spots, where.view, where.page, id]);
  if (!spot) return null;
  await press(...spot); return { ...mark, spot };
}
