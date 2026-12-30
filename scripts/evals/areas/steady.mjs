// Things that must hold still: parts of a fixed size on the screen keep it in
// every frame of a zoom, and a screen nobody touches costs the computer nothing.
const PARTS = '[data-resize-handle],[data-rotation-handle],[data-line-grabber],[data-add-vertex] > circle,.selection-quick-bar,[data-text-edit-action],[data-page-pin-anchor],.poly-creation-preview [data-hold-size],[data-measure-for],[data-region-vertex-handle],[data-region-side-handle]';
// Lines of a fixed thickness: a grabber's ring, a pick's frame. A box as Chrome gives it leaves the ring out, so it is read on its own.
const LINES = '[data-line-grabber],[data-handle="midpoint"],[data-resize-handle^="vertex-"]:not([data-handle-hit-pad]),[data-callout-grabber],[data-box-move-grip] > circle,[data-rotation-handle] > circle:last-of-type,[data-counter-rotate-grabber] > circle:last-of-type,[data-pick-frame],[data-cloud-frame],.search-highlight-svg-rect,[data-region-area-outline],[data-region-id]';
/** Zoom in and out with a pinch; every part's size on each painted frame, as the most it strayed from where it began. */
async function pinch(t, page) {
  await page.evaluate(([sel, lines]) => {
    const seen = {}; const wide = []; const ids = new Map();
    const read = () => {
      for (const el of document.querySelectorAll(sel)) {
        const inner = el.matches('[data-measure-for]') ? el.querySelector('rect') : el; const r = inner.getBoundingClientRect(); if (!r.width) continue;
        if (!ids.has(el)) { const a = [...el.attributes].find((x) => /^data-(?!hold|page-anch)/.test(x.name)); ids.set(el, `${a ? a.name.slice(5) : 'part'} ${ids.size}`); }
        // A reading keeps its pill's height (Firefox rounds the box of its words, not what it paints).
        (seen[ids.get(el)] ??= []).push(el.matches('[data-measure-for]') ? r.height : Math.max(r.width, r.height));
      }
      for (const el of document.querySelectorAll(lines)) {
        const cs = getComputedStyle(el); const svg = el.ownerSVGElement; const box = svg.getBoundingClientRect(); if (cs.stroke === 'none' || !box.width) continue;
        let grown = 1; for (let up = el; up !== svg; up = up.parentElement) grown *= new DOMMatrix(getComputedStyle(up).transform).a;
        const px = parseFloat(cs.strokeWidth) * (cs.vectorEffect === 'non-scaling-stroke' ? box.width / svg.clientWidth : grown * box.width / (svg.viewBox.baseVal?.width || svg.clientWidth));
        if (!ids.has(el)) ids.set(el, `line ${ids.size}`);
        (seen[`${ids.get(el)} thickness of ${[...el.attributes].find((x) => x.name.startsWith('data-'))?.name.slice(5) ?? 'handle'}`] ??= []).push(px);
      }
      wide.push([...document.querySelectorAll('.survey-pdfjs-page-div')].find((d) => d.checkVisibility() && d.getBoundingClientRect().bottom > 300).getBoundingClientRect().width);
    };
    const port = new MessageChannel(); port.port1.onmessage = read; let on = true; const step = () => { port.port2.postMessage(0); if (on) requestAnimationFrame(step); }; step();
    window.pinched = () => { on = false; return { seen, grew: Math.max(...wide) / Math.min(...wide) }; };
  }, [PARTS, LINES]);
  for (const by of [-25, -25, -25, -25, -25, 25, 25, 25, 25, 25]) { await page.evaluate((d) => document.elementFromPoint(700, 420).dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: true, deltaY: d, clientX: 700, clientY: 420 })), by); await t.wait(45); }
  await t.wait(1300); const { seen, grew } = await page.evaluate(() => window.pinched());
  const off = Object.entries(seen).map(([name, sizes]) => [name, Math.max(...sizes) - Math.min(...sizes)]).filter(([name, by]) => by > (/thickness/.test(name) ? 0.6 : 1.6));
  return { parts: Object.keys(seen).filter((n) => !/thickness/.test(n)).length, names: Object.keys(seen), grew, off };
}
const fit = async (t, page) => { for (let i = 0; i < 3; i += 1) { await t.key(page, 'Escape', 150); } await page.keyboard.press('Control+0'); await t.wait(600); };
const setScale = async (t, page) => { await page.locator('[data-measure-no-scale]').getByRole('button', { name: 'Set scale' }).click(); const d = page.getByRole('dialog', { name: 'Set page scale' }); await d.locator('[data-measure-preset-option="1/4"]').click(); await d.locator('[data-measure-apply]').click(); await t.wait(500); };

export default [
  {
    name: 'handles, buttons, corners and readings keep one size in every frame of a pinch', kind: 'look',
    async run(t) {
      const user = await t.makeUser('steady'); const page = await t.openWindow({ user }); await t.openDoc(page, await t.makeDoc(user, { name: 'Steady.pdf' })); const share = {};
      const film = async (name, least = 1) => { const r = await pinch(t, page); share[`${name}: ${r.parts} parts, page grew ${r.grew.toFixed(1)}x${r.off.length ? `, changed: ${r.off.map(([n, by]) => `${n} by ${by.toFixed(1)}`).join(', ')}` : ''}`] = r.parts >= least && r.grew > 2 && !r.off.length; await fit(t, page); };
      const pick = async (x, y) => { await t.key(page, 'v', 300); const q = await t.at(page, x, y); await page.mouse.click(q.x, q.y); await t.wait(500); };
      const press = async (...spots) => { for (const [x, y] of spots) { const q = await t.at(page, x, y); await page.mouse.click(q.x, q.y); await t.wait(250); } };
      const tool = async (name) => { await t.button(page, 'Measure').click(); await t.wait(300); await t.button(page, name).click(); await t.wait(300); };
      await t.draw(page, 'r', [0.3, 0.2, 0.5, 0.26]); await pick(0.3, 0.23); await film('A picked box', 5);
      await t.draw(page, 'l', [0.3, 0.3, 0.5, 0.34]); await pick(0.4, 0.32); await film('A picked line', 3);
      await t.key(page, 't', 300); await t.drag(page, await t.at(page, 0.3, 0.4), await t.at(page, 0.5, 0.45)); await page.keyboard.type('Words'); await t.wait(300); await film('A text box being typed', 2);
      await t.key(page, 'q', 300); await t.drag(page, await t.at(page, 0.55, 0.2), await t.at(page, 0.7, 0.25)); await page.keyboard.type('Note'); await t.wait(300); await film('A callout being typed', 2);
      await t.key(page, 'Shift+N', 300); await press([0.6, 0.35]); await t.wait(300); await page.keyboard.type('Hi'); await film('A new comment');
      await t.key(page, 'g', 300); await press([0.35, 0.5], [0.45, 0.5], [0.45, 0.58]); await film('A polygon being drawn', 4);
      await tool('Area'); await setScale(t, page); await press([0.55, 0.5], [0.65, 0.5], [0.65, 0.58]); await film('An area being measured', 5);
      await tool('Area'); await press([0.55, 0.5], [0.65, 0.5], [0.65, 0.58]); await t.key(page, 'Enter', 400); await t.idle(page); await film('A saved reading and the scale bar', 2);
      return t.share(share);
    },
  },
  {
    name: 'rings and frames of every kind of pick keep one thickness in every frame of a pinch', kind: 'look',
    async run(t) {
      const user = await t.makeUser('rings'); const page = await t.openWindow({ user, context: { hasTouch: true } }); await t.openDoc(page, await t.makeDoc(user, { name: 'Rings.pdf' })); const share = {};
      const film = async (name) => { const r = await pinch(t, page); const rings = r.names.filter((n) => /thickness/.test(n)).length; share[`${name}: ${rings} lines, page grew ${r.grew.toFixed(1)}x${r.off.length ? `, changed: ${r.off.map(([n, by]) => `${n} by ${by.toFixed(1)}`).join(', ')}` : ''}`] = rings > 0 && r.grew > 2 && !r.off.length; await fit(t, page); };
      const pick = async (x, y, finger) => { await t.key(page, 'v', 300); const q = await t.at(page, x, y); if (finger) await page.touchscreen.tap(q.x, q.y); else await page.mouse.click(q.x, q.y); await t.wait(500); };
      await t.draw(page, 'r', [0.3, 0.2, 0.5, 0.26]); await pick(0.3, 0.23, true); await film('A box picked with a finger');
      await t.draw(page, 'a', [0.55, 0.2, 0.7, 0.24]); await pick(0.6, 0.2133, true); await film('An arrow picked with a finger');
      await t.key(page, 't', 300); await t.drag(page, await t.at(page, 0.3, 0.4), await t.at(page, 0.5, 0.45)); await page.keyboard.type('Words'); await t.key(page, 'Escape', 400); await pick(0.31, 0.41); await film('A picked text box');
      await t.key(page, 'q', 300); await t.drag(page, await t.at(page, 0.55, 0.4), await t.at(page, 0.7, 0.45)); await page.keyboard.type('Note'); await t.key(page, 'Escape', 400); await pick(0.71, 0.455); await film('A picked callout');
      await t.key(page, 'g', 300); for (const [x, y] of [[0.35, 0.55], [0.5, 0.55], [0.5, 0.63]]) { const q = await t.at(page, x, y); await page.mouse.click(q.x, q.y); await t.wait(250); } await t.key(page, 'Enter', 400); await pick(0.42, 0.55); await film('A picked polygon');
      await page.keyboard.press('Control+f'); await t.wait(600); await page.keyboard.type('Sheet', { delay: 30 }); await page.locator('[data-search-highlight-layer]').first().waitFor({ timeout: 8000 }); await page.keyboard.press('Enter'); await t.wait(900); await film('A word found by search'); await page.keyboard.press('Escape'); await t.wait(300);
      await t.button(page, 'Spaces').click(); await t.wait(600); await t.button(page, 'Create space').click(); await t.wait(400); await page.keyboard.press('Enter'); await t.wait(500); await page.keyboard.type('1'); await page.keyboard.press('Enter'); await t.wait(800);
      await t.button(page, 'Draw a region on page 1').click(); await t.wait(800); await t.drag(page, await t.at(page, 0.3, 0.3), await t.at(page, 0.6, 0.6)); await t.wait(500); await pick(0.45, 0.45); await film('A picked region of a Space');
      return t.share(share);
    },
  },
  {
    name: 'the bar over a picked mark goes with it while a panel opens and closes, on a held-up computer too', kind: 'look',
    async run(t) {
      const user = await t.makeUser('ride'); const page = await t.openWindow({ user }); await t.openDoc(page, await t.makeDoc(user, { name: 'Ride.pdf' })); const share = {};
      await t.draw(page, 'r', [0.3, 0.3, 0.5, 0.4]); await t.idle(page); await t.key(page, 'v', 300); const m = await t.at(page, 0.3, 0.35); await page.mouse.click(m.x, m.y); await t.wait(700);
      for (const held of [0, 60, 120]) for (const what of ['open', 'close']) {
        await page.evaluate((after) => {
          const film = []; let on = true; const port = new MessageChannel(); const middle = (s) => { const r = document.querySelector(s)?.getBoundingClientRect(); return r && r.left + r.width / 2; };
          port.port1.onmessage = () => film.push([middle('[data-pick-wash]'), middle('.selection-quick-bar')]); const step = () => { port.port2.postMessage(0); if (on) requestAnimationFrame(step); }; step();
          if (after) setTimeout(() => { const end = performance.now() + 110; while (performance.now() < end); }, after); window.ridden = () => { on = false; return film; };
        }, held);
        await t.button(page, 'Pages').click(); await t.wait(1000); const film = await page.evaluate(() => window.ridden()); const gap = film.at(-1)[1] - film.at(-1)[0];
        const off = Math.round(Math.max(...film.map(([mark, bar]) => Math.abs(bar - mark - gap)))); const moved = Math.abs(film.at(-1)[0] - film[0][0]);
        share[`${what}${held ? `, held up at ${held} ms` : ''}: ${off} px apart, page moved ${Math.round(moved)}`] = off <= 4 && moved > 40;
      }
      return t.share(share);
    },
  },
  {
    name: 'the bar over picked words goes with them in a zoom, and they stay picked', kind: 'look',
    async run(t) {
      const user = await t.makeUser('words'); const page = await t.openWindow({ user }); await t.openDoc(page, await t.makeDoc(user, { name: 'Words.pdf' })); const share = {};
      const words = () => page.evaluate(() => { const w = document.createTreeWalker([...document.querySelectorAll('.survey-pdfjs-page-div[data-page-number="1"]')].find((e) => e.checkVisibility({ visibilityProperty: true })), NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) if (/Sheet 1/.test(n.data)) { const g = document.createRange(); g.selectNodeContents(n); const r = g.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; } return null; });
      await t.key(page, 'm', 400); const b = await words(); await page.mouse.move(b[0] + 3, b[1] + b[3] / 2); await t.wait(700); await t.drag(page, { x: b[0] + 2, y: b[1] + b[3] / 2 }, { x: b[0] + b[2] - 2, y: b[1] + b[3] / 2 }); await page.locator('[data-text-selection-quick-menu][data-visible=true]').waitFor({ timeout: 5000 }); await t.wait(400);
      const film = async (name, act) => {
        await page.evaluate(() => {
          const shots = []; let on = true; const port = new MessageChannel(); port.port1.onmessage = () => { const w = window.getSelection().rangeCount ? window.getSelection().getRangeAt(0).getBoundingClientRect() : null; const m = document.querySelector('[data-text-selection-quick-menu][data-visible=true]')?.getBoundingClientRect(); if (w?.width && m) shots.push([w.left + w.width / 2, m.left + m.width / 2, w.width]); };
          const step = () => { port.port2.postMessage(0); if (on) requestAnimationFrame(step); }; step(); window.filmed = () => { on = false; return shots; };
        });
        await act(); await t.wait(900); const shots = await page.evaluate(() => window.filmed()); if (!shots.length) { share[`${name}: no bar or no words`] = false; return; } const gap = shots.at(-1)[1] - shots.at(-1)[0]; const off = Math.round(Math.max(...shots.map(([w, m]) => Math.abs(m - w - gap)))); const moved = Math.max(...shots.map((x) => Math.abs(x[0] - shots[0][0]) + Math.abs(x[2] - shots[0][2])));
        share[`${name}: ${off} px apart, words moved ${Math.round(moved)}, ${shots.length} frames`] = off <= 4 && moved > 20 && shots.length > 20;
      };
      const pinch = async (by) => { for (let i = 0; i < 4; i += 1) { await page.evaluate(([d, x, y]) => document.elementFromPoint(x, y).dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: true, deltaY: d, clientX: x, clientY: y })), [by, b[0] + b[2] + 30, b[1] + 60]); await t.wait(45); } };
      await film('zoom in', () => pinch(-14)); await film('zoom out', () => pinch(14));
      const kept = () => page.evaluate(() => /Sheet 1/.test(window.getSelection().toString())); share['still picked after a pinch'] = await kept();
      for (const press of ['Control+=', 'Control+=', 'Control+0']) { await page.keyboard.press(press); await t.wait(700); } share['still picked after the zoom keys'] = await kept();
      return t.share(share);
    },
  },
  {
    name: 'a screen nobody touches leaves the computer alone', kind: 'look',
    async run(t) {
      const user = await t.makeUser('rest'); await t.admin.from('documents').delete().eq('user_id', user.id); /* files of older runs draw their thumbnails first */ const file = await t.makeDoc(user, { name: 'Rest.pdf' }); const page = await t.openWindow({ user }); const share = {};
      const cdp = await page.context().newCDPSession(page); await cdp.send('Performance.enable'); const busy = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration').value;
      const rest = async (name) => { await t.wait(2500); let least = Infinity; for (let i = 0; i < 3; i += 1) { const from = await busy(); await t.wait(1500); least = Math.min(least, ((await busy()) - from) * 1000 / 1.5); } share[`${name} ${least.toFixed(0)} ms a second`] = least <= 15; };
      await t.homeReady(page); await rest('Home'); await t.openDoc(page, file); await rest('a document');
      await t.draw(page, 'r', [0.3, 0.3, 0.5, 0.4]); await t.idle(page); await t.key(page, 'v', 300); const m = await t.at(page, 0.3, 0.35); await page.mouse.click(m.x, m.y); await rest('a picked mark'); await t.key(page, 'Escape', 300);
      await t.key(page, 't', 300); await t.drag(page, await t.at(page, 0.1, 0.2), await t.at(page, 0.3, 0.28)); await page.keyboard.type('Plain'); await rest('typing'); await t.key(page, 'Escape', 300);
      await t.key(page, 'Shift+N', 400); const q = await t.at(page, 0.6, 0.55); await page.mouse.click(q.x, q.y); await t.wait(500); await page.keyboard.type('Hello'); await rest('a new comment'); await page.keyboard.press('Control+Enter'); await t.wait(600);
      await page.locator('[data-page-pin-id]').first().click({ force: true }); await page.locator('[data-pin-card]').first().waitFor({ timeout: 5000 }); await rest('an open comment'); await t.key(page, 'Escape', 400);
      for (const name of ['Library', 'Annotations', 'History']) { await t.button(page, name).click(); await rest(`the ${name} panel`); }
      return t.share(share);
    },
  },
  { name: 'a selection box drawn from a mark: its bar waits for the box, then comes once', kind: 'look', async run(t) {
    const share = {}; const user = await t.makeUser('steady-box'); const doc = await t.makeDoc(user, { name: `Box ${Date.now() % 1e6}.pdf`, pdf: await t.plainPdf(2) }); const page = await t.openWindow({ user }); await t.openDoc(page, doc);
    for (const [x, y] of [[0.3, 0.4], [0.5, 0.4], [0.3, 0.6], [0.5, 0.6]]) await t.draw(page, 'r', [x, y, x + 0.1, y + 0.1]);
    await t.idle(page); await t.key(page, 'Escape', 400); await t.key(page, 'v', 500);
    await page.evaluate(() => {
      window.barSeen = { drawing: 0, places: new Set() }; const look = () => {
        const bar = document.querySelector('[data-selection-quick-bar][data-visible="true"]'); const box = document.querySelector('[data-marquee-selection-preview]');
        if (bar && box) window.barSeen.drawing += 1; else if (bar && window.barLet) window.barSeen.places.add(bar.style.left + bar.style.top); requestAnimationFrame(look);
      }; look(); addEventListener('pointerup', () => { window.barLet = true; }, true);
    });
    // Pressed on the first mark's edge, held a moment, then pulled over all four.
    const from = await t.at(page, 0.3, 0.45); const to = await t.at(page, 0.7, 0.8); await page.mouse.move(from.x, from.y); await page.mouse.down(); await t.wait(350);
    for (let i = 1; i <= 25; i += 1) { await page.mouse.move(from.x + ((to.x - from.x) * i) / 25, from.y + ((to.y - from.y) * i) / 25); await t.wait(16); } await page.mouse.up(); await t.wait(900);
    const { drawing, places } = await page.evaluate(() => ({ drawing: window.barSeen.drawing, places: window.barSeen.places.size }));
    // One frame may pass before the bar hears of the box.
    share[`the bar over the box for ${drawing} frames`] = drawing <= 1; share[`the bar in ${places} place${places === 1 ? '' : 's'} after`] = places === 1;
    return t.share(share);
  } },
  { name: 'every drawing tool: the mouse says what a press does on the grabbers of what it just made', kind: 'look', async run(t) {
    const share = {}; const user = await t.makeUser('steady-hand'); const doc = await t.makeDoc(user, { name: `Hand ${Date.now() % 1e6}.pdf`, pdf: await t.plainPdf(2) }); const page = await t.openWindow({ user }); await t.openDoc(page, doc);
    for (const k of ['r', 'o', 'l', 't', 'q', 'c']) {
      await t.key(page, 'Escape', 150); await t.key(page, k, 250); await t.drag(page, await t.at(page, 0.4, 0.4), await t.at(page, 0.6, 0.5)); if (k === 't' || k === 'q') { await page.keyboard.type('Door 4'); await t.key(page, 'Escape', 300); } await t.wait(500);
      const parts = await page.evaluate(() => [...document.querySelectorAll('[data-resize-handle]:not([data-handle-hit-pad]),[data-line-grabber],[data-callout-grabber],[data-rotation-handle="mtr"],[data-counter-rotate-grabber]')].filter((e) => e.checkVisibility() && e.getBoundingClientRect().width > 3).map((e) => { const r = e.getBoundingClientRect(); return [e.dataset.resizeHandle || 'grabber', r.x + r.width / 2, r.y + r.height / 2]; }));
      const wrong = []; for (const [what, x, y] of parts) { await page.mouse.move(x - 2, y); await page.mouse.move(x, y); await t.wait(60); const cursor = await page.evaluate(([a, b]) => getComputedStyle(document.elementFromPoint(a, b)).cursor, [x, y]); if (!/resize$|pointer$|move$|grab$/.test(cursor)) wrong.push(`${what}: ${cursor.slice(-20)}`); }
      const plain = await t.at(page, 0.8, 0.8); await page.mouse.move(plain.x, plain.y); await t.wait(80); const own = await page.evaluate(([a, b]) => getComputedStyle(document.elementFromPoint(a, b)).cursor, [plain.x, plain.y]); if (/resize$|pointer$|move$/.test(own)) wrong.push(`bare page: ${own.slice(-20)}`);
      share[`tool ${k}, ${parts.length} grabbers${wrong.length ? `: ${wrong.join(', ')}` : ''}`] = parts.length > 0 && !wrong.length; await t.key(page, 'Delete', 200);
    }
    return t.share(share);
  } },
];
