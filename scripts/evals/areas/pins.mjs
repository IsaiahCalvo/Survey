// The pinned bar from start to finish (KAL-1066): a pin's own row of icons, a
// copy with settings of its own, order, and what is left after a reload.
const names = (page) => page.evaluate(() => [...document.querySelectorAll('.pinned-dock button')].filter((e) => e.checkVisibility()).map((e) => e.getAttribute('aria-label')).filter((n) => /^Pinned (?!tools menu)/.test(n)).map((n) => n.slice(7)));
const pin = (page, n) => page.locator('.pinned-dock button[aria-label^="Pinned "]:not([aria-label="Pinned tools menu"])').filter({ visible: true }).nth(n);
const row = (page, name) => page.locator('[data-pinned-tools-pin-menu] button').filter({ visible: true }).and(page.getByRole('menuitem', { name, exact: true }));
const lines = async (t, page) => page.evaluate(() => [...document.querySelectorAll('.survey-pdfjs-page-div svg[data-svg-annotation-layer] [data-annotation-id][data-annotation-index]')].map((g) => [...g.querySelectorAll('rect,path')].map((e) => [e.getAttribute('stroke'), Number(e.getAttribute('stroke-width'))]).find(([s, w]) => s && !/transparent|none/.test(s) && w < 9)));
async function add(t, page, name) { await t.button(page, 'Pin a tool').click(); await page.getByPlaceholder('Find a tool').fill(name); await t.wait(200); await page.locator('.pinned-dock-menu').getByText(name, { exact: true }).first().click(); await t.key(page, 'Escape', 350); }

// A hand's stroke: round the corners, a little off, at a pace; then the pen rests (KAL-1062).
const FIGURES = { line: 0, arrow: 0, box: 4, triangle: 3, diamond: 4, 'five sides': 5, 'six sides': 6, oval: 60, scribble: 0 };
function stroke(kind, cx, cy, r, turn = 0) {
  const wob = (i) => Math.sin(i * 1.7) * 1.1 + Math.cos(i * 0.9) * 0.8; let pts = [];
  const along = (list, closed) => { const out = []; const all = closed ? [...list, list[0]] : list; for (let i = 0; i + 1 < all.length; i += 1) { const [a, b] = [all[i], all[i + 1]]; const n = Math.max(2, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 7)); for (let s = 0; s < n; s += 1) out.push([a[0] + (b[0] - a[0]) * s / n, a[1] + (b[1] - a[1]) * s / n]); } out.push(all.at(-1)); return out; };
  if (kind === 'line') pts = along([[-r, r * 0.3], [r, -r * 0.3]]);
  else if (kind === 'arrow') pts = along([[-r, 0], [r, 0], [r * 0.62, -r * 0.34], [r, 0], [r * 0.62, r * 0.34]]);
  else if (kind === 'box') pts = along([[-r, -r * 0.6], [r, -r * 0.6], [r, r * 0.6], [-r, r * 0.6]], true);
  else if (kind === 'scribble') pts = along([[-r, 0], [-r * 0.5, -r * 0.7], [-r * 0.3, r * 0.6], [0, -r * 0.4], [r * 0.2, r * 0.8], [r * 0.5, -r * 0.7], [r * 0.6, r * 0.2], [r, -r * 0.5], [r * 0.1, r * 0.1]]);
  else { const n = FIGURES[kind]; const flat = kind === 'oval' ? 0.65 : 1; pts = along(Array.from({ length: n }, (_, i) => { const a = -Math.PI / 2 + i * 2 * Math.PI / n; return [r * Math.cos(a), r * flat * Math.sin(a)]; }), true); }
  const [c, s] = [Math.cos(turn), Math.sin(turn)]; return pts.map(([x, y], i) => ({ x: cx + x * c - y * s + wob(i), y: cy + x * s + y * c + wob(i + 5) }));
}
const paints = (page) => page.evaluate(() => [...document.querySelectorAll('.survey-pdfjs-page-div svg[data-svg-annotation-layer] [data-annotation-id][data-annotation-index]')].map((g) => ({ tags: [...new Set([...g.querySelectorAll('path,line,rect,ellipse,polygon,polyline')].map((e) => e.tagName))].join(), sides: (g.querySelector('polygon')?.getAttribute('points') || '').trim().split(/\s+/).filter((p) => p.includes(',')).length, w: g.getBoundingClientRect().width, h: g.getBoundingClientRect().height })));

export default [
  ...['p', 'h'].map((tool) => ({
    name: `hold to shape with the ${tool === 'p' ? 'Pen' : 'Highlighter'}: every figure, turned too, and a scribble stays ink`, kind: 'works',
    async run(t) {
      const user = await t.makeUser('pins-hold'); const doc = await t.makeDoc(user, { name: 'Hold.pdf', pdf: await t.plainPdf(1) }); const page = await t.openWindow({ user }); await t.openDoc(page, doc); await t.idle(page); const seen = {};
      let i = 0; for (const turn of [0, 0.35]) for (const kind of Object.keys(FIGURES)) {
        await t.key(page, tool); const at = await t.at(page, 0.12 + (i % 6) * 0.15, 0.2 + Math.floor(i / 6) * 0.25); i += 1; const pts = stroke(kind, at.x, at.y, 46, turn);
        await page.mouse.move(pts[0].x, pts[0].y); await page.mouse.down(); for (const p of pts) { await page.mouse.move(p.x, p.y); await t.wait(5); } await t.wait(800); await page.mouse.up(); await t.wait(350);
        seen[`${kind}${turn ? ', turned' : ''}`] = (await paints(page)).at(-1);
      }
      await t.idle(page); await t.picture(page, `hold-${tool}`); const want = { line: /^line$/, arrow: /^line,path$/, box: /^rect$/, diamond: /^rect$/, oval: /^ellipse$/, scribble: /^path$/ }; const sides = { triangle: 3, 'five sides': 5, 'six sides': 6 };
      const checks = Object.fromEntries(Object.entries(seen).map(([k, v]) => { const base = k.split(',')[0]; return [`${k}: ${v?.tags} ${v?.sides || ''}`, base in sides ? v?.tags === 'polygon' && v.sides === sides[base] : want[base].test(v?.tags || '')]; }));
      const all = (await paints(page)).length; await t.key(page, 'Control+z', 500); const left = (await paints(page)).length; checks[`${all} drawn, one Undo takes one away (${left})`] = all === 18 && left === 17; return t.share(checks);
    },
  })),
  ...['mouse', 'finger'].map((by) => ({
    name: `${by}: a pin is copied, the copy keeps its own settings, order and Unpin, and a reload keeps it all`, kind: 'works',
    async run(t) {
      const finger = by === 'finger'; const user = await t.makeUser(`pins-${by}`); const doc = await t.makeDoc(user, { name: 'Pins.pdf', pdf: await t.plainPdf(1) }); const checks = {};
      const page = await t.openWindow({ user, ...(finger ? { width: 1180, height: 820, context: { hasTouch: true, isMobile: true } } : {}) }); await t.openDoc(page, doc); await t.idle(page);
      const cdp = finger ? await page.context().newCDPSession(page) : null;
      const middle = async (spot) => { const b = await spot.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
      const press = async (spot) => { if (finger) { const { x, y } = await middle(spot); await page.touchscreen.tap(x, y); } else await spot.click(); await t.wait(350); };
      const menu = async (n) => { // Held with a finger, right-clicked with a mouse.
        if (!finger) { await pin(page, n).click({ button: 'right' }); await t.wait(300); return; }
        const at = await middle(pin(page, n)); await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] }); await t.wait(700); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await t.wait(300);
      };
      while ((await names(page)).length) { await menu(0); await row(page, 'Unpin').click(); await t.wait(300); }
      await add(t, page, 'Rectangle'); checks['the tool is pinned'] = (await names(page)).length === 1;
      await menu(0); checks['its row: Duplicate, Unpin, Settings'] = (await page.locator('[data-pinned-tools-pin-menu] button').evaluateAll((l) => l.map((e) => e.getAttribute('aria-label')).join())) === 'Duplicate,Unpin,Settings'; await t.picture(page, `pins-row-${by}`);
      await press(row(page, 'Duplicate')); checks['a copy stands beside it'] = (await names(page)).length === 2; checks['the row stands on the copy'] = await row(page, 'Settings').count() === 1;
      await press(row(page, 'Settings')); await t.wait(300);
      await press(t.button(page, /^Width/)); await press(page.locator('[aria-label="6 pt"]').filter({ visible: true }).first()); await t.key(page, 'Escape', 300);
      let now = await names(page); checks[`only the copy changed (${now.join(' / ')})`] = now.filter((n) => /6 pt/.test(n)).length === 1 && now.filter((n) => /2 pt/.test(n)).length === 1;
      const thin = now.findIndex((n) => /2 pt/.test(n)); const thick = 1 - thin; const rects = [[0.15, 0.15, 0.3, 0.3], [0.45, 0.15, 0.6, 0.3]];
      for (const [i, n] of [thin, thick].entries()) {
        await press(pin(page, n)); const [x0, y0, x1, y1] = rects[i]; const a = await t.at(page, x0, y0); const b = await t.at(page, x1, y1);
        if (finger) { const touch = (type, at) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [at] : [] }); await touch('touchStart', a); for (let s = 1; s <= 8; s += 1) { await touch('touchMove', { x: a.x + (b.x - a.x) * s / 8, y: a.y + (b.y - a.y) * s / 8 }); await t.wait(16); } await touch('touchEnd'); await t.wait(400); } else await t.drag(page, a, b);
      }
      const drawn = (await lines(t, page)).map((l) => l?.[1]); checks[`each draws with its own width (${drawn})`] = drawn.length === 2 && drawn[0] === 2 && drawn[1] === 6;
      await t.idle(page); const from = await middle(pin(page, 0)); const to = await middle(pin(page, 1)); const down = to.y - from.y; const right = to.x - from.x; const before = await names(page);
      if (finger) { const touch = (type, at) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [at] : [] }); await touch('touchStart', from); await t.wait(600); for (let s = 1; s <= 12; s += 1) { await touch('touchMove', { x: from.x + right * 1.3 * s / 12, y: from.y + down * 1.3 * s / 12 }); await t.wait(20); } await t.wait(250); await touch('touchEnd'); } else await t.drag(page, from, { x: from.x + right * 1.3, y: from.y + down * 1.3 }, { steps: 12 });
      await t.wait(500); now = await names(page); checks[`dragged past the other, the order turns (${now.join(' / ')})`] = now.length === 2 && now[0] === before[1] && now[1] === before[0];
      await t.key(page, 'Escape', 200); await t.wait(1500); await page.reload(); await pin(page, 0).waitFor({ timeout: 20000 }); await t.wait(600); checks['a reload keeps them'] = (await names(page)).join() === now.join();
      await menu(0); await press(row(page, 'Unpin')); checks['Unpin takes away that one only'] = (await names(page)).join() === now[1];
      return t.share(checks);
    },
  })),
];
