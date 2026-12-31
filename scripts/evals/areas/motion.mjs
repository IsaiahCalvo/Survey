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
  {
    name: 'a list read again in the middle of a glide goes on with it: no line starts over, no fade is cut off', kind: 'look', once: true,
    async run(t) {
      const user = await t.makeUser('glideagain'); const doc = await t.makeDoc(user, { name: `Again ${Date.now() % 1e6}.pdf` }); const page = await t.openWindow({ user, width: 1440, height: 900 }); await t.openDoc(page, doc);
      for (const [i, k] of ['r', 'o', 'l'].entries()) await t.draw(page, k, [0.1 + i * 0.2, 0.1, 0.2 + i * 0.2, 0.2]);
      await t.idle(page); await t.button(page, 'Annotations').click(); await t.wait(1000); const checks = {};
      for (const [i, k] of ['r', 'p', 'o', 'l'].entries()) {
        await page.evaluate(() => { if (window.film) window.film.stop = true; const film = window.film = { lines: {}, back: 0, cut: 0, reads: 0 }; const last = new Map(); const look = () => { document.querySelectorAll('.markups-panel [data-glide]').forEach((e) => { const a = e.getAnimations().find((x) => x.id === 'list-glide'); const now = { time: a?.currentTime ?? null, opacity: +getComputedStyle(e).opacity, end: a && e.offsetTop }; const was = last.get(e); if (a) film.lines[e.dataset.glide] = (film.lines[e.dataset.glide] || 0) + 1; if (was?.time > 20 && was.time < 150 && was.end === e.offsetTop) { film.reads += 1; if (a && now.time < was.time - 1) film.back += 1; if (!a && was.opacity < 0.7) film.cut += 1; } last.set(e, now); }); if (!film.stop) requestAnimationFrame(look); }; look(); });
        await t.draw(page, k, [0.1 + i * 0.2, 0.5, 0.2 + i * 0.2, 0.6]); await t.wait(700); const seen = await page.evaluate(() => window.film);
        checks[`mark ${i + 1}: lines glide (${Object.keys(seen.lines).length})`] = Object.keys(seen.lines).length > 0; checks[`mark ${i + 1}: lines that started over: ${seen.back}`] = seen.back === 0; checks[`mark ${i + 1}: fades cut off: ${seen.cut}`] = seen.cut === 0;
      }
      return t.share(checks);
    },
  },
  {
    name: 'Home: a file or project comes or goes, the others glide', kind: 'look', once: true,
    async run(t) {
      const user = await t.makeUser('glidehome'); for (const table of ['documents', 'projects', 'templates']) await t.admin.from(table).delete().eq('user_id', user.id);
      const project = await t.makeProject(user, 'Alpha'); const pdf = await t.plainPdf(1); for (let i = 0; i < 4; i += 1) await t.makeDoc(user, { name: `Plan ${i}.pdf`, pdf, ...(i < 2 ? { projectId: project } : {}) });
      const page = await t.openWindow({ user, width: 1440, height: 900 }); await t.homeReady(page); await t.wait(1200); const checks = {};
      const film = (sel) => page.evaluate((q) => { if (window.film) window.film.stop = true; const mine = window.film = { moves: {} }; const last = new Map(); const look = () => { document.querySelectorAll(q).forEach((e) => { if (!e.checkVisibility()) return; const r = e.getBoundingClientRect(); const l = last.get(e); const d = l ? Math.hypot(l.x - r.x, l.y - r.y) : 0; if (d > 0.5) (mine.moves[e.innerText.trim().replace(/\s+/g, ' ').slice(0, 12)] ||= []).push(d); last.set(e, r); }); if (!mine.stop) requestAnimationFrame(look); }; look(); }, sel);
      const judge = async (what) => { await t.until(() => page.evaluate(() => Object.keys(window.film.moves).length > 0), 8000); await t.wait(500); const moves = await page.evaluate(() => window.film.moves); const names = Object.keys(moves); checks[`${what}: something moved`] = names.length > 0; for (const n of names) { const far = moves[n].reduce((a, d) => a + d, 0); checks[`${what}, ${n}: ${Math.round(far)} px in ${moves[n].length} steps`] = far < 4 || (moves[n].length > 3 && Math.max(...moves[n]) < far * 0.7); } };
      await film('.documents-ledger-row'); await t.makeDoc(user, { name: 'New one.pdf', pdf }); await page.evaluate(() => window.dispatchEvent(new CustomEvent('survey:document-versions-changed', { detail: { restored: true } }))); await judge('a file arrives');
      await film('.documents-ledger-row'); await page.getByText('Plan 3.pdf', { exact: true }).filter({ visible: true }).first().click({ button: 'right' }); await t.wait(300); await page.getByRole('menuitem', { name: 'Delete', exact: true }).first().click(); await judge('a file goes');
      await t.button(page, /^Projects/).first().click(); await t.wait(700); await film('.projects-list-row'); await t.button(page, 'New project').click(); await t.wait(400); await page.keyboard.type('Zed'); await page.keyboard.press('Enter'); await judge('a new project');
      return t.share(checks);
    },
  },
  {
    name: 'Home: a line under a file’s name comes in: the row opens as the others make room, none lies over it', kind: 'look', once: true,
    async run(t) {
      const user = await t.makeUser('glidegrow'); await t.admin.from('documents').delete().eq('user_id', user.id); const pdf = await t.plainPdf(1);
      for (let i = 0; i < 3; i += 1) await t.makeDoc(user, { name: `Under ${i}.pdf`, pdf }); const doc = await t.makeDoc(user, { name: 'Marked.pdf', pdf });
      await t.rows('its count of marks', t.admin.from('document_reviews').upsert({ document_id: doc.id, markup_count: 12 }).select('document_id'));
      const page = await t.openWindow({ user, width: 1440, height: 900 }); // a new device: the line is not known yet
      let show; const filming = new Promise((ok) => { show = ok; }); await page.route(/rpc\/list_document_reviews/, async (route) => { await filming; await route.continue().catch(() => {}); }); await page.addInitScript(() => Object.keys(localStorage).filter((k) => k.startsWith('survey.libraryList') && /review/i.test(k)).forEach((k) => localStorage.removeItem(k))); await t.wait(1000); await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForSelector('.documents-ledger-row');
      await page.evaluate(() => { const film = window.film = { grew: 0, over: 0, steps: 0, height: 0 }; const look = () => { const rows = [...document.querySelectorAll('.documents-ledger-row')].filter((e) => e.checkVisibility()); const at = rows.map((e) => { const r = e.getBoundingClientRect(); const cut = /inset\(\S+ \S+ ([\d.]+)px/.exec(getComputedStyle(e).clipPath); return { top: r.top, end: r.bottom - (cut ? +cut[1] : 0), full: r.height, name: e.innerText }; }); const one = at.findIndex((r) => r.name.includes('Marked.pdf')); if (one >= 0 && at[one + 1]) { if (film.height && at[one].full > film.height + 2) film.grew += 1; film.height = at[one].full; const over = at[one].end - at[one + 1].top; if (Math.abs(over) > 1.5) { film.steps += 1; film.over = Math.max(film.over, Math.abs(over)); } } requestAnimationFrame(() => { const c = new MessageChannel(); c.port1.onmessage = look; c.port2.postMessage(0); }); }; look(); });
      await t.homeReady(page); await t.wait(400); show(); await t.until(() => page.evaluate(() => window.film.grew > 0), 9000); await t.wait(500); const seen = await page.evaluate(() => window.film);
      return t.share({ [`the row grew (${seen.grew})`]: seen.grew > 0, [`farthest a row lay over it: ${Math.round(seen.over)} px in ${seen.steps} pictures`]: seen.over <= 1.5 });
    },
  },
  {
    name: 'a button that works for a while keeps its width, and so does the row it stands in', kind: 'look', once: true,
    async run(t) {
      const user = await t.makeUser('busy'); await t.makeProject(user, 'Alpha'); await t.makeDoc(user, { name: 'Plan.pdf' }); const page = await t.openWindow({ user, width: 1440, height: 900 }); await t.homeReady(page); const checks = {};
      await page.route(/\/(rest|storage|functions)\/v1\//, async (route) => { if (route.request().method() !== 'GET') await t.wait(1500); await route.continue().catch(() => {}); });
      const places = () => page.evaluate(() => [...document.querySelectorAll('[role=dialog] button')].filter((b) => b.checkVisibility()).map((b) => { const r = b.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round).join(','); }));
      const press = async (what, go) => { const before = await places(); await go(); let same = true; let rings = false; for (let i = 0; i < 6; i += 1) { await t.wait(120); const now = await places(); if (!now.length) break; if (now.length === before.length && now.join() !== before.join()) same = false; rings ||= await page.evaluate(() => Boolean(document.querySelector('[role=dialog] [data-busy-label]'))); } checks[`${what}: nothing moves`] = same; checks[`${what}: a ring shows`] = rings; await t.wait(2500); await page.keyboard.press('Escape'); await t.wait(300); };
      await t.button(page, /^Projects/).first().click(); await t.wait(600); await t.button(page, 'New project').click(); await t.wait(400); await page.keyboard.type(`Zed ${Date.now() % 1e7}`); await press('New project', () => page.keyboard.press('Enter'));
      await t.button(page, /^Documents/).first().click(); await t.wait(600); await page.getByText('Plan.pdf', { exact: true }).filter({ visible: true }).first().click({ button: 'right' }); await t.wait(300); await page.getByRole('menuitem', { name: /^Move to project/ }).first().click(); await t.wait(600);
      const box = page.getByRole('dialog').last(); await box.getByText('Alpha', { exact: true }).first().click(); await t.wait(200); await press('Move here', () => box.getByRole('button', { name: /^Move here/ }).click());
      return t.share(checks);
    },
  },
  {
    name: 'a dialog that gets a message grows in one glide', kind: 'look', once: true,
    async run(t) {
      const user = await t.makeUser('grow'); await t.makeProject(user, 'Same name'); const page = await t.openWindow({ user, width: 1440, height: 900 }); await t.homeReady(page); const checks = {};
      await t.button(page, /^Projects/).first().click(); await t.until(() => page.getByText('Same name', { exact: true }).filter({ visible: true }).count(), 8000); await t.button(page, 'New project').click(); await t.wait(600); await page.keyboard.type('Same name');
      // Read after each paint: a look before the paint sees places nobody is shown.
      await page.evaluate(() => { const tops = window.tops = []; const wire = new MessageChannel(); wire.port1.onmessage = () => { const card = document.querySelector('[role=dialog]'); if (card) { const y = [...card.querySelectorAll('button')].pop().getBoundingClientRect().top; if (tops.at(-1) !== y) tops.push(y); } requestAnimationFrame(() => wire.port2.postMessage(0)); }; wire.port2.postMessage(0); });
      await page.keyboard.press('Enter'); await t.until(() => page.getByRole('alert').filter({ visible: true }).count(), 4000); await t.wait(500);
      const tops = await page.evaluate(() => window.tops); const steps = tops.slice(1).map((y, i) => y - tops[i]); const far = tops.at(-1) - tops[0];
      checks[`the button goes down ${Math.round(far)} px`] = far > 8; checks[`in small steps (${steps.map((s) => Math.round(s)).join(' ')})`] = steps.length > 3 && steps.every((s) => s > -1 && s < far * 0.7);
      return t.share(checks);
    },
  },
  {
    // Safari's engine starts a slide before its first frame is drawn. Only a film shows what a person sees.
    kind: 'look', name: 'Safari\'s engine: a side panel moves the page in one go, on film',
    async run(t) {
      if (t.ENGINE !== 'webkit') return t.right(true, 'filmed in Safari\'s engine only: EVAL_ENGINE=webkit');
      const { execFileSync } = await import('node:child_process'); const { mkdtempSync, rmSync } = await import('node:fs'); const { tmpdir } = await import('node:os');
      const dir = mkdtempSync(`${tmpdir()}/film-`); const W = 1200;
      try {
        const user = await t.makeUser('motion-film'); const doc = await t.makeDoc(user, { name: 'Film.pdf' });
        const page = await t.openWindow({ user, width: W, height: 760, theme: 'dark', context: { recordVideo: { dir, size: { width: W, height: 760 } } } });
        await t.openDoc(page, doc); await t.drawn(page); await t.wait(1200);
        const pages = t.button(page, 'Pages').first(); for (let i = 0; i < 12; i += 1) { await pages.click(); await t.wait(700); }
        const film = page.video(); await page.context().close(); await film.saveAs(`${dir}/film.webm`);
        const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', `${dir}/film.webm`, '-vf', `format=gray,crop=${W}:2:0:176`, '-f', 'rawvideo', '-'], { maxBuffer: 1e9 });
        // The page's right edge in each frame: the last run of 60 white dots, on a row over the page's lines.
        const edges = []; for (let at = 0; at + W <= raw.length; at += 2 * W) { let run = 0; let edge = null; for (let x = W - 1; x >= 0 && edge === null; x -= 1) { run = raw[at + x] > 200 ? run + 1 : 0; if (run === 60) edge = x; } edges.push(edge); }
        const seen = edges.slice(edges.lastIndexOf(null) + 1); const far = Math.max(...seen) - Math.min(...seen);
        // A hop: a good part of the way in one frame, then back the other way within three.
        let hops = 0; for (let i = 1; i < seen.length; i += 1) { const step = seen[i] - seen[i - 1]; if (Math.abs(step) < far * 0.35) continue; if (seen.slice(i + 1, i + 4).some((x) => (x - seen[i]) * step < 0 && Math.abs(x - seen[i]) > far * 0.25)) hops += 1; }
        return t.share({ [`the page moves (${far} px)`]: far > 40, [`${hops} hops in 12 presses`]: hops === 0 });
      } finally { rmSync(dir, { recursive: true, force: true }); }
    },
  },
  {
    kind: 'look', name: 'a side panel and the page beside it move together, both ways',
    async run(t) {
      const user = await t.makeUser('motion-pair'); const doc = await t.makeDoc(user, { name: 'Pair.pdf' });
      const page = await t.openWindow({ user, width: 1200, height: 760, theme: 'dark' });
      await t.openDoc(page, doc); await t.drawn(page); await t.wait(1000);
      const pages = t.button(page, 'Pages').first(); const checks = {}; await pages.click(); await t.wait(1200);
      for (let i = 0; i < 6; i += 1) {
        await page.evaluate(() => {
          const seen = []; window.pairSeen = seen; const end = performance.now() + 1000;
          const look = () => {
            const panel = document.querySelector('.left-rail__panel')?.getBoundingClientRect().right ?? 48;
            const sheet = [...document.querySelectorAll('canvas')].filter((c) => !c.closest('.left-rail__panel')).map((c) => c.getBoundingClientRect()).sort((a, b) => b.width - a.width)[0];
            if (sheet) seen.push([panel, sheet.left]);
            if (performance.now() < end) requestAnimationFrame(look);
          };
          requestAnimationFrame(look);
        });
        await pages.click(); await t.wait(1150);
        const seen = await page.evaluate(() => window.pairSeen); const open = i % 2 === 1; const last = seen.at(-1); const first = seen[0]; const way = last[1] - first[1];
        // Opening, the panel is not there until it is drawn at the rail's edge.
        const from = open ? 48 : first[0]; const to = open ? last[0] : 48;
        const apart = Math.max(...seen.map(([panel, left]) => Math.abs((panel - from) / (to - from) - (left - first[1]) / way)));
        checks[`${open ? 'open' : 'close'} ${1 + (i >> 1)}: ${Math.round(100 * apart)}% of the way apart`] = Math.abs(way) > 40 && apart < 0.2;
      }
      return t.share(checks);
    },
  },
];
