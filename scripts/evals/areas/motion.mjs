// What opens and closes: icons hold still, nothing goes past and comes back,
// nothing is left behind, and no picture takes long to draw.
const EXPECTED = /^(PAGE\d+|Previous sheet|Next sheet|Sheet \d|Single sheet|List of sheets|Grid of sheets|Pin a tool|Pinned|Move pinned tools)/;
async function round(t, page, list) {
  const names = Object.keys(list); let good = 0; const notes = []; let worst = 0; const rest = async () => { await page.mouse.move(720, 470); await t.wait(300); };
  for (const name of names) {
    const { open, close } = list[name]; const bad = [];
    try {
      await rest(); const before = await page.screenshot({ caret: 'hide' });
      for (const [what, act] of [['open', open], ['close', close]]) {
        const m = await t.motion(page, act); worst = Math.max(worst, m.worstFrame);
        const wrong = m.moved.filter((x) => (EXPECTED.test(x.n) ? x.past > 1.5 || (x.step > 45 && x.total > 6) : x.total > 0.6 || x.size > 0.6));
        if (wrong.length) bad.push(`${what}: ${wrong.slice(0, 3).map((x) => `"${x.n}" moved ${x.total}${x.past > 1.5 ? `, past by ${x.past}` : ''}${x.step > 45 ? `, ${x.step}% in one frame` : ''}`).join(', ')}`); if (m.worstFrame > 120) bad.push(`${what}: one frame took ${m.worstFrame} ms`);
      }
      await rest(); const d = t.differ(before, await page.screenshot({ caret: 'hide' })); if (d.count > 60 || d.count < 0) { bad.push(`left behind ${d.count} dots at ${d.box}`); await t.picture(page, `motion-left-${name}`); }
    } catch (error) { bad.push(`stopped: ${error.message.split('\n')[0].slice(0, 90)}`); await page.keyboard.press('Escape'); await t.wait(400); }
    if (bad.length) notes.push(`${name}: ${bad.join('; ')}`); else good += 1;
  }
  return { score: good / names.length, note: notes.length ? notes.join(' || ') : `${names.length} clean, longest frame ${worst} ms` };
}
const doc = async (t, size = {}) => { const user = await t.makeUser('motion'); const file = await t.makeDoc(user, { name: 'Motion.pdf' }); const page = await t.openWindow({ user, ...size }); await t.openDoc(page, file); await t.wait(2500); return page; };
const toggles = (t, page, names) => Object.fromEntries(names.map((n) => [n, { open: () => t.button(page, n).click(), close: () => t.button(page, n).click() }]));
const menus = (t, page, names) => Object.fromEntries(names.map((n) => [n, { open: () => t.button(page, n).click(), close: () => page.keyboard.press('Escape') }]));
const PANELS = ['Pages', 'Search text', 'Bookmarks', 'Spaces', 'Layers', 'Library', 'Comments', 'Annotations', 'History'];
const MENUS = ['Toolbars', 'Keyboard shortcuts', 'Open account menu', 'Share or export', 'View', 'Pin a tool'];
const warm = async (t, page, list) => { for (const x of Object.values(list)) { await x.open().catch(() => {}); await t.wait(450); await x.close().catch(() => {}); await t.wait(400); } };
/** A 36-sheet set with its Pages panel open, and the second card to drag. */
async function held(t) {
  const user = await t.makeUser('motion'); const file = await t.makeDoc(user, { name: 'Drag.pdf', pdf: await t.plainPdf(36) }); const page = await t.openWindow({ user }); await t.openDoc(page, file); await t.button(page, 'Pages').click(); await t.wait(1800);
  const b = await page.locator('[data-page-card]').filter({ visible: true }).nth(1).boundingBox(); const x = b.x + b.width / 2; const y = b.y + b.height / 2;
  return { page, card: { at: [x, y + 12], grab: async () => { await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x, y + 5); await page.mouse.move(x, y + 12, { steps: 2 }); await t.wait(120); }, back: async () => { await page.mouse.move(x, y + 4, { steps: 6 }); await t.wait(250); } } };
}
/** The longest time between two frames while `act` runs and just after. */
async function gap(t, page, act) {
  await page.evaluate(() => { const g = { last: 0, worst: 0, on: true }; window.__gap = g; const tick = (now) => { if (!g.on) return; if (g.last) g.worst = Math.max(g.worst, now - g.last); g.last = now; requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
  await t.wait(60); await act(); await t.wait(300); return page.evaluate(() => { window.__gap.on = false; return window.__gap.worst; });
}
export default [
  ...[['dark', 1440, 900], ['light', 1440, 900], ['dark', 1024, 700]].flatMap(([theme, width, height]) => [
    { name: `side panels open and close, ${theme} ${width}`, kind: 'look', once: true, async run(t) { const page = await doc(t, { theme, width, height }); const l = toggles(t, page, PANELS); await warm(t, page, l); return round(t, page, l); } },
    { name: `menus and cards of a document, ${theme} ${width}`, kind: 'look', once: true, async run(t) { const page = await doc(t, { theme, width, height }); const l = menus(t, page, MENUS); await warm(t, page, l); return round(t, page, l); } },
  ]),
  {
    name: 'tool rows drop down without pushing the page', kind: 'look', once: true,
    async run(t) { const page = await doc(t); const l = Object.fromEntries(['Draw', 'Shapes', 'Text', 'Measure', 'Insert'].map((n) => [n, { open: () => t.button(page, n).click(), close: () => t.button(page, 'Pan').click() }])); await warm(t, page, l); return round(t, page, l); },
  },
  {
    name: 'the card on the right glides with the Survey panel, out and back', kind: 'look',
    async run(t) {
      const page = await doc(t); await t.button(page, 'Insert').click(); await t.wait(300); await t.button(page, 'Signature').click(); await t.wait(700);
      const film = async () => {
        await page.evaluate(() => { window.film = []; const card = document.querySelector('.signature-card'); const step = () => { window.film.push(card.getBoundingClientRect().left); window.filming = requestAnimationFrame(step); }; step(); });
        await t.button(page, 'Survey').last().click(); await t.wait(900);
        return page.evaluate(() => { cancelAnimationFrame(window.filming); return window.film; });
      };
      // Of the whole way, the most it went in one frame. A jump is all of it.
      const worst = (film) => { const way = Math.abs(film.at(-1) - film[0]); return way < 50 ? 1 : Math.max(...film.slice(1).map((x, i) => Math.abs(x - film[i]))) / way; };
      const out = worst(await film()); const back = worst(await film());
      return t.share({ [`out (${Math.round(out * 100)}% in one frame)`]: out < 0.6, [`back (${Math.round(back * 100)}% in one frame)`]: back < 0.6 });
    },
  },
  {
    name: 'the bar over a picked mark stands still while Ctrl is held, and beside the mark all through a zoom', kind: 'look',
    async run(t) {
      const page = await doc(t); const still = {}; const box = (selector) => page.evaluate((s) => { const r = document.querySelector(s)?.getBoundingClientRect(); return r && { x: r.x, y: r.y, w: r.width, h: r.height }; }, selector);
      for (const [name, key] of [['rectangle', 'r'], ['circle', 'o'], ['line', 'l']]) {
        await t.idle(page); await t.draw(page, key, [0.35, 0.3, 0.5, 0.42]); await t.key(page, 'v', 300); await page.keyboard.press('Control+a'); await t.wait(600);
        const before = await box('.selection-quick-bar'); await page.keyboard.down('Control'); await t.wait(300); const held = await box('.selection-quick-bar'); await page.keyboard.up('Control'); await t.wait(200);
        const hop = before && held ? Math.round(Math.hypot(held.x - before.x, held.y - before.y)) : NaN; still[`${name} (${hop} px)`] = hop <= 2;
        if (name === 'line') break; await page.keyboard.press('Delete'); await t.wait(300);
      }
      // A pinch on a trackpad comes as a wheel with Ctrl set, and no key press.
      await page.keyboard.press('Delete'); await t.draw(page, 'r', [0.35, 0.3, 0.5, 0.42]); await t.key(page, 'v', 300); await page.keyboard.press('Control+a'); await t.wait(600);
      const at = await t.at(page, 0.42, 0.36);
      await page.evaluate(() => { window.film = []; const read = () => { const wash = document.querySelector('[data-pick-wash]')?.getBoundingClientRect(); const bar = document.querySelector('.selection-quick-bar')?.getBoundingClientRect(); const turn = document.querySelector('[data-rotation-handle] circle')?.getBoundingClientRect(); if (wash && bar && turn) window.film.push([wash.top - bar.bottom, (bar.left + bar.right - wash.left - wash.right) / 2, turn.top - wash.bottom, turn.width]); }; const step = () => { setTimeout(read); window.filming = requestAnimationFrame(step); }; step(); });
      for (const by of [-14, -14, -14, -14, 14, 14, 14, 14]) { await page.evaluate(({ x, y, by }) => document.elementFromPoint(x, y).dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: true, clientX: x, clientY: y, deltaY: by })), { ...at, by }); await t.wait(40); } await t.wait(1000);
      const film = await page.evaluate(() => { cancelAnimationFrame(window.filming); return window.film; });
      const off = [0, 1, 2, 3].map((i) => { const last = film.at(-1)[i]; return Math.round(Math.max(...film.map((f) => Math.abs(f[i] - last)))); });
      still[`zoom: bar ${off[0]} px, ${off[1]} px, turn handle ${off[2]} px, its size ${off[3]} px`] = off[0] <= 4 && off[1] <= 4 && off[2] <= 4 && off[3] <= 3;
      return t.share(still);
    },
  },
  {
    name: 'the menus and places of Home', kind: 'look', once: true,
    async run(t) {
      const user = await t.makeUser('motion-home'); if (!((await t.admin.from('documents').select('id').eq('user_id', user.id).limit(1)).data || []).length) { await t.makeDoc(user, { name: 'One.pdf' }); await t.makeDoc(user, { name: 'Two.pdf' }); }
      const page = await t.openWindow({ user }); await t.wait(1500); const esc = () => page.keyboard.press('Escape'); const l = { 'New / Import': { open: () => t.button(page, 'New / Import').click(), close: esc }, Account: { open: () => t.button(page, 'Open account menu').click(), close: esc }, 'Row menu': { open: () => page.locator('.documents-ledger-row').first().click({ button: 'right', position: { x: 160, y: 12 } }), close: esc }, Settings: { open: async () => { await t.button(page, 'Open account menu').click(); await page.getByRole('menuitem', { name: /Settings/ }).click(); }, close: esc } }; await warm(t, page, l); return round(t, page, l);
    },
  },
  {
    name: 'Reduce motion: panels change at once', kind: 'look',
    async run(t) { const page = await doc(t, { context: { reducedMotion: 'reduce' } }); await t.button(page, 'Pages').click(); await t.wait(600); await t.button(page, 'Pages').click(); await t.wait(600); const moving = await page.evaluate(async () => { const b = [...document.querySelectorAll('button')].find((e) => e.getAttribute('aria-label') === 'Pages' && e.offsetParent); b.click(); await new Promise((r) => setTimeout(r, 60)); return document.getAnimations().filter((a) => a.playState === 'running' && a.effect.getTiming().duration > 1 && a.effect.getTiming().iterations !== Infinity).map((a) => a.transitionProperty || a.animationName).slice(0, 5); }); return t.right(!moving.length, moving.length ? `still moving: ${moving.join(', ')}` : 'at once'); },
  },
  {
    name: 'a dragged page: the closed hand over anything, and nothing left after', kind: 'look',
    async run(t) {
      const { page, card } = await held(t); let at = card.at; const over = () => page.evaluate(([x, y]) => getComputedStyle(document.elementFromPoint(x, y)).cursor, at);
      const checks = {}; await card.grab(); checks['closed hand on the card'] = (await over()) === 'grabbing'; at = [820, 420]; await page.mouse.move(...at, { steps: 5 }); await t.wait(150); checks['closed hand over the plan'] = (await over()) === 'grabbing'; at = [700, 14]; await page.mouse.move(...at, { steps: 5 }); await t.wait(150); checks['closed hand over the tabs'] = (await over()) === 'grabbing';
      await card.back(); await page.mouse.up(); await t.wait(700); at = [820, 420]; await page.mouse.move(...at); await t.wait(200); checks['gone after the drop'] = (await over()) !== 'grabbing' && await page.evaluate(() => !document.querySelector('[data-drag-cursor], body.drag-rearrange-dragging')); return t.share(checks);
    },
  },
  {
    name: 'picking a page up and letting it go: longest frame', kind: 'speed',
    async run(t) {
      const { page, card } = await held(t); const worst = [];
      for (let i = 0; i < 4; i += 1) { worst.push(await gap(t, page, () => card.grab())); await t.wait(300); worst.push(await gap(t, page, () => page.mouse.up())); await t.wait(500); }
      return t.fast(t.middle(worst.slice(2)), 34, 150);
    },
  },
  {
    name: 'a new line in a side panel: the lines under it glide, never snap', kind: 'look', once: true,
    async run(t) {
      const user = await t.makeUser('glide'); const doc = await t.makeDoc(user, { name: `Glide ${Date.now() % 1e6}.pdf` }); const page = await t.openWindow({ user, width: 1440, height: 900 }); await t.openDoc(page, doc); const checks = {};
      for (const [i, k] of ['r', 'o', 'l'].entries()) await t.draw(page, k, [0.1 + i * 0.2, 0.1, 0.2 + i * 0.2, 0.2]); await t.idle(page);
      const film = (sel) => page.evaluate((s) => { window.film = { stop: false, moves: {} }; const mine = window.film; const last = new Map(); const look = () => { document.querySelectorAll(s).forEach((e) => { if (!e.checkVisibility()) return; const r = e.getBoundingClientRect(); const l = last.get(e); const d = l ? Math.hypot(l.x - r.x, l.y - r.y) : 0; if (d > 0.5) (mine.moves[(e.innerText || e.className).trim().replace(/\s+/g, ' ').slice(0, 30)] ||= []).push(d); last.set(e, r); }); if (!mine.stop) requestAnimationFrame(look); }; look(); }, sel);
      // Many small steps make a glide; one or two long ones are a snap.
      const judge = async (what) => { const moves = await page.evaluate(() => { window.film.stop = true; return window.film.moves; }); const names = Object.keys(moves); checks[`${what}: something moved`] = names.length > 0; for (const n of names) { const far = moves[n].reduce((a, d) => a + d, 0); checks[`${what}, ${n}: ${Math.round(far)} px in ${moves[n].length} steps`] = far < 4 || (moves[n].length > 3 && Math.max(...moves[n]) < far * 0.7); } };
      await t.button(page, 'Annotations').click(); await t.wait(1000); await film('.markups-panel__row, .markups-panel__group-head, .markups-panel__chip, .markups-panel__summary'); await t.draw(page, 'p', [0.6, 0.5, 0.7, 0.6]); await t.wait(900); await judge('Annotations');
      await t.button(page, 'History').click(); await t.wait(1500); await film('.dh-row'); await t.draw(page, 'p', [0.3, 0.5, 0.4, 0.6]); await t.until(() => page.evaluate(() => Object.keys(window.film.moves).length > 0), 14000); await t.wait(500); await judge('History');
      await t.button(page, 'Comments').click(); await t.wait(1200);
      const say = async (x, words) => { await t.key(page, 'Shift+n'); const p = await t.at(page, x, 0.75); await page.mouse.click(p.x, p.y); await t.wait(300); await page.keyboard.type(words); await page.keyboard.press('Control+Enter'); await t.wait(2200); };
      await say(0.3, 'First'); await film('[data-comment-thread]'); await say(0.5, 'Second'); await judge('Comments');
      return t.share(checks);
    },
  },
];
