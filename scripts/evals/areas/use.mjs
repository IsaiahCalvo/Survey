// Each mark used as a hand uses it, on a phone and on a computer: picked in
// the middle of the view and at its edges, small and zoomed in, moved, sized
// and turned, with every drawer open. The rules are in ../use-look.mjs.
import { bring, drawer, finger, inkOf, judge, judgeArrow, pick, readArrow, snap } from '../use-look.mjs';
import { everyKind } from '../kinds.mjs';
import { lookAt } from './look.mjs';

export const KINDS = ['Rectangle', 'Ellipse', 'Line', 'Arrow', 'Pen', 'Highlighter', 'Text box', 'Callout', 'Counter', 'Counter 2', 'Polygon', 'Polyline', 'Cloud', 'Stamp'];
const PHONE = { width: 440, height: 956, context: { hasTouch: true, isMobile: true, deviceScaleFactor: 2 } };
const COMPUTER = { width: 1440, height: 900 };
const PAGE = 4; // of 7: room to scroll on both sides, so a mark can come to the top and the foot

const people = (t) => t.makeUser(`use-${process.env.EVAL_SHARD || 'a'}`);
async function open(t, doc, phone, user, theme) {
  const page = await t.openWindow({ user, ...(theme ? { theme } : {}), ...(phone ? PHONE : COMPUTER) });
  const go = () => page.goto(`/?docId=${doc.id}${phone ? '&nativeShell=expo' : ''}`, { waitUntil: 'domcontentloaded' });
  await go().catch(async () => { await t.wait(1500); await go(); });
  await t.drawn(page, 1200); return page;
}
/** One sheet set with one of every kind of mark on page 4, drawn once and kept. */
async function everyMark(t, user, name = 'Use every mark v4.pdf') {
  const have = await t.rows('docs', t.admin.from('documents').select('id,name').eq('user_id', user.id).eq('name', name));
  if (have?.length) return have[0];
  const doc = await t.makeDoc(user, { name: 'being drawn.pdf', pdf: await t.plainPdf(7) });
  const page = await open(t, doc, false, user);
  const there = { ...t, at: (p, x, y, n = PAGE) => t.at(p, x, y, n), draw: (p, tool, box, n = PAGE) => t.draw(p, tool, box, n) };
  await page.locator(`.survey-pdfjs-page-div[data-page-number="${PAGE}"]`).first().evaluate((e) => e.scrollIntoView({ block: 'center' })); await t.wait(700);
  await everyKind({ ...there, button: t.button }, page, { words: false });
  await t.settled(doc); await page.context().close();
  await t.rows('name', t.admin.from('documents').update({ name }).eq('id', doc.id).select('id'));
  return { id: doc.id, name };
}

/** Picks the marks at several places of the view and reads what is wrong. */
async function walk(t, { phone, zoom, from = 0, to = 99, places }) {
  const user = await people(t); const doc = await everyMark(t, user); const page = await open(t, doc, phone, user);
  const ready = () => inkOf(page, PAGE); await page.evaluate((n) => document.querySelector(`.survey-pdfjs-page-div[data-page-number="${n}"]`).scrollIntoView({ block: 'center' }), PAGE);
  await t.until(async () => (await ready()).length >= KINDS.length, 15000);
  const hand = phone ? await finger(page) : null; const press = phone ? (x, y) => hand.tap(x, y, 800) : async (x, y) => { await page.mouse.click(x, y); await t.wait(420); };
  if (!phone) await t.key(page, 'v');
  const wide = () => page.evaluate((n) => document.querySelector(`.survey-pdfjs-page-div[data-page-number="${n}"]`).getBoundingClientRect().width, PAGE); const first = await wide();
  for (let turns = 0; turns < 12 && (await wide()) < first * zoom * 0.8; turns += 1) {
    if (phone) await hand.pinch([240, 480], 55, 110); else { await page.mouse.move(720, 480); await page.keyboard.down('Control'); await page.mouse.wheel(0, -30); await page.keyboard.up('Control'); await t.wait(400); }
  }
  const [x0, y0, x1, foot] = (await snap(page)).view;
  // The lowest a finger can reach a small mark: above the pinned bar, not under it.
  const bar = await page.evaluate(() => { const e = document.querySelector('.pinned-dock'); const r = e?.checkVisibility() ? e.getBoundingClientRect() : null; return r && r.width > r.height ? r.top : null; }); const y1 = phone && bar ? Math.min(foot, bar) : foot;
  const checks = {}; const list = await ready();
  for (const [i, mark] of list.entries()) {
    if (i < from || i > to) continue;
    for (const [where, fx, fy] of places) {
      const label = `${KINDS[i] || i}, ${where}`; const now = (await ready()).find((m) => m.id === mark.id); if (!now) { checks[`${label}: gone`] = false; continue; }
      const [l, u, r, d] = now.box; const w = Math.min((r - l) / 2 + 4, (x1 - x0) / 2); const h = Math.min((d - u) / 2 + 4, (y1 - y0) / 2);
      await bring(page, [(l + r) / 2, (u + d) / 2], [Math.min(Math.max(x0 + (x1 - x0) * fx, x0 + w), x1 - w), Math.min(Math.max(y0 + (y1 - y0) * fy, y0 + h), y1 - h)]);
      const got = await pick(page, mark.id, press, undefined, PAGE);
      if (!got) { checks[`${label}: can't be pressed`] = false; continue; }
      const faults = judge(await snap(page), { box: (await ready()).find((m) => m.id === mark.id)?.box || got.box });
      if (faults.length) { for (const f of faults) checks[`${label}: ${f}`] = false; if (process.env.EVAL_PICTURES) await t.picture(page, `use-${phone ? 'phone' : 'computer'}-${zoom}-${label}`); } else checks[label] = true;
      await page.keyboard.press('Escape'); await t.wait(90); await page.keyboard.press('Escape'); await t.wait(120);
    }
  }
  return t.share(checks);
}
const PLACES = [['middle', 0.5, 0.5], ['top', 0.5, 0], ['foot', 0.5, 1], ['corner', 1, 1]];
const picks = [true, false].flatMap((phone) => [1, 4].flatMap((zoom) => [[0, 3], [4, 7], [8, 10], [11, 13]].map(([from, to]) => ({
  name: `${phone ? 'phone' : 'computer'}: pick at ${zoom === 1 ? 'full page' : 'four times'}: ${KINDS.slice(from, to + 1).join(', ')}`, kind: 'look', once: true, run: (t) => walk(t, { phone, zoom, from, to, places: PLACES }),
}))));


/** Every kind of mark has a panel of its own: open each one, top and foot, and look at it. */
async function panels(t, phone, theme) {
  const user = await people(t); const doc = await everyMark(t, user); const page = await open(t, doc, phone, user, theme);
  await page.evaluate((n) => document.querySelector(`.survey-pdfjs-page-div[data-page-number="${n}"]`).scrollIntoView({ block: 'center' }), PAGE);
  await t.until(async () => (await inkOf(page, PAGE)).length >= KINDS.length, 15000);
  const hand = phone ? await finger(page) : null; const press = phone ? (x, y) => hand.tap(x, y, 800) : async (x, y) => { await page.mouse.click(x, y); await t.wait(420); };
  if (!phone) await t.key(page, 'v');
  const checks = {};
  for (const [i, mark] of (await inkOf(page, PAGE)).entries()) {
    const name = KINDS[i] || i; const got = await pick(page, mark.id, press, undefined, PAGE); if (!got) { checks[`${name}: can't be pressed`] = false; continue; }
    const more = t.button(page, 'Expand menu'); if (await more.count()) { if (phone) await more.tap(); else await more.click(); await t.wait(600); }
    for (const part of ['top', 'foot']) {
      if (part === 'foot' && !await page.evaluate(() => { const e = [...document.querySelectorAll('.props-panel, .props-panel *, .mobile-pdf-sheet *, .mobile-pdf-tool-sheet *')].find((x) => x.checkVisibility() && x.scrollHeight > x.clientHeight + 8 && ['auto', 'scroll'].includes(getComputedStyle(x).overflowY)); if (e) e.scrollTop = e.scrollHeight; return Boolean(e); })) break;
      await t.wait(200); const { faults } = await lookAt(page);
      const sliders = await page.evaluate(() => new Set([...document.querySelectorAll('.props-panel input[type="range"]')].map((e) => { const r = e.getBoundingClientRect(); return `${Math.round(r.left / 2)} ${Math.round(r.width / 2)}`; })).size);
      if (sliders > 1) faults.push('the sliders are not lined up under each other'); if (process.env.EVAL_PICTURES || faults.length) await t.picture(page, `panel-${phone ? 'phone' : 'computer'}-${theme}-${name}-${part}`);
      if (faults.length) for (const f of faults) checks[`${name}, ${part}: ${f}`] = false; else checks[`${name}, ${part}`] = true;
    }
    for (let n = 0; n < 3; n += 1) { await page.keyboard.press('Escape'); await t.wait(150); }
  }
  return t.share(checks);
}

/** Two pictures nobody could tell apart: a redrawn edge is a shade or so off, a changed colour is not. */
function sameToTheEye(a, b) {
  if (a.width !== b.width || a.height !== b.height) return false; let off = 0;
  for (let i = 0; i < a.data.length; i += 4) if (Math.max(...[0, 1, 2].map((c) => Math.abs(a.data[i + c] - b.data[i + c]))) > 40) off += 1;
  return off < 4;
}

/** Every row of the panel, pressed once: the mark must change, no two rows may do the same, and one Undo must put it back. */
async function rows(t, from, to) {
  const user = await people(t); const doc = await everyMark(t, user, 'Use every row.pdf'); const page = await open(t, doc, false, user); const checks = {};
  await page.evaluate((n) => document.querySelector(`.survey-pdfjs-page-div[data-page-number="${n}"]`).scrollIntoView({ block: 'center' }), PAGE);
  await t.until(async () => (await inkOf(page, PAGE)).length >= KINDS.length, 15000); await t.key(page, 'v');
  const press = async (x, y) => { await page.mouse.click(x, y); await t.wait(420); };
  // One press a row: a button that isn't the current one (blue, so two colour rows can be told apart), or a slider's own keys.
  const list = () => page.evaluate(() => [...document.querySelectorAll('.props-panel [data-props-section]')].filter((s) => !['subject', 'note', 'transform', 'colours'].includes(s.dataset.propsSection)).flatMap((s) => {
    const sets = [...s.querySelectorAll('.props-panel__row, .props-panel__slider-row, .props-panel__tiles, .line-endings-grid')].filter((r) => r.checkVisibility() && !r.querySelector('.props-panel__tiles, .line-endings-grid'));
    return sets.flatMap((r, i) => {
      const slider = r.querySelector('input[type="range"]'); const buttons = [...r.querySelectorAll('button')].filter((b) => !b.disabled && !b.matches('.is-current, [aria-pressed="true"], [aria-checked="true"], [data-quick-colour-custom]'));
      const it = slider || buttons.find((b) => /blue/i.test(b.getAttribute('aria-label') || '')) || buttons.at(-1); if (!it) return [];
      it.dataset.evalRow = `${s.dataset.propsSection} ${i}`; return [{ key: it.dataset.evalRow, slider: Boolean(slider), at: slider ? (Number(slider.value) - Number(slider.min)) / (Number(slider.max) - Number(slider.min)) : 0, label: `${s.dataset.propsSection}: ${slider?.getAttribute('aria-label') || r.querySelector('.props-panel__row-label')?.textContent || r.getAttribute('aria-label') || 'choices'}` }];
    });
  }));
  for (const [i, mark] of (await inkOf(page, PAGE)).entries()) {
    if (i < from || i > to) continue; const name = KINDS[i]; const got = await pick(page, mark.id, press, undefined, PAGE); if (!got) { checks[`${name}: can't be pressed`] = false; continue; }
    const more = t.button(page, 'Expand menu'); if (await more.count()) { await more.click(); await t.wait(600); }
    const [l, u, r, d] = got.box; const clip = { x: l - 30, y: u - 30, width: r - l + 60, height: d - u + 60 }; const shot = async () => { await t.wait(260); return t.PNG.sync.read(await page.screenshot({ clip })); };
    await page.mouse.move(1250, 140); const rest = await shot(); if (process.env.EVAL_PICTURES) await t.picture(page, `rest-${name}`); const seen = new Map();
    for (const { key, slider, at, label } of await list()) {
      await list(); const it = page.locator(`[data-eval-row="${key}"]`).first(); if (!await it.count()) continue; await it.scrollIntoViewIfNeeded();
      if (slider) { const b = await it.boundingBox(); const y = b.y + b.height / 2; const x = (share) => b.x + 7 + (b.width - 14) * share; await t.drag(page, { x: x(at), y }, { x: x(at > 0.5 ? at - 0.5 : at + 0.4), y }); } else await it.click();
      await page.mouse.move(1250, 140);
      await t.wait(450); const now = await shot(); const twin = [...seen].find(([was]) => sameToTheEye(was, now))?.[1]; const quiet = sameToTheEye(now, rest);
      if (quiet) checks[`${name}, ${label}: nothing on the mark changes`] = false; else if (twin) checks[`${name}, ${label}: does the same as ${twin}`] = false; else { checks[`${name}, ${label}`] = true; seen.set(now, label); }
      if (process.env.EVAL_PICTURES) await t.picture(page, `row-${name}-${label.replace(/\W+/g, '_')}`);
      if (quiet) continue;
      await page.evaluate(() => document.activeElement?.blur()); await page.keyboard.press('Control+z'); await t.wait(300);
      if (!await t.until(async () => sameToTheEye(await shot(), rest), 3000)) { checks[`${name}, ${label}: one Undo doesn't put it back`] = false; if (process.env.EVAL_PICTURES) await t.picture(page, `undo-${name}-${label.replace(/\W+/g, '_')}`); }
    }
    for (let n = 0; n < 3; n += 1) { await page.keyboard.press('Escape'); await t.wait(150); }
  }
  // Not back as it was: the next run draws its own.
  if (Object.values(checks).includes(false)) { await t.settled(doc); await t.rows('name', t.admin.from('documents').update({ name: 'spent.pdf' }).eq('id', doc.id).select('id')); }
  return t.share(checks);
}

/** Arrows from short to long, thin to thick, read off the screen as painted. */
async function arrows(t, phone) {
  const user = await people(t); const doc = await t.makeDoc(user, { name: 'Use arrows.pdf', pdf: await blank(t) }); const page = await open(t, doc, phone, user);
  const hand = phone ? await finger(page) : null; const tapOn = async (b) => { const r = await b.boundingBox(); if (phone) await hand.tap(r.x + r.width / 2, r.y + r.height / 2); else await b.click(); await t.wait(200); };
  const checks = {}; let row = 0; const LONG = phone ? [24, 40, 80, 160] : [16, 30, 60, 160]; // a finger's drag under 12 px is a tap
  if (phone) { await tapOn(t.button(page, 'Shapes')); await tapOn(t.button(page, 'Arrow')); } else await t.key(page, 'a');
  const scale = await page.evaluate(() => document.querySelector('.survey-pdfjs-page-div').getBoundingClientRect().width / 612);
  for (const width of ['1 pt', '3 pt', '8 pt']) {
    await t.key(page, 'Escape', 90); await t.key(page, 'Escape', 90); // or the new width goes to the last arrow
    if (phone) { await tapOn(t.button(page, 'Shapes')); await tapOn(t.button(page, 'Arrow')); } else await t.key(page, 'a');
    await tapOn(t.button(page, /^(Line width|Width)/)); await tapOn(page.getByRole('option', { name: width, exact: true }).first());
    for (const long of LONG) {
      row += 1; const from = await t.at(page, 0.12, 0.05 + row * 0.07); const to = { x: from.x + long * scale, y: from.y };
      // Nothing picked from the arrow before, or this one starts on its handle.
      await t.key(page, 'Escape', 90); await t.key(page, 'Escape', 90);
      if (phone) { await tapOn(t.button(page, 'Shapes')); await tapOn(t.button(page, 'Arrow')); await hand.drag([from.x, from.y], [to.x, to.y]); } else { await t.key(page, 'a'); await t.drag(page, from, to); }
    }
  }
  await t.key(page, 'Escape'); await t.key(page, 'Escape'); if (!phone) await page.mouse.move(20, 400); await t.wait(400);
  const drawn = (await inkOf(page)).filter((m) => m.ends); let i = 0;
  for (const width of [1, 3, 8]) for (const long of LONG) {
    const m = drawn[i]; i += 1; if (!m) { checks[`${width} pt, ${long} long: not drawn`] = false; continue; }
    const far = Math.max(40, m.box[2] - m.box[0]); const clip = { x: Math.max(0, m.box[0] - far / 2), y: Math.max(0, m.box[1] - 25), width: m.box[2] - m.box[0] + far, height: m.box[3] - m.box[1] + 50 };
    const k = phone ? 2 : 1; const png = await page.screenshot({ clip }); const spot = ([x, y]) => [(x - clip.x) * k, (y - clip.y) * k];
    const read = readArrow(png, spot(m.ends[0]), spot(m.ends[1]), width * scale * k); const faults = judgeArrow(read);
    if (process.env.EVAL_PICTURES) console.log(width, long, JSON.stringify(read));
    if (faults.length) for (const f of faults) checks[`${width} pt line, ${long} pt long: ${f}`] = false; else checks[`${width} pt, ${long} long`] = true;
  }
  if (process.env.EVAL_PICTURES) await t.picture(page, `use-arrows-${phone ? 'phone' : 'computer'}`);
  return t.share(checks);
}
/** A blank sheet, so only the marks are inked. */
async function blank(t, pages = 2) { const pdf = await t.PDFDocument.create(); for (let i = 0; i < pages; i += 1) pdf.addPage([612, 792]); return Buffer.from(await pdf.save()); }

const GROUPS = { Draw: ['Pen', 'Highlighter', 'Eraser'], Shapes: ['Rectangle', 'Ellipse', 'Polygon', 'Cloud', 'Polyline', 'Line', 'Arrow'], Text: ['Text box', 'Callout', 'Redact area'], Measure: ['Length', 'Polylength', 'Perimeter', 'Area', 'Wall area', 'Volume', 'Angle', 'Counter', 'Ruler', 'Page scale'], Insert: ['Page comment', 'Image', 'Hyperlink', 'Signature', 'Stamp'] };
/** Every tool of a group: each button in its settings row opens something; look at all of it. */
async function drawers(t, phone, group) {
  const user = await people(t); const doc = await t.makeDoc(user, { name: `Use ${group}.pdf`, pdf: await blank(t) }); const page = await open(t, doc, phone, user);
  const hand = phone ? await finger(page) : null; const checks = {};
  const tapOn = async (b, ms = 550) => { const r = await b.boundingBox(); if (!r) return false; if (phone) await hand.tap(r.x + r.width / 2, r.y + r.height / 2, 60); else await b.click(); await t.wait(ms); return true; };
  const shut = async () => { for (let i = 0; i < 3; i += 1) { if (!(await drawer(page)).open) break; await page.keyboard.press('Escape'); await t.wait(330); } };
  const see = async (label) => { const { faults } = await drawer(page); if (process.env.EVAL_PICTURES) await t.picture(page, `drawer-${phone ? 'phone' : 'computer'}-${label}`); if (!faults.length) checks[label] = true; for (const f of faults) checks[`${label}: ${f}`] = false; };
  await tapOn(t.button(page, group));
  for (const tool of GROUPS[group]) {
    const b = t.button(page, tool); if (!await b.isVisible().catch(() => false)) { await tapOn(t.button(page, group)); if (!await b.isVisible().catch(() => false)) continue; }
    await tapOn(b); if ((await drawer(page)).open) { await see(tool); await shut(); }
    const row = await page.evaluate(() => [...document.querySelectorAll('button')].filter((e) => e.checkVisibility({ visibilityProperty: true }) && /^(Border and fill|Custom color|Line width|Line style|Width|Style|Endings|Text formatting|More .* settings|Opacity|Eraser size|Font|Fill)/.test(e.getAttribute('aria-label') || '')).map((e) => e.getAttribute('aria-label')));
    for (const name of [...new Set(row)]) {
      const one = t.button(page, name); if (!await one.isVisible().catch(() => false)) continue;
      await tapOn(one); await see(`${tool}, ${name.split(':')[0]}`);
      const inside = page.locator('.mobile-tool-sheet, [role=dialog], [data-floating]').filter({ visible: true }).getByRole('button', { name: /^(All |Show )/ }).filter({ visible: true });
      for (let i = await inside.count(); i > 0; i -= 1) { await tapOn(inside.nth(i - 1), 450); await see(`${tool}, ${name.split(':')[0]}, all shown`); }
      await shut();
    }
  }
  return t.share(checks);
}

/** Drags by hand: the held handle stays under the finger, the mark ends where it was let go, nothing covers it. */
async function drags(t, phone, from, to) {
  const user = await people(t); const doc = await t.makeDoc(user, { name: 'Use drags.pdf', pdf: await blank(t) }); const page = await open(t, doc, phone, user); const checks = {};
  await page.evaluate(() => document.querySelector('.survey-pdfjs-page-div[data-page-number="1"]').scrollIntoView({ block: 'center' })); await t.wait(300);
  await everyKind(t, page, { words: false, only: [from, to] }); const hand = phone ? await finger(page) : null;
  const press = phone ? (x, y) => hand.tap(x, y, 800) : async (x, y) => { await page.mouse.click(x, y); await t.wait(420); }; if (!phone) await t.key(page, 'v');
  const pull = async (a, b, during) => { if (phone) return hand.drag(a, b, { during }); await page.mouse.move(...a); await page.mouse.down(); for (let i = 1; i <= 10; i += 1) { await page.mouse.move(a[0] + ((b[0] - a[0]) * i) / 10, a[1] + ((b[1] - a[1]) * i) / 10); await t.wait(14); } const seen = await during(); await page.mouse.up(); await t.wait(420); return seen; };
  const list = await inkOf(page);
  for (const [i, mark] of list.entries()) for (const kind of ['size', 'point', 'move', 'turn', 'body']) {
    if (phone && kind === 'body') continue; // a finger moves a mark by its Move handle
    const label = `${KINDS[from + i] || i}, ${kind}`; await page.keyboard.press('Escape'); await t.wait(100); await page.keyboard.press('Escape'); await t.wait(120);
    const got = await pick(page, mark.id, press); if (!got) { checks[`${label}: can't be pressed`] = false; continue; }
    const before = await snap(page); const h = kind === 'body' ? { x: got.spot[0], y: got.spot[1], name: 'body' } : [...before.handles].reverse().find((one) => one.kind === kind); if (!h) continue;
    const by = kind === 'turn' ? [38, -16] : h.name === 'midpoint' ? [31, -24] : [31, 24]; // a bend is pulled across its line: along it, it snaps straight
    const aim = [h.x + by[0], h.y + by[1]];
    const boxOf = async () => (await inkOf(page)).find((m) => m.id === mark.id)?.onPage;
    const mid = await pull([h.x, h.y], aim, async () => { await t.wait(120); const s = await snap(page); if (process.env.EVAL_PICTURES) await t.picture(page, `drag-${phone ? 'phone' : 'computer'}-${label}`); return { s, box: await boxOf() }; });
    const end = await boxOf(); if (!end) { checks[`${label}: the mark went away`] = false; continue; }
    const jump = mid.box ? Math.max(...end.map((n, k) => Math.abs(n - mid.box[k]))) : 0; // a moved mark rides in a layer of its own
    const moved = Math.max(...end.map((n, k) => Math.abs(n - got.onPage[k])));
    const held = kind === 'turn' ? (await snap(page)).handles.find((one) => one.kind === kind) : null; const swung = held ? Math.hypot(held.x - h.x, held.y - h.y) : 0; // a round counter turns only its tip
    checks[`${label}: nothing happened`] = moved > 3 || swung > 10; checks[`${label}: jumps ${jump.toFixed(1)} px on letting go`] = jump <= 1.5;
    if (kind === 'size' || kind === 'point' || kind === 'move') { const now = mid.s.handles.filter((one) => one.kind === kind).map((one) => Math.hypot(one.x - aim[0], one.y - aim[1])); const off = now.length ? Math.min(...now) : null; if (off != null) checks[`${label}: handle ${Math.round(off)} px from the finger`] = off <= 6; }
    const [bar] = [mid.s.bar]; const f = mid.s.frame; if (bar && f && Math.min(bar[2], f[2]) - Math.max(bar[0], f[0]) > 0 && Math.min(bar[3], f[3]) - Math.max(bar[1], f[1]) > 0) checks[`${label}: the bar lies over it in mid drag`] = false;
    if (moved > 3 || swung > 10) { await page.keyboard.press('Control+z'); await t.wait(300); }
  }
  return t.share(checks);
}

/** A shape drawn or sized near a square comes out square; one well off it is left alone. */
async function square(t, phone) {
  const user = await people(t); const doc = await t.makeDoc(user, { name: 'Use square.pdf', pdf: await blank(t) }); const page = await open(t, doc, phone, user); const checks = {};
  const hand = phone ? await finger(page) : null; const pull = async (a, b) => { if (phone) await hand.drag(a, b); else { await t.drag(page, { x: a[0], y: a[1] }, { x: b[0], y: b[1] }); await t.wait(300); } };
  const tapOn = async (b) => { const r = await b.boundingBox(); if (phone) await hand.tap(r.x + r.width / 2, r.y + r.height / 2); else await b.click(); await t.wait(250); };
  const off = (b) => (b[2] - b[0]) / (b[3] - b[1]); let row = 0;
  for (const tool of ['Rectangle', 'Ellipse', 'Cloud']) for (const [how, w, h] of [['near', 104, 100], ['far', 140, 100]]) {
    await t.key(page, 'Escape', 90); await t.key(page, 'Escape', 90); await tapOn(t.button(page, 'Shapes')); await tapOn(t.button(page, tool));
    const a = await t.at(page, how === 'near' ? 0.1 : 0.5, 0.06 + Math.floor(row / 2) * 0.27); row += 1;
    await pull([a.x, a.y], [a.x + w, a.y + h]); const mark = (await inkOf(page)).at(-1); if (!mark) { checks[`${tool}, drawn ${how}: nothing drawn`] = false; continue; }
    const r = off(mark.box); if (how === 'near') checks[`${tool}, drawn near square: comes out ${r.toFixed(3)} to 1`] = Math.abs(r - 1) < 0.012; else checks[`${tool}, drawn far from square: forced to ${r.toFixed(2)} to 1`] = Math.abs(r - 1.4) < (tool === 'Cloud' ? 0.12 : 0.06); // a cloud's puffs stick out as far on every side
  }
  return t.share(checks);
}

/**
 * Every menu of a document opened in turn. One press on the bare page only
 * closes it (an armed Line draws nothing), and one press on another button
 * closes it and does that button's job (docs/DISMISS-RULES.md, KAL-1065).
 */
async function menus(t) {
  const user = await people(t); const doc = await t.makeDoc(user, { name: 'Use menus.pdf', pdf: await blank(t) }); const page = await open(t, doc, false, user); const checks = {};
  const layers = page.locator('.left-rail__column').getByRole('button', { name: 'Layers', exact: true }).first();
  const calm = async () => { for (let i = 0; i < 3; i += 1) { await page.keyboard.press('Escape'); await t.wait(60); } };
  // Home stands behind the document. A side panel and a window with a cover behind it are no menus.
  const names = await page.evaluate(() => [...document.querySelectorAll('button[aria-haspopup]:not([aria-haspopup="false"]), button[aria-expanded="false"]')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 4 && e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }).map((e) => e.getAttribute('aria-label')));
  const panels = /^(Pages|Search text|Bookmarks|Spaces|Layers|Library|Comments|Annotations|History|Survey|Keyboard shortcuts|Close.*|Home)$/;
  await t.key(page, 'l', 250); const line = ['Style', 'Endings', 'Opacity: 100%'];
  const list = [...new Set([...names.filter((n) => n && !panels.test(n)), ...line])];
  const isOpen = (b) => b.evaluate((e) => e.getAttribute('aria-expanded') === 'true');
  let row = 0;
  for (const name of list) {
    const button = page.getByRole('button', { name, exact: true }).first();
    await calm(); await t.key(page, 'l', 200);
    if (!(await button.isVisible().catch(() => false))) { if (line.includes(name)) checks[`${name}: not there with Line on`] = false; continue; }
    if (!(await button.click({ timeout: 3000 }).then(() => true, () => false))) { checks[`${name}: can't be pressed`] = false; continue; }
    await t.wait(300); if (!(await isOpen(button))) continue; // it opens no card of its own
    const was = (await t.marks(page)).length; const a = await t.at(page, 0.12, 0.4 + (row % 12) * 0.04); row += 1;
    await t.drag(page, a, { x: a.x + 70, y: a.y + 10 }); await t.wait(350);
    checks[`${name} open, a press on the page: draws a mark`] = (await t.marks(page)).length === was; checks[`${name} open, a press on the page: it stays open`] = !(await isOpen(button).catch(() => false));
    await calm(); await t.key(page, 'l', 200); if ((await layers.getAttribute('aria-expanded')) === 'true') { await layers.click(); await t.wait(250); }
    if (!(await button.click({ timeout: 3000 }).then(() => true, () => false))) { checks[`${name}: can't be pressed a second time`] = false; continue; }
    await t.wait(300); const r = await layers.boundingBox(); await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2); await t.wait(350);
    checks[`${name} open, one press on Layers: nothing happens`] = (await layers.getAttribute('aria-expanded')) === 'true';
  }
  checks[`only ${row} menus opened`] = row >= 9; return t.share(checks);
}

const MENU_SPOTS = { page: [0.75, 0.75], mark: [0.2, 0.37], 'text box': [0.1, 0.29], callout: [0.47, 0.33], stamp: [0.2, 0.75], 'picked pair': [0.2, 0.37] };
/** Each row of a right-click menu, pressed once with the Hand: something on the screen or in the marks must change. Copy and the bar's place show nothing by themselves, so the next menu must have changed. */
async function menuRows(t, where) {
  const user = await t.makeUser('use-menu'); const doc = await t.makeDoc(user, { name: `Menu ${Date.now() % 1e6}.pdf`, pdf: await t.plainPdf(3) }); const page = await t.openWindow({ user, width: 1280 }); await t.openDoc(page, doc);
  const only = { 'text box': 6, callout: 7, stamp: 13 }[where]; const pair = where === 'picked pair'; let spot = MENU_SPOTS[where];
  if (only) { await everyKind(t, page, { words: false, only: [only, only] }); const m = await page.evaluate((c) => { const e = [...document.querySelectorAll('.survey-pdfjs-page-div[data-page-number="1"]')].find((x) => x.checkVisibility()); const p = e.getBoundingClientRect(); const g = [...e.querySelectorAll(c ? '[data-callout-id]' : '[data-ann-id], [data-annotation-id], [data-annotation-index]')].map((x) => x.getBoundingClientRect()).filter((r) => r.width > 20)[0]; return g ? [(g.left + g.width / 2 - p.left) / p.width, (g.top + g.height / 2 - p.top) / p.height] : null; }, only === 7); if (m && only !== 7) spot = m; }
  else { await t.draw(page, 'r', [0.2, 0.3, 0.4, 0.45]); await t.draw(page, 'o', [0.35, 0.4, 0.55, 0.6]); }
  await t.key(page, 'Escape', 150); await t.key(page, 'Escape', 150); await t.idle(page); if (!pair) await t.button(page, 'Pan').click(); const checks = {};
  const rest = async () => { const q = await t.at(page, 0.9, 0.9); await page.mouse.move(q.x, q.y); await t.wait(350); };
  const ready = async () => { if (pair) { await t.key(page, 'v'); await t.key(page, 'Control+a', 350); } };
  const open = async () => { const q = await t.at(page, ...spot); await page.mouse.click(q.x, q.y, { button: 'right' }); await t.wait(350); };
  const list = () => page.evaluate(() => [...document.querySelectorAll('[role=menu] [role=menuitem]')].filter((e) => e.checkVisibility()).map((e) => ({ name: (e.getAttribute('aria-label') || e.innerText).trim(), off: e.disabled || e.getAttribute('aria-disabled') === 'true', more: e.getAttribute('aria-haspopup') != null && e.getAttribute('aria-haspopup') !== 'false' })));
  await ready(); await open(); const rows = await list(); await t.key(page, 'Escape', 250); const wakes = { 'Dock bar to bottom': 'Float bar by mark', Copy: 'Paste', 'Copy format': 'Paste format' };
  checks['the menu is the right one'] = where === 'page' ? !rows.some((x) => x.name === 'Cut') : rows.some((x) => x.name === 'Cut' && !x.off); if (process.env.EVAL_PICTURES) console.log(where, rows.map((x) => `${x.name}${x.off ? ' (off)' : ''}`).join(', '));
  for (const row of rows.filter((x) => !x.off && !x.more && !/^Delete page/.test(x.name))) {
    await ready(); await rest(); const before = await page.screenshot(); const marks = JSON.stringify(await t.marks(page)); await open();
    const at = page.getByRole('menuitem', { name: row.name, exact: true }).filter({ visible: true }).first(); if (!(await at.count())) { checks[`${row.name}: gone from the menu`] = false; continue; }
    await at.click({ timeout: 2000 }); await t.wait(700); await rest(); const changed = JSON.stringify(await t.marks(page)) !== marks; let done = changed || t.differ(before, await page.screenshot()).count > 40
      || await page.evaluate(() => Boolean(document.activeElement?.closest('.props-panel'))); // a box you type in shows its caret alone (owner, Sep 23)
    if (!done && wakes[row.name]) { await open(); done = (await list()).some((x) => x.name.startsWith(wakes[row.name]) && !x.off); }
    checks[row.name] = done; for (let n = 0; n < 3; n += 1) await t.key(page, 'Escape', 130);
    if (changed) { await t.key(page, 'Control+z', 500); await t.key(page, 'Escape', 130); }
    if (row.name === 'Dock bar to bottom') { await ready(); await open(); await page.getByRole('menuitem', { name: 'Float bar by mark' }).first().click(); await t.wait(300); }
  }
  return t.share(checks);
}
/** The same for the menus of Home, of a document's tab and of a page in the Pages panel. Each row starts from a fresh screen, and a download counts. */
async function otherMenus(t, where) {
  const user = await t.makeUser(`use-m${where.length}`); const name = `Menus ${Date.now() % 1e6}`; const doc = await t.makeDoc(user, { name: `${name}.pdf`, pdf: await t.plainPdf(4) });
  const hub = { 'project in Home': 'Projects', 'template in Home': 'Templates' }[where]; if (hub === 'Projects') await t.makeProject(user, name);
  if (hub === 'Templates') { const part = { id: 'm1', name: 'Doors', categories: [{ id: 'c1', name: 'Lock', checklist: [{ id: 'k1', text: 'Type' }] }] }; await t.rows('template', t.admin.from('templates').insert({ user_id: user.id, name, config: { id: 't1', name, spaces: [part], modules: [part] } })); }
  const page = await t.openWindow({ user, width: 1280 }); let files = 0; page.on('download', () => { files += 1; }); const checks = {};
  const toHome = () => page.goto('/').catch(() => t.wait(900).then(() => page.goto('/'))); // a press may still be loading a page
  const fresh = async () => { if (hub) { await toHome(); await page.getByText(hub, { exact: true }).filter({ visible: true }).first().click({ timeout: 20000 }); await page.getByText(name, { exact: true }).filter({ visible: true }).first().waitFor(); await t.wait(400); return; } if (where === 'document in Home') { await toHome(); await t.wait(500); const home = page.getByText('Home', { exact: true }).filter({ visible: true }).first(); if (await home.count()) await home.click(); await t.homeReady(page); await page.locator('.documents-ledger-name-cell').first().waitFor(); return; } await t.openDoc(page, doc); if (where === 'page in the Pages panel') { if (!await page.locator('.left-rail canvas, .left-rail img').filter({ visible: true }).count()) await t.button(page, 'Pages').click(); await t.wait(700); } };
  const spot = () => (where === 'page in the Pages panel' ? page.locator('.left-rail canvas, .left-rail img') : where === 'document in Home' ? page.locator('.documents-ledger-name-cell').getByText(name) : page.getByText(`${name}.pdf`)).filter({ visible: true }).first();
  const open = async () => { await (hub ? page.getByText(name, { exact: true }).filter({ visible: true }).first() : spot()).click({ button: 'right' }); await t.wait(350); };
  const list = () => page.evaluate(() => [...document.querySelectorAll('[role=menu] [role=menuitem]')].filter((e) => e.checkVisibility()).map((e) => ({ name: (e.getAttribute('aria-label') || e.innerText).trim(), off: e.disabled || e.getAttribute('aria-disabled') === 'true' })));
  await fresh(); await open(); const rows = (await list()).filter((x) => !x.off); checks['the menu opens'] = rows.length > 3;
  if (hub === 'Projects') rows.splice(rows.findIndex((x) => x.name === 'Open'), 1); // the only project is open already
  for (const row of rows) {
    if (hub === 'Projects' && /^(Delete|Close)/.test(row.name)) { const made = await t.admin.from('projects').select('id,closed_at').eq('user_id', user.id).eq('name', name); if (!made.data?.some((x) => !x.closed_at)) await t.makeProject(user, name); }
    await fresh(); await page.mouse.move(640, 5); await t.wait(300); const before = await page.screenshot(); const got = files; await open();
    const at = page.getByRole('menuitem', { name: row.name, exact: true }).filter({ visible: true }).first(); if (!(await at.count())) { checks[`${row.name}: gone from the menu`] = false; continue; }
    await at.click({ timeout: 2000 }); await t.wait(900); await page.mouse.move(640, 5); await t.wait(250); let done = files > got || t.differ(before, await page.screenshot()).count > 40;
    if (!done && /^(Copy|Cut)$/.test(row.name)) { await open(); done = (await list()).some((x) => /^Paste/.test(x.name) && !x.off); }
    if (!done) done = await t.until(async () => files > got || t.differ(before, await page.screenshot()).count > 40, 4000).then(Boolean, () => false);
    checks[row.name] = done; const raw = await page.evaluate(() => (document.body.innerText.match(/\b(undefined|NaN|\[object)\b/) || [])[0]); if (raw) checks[`${row.name}: shows "${raw}"`] = false;
    const bare = await page.evaluate(() => { const d = [...document.querySelectorAll('[role=dialog]')].filter((e) => e.checkVisibility() && e.getBoundingClientRect().width > 340).pop(); return Boolean(d) && !d.querySelector('[aria-label^="Close"]'); }); if (bare) checks[`${row.name}: its window has no Close`] = false;
    // Every window with a title line: the title 19 px in, the cross 25 px from the right and level with the title block, 10 px corners.
    const off = await page.evaluate(() => {
      const d = [...document.querySelectorAll('[role=dialog]')].filter((e) => e.checkVisibility() && e.getBoundingClientRect().width > 340).pop(); const cross = d?.querySelector('[aria-label="Close"] svg')?.getBoundingClientRect(); if (!cross) return ''; const box = d.getBoundingClientRect();
      const words = [...d.querySelectorAll('*')].filter((e) => e.checkVisibility() && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())).map((e) => { const r = document.createRange(); r.selectNodeContents(e); return { s: parseFloat(getComputedStyle(e).fontSize), b: r.getBoundingClientRect() }; }).filter((x) => x.b.top - box.top < 60 && x.b.left - box.left < 40);
      if (!words.length) return ''; const big = words.reduce((a, c) => (c.s > a.s ? c : a)); const say = [];
      if (Math.abs(big.b.left - box.left - 19) > 1.5) say.push(`title ${Math.round(big.b.left - box.left)} px in, not 19`);
      if (Math.abs(box.right - cross.right - 24.5) > 2) say.push(`cross ${Math.round(box.right - cross.right)} px from the right, not 25`);
      if (cross.top - box.top < 23.5 || cross.top - box.top > 33) say.push(`cross ${Math.round(cross.top - box.top)} px from the top`);
      if (Math.round(parseFloat(getComputedStyle(d).borderTopLeftRadius)) !== 10) say.push('its corners'); return say.join(', ');
    }); if (off) checks[`${row.name}: ${off}`] = false;
    if (process.env.EVAL_PICTURES) await t.picture(page, `menu-${where}-${row.name}`);
  }
  return t.share(checks);
}
// While a box has the keyboard, a mouse press elsewhere must do its job the first time.
const FIELDS = {
  'the text search': async (t, page, b) => { await b('Search text').click(); await t.wait(300); await page.keyboard.type('Sheet'); },
  'a comment': async (t, page) => { await t.draw(page, 'r', [0.3, 0.3, 0.45, 0.42]); await t.key(page, 'v', 60); const p = await t.at(page, 0.3, 0.36); await page.mouse.click(p.x, p.y); await t.wait(250); await page.locator('[data-selection-quick-bar]').getByRole('button', { name: /comment/i }).first().click(); await t.wait(300); await page.keyboard.type('Hello'); },
  'a space’s name': async (t, page, b) => { await b('Spaces').click(); await t.wait(300); await b('Create space').click(); await t.wait(200); await page.keyboard.type('Lobby'); },
  'a bookmark’s name': async (t, page, b) => { await b('Bookmarks').click(); await t.wait(300); await b('Add bookmark').click(); await t.wait(200); await page.keyboard.type('Plan'); },
  'a layer’s name': async (t, page, b) => { await b('Layers').click(); await t.wait(300); await b(/(New|Add|Create) layer/).click(); await t.wait(200); await page.keyboard.type('Red'); },
  'the page number': async (t, page, b) => { await b(/click to jump/).click(); await t.wait(200); await page.keyboard.type('2'); },
  'the zoom': async (t, page) => { await page.locator('[data-rail-zoom-button]').filter({ visible: true }).first().click(); await t.wait(200); await page.keyboard.type('90'); },
  'a page comment': async (t, page) => { await page.keyboard.press('Shift+N'); const p = await t.at(page, 0.6, 0.6); await page.mouse.click(p.x, p.y); await t.wait(300); await page.keyboard.type('Hi'); },
};
async function onePress(t, names) {
  const user = await t.makeUser(`onepress${names.length}${names[0].length}`); const doc = await t.makeDoc(user, { name: 'Press.pdf', pdf: await t.plainPdf(3) }); const page = await t.openWindow({ user, width: 1440, height: 900 }); await t.openDoc(page, doc); await t.wait(1200);
  const b = (name) => t.button(page, name).first(); const checks = {};
  for (const field of names) for (const press of ['Pages', 'Pan', 'View', 'Zoom in']) {
    await t.idle(page); const shut = page.locator('[data-rail-panel-close]').filter({ visible: true }).first(); if (await shut.count()) await shut.click(); await t.wait(250);
    await FIELDS[field](t, page, b); await t.wait(150); const target = press === 'View' ? t.button(page, press).last() : b(press);
    await target.evaluate((e) => { window.pressed = 0; e.addEventListener('click', () => { window.pressed += 1; }, { once: true }); }); await target.click(); await t.wait(300);
    checks[`${press}, typing in ${field}`] = await page.evaluate(() => window.pressed === 1); if (press === 'View') await t.button(page, press).last().click();
  }
  return t.share(checks);
}
/** New Callouts all round their tips: the line leaves the middle of a side straight out and bends once (KAL-1069). */
async function newCallouts(t) {
  const user = await people(t); const doc = await t.makeDoc(user, { name: 'Use callouts.pdf' }); const page = await open(t, doc, false, user);
  const long = 'Move this camera to the far wall and leave the old box in place until the ceiling is closed'; const checks = {};
  const read = () => page.evaluate(() => { const g = [...document.querySelectorAll('[data-callout-id]')].filter((e) => e.querySelector('line[data-callout-part="line1"]:not([stroke="transparent"])')).at(-1); const n = (e, k) => Number(e.getAttribute(k)); const a = g.querySelector('line[data-callout-part="line1"]'); const r = g.querySelector('rect[data-callout-part="textBox"]') || g.querySelector('rect'); return { a: ['x1', 'y1', 'x2', 'y2'].map((k) => n(a, k)), r: ['x', 'y', 'width', 'height'].map((k) => n(r, k)) }; });
  const straight = ({ a: [x1, y1, x2, y2], r: [x, y, w, h] }) => { const side = Math.abs(y1 - y2) < 0.5; return Math.hypot(x1 - x2, y1 - y2) > 10 && (side ? Math.abs(y1 - (y + h / 2)) < 2 : Math.abs(x1 - x2) < 0.5 && Math.abs(x1 - (x + w / 2)) < 2); };
  for (const [label, words, x0, y0, x1, y1] of [['left', 'Short', 0.3, 0.2, 0.05, 0.12], ['right', long, 0.4, 0.12, 0.6, 0.12], ['below', long, 0.1, 0.4, 0.12, 0.55], ['above', long, 0.55, 0.95, 0.5, 0.6]]) {
    await t.draw(page, 'q', [x0, y0, x1, y1]); await t.wait(400); await page.keyboard.type(words); await t.wait(250); checks[`${label}, typing`] = straight(await read()); await t.key(page, 'Escape', 300); await t.idle(page); checks[label] = straight(await read());
  }
  if (process.env.EVAL_PICTURES) await t.picture(page, 'use-callouts');
  return t.share(checks);
}

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
export default [
  ...[0, 4].map((from) => Object.keys(FIELDS).slice(from, from + 4)).map((names) => ({ name: `computer: one press works while typing in ${names.join(', ')}`, kind: 'works', once: true, run: (t) => onePress(t, names) })),
  ...['document in Home', 'project in Home', 'template in Home', 'document’s tab', 'page in the Pages panel'].map((where) => ({ name: `computer: every row of the menu of a ${where} does something`, kind: 'works', once: true, run: (t) => otherMenus(t, where) })),
  ...Object.keys(MENU_SPOTS).map((where) => ({ name: `computer: every row of the right-click menu of a ${where} does something`, kind: 'works', once: true, run: (t) => menuRows(t, where) })),
  { name: 'computer: one press with a menu open', kind: 'works', once: true, run: menus },
  ...[true, false].flatMap((phone) => ['dark', 'light'].map((theme) => ({ name: `${phone ? 'phone' : 'computer'}: the panel of every kind of mark, ${theme}`, kind: 'look', once: true, run: (t) => panels(t, phone, theme) }))),
  ...[[0, 3], [4, 7], [8, 9], [10, 13]].map(([from, to]) => ({ name: `computer: each row of the panel does its own job: ${KINDS.slice(from, to + 1).join(', ')}`, kind: 'works', once: true, run: (t) => rows(t, from, to) })),
  ...picks,
  ...[true, false].flatMap((phone) => [[0, 5], [6, 9], [10, 13]].map(([from, to]) => ({ name: `${phone ? 'phone' : 'computer'}: drag ${KINDS.slice(from, to + 1).join(', ')}`, kind: 'look', once: true, run: (t) => drags(t, phone, from, to) }))),
  ...[true, false].map((phone) => ({ name: `${phone ? 'phone' : 'computer'}: arrowheads fit their arrows`, kind: 'look', once: true, run: (t) => arrows(t, phone) })),
  { name: 'computer: the line of a new Callout leaves its box straight', kind: 'look', once: true, run: newCallouts },
  ...[true, false].map((phone) => ({ name: `${phone ? 'phone' : 'computer'}: near a square comes out square`, kind: 'works', once: true, run: (t) => square(t, phone) })),
  ...[true, false].flatMap((phone) => Object.keys(GROUPS).map((group) => ({ name: `${phone ? 'phone' : 'computer'}: drawers of ${group}`, kind: 'look', once: true, run: (t) => drawers(t, phone, group) }))),
  {
    name: 'Comment pressed again puts the caret back in its box', kind: 'works',
    async run(t) {
      const user = await t.makeUser('again'); const doc = await t.makeDoc(user, { name: 'Again.pdf' }); const page = await t.openWindow({ user }); await t.openDoc(page, doc);
      await t.draw(page, 'r', [0.2, 0.2, 0.3, 0.3]); await t.idle(page); await t.key(page, 'v', 150); const at = await t.at(page, 0.25, 0.2); await page.mouse.click(at.x, at.y); await t.wait(600);
      const press = async () => { await page.locator('[data-selection-quick-comment]').first().click(); await t.wait(600); }; const words = () => page.evaluate(() => [document.activeElement.tagName, document.activeElement.value].join(' '));
      await press(); await page.keyboard.type('ab'); const first = await words(); await page.evaluate(() => document.activeElement.blur()); await press(); await page.keyboard.type('cd'); const again = await words();
      return t.share({ [`the box opens with the caret in it (${first})`]: first === 'TEXTAREA ab', [`pressed again it goes on (${again})`]: again === 'TEXTAREA abcd' });
    },
  },
  {
    // Settings said "Not linked" while OneDrive worked: it read only one of the two links.
    name: 'Settings shows the OneDrive and Google Drive the account has, and Disconnect lets each one go', kind: 'works',
    async run(t) {
      const user = await t.makeUser('drives'); const page = await t.openWindow({ user }); const checks = {}; const gone = [];
      const kept = { microsoft: { connected: true, email: 'me@corp.test' }, google: { connected: true, email: 'me@gmail.test' } }; let down = false;
      await page.route('**/functions/v1/sheet-sync', async (route) => {
        if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
        const ask = route.request().postDataJSON(); if (down) return route.abort();
        if (ask.action === 'disconnect') { gone.push(ask.provider); kept[ask.provider === 'google' ? 'google' : 'microsoft'] = { connected: false, email: null }; return route.fulfill({ status: 200, headers: CORS, json: { ok: true } }); }
        return route.fulfill({ status: 200, headers: CORS, json: { configured: true, ...kept } });
      });
      const settings = async () => { await t.button(page, 'Open account menu').first().click(); await t.wait(300); await page.getByRole('menuitem', { name: 'Settings' }).or(page.getByRole('button', { name: 'Settings', exact: true })).filter({ visible: true }).first().click(); await t.wait(900); await page.getByRole('dialog').getByText('Connected services', { exact: true }).filter({ visible: true }).first().click(); await t.wait(1500); };
      const row = (key) => page.locator(`[data-setting=${key}]`); const words = async (key) => (await row(key).innerText()).replace(/\s+/g, ' ');
      await t.homeReady(page); await settings();
      checks[`OneDrive: ${await words('onedrive')}`] = /me@corp\.test Disconnect$/.test(await words('onedrive'));
      checks[`Google Drive: ${await words('google-drive')}`] = /me@gmail\.test Disconnect$/.test(await words('google-drive'));
      for (const [key, name, provider] of [['onedrive', 'OneDrive', 'msgraph'], ['google-drive', 'Google Drive', 'google']]) {
        await row(key).getByRole('button', { name: 'Disconnect' }).click(); await t.wait(400); const ask = page.getByRole('alertdialog').or(page.getByRole('dialog')).last(); checks[`${key}: it says what stops`] = (await ask.innerText()).includes(`open your ${name} files`); await ask.getByRole('button', { name: 'Disconnect' }).last().click(); await t.wait(900);
        checks[`${key}: the link is let go (${gone.join(', ')}; ${await words(key)})`] = gone.includes(provider) && /Not connected/.test(await words(key));
      }
      down = true; await page.keyboard.press('Escape'); await t.wait(500); await settings(); const lost = await words('google-drive');
      checks[`with no answer it does not say "Not connected" (${lost})`] = !/Not connected/.test(lost) && /Try again/.test(lost);
      down = false; await row('google-drive').getByRole('button', { name: 'Try again' }).click(); await t.wait(1200); checks['Try again reads it'] = /Not connected/.test(await words('google-drive'));
      return t.share(checks);
    },
  },
];
