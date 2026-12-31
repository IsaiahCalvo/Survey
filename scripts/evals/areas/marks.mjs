// Draw, change, undo, keep. Each tool's mark must come back the same.
import fs from 'node:fs';
import { everyKind } from '../kinds.mjs';

const setup = async (t, name) => {
  const user = await t.makeUser('marks');
  const doc = await t.makeDoc(user, { name: `Marks ${name} ${Date.now() % 1e6}.pdf` });
  const page = await t.openWindow({ user });
  await t.openDoc(page, doc);
  return { user, doc, page };
};
const TOOLS = { rectangle: 'r', ellipse: 'o', line: 'l', arrow: 'a', counter: 'c', pen: 'p', highlighter: 'h' };

export default [
  {
    name: 'a half-drawn path stays through Home and zoom, and is finished when its page is scrolled far away', kind: 'works',
    async run(t) {
      const user = await t.makeUser('marks'); const doc = await t.makeDoc(user, { name: `Half far ${Date.now() % 1e6}.pdf`, pdf: await t.plainPdf(30) }); const page = await t.openWindow({ user });
      await t.openDoc(page, doc); const checks = {}; let n = 0; const scroll = async (dy) => { await page.mouse.move(700, 500); for (let i = 0; i < 20; i += 1) { await page.mouse.wheel(0, dy); await t.wait(40); } };
      const go = async (label, away, back, left) => {
        const before = (await t.marks(page)).length; if (!await t.button(page, 'Polyline').isVisible().catch(() => false)) { await t.button(page, 'Shapes').first().click(); await t.wait(300); } await t.button(page, 'Polyline').first().click(); await t.wait(300);
        for (const [x, y] of [[0.2, 0.3 + 0.12 * n], [0.4, 0.4 + 0.12 * n]]) { const a = await t.at(page, x, y); await page.mouse.click(a.x, a.y); await t.wait(320); }
        n += 1; await away(); await t.wait(1200); await back(); await t.wait(1200); checks[`${label}: ${left ? 'still being drawn' : 'finished'}`] = Boolean(await page.locator('[data-poly-draft-action]').count()) === left;
        await t.key(page, 'Enter', 400); checks[`${label}: one mark more`] = (await t.marks(page))?.length === before + 1; await t.key(page, 'Escape', 200);
      };
      await go('scroll', () => scroll(1000), () => scroll(-1000), false);
      await go('Home', () => page.getByText('Home', { exact: true }).first().click(), () => page.getByText(/^Half far \d/).filter({ visible: true }).first().click(), true);
      await go('zoom', async () => { for (let i = 0; i < 6; i += 1) await t.key(page, 'Control+=', 200); }, () => t.key(page, 'Control+0', 500), true);
      return t.share(checks);
    },
  },
  {
    // One slip onto another tool used to lose every corner, with no Undo.
    name: 'a half-drawn path is kept when another tool is picked', kind: 'works',
    async run(t) {
      const { page, doc } = await setup(t, 'half'); const checks = {}; const count = async () => (await t.marks(page)).length;
      const arm = async (group, tool) => { if (!await t.button(page, tool).isVisible().catch(() => false)) { await t.button(page, group).first().click(); await t.wait(350); } await t.button(page, tool).first().click(); await t.wait(350); };
      const TRIED = [['Shapes', 'Polyline', 3], ['Shapes', 'Polyline', 1], ['Shapes', 'Polygon', 3], ['Shapes', 'Polygon', 2], ['Measure', 'Polylength', 3], ['Measure', 'Perimeter', 3], ['Measure', 'Area', 3], ['Measure', 'Angle', 2]];
      let row = 0;
      for (const [group, tool, corners] of TRIED) for (const next of ['p', 'v', group === 'Measure' ? 'Area' : 'Rectangle']) {
        if (next === tool) continue;
        await arm(group, tool); const before = await count(); const y = 0.1 + (row % 8) * 0.1; const x = 0.12 + (Math.floor(row / 8) % 3) * 0.28; row += 1;
        for (const [dx, dy] of [[0, 0], [0.09, 0.05], [0.17, 0.01]].slice(0, corners)) { const a = await t.at(page, x + dx, y + dy); await page.mouse.click(a.x, a.y); await t.wait(320); }
        if (next.length === 1) await t.key(page, next, 450); else await arm(group, next);
        const keeps = corners >= (tool === 'Polyline' ? 2 : 3); const after = await count(); const label = `${tool}, ${corners} corners, then ${next}`;
        checks[`${label}: ${after - before} mark${after - before === 1 ? '' : 's'}`] = after - before === (keeps ? 1 : 0);
        checks[`${label}: a press elsewhere starts afresh`] = !(await page.locator('[data-poly-draft-action]').count());
        if (keeps && next === 'v') { await t.key(page, 'Control+z', 450); checks[`${label}: Undo takes it back`] = await count() === before; await t.key(page, 'Control+Shift+z', 450); checks[`${label}: Redo brings it`] = await count() === after; }
      }
      const had = await t.marks(page); await t.settled(doc); await page.reload(); await t.drawn(page, 1500); checks['the same after a reload'] = t.sameMarks(had, await t.marks(page));
      await t.picture(page, 'marks-half'); return t.share(checks);
    },
  },
  {
    name: 'a reload or a closed window keeps a half-drawn path, and words', kind: 'works',
    async run(t) {
      const user = await t.makeUser('marks-leave'); const page = await t.openWindow({ user }); const checks = {};
      for (const how of ['a reload', 'a closed window', 'words in a closed window']) {
        const doc = await t.makeDoc(user, { name: `Leave ${Date.now() % 1e6}.pdf` }); const w = how === 'a reload' ? page : await page.context().newPage(); await w.goto(`/?docId=${doc.id}`); await t.drawn(w, 1500); const before = (await t.marks(w)).length;
        if (how.startsWith('words')) { await t.key(w, 't'); await t.drag(w, await t.at(w, 0.3, 0.3), await t.at(w, 0.6, 0.4)); await w.keyboard.type('Hello'); }
        else { await t.key(w, 'k'); for (const [x, y] of [[0.3, 0.3], [0.5, 0.5], [0.7, 0.35]]) { const p = await t.at(w, x, y); await w.mouse.click(p.x, p.y); await t.wait(200); } }
        if (how === 'a reload') await w.reload(); else { await w.close({ runBeforeUnload: true }); await t.wait(2000); await page.goto(`/?docId=${doc.id}`); }
        await t.drawn(page, 1500); checks[how] = (await t.until(async () => (await t.marks(page)).length === before + 1, 6000)) != null;
      }
      return t.share(checks);
    },
  },
  {
    name: 'a mark drawn a blink before its window closes is kept', kind: 'works',
    async run(t) {
      const user = await t.makeUser('marks-blink'); const page = await t.openWindow({ user }); await page.goto('/robots.txt'); const checks = {};
      const each = (list, run) => Promise.all(list.map(run)); const open = async (doc) => { const w = await page.context().newPage(); await w.goto(`/?docId=${doc.id}`); await t.drawn(w, 1500); return w; };
      const tries = []; for (const gap of [0, 20, 45, 90]) tries.push({ gap, doc: await t.makeDoc(user, { name: `Blink ${gap} ${Date.now() % 1e6}.pdf` }) });
      await each(tries, async (one) => { one.w = await open(one.doc); });
      for (const { gap, w } of tries) { await w.bringToFront(); await t.key(w, 'r'); await t.drag(w, await t.at(w, 0.3, 0.3), await t.at(w, 0.6, 0.4), { after: gap }); await w.close({ runBeforeUnload: true }); }
      await t.wait(1500); await each(tries, async ({ gap, doc }) => { const w = await open(doc); checks[`closed ${gap} ms after`] = (await t.until(async () => (await t.marks(w)).length === 1, 5000)) != null; await w.close(); });
      return t.share(checks);
    },
  },
  {
    name: 'phone: Back keeps a half-drawn path, also when the app is shut after', kind: 'works',
    async run(t) {
      const user = await t.makeUser('marks-phone'); const doc = await t.makeDoc(user, { name: `Phone ${Date.now() % 1e6}.pdf` }); const page = await t.openWindow({ user, width: 390, height: 844, context: { hasTouch: true, isMobile: true, deviceScaleFactor: 2 } });
      const open = async () => { await page.goto(`/?docId=${doc.id}&nativeShell=expo`); await page.locator('.survey-pdfjs-page-div canvas').filter({ visible: true }).first().waitFor({ timeout: 25000 }); await t.wait(2000); }; const checks = {};
      await open(); const before = (await t.marks(page)).length; await t.button(page, 'Shapes').tap(); await t.wait(500); await t.button(page, 'Polyline').tap(); await t.wait(500);
      for (const [x, y] of [[0.3, 0.3], [0.5, 0.5], [0.7, 0.35]]) { const p = await t.at(page, x, y); await page.touchscreen.tap(p.x, p.y); await t.wait(450); }
      const saved = await t.saves(doc); await t.button(page, 'Back to documents').tap(); checks['saved after Back'] = (await t.until(async () => (await t.saves(doc)) > saved, 6000)) != null;
      await open(); checks['there after the app is opened again'] = (await t.until(async () => (await t.marks(page)).length === before + 1, 6000)) != null; return t.share(checks);
    },
  },
  {
    name: 'closing the tab keeps a half-drawn path and words still being typed', kind: 'works',
    async run(t) {
      const { page, doc } = await setup(t, 'halfclose'); const checks = {}; const count = async () => (await t.marks(page)).length; const start = await count();
      const close = async () => { await page.locator('[data-pdf-tab-id] button[aria-label^="Close "]').first().click(); await t.homeReady(page); await t.settled(doc); };
      const open = async () => { await t.openDoc(page, doc); await t.wait(800); };
      if (!await t.button(page, 'Polyline').isVisible().catch(() => false)) { await t.button(page, 'Shapes').first().click(); await t.wait(350); } await t.button(page, 'Polyline').first().click(); await t.wait(350);
      for (const [x, y] of [[0.2, 0.2], [0.35, 0.3], [0.5, 0.2]]) { const a = await t.at(page, x, y); await page.mouse.click(a.x, a.y); await t.wait(320); }
      await close(); await open(); checks[`the path (${await count() - start} new)`] = await count() - start === 1;
      await t.key(page, 't'); await t.drag(page, await t.at(page, 0.2, 0.5), await t.at(page, 0.5, 0.6)); await page.keyboard.type('Half typed');
      await close(); await open(); checks['the words'] = await page.locator('[data-svg-annotation-layer]').getByText('Half typed').count() > 0; return t.share(checks);
    },
  },
  {
    name: 'every drag tool: drawn, kept after a reload, same paint', kind: 'works',
    async run(t) {
      const { page, doc } = await setup(t, 'tools');
      const checks = {}; let i = 0;
      for (const [name, key] of Object.entries(TOOLS)) {
        const x = 0.08 + (i % 4) * 0.22; const y = 0.15 + Math.floor(i / 4) * 0.25; i += 1;
        const before = (await t.marks(page)).length;
        await t.draw(page, key, [x, y, x + 0.14, y + 0.12]);
        checks[`${name} drawn`] = (await t.marks(page)).length === before + 1;
      }
      await t.idle(page);
      const first = await t.marks(page);
      checks['all saved'] = await t.settled(doc);
      await page.reload(); await t.drawn(page, 1500);
      const second = await t.marks(page);
      checks['same after a reload'] = t.sameMarks(first, second);
      checks[`no page errors${page.faults.length ? `: ${[...new Set(page.faults)].slice(0, 3).join(' | ')}` : ''}`] = !page.faults.length;
      return t.share(checks);
    },
  },
  {
    name: 'undo and redo bring back exactly what was there', kind: 'works',
    async run(t) {
      const { page } = await setup(t, 'undo'); const steps = [await t.marks(page)];
      const note = async () => { await t.wait(250); steps.push(await t.marks(page)); };
      await t.draw(page, 'r', [0.1, 0.2, 0.3, 0.35]); await note();
      await t.draw(page, 'p', [0.4, 0.2, 0.6, 0.35]); await note();
      await t.idle(page);
      const a = await t.at(page, 0.1, 0.27); await page.mouse.click(a.x, a.y); await t.wait(300); await t.drag(page, a, { x: a.x + 60, y: a.y + 40 }); await note();
      await t.key(page, 'Delete', 300); await note();
      const checks = {};
      for (let i = steps.length - 2; i >= 0; i -= 1) { await t.key(page, 'Control+z', 420); checks[`undo to ${i}`] = t.sameMarks(await t.marks(page), steps[i]); }
      for (let i = 1; i < steps.length; i += 1) { await t.key(page, 'Control+Shift+Z', 420); checks[`redo to ${i}`] = t.sameMarks(await t.marks(page), steps[i]); }
      return t.share(checks);
    },
  },
  {
    name: 'text box and callout: words kept after a reload', kind: 'works',
    async run(t) {
      const { page, doc } = await setup(t, 'text'); const checks = {};
      await t.draw(page, 't', [0.1, 0.2, 0.35, 0.3]); await page.keyboard.type('Door 14 is loose'); await t.key(page, 'Escape', 400); await t.idle(page);
      await t.draw(page, 'q', [0.5, 0.5, 0.65, 0.35]); await t.wait(400); await page.keyboard.type('Move this wall'); await t.key(page, 'Escape', 400); await t.idle(page);
      const words = () => page.evaluate(() => [...document.querySelectorAll('svg[data-svg-annotation-layer]')].map((e) => e.textContent.replace(/\s+/g, ' ')).join(' '));
      const first = await words(); checks['text shows'] = /Door 14 is loose/.test(first); checks['callout shows'] = /Move this wall/.test(first);
      await t.settled(doc);
      await page.reload(); await t.drawn(page, 1500); const second = await words();
      checks['text after a reload'] = /Door 14 is loose/.test(second); checks['callout after a reload'] = /Move this wall/.test(second);
      return t.share(checks);
    },
  },
  {
    name: 'copy, paste, duplicate and delete', kind: 'works',
    async run(t) {
      const { page } = await setup(t, 'copy'); await t.draw(page, 'r', [0.2, 0.2, 0.35, 0.35]); await t.idle(page);
      const a = await t.at(page, 0.2, 0.27); await page.mouse.click(a.x, a.y); await t.wait(250); const checks = {};
      await t.key(page, 'Control+c'); await t.key(page, 'Control+v', 600); checks.paste = (await t.marks(page)).length === 2;
      await t.key(page, 'Control+d', 600); checks.duplicate = (await t.marks(page)).length === 3;
      const boxes = (await t.marks(page)).map((m) => m.box); checks['copies stand apart'] = new Set(boxes).size === 3;
      await t.key(page, 'Control+a', 400); await t.key(page, 'Delete', 500); checks['delete all'] = (await t.marks(page)).length === 0;
      await t.key(page, 'Control+z', 600); checks['undo brings all back'] = (await t.marks(page)).length === 3;
      return t.share(checks);
    },
  },
  {
    name: 'every kind picked with Select all: Delete and Cut take all of them, Undo and Paste bring all back', kind: 'works',
    async run(t) {
      const { page, doc } = await setup(t, 'every kind'); await everyKind(t, page); await t.settled(doc); const ids = async (n = 1) => [...new Set((await t.marks(page, n)).map((m) => m.id))].sort(); const had = await ids(); const checks = { 'all drawn': had.length >= 17 };
      const all = async () => { await t.key(page, 'v'); const p = await t.at(page, 0.95, 0.95); await page.mouse.click(p.x, p.y); await t.key(page, 'Control+a', 500); };
      const same = async (name) => { const now = await ids(); checks[`${name} (${now.length} of ${had.length})`] = JSON.stringify(now) === JSON.stringify(had); }; const none = async (name) => { const now = await ids(); checks[`${name}${now.length ? ` (left: ${now.map((id) => id.slice(0, 9))})` : ''}`] = !now.length; };
      await all(); await t.key(page, 'Delete', 1500); await none('Delete takes all'); await t.key(page, 'Control+z', 1200); await same('one Undo brings all back');
      await all(); await page.locator('[data-selection-quick-delete]').filter({ visible: true }).first().click(); await t.wait(1500); await none('the bin in the bar takes all'); await t.key(page, 'Control+z', 1200); await same('Undo after the bin');
      await all(); const on = await t.at(page, 0.08, 0.14); await page.mouse.click(on.x, on.y, { button: 'right' }); await t.wait(500); await t.picture(page, 'marks-every-kind-menu'); await page.getByRole('menuitem', { name: /^Delete/ }).filter({ visible: true }).first().click(); await t.wait(1500); await none('Delete in the right-click menu takes all'); await t.key(page, 'Control+z', 1200); await same('Undo after the menu');
      await all(); await t.key(page, 'Control+x', 1500); await none('Cut takes all'); await t.key(page, 'Control+v', 1500); const back = (await ids()).length; checks[`Paste brings as many (${back} of ${had.length})`] = back === had.length; await t.picture(page, 'marks-every-kind-pasted');
      return t.share(checks);
    },
  },
  {
    name: 'every mark can be picked on its edge and under a filled one', kind: 'works',
    async run(t) {
      const { page } = await setup(t, 'pick'); const checks = {}; let i = 0;
      const picked = () => page.evaluate(() => document.querySelectorAll('[data-handle],[data-selection-handle],[data-resize-handle]').length > 0 || !!document.querySelector('[data-selection-quick-bar],.selection-quick-bar'));
      for (const [name, k] of Object.entries(TOOLS)) {
        const x = 0.08 + (i % 4) * 0.22; const y = 0.15 + Math.floor(i / 4) * 0.25; i += 1;
        await t.draw(page, k, [x, y, x + 0.14, y + 0.12]); await t.idle(page);
        const spot = await page.evaluate(() => {
          const g = [...document.querySelectorAll('svg[data-svg-annotation-layer] [data-annotation-id][data-annotation-index]')].pop(); const p = [...g.querySelectorAll('path,line,rect,ellipse,polyline,polygon')].find((e) => e.getTotalLength?.() > 20);
          const len = p.getTotalLength(); const at = p.getPointAtLength(len * 0.3); const m = p.getScreenCTM(); return { x: at.x * m.a + at.y * m.c + m.e, y: at.x * m.b + at.y * m.d + m.f };
        });
        await page.mouse.click(spot.x, spot.y); await t.wait(300); checks[name] = await picked();
        await t.idle(page);
      }
      return t.share(checks);
    },
  },
  {
    // Walkthru drew it behind the box on the screen and in front in the export.
    name: 'a mark over a filled box that came with the PDF shows on top', kind: 'look',
    async run(t) {
      const { PDFName, PDFString } = await import('pdf-lib'); const pdf = await t.PDFDocument.create(); const sheet = pdf.addPage([792, 612]); sheet.drawText('Sheet 1', { x: 60, y: 560 });
      const look = pdf.context.register(pdf.context.stream('0.2 0.5 0.9 rg 0 0 200 150 re f', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 200, 150] }));
      const box = pdf.context.register(pdf.context.obj({ Type: 'Annot', Subtype: 'Square', Rect: [200, 250, 400, 400], C: [0.2, 0.5, 0.9], IC: [0.2, 0.5, 0.9], F: 4, NM: PDFString.of('eval-box'), BS: { W: 1 }, AP: { N: look } }));
      sheet.node.set(PDFName.of('Annots'), pdf.context.obj([box]));
      const user = await t.makeUser('marks-over'); const doc = await t.makeDoc(user, { name: `Over ${Date.now() % 1e6}.pdf`, pdf: Buffer.from(await pdf.save()) }); const page = await t.openWindow({ user }); await t.openDoc(page, doc); await t.drawn(page, 2000);
      const p = await t.at(page, 300 / 792, 1 - 325 / 612); const clip = { x: p.x - 60, y: p.y - 40, width: 120, height: 80 }; const before = await page.screenshot({ clip });
      await t.draw(page, 'l', [0.3, 0.47, 0.46, 0.47]); await t.idle(page); await page.mouse.move(p.x + 400, p.y + 200); await t.wait(500); const after = await page.screenshot({ clip }); await t.picture(page, 'marks-over-a-filled-box');
      const blue = await page.evaluate(async (b64) => { const i = new Image(); i.src = `data:image/png;base64,${b64}`; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const x = c.getContext('2d'); x.drawImage(i, 0, 0); const d = x.getImageData(2, 2, 1, 1).data; return d[2] > d[0] + 60; }, before.toString('base64'));
      await t.settled(doc); await page.reload(); await t.drawn(page, 2000); await page.mouse.move(p.x + 400, p.y + 200); await t.wait(400); const again = await page.screenshot({ clip });
      return t.share({ 'the box shows': blue, 'the line shows over it': t.differ(before, after).count > 60, 'and after a reload': t.differ(before, again).count > 60 });
    },
  },
  {
    name: 'first move of the pen to ink on the page', kind: 'speed',
    async run(t) {
      const { page } = await setup(t, 'ink'); await t.key(page, 'p', 400); const times = [];
      for (let i = 0; i < 5; i += 1) {
        const a = await t.at(page, 0.1 + i * 0.12, 0.3); await page.mouse.move(a.x, a.y); await t.wait(120);
        await page.evaluate(() => { window.__ink = null; const start = { t: 0 }; addEventListener('pointerdown', () => addEventListener('pointermove', (e) => { start.t = e.timeStamp; }, { once: true, capture: true }), { once: true, capture: true });
          const tick = () => {
            const line = document.querySelector('.freehand-creation-preview');
            if (start.t && (line?.getAttribute('points') || '').trim().split(/\s+/).length > 1) { window.__ink = performance.now() - start.t; return; }
            requestAnimationFrame(tick);
          }; tick();
        });
        await page.mouse.down(); await page.mouse.move(a.x + 6, a.y + 5); await page.mouse.move(a.x + 14, a.y + 10); await t.until(() => page.evaluate(() => window.__ink != null), 1500, 20);
        times.push(await page.evaluate(() => window.__ink)); await page.mouse.up(); await t.wait(250);
      }
      return t.fast(t.middle(times.filter((x) => x != null)), 34, 150);
    },
  },
  {
    name: 'moving 200 picked marks', kind: 'speed',
    async run(t) {
      const { page } = await setup(t, 'many');
      await t.draw(page, 'r', [0.1, 0.1, 0.12, 0.12]); await t.idle(page);
      for (let n = 1; n < 200; n *= 2) { await t.key(page, 'Control+a', 200); await t.key(page, 'Control+d', 500); }
      await t.key(page, 'Control+a', 700); const box = await page.evaluate(() => { const g = [...document.querySelectorAll('svg[data-svg-annotation-layer] [data-annotation-index]')].pop().getBoundingClientRect(); return { x: g.x + 1, y: g.y + g.height / 2 }; });
      const frames = page.evaluate(() => new Promise((ok) => { const gaps = []; let last = performance.now(); const end = last + 1400; const f = (n) => { gaps.push(n - last); last = n; if (n < end) requestAnimationFrame(f); else ok(gaps.slice(1)); }; requestAnimationFrame(f); }));
      await page.mouse.move(box.x, box.y); await page.mouse.down(); for (let i = 1; i <= 50; i += 1) { await page.mouse.move(box.x + i * 2, box.y + i); await t.wait(12); } const gaps = await frames; await page.mouse.up();
      const s = gaps.sort((a, b) => a - b); return t.fast(s[Math.floor(s.length * 0.95)], 34, 200);
    },
  },
  {
    // Each of these made every mark new and drew it again: 0.4 to 0.75 s of a dead window each time.
    name: 'a sheet with 1,500 marks: longest still moment in a stroke, a pick, a move and a delete', kind: 'speed',
    async run(t) {
      const user = await t.makeUser('busy'); const page = await t.openWindow({ user });
      await t.openDoc(page, await t.makeDoc(user, { name: 'Busy.pdf', pdf: fs.readFileSync(`${t.FIX}/package2-rev4.pdf`) }));
      await t.wait(3000); await page.mouse.move(720, 500);
      let box = null;
      for (let i = 0; i < 160 && !box; i += 1) {
        await page.mouse.wheel(0, 250); await t.wait(60);
        box = await page.evaluate(() => { const sheet = [...document.querySelectorAll('[data-diag-svg-wrapper]')].find((w) => { const r = w.getBoundingClientRect(); return w.querySelectorAll('[data-annotation-index]').length > 1000 && r.top < 200 && r.bottom > 700; }); return sheet ? sheet.getBoundingClientRect().toJSON() : null; });
      }
      if (!box) return t.right(false, 'the busy sheet never showed');
      await t.wait(5000);
      await page.evaluate(() => { window.__still = []; new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__still.push(e.duration))).observe({ type: 'longtask' }); });
      const x = box.left + box.width / 2; const y = 450; const notes = []; let worst = 0;
      const took = async (name, act) => { await page.evaluate(() => { window.__still = []; }); await act(); await t.wait(1300); const ms = Math.round(Math.max(0, ...await page.evaluate(() => window.__still))); notes.push(`${name} ${ms}`); worst = Math.max(worst, ms); };
      await t.key(page, 'p', 500); await took('stroke', () => t.drag(page, { x, y }, { x: x + 120, y: y + 60 }, { steps: 12 }));
      await t.key(page, 'r', 500); await t.drag(page, { x: x - 200, y }, { x: x - 80, y: y + 80 }, { steps: 12 }); await t.idle(page);
      await took('pick', () => page.mouse.click(x - 200, y + 40));
      await took('move', () => t.drag(page, { x: x - 200, y: y + 40 }, { x: x - 240, y: y + 60 }, { steps: 12 }));
      await took('delete', () => page.keyboard.press('Delete'));
      const out = t.fast(worst, 200, 600); return { ...out, note: `${out.note}; ${notes.join(', ')}` };
    },
  },
  {
    // A screenshot shortcut or another program takes the mouse: the browser hears no release, only a mouse with no button down somewhere else. A mark jumped there.
    name: 'a drag whose release was never heard ends where it was', kind: 'works',
    async run(t) {
      const { user, page } = await setup(t, 'cut'); const mouse = await page.context().newCDPSession(page); const checks = {};
      const send = (type, x, y, held = false) => mouse.send('Input.dispatchMouseEvent', { type, x, y, button: held ? 'left' : 'none', buttons: held ? 1 : 0, clickCount: type === 'mousePressed' ? 1 : 0 });
      const cut = async (x, y, dx, dy) => {
        await send('mouseMoved', x, y); await send('mousePressed', x, y, true);
        for (let i = 1; i <= 8; i += 1) { await send('mouseMoved', x + (dx * i) / 8, y + (dy * i) / 8, true); await t.wait(30); }
        await t.wait(350); await send('mouseMoved', 1000, 640); await send('mouseMoved', 1010, 630); await t.wait(700);
      };
      const box = () => page.evaluate(() => { const all = [...document.querySelectorAll('[data-annotation-index]')]; const r = all.at(-1)?.getBoundingClientRect(); return r ? [r.x, r.y, r.width, r.height].map(Math.round) : null; });
      const near = (got, want) => Boolean(got) && got.every((n, i) => Math.abs(n - want[i]) <= 4);
      const p = await t.at(page, 0.2, 0.3);
      await t.key(page, 'r'); await cut(p.x, p.y, 120, 80); const drawn = await box(); checks[`a box (${drawn})`] = near(drawn, [p.x, p.y, 120, 80]);
      await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await t.key(page, 'v'); await page.mouse.click(p.x + 30, p.y); await t.wait(400);
      await cut(p.x + 30, p.y, 60, 40); const moved = await box(); checks[`a moved box (${moved})`] = near(moved, [p.x + 60, p.y + 40, 120, 80]);
      await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
      await t.button(page, 'Pages').click(); await t.wait(900);
      const cards = () => page.evaluate(() => [...document.querySelectorAll('.pages-panel-card')].filter((e) => e.checkVisibility()).map((e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }));
      const first = (await cards())[0]; await cut(first.x, first.y, 0, 30);
      checks['a page is let go'] = await page.evaluate(() => !document.querySelector('[data-drag-cursor],[data-drag-lifted],body.drag-rearrange-dragging'));
      const cursor = async (x, y) => { await send('mouseMoved', x - 3, y); await send('mouseMoved', x, y); await t.wait(150); return page.evaluate(([a, b]) => getComputedStyle(document.elementFromPoint(a, b)).cursor, [x, y]); };
      const over = await cursor(first.x, first.y); checks[`no closed hand over the pages (${over})`] = over !== 'grabbing';
      await t.key(page, 'm'); await cut(760, 420, 40, 30); const hand = await cursor(900, 500); checks[`Pan's open hand after (${hand})`] = !/grabbing/.test(hand); await t.key(page, 'v');
      await cut(860, 560, 60, 40); checks['no pick box left'] = await page.evaluate(() => ![...document.querySelectorAll('[data-marquee-selection-preview]')].some((e) => e.checkVisibility()));
      await t.button(page, 'Pages').click(); await t.wait(500);
      await t.openDoc(page, await t.makeDoc(user, { name: 'Cut two.pdf' })); await t.wait(600);
      const tab = await page.locator('.tab-bar').getByText('Cut two').first().boundingBox();
      await cut(tab.x + 10, tab.y + tab.height / 2, -60, 0); checks['a tab is let go'] = await page.evaluate(() => !document.querySelector('[data-drag-cursor],[data-drag-lifted],body.drag-rearrange-dragging'));
      await t.picture(page, 'marks-cut'); return t.share(checks);
    },
  },
  {
    name: 'Dark pages: black words can be read, while typing too', kind: 'look',
    async run(t) {
      const { page } = await setup(t, 'dark'); const checks = {};
      await page.evaluate(() => document.documentElement.setAttribute('data-dark-pages', 'on'));
      await t.key(page, 't'); await t.drag(page, await t.at(page, 0.1, 0.2), await t.at(page, 0.3, 0.28)); await page.keyboard.type('Plain');
      const typed = () => page.evaluate(() => getComputedStyle(document.activeElement).color.match(/\d+/g).map(Number)[0]);
      const words = () => page.evaluate(() => [...document.querySelectorAll('[data-svg-annotation-layer] foreignObject div')].map((e) => getComputedStyle(e).color.match(/\d+/g).map(Number)[0])[0]);
      checks['light while typing on the page'] = (await typed()) > 200;
      await page.keyboard.press('Escape'); await t.wait(300); await t.idle(page); checks['light on the page'] = (await words()) > 200;
      const spot = await t.at(page, 0.11, 0.21); await page.mouse.click(spot.x, spot.y); await t.wait(400);
      await page.getByRole('button', { name: /fill/i }).filter({ visible: true }).first().click(); await t.wait(400);
      await page.getByRole('button', { name: /^(White\b|#fff)/i }).filter({ visible: true }).first().click(); await t.wait(400); await t.idle(page);
      checks['black on a white box'] = (await words()) < 40;
      // A double-click opens the words of a box that is already picked (as Drawboard).
      await page.mouse.click(spot.x, spot.y); await t.wait(700); await page.mouse.dblclick(spot.x, spot.y); await t.wait(700); checks['black while typing in it'] = (await typed()) < 40;
      return t.share(checks);
    },
  },
  {
    name: 'a picture dropped on a page lands there; with a PDF, or beside the page, it opens', kind: 'works',
    async run(t) {
      const { page, doc } = await setup(t, 'drop');
      const carry = (types, point, drop) => page.evaluate(async ({ types: kinds, point: p, drop: let_go }) => {
        const canvas = Object.assign(document.createElement('canvas'), { width: 300, height: 200 });
        canvas.getContext('2d').fillRect(0, 0, 300, 200);
        const bytes = await new Promise((done) => { canvas.toBlob(done, 'image/png'); });
        const data = new DataTransfer();
        kinds.forEach((type, i) => data.items.add(new File([bytes], `p${i}.${type.split('/')[1]}`, { type })));
        const fire = (name) => document.elementFromPoint(p.x, p.y).dispatchEvent(new DragEvent(name, { bubbles: true, cancelable: true, dataTransfer: data, clientX: p.x, clientY: p.y }));
        fire('dragenter'); fire('dragover');
        await new Promise((done) => { setTimeout(done, 150); });
        const kind = document.querySelector('[data-testid=file-drop-overlay]')?.dataset.dropKind;
        fire(let_go ? 'drop' : 'dragleave');
        return kind;
      }, { types, point, drop });
      const spot = await t.at(page, 0.4, 0.4);
      const checks = {};
      checks['with a PDF it opens'] = await carry(['image/png', 'application/pdf'], spot, false) === 'viewer';
      const beside = await page.evaluate(() => { const r = document.querySelector('.survey-pdfjs-page-div[data-page-number="1"]').getBoundingClientRect(); return { x: r.left - 40, y: r.top + r.height / 2 }; });
      checks['beside the page it opens'] = await carry(['image/png'], beside, false) === 'viewer';
      checks['on the page it says so'] = await carry(['image/png'], spot, true) === 'viewer-picture';
      checks['one picture'] = (await t.until(async () => (await t.marks(page)).length === 1)) != null;
      const [mark] = await t.marks(page);
      const [left, top, width, height] = (mark?.box || '').split(',').map(Number);
      const size = await page.evaluate(() => { const v = document.querySelector('svg[data-svg-annotation-layer="1"]').viewBox.baseVal; return { width: v.width, height: v.height }; });
      checks['its middle where it was let go'] = Math.abs(left + width / 2 - size.width * 0.4) < 2 && Math.abs(top + height / 2 - size.height * 0.4) < 2;
      await carry(['image/png', 'image/jpeg'], await t.at(page, 0.7, 0.7), true);
      checks['two at once'] = (await t.until(async () => (await t.marks(page)).length === 3)) != null;
      const before = await t.marks(page);
      checks.saved = await t.settled(doc);
      await page.reload(); await t.drawn(page, 1500);
      checks['same after a reload'] = t.sameMarks(before, await t.marks(page));
      return t.share(checks);
    },
  },
];
