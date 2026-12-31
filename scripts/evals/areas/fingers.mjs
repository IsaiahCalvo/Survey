// Two fingers zoom the page and change nothing else, wherever they land and
// whatever tool is in hand. Real touches: the second finger lands a moment
// after the first, as on a real screen. Chromium only (it alone takes them).
import { byFinger, TABLET } from './wander.mjs';
const SIZES = {
  tablet: { width: 1180, height: 820, context: { viewport: { width: 1180, height: 820 }, hasTouch: true } },
  phone: { width: 390, height: 844, shell: true, context: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
};
async function begin(t, size) {
  const { width, height, shell, context } = SIZES[size]; const user = await t.makeUser(`two${size}`); const doc = await t.makeDoc(user, { name: 'Fingers.pdf' });
  const page = await t.openWindow({ user, width, height, context });
  if (shell) { const open = () => page.goto(`/?docId=${doc.id}&nativeShell=expo`, { waitUntil: 'domcontentloaded' }); await open().catch(open); await t.drawn(page); } else await t.openDoc(page, doc);
  await t.wait(1200); const cdp = await page.context().newCDPSession(page);
  const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p, id) => ({ x: p.x, y: p.y, id: id + 1 })) });
  const slide = async (from, to, end = true) => { await send('touchStart', [from]); for (let i = 1; i <= 8; i += 1) { await send('touchMove', [{ x: from.x + (to.x - from.x) * i / 8, y: from.y + (to.y - from.y) * i / 8 }]); await t.wait(16); } if (end) { await send('touchEnd', []); await t.wait(500); } };
  /** Zoom with the first finger at `spot`; `late` ms later (the finger already moving when it is long) the second lands. */
  const zoom = async (spot, { out = false, late = 40 } = {}) => {
    let first = spot; const by = out ? -50 : 50; await send('touchStart', [first]); await t.wait(late);
    if (late > 100) for (let i = 1; i <= 6; i += 1) { first = { x: spot.x + i * 4, y: spot.y + i * 3 }; await send('touchMove', [first]); await t.wait(16); }
    const second = { x: first.x > width / 2 ? first.x - 110 : first.x + 110, y: first.y + 120 }; await send('touchStart', [first, second]);
    for (let i = 1; i <= 14; i += 1) { await send('touchMove', [{ x: first.x, y: first.y - by * i / 14 }, { x: second.x, y: second.y + by * i / 14 }]); await t.wait(16); }
    await send('touchEnd', []); await t.wait(800);
  };
  const look = () => page.evaluate(() => {
    const all = (s) => [...document.querySelectorAll(s)].filter((e) => e.checkVisibility({ visibilityProperty: true })); const box = (e) => { const b = e.getBBox(); return [b.x, b.y, b.width, b.height].map(Math.round).join(); };
    return {
      marks: all('[data-annotation-id][data-annotation-index]').map(box).join(' '), picked: all('[data-resize-handle]').length ? box(document.querySelector('[data-pick-wash]') || all('[data-resize-handle]')[0]) : 'none', pins: all('[data-page-pin-anchor]').length, words: all('textarea,[contenteditable]:not([contenteditable=false])').map((e) => e.value ?? e.textContent).join('|'),
      started: all('.poly-creation-preview').length ? document.querySelectorAll('.poly-creation-preview [data-hold-size]').length : 0, shape: all('.shape-creation-preview,.freehand-creation-preview').length, windows: all('[role=dialog]').length,
      wide: Math.round(document.querySelector('.survey-pdfjs-page-div').getBoundingClientRect().width),
    };
  });
  const same = (a, b) => { const off = Object.keys(a).filter((k) => k !== 'wide' && a[k] !== b[k]).map((k) => `${k} ${String(a[k]).slice(0, 40)} > ${String(b[k]).slice(0, 40)}`); if (Math.abs(b.wide - a.wide) < 20) off.push('the page did not zoom'); return off; };
  const ONE = size === 'phone' ? [0.25, 0.2, 0.5, 0.26] : [0.3, 0.2, 0.42, 0.26]; const TWO = size === 'phone' ? [0.25, 0.4, 0.5, 0.46] : [0.3, 0.36, 0.42, 0.42]; const side = (r) => t.at(page, r[0], (r[1] + r[3]) / 2);
  for (const r of [ONE, TWO]) { await t.key(page, 'r', 350); await slide(await t.at(page, r[0], r[1]), await t.at(page, r[2], r[3])); await t.key(page, 'Escape', 150); await t.key(page, 'Escape', 150); }
  const clear = async () => { for (let i = 0; i < 3; i += 1) await t.key(page, 'Escape', 120); await page.keyboard.press('Control+0'); await t.wait(500); await page.evaluate(() => { let e = document.querySelector('.survey-pdfjs-page-div'); while (e && e.scrollHeight <= e.clientHeight + 40) e = e.parentElement; e?.scrollTo(e.scrollLeft, 0); }); await t.wait(150); await t.key(page, 'v', 200); };
  return { page, send, zoom, slide, look, same, clear, spots: { 'bare page': () => t.at(page, 0.65, 0.5), 'the picked mark': () => side(ONE), 'another mark': () => side(TWO), 'words on the page': () => t.at(page, 0.15, 0.06) } };
}
const only = (t) => (t.ENGINE && t.ENGINE !== 'chromium' ? { score: 1, note: 'real touches need Chromium' } : null);
const TOOLS = { Pan: 'm', Select: 'v', Pen: 'p', Highlighter: 'h', Eraser: 'e', Rectangle: 'r', Line: 'l', Polygon: 'g', Polyline: 'k', 'Text box': 't', Callout: 'q', Comment: 'Shift+N' };
const NAMES = Object.keys(TOOLS);

const cases = [];
for (const size of Object.keys(SIZES)) {
  cases.push({
    name: `${size}: a zoom keeps what is picked, and Escape then lets it go`, kind: 'works',
    async run(t) {
      const skip = only(t); if (skip) return skip; const w = await begin(t, size); const share = {};
      for (const [on, spot] of Object.entries(w.spots)) for (const late of [40, 110]) {
        await w.clear(); const m = await w.spots['the picked mark'](); await w.page.touchscreen.tap(m.x, m.y); await t.wait(500); const a = await w.look(); await w.zoom(await spot(), { late }); const b = await w.look(); const off = w.same(a, b); if (a.picked === 'none') off.push('nothing was picked');
        await t.key(w.page, 'Escape', 300); if ((await w.look()).picked !== 'none') off.push('Escape did not let it go'); share[`first finger on ${on}, ${late} ms: ${off.join('; ') || 'same'}`] = !off.length;
      }
      return t.share(share);
    },
  });
  for (const part of [0, 1]) cases.push({
    name: `${size}: a zoom draws, places and picks nothing, tools ${part + 1}`, kind: 'works',
    async run(t) {
      const skip = only(t); if (skip) return skip; const w = await begin(t, size); const share = {};
      for (const tool of NAMES.filter((_, i) => i % 2 === part)) for (const [on, late] of [['bare page', 40], ['another mark', 40], ['bare page', 110]]) {
        await w.clear(); await t.key(w.page, TOOLS[tool], 350); const a = await w.look(); await w.zoom(await w.spots[on](), { late }); const off = w.same(a, await w.look()); share[`${tool}, first finger on ${on}, ${late} ms: ${off.join('; ') || 'same'}`] = !off.length;
      }
      return t.share(share);
    },
  });
  cases.push({
    name: `${size}: a zoom keeps what is half done`, kind: 'works',
    async run(t) {
      const skip = only(t); if (skip) return skip; const w = await begin(t, size); const share = {}; const { page } = w;
      const tap = async (x, y) => { const q = await t.at(page, x, y); await page.touchscreen.tap(q.x, q.y); await t.wait(350); };
      const check = async (name, { spot = 'bare page', typing = false } = {}) => { for (const out of [false, true]) { const a = await w.look(); await w.zoom(await w.spots[spot](), { out }); const b = await w.look(); if (typing) b.marks = a.marks; /* a zoom saves typed words as it goes */ const off = w.same(a, b); if (typing) { await page.keyboard.type('+'); await t.wait(150); if ((await w.look()).words !== `${a.words}+`) off.push('typing did not go on'); } share[`${name}, zoom ${out ? 'out' : 'in'}: ${off.join('; ') || 'same'}`] = !off.length; } };
      await t.key(page, 'g', 300); await tap(0.55, 0.2); await tap(0.75, 0.2); await tap(0.75, 0.28); await check('A polygon with three corners');
      await w.clear(); await t.key(page, 'k', 300); await tap(0.55, 0.2); await tap(0.75, 0.2); await check('A polyline with two corners', { spot: 'another mark' });
      await w.clear(); await t.key(page, 't', 300); await w.slide(await t.at(page, 0.55, 0.2), await t.at(page, 0.85, 0.28)); await page.keyboard.type('Half'); await t.wait(300); await check('Words being typed', { typing: true });
      await w.clear(); await t.key(page, 'Shift+N', 350); await tap(0.55, 0.3); await page.keyboard.type('Half'); await t.wait(400); await check('A comment being written', { typing: true });
      return t.share(share);
    },
  });
  cases.push({
    name: `${size}: a zoom leaves an open comment open${size === 'phone' ? '' : ', and the typing in a side panel going'}; one finger ends both`, kind: 'works',
    async run(t) {
      const skip = only(t); if (skip) return skip; const w = await begin(t, size); const share = {}; const { page } = w; const cards = () => page.locator('[data-pin-card]').filter({ visible: true }).count();
      const tap = async (x, y) => { const q = await t.at(page, x, y); await page.touchscreen.tap(q.x, q.y); await t.wait(700); };
      await t.key(page, 'Shift+N', 350); await tap(0.55, 0.3); await page.keyboard.type('Half'); await t.wait(300); await page.keyboard.press('Control+Enter'); await t.wait(900); await w.clear(); if (!await cards()) { await page.locator('[data-page-pin-anchor]').first().tap(); await t.wait(700); }
      share['a comment opens'] = await cards() === 1; for (const out of [false, true]) { await w.zoom(await w.spots['bare page'](), { out }); share[`it stays open, zooming ${out ? 'out' : 'in'}`] = await cards() === 1; }
      /* clear of the card, which lies over most of a phone's sheet */ await page.touchscreen.tap(SIZES[size].width * 0.2, SIZES[size].height * 0.8); await t.wait(700); share['one finger on the page shuts it'] = await cards() === 0;
      if (size !== 'phone') {
        await t.key(page, 'Control+f', 900); await page.keyboard.type('Sheet'); await t.wait(300); const typing = () => page.evaluate(() => document.activeElement.matches('input,textarea')); share['a side panel’s field has the keys'] = await typing();
        await w.zoom(await t.at(page, 0.7, 0.4)); share['it keeps them in a zoom'] = await typing(); await tap(0.7, 0.4); share['one finger on the page ends the typing'] = !await typing();
      }
      return t.share(share);
    },
  });
  cases.push({
    name: `${size}: with Text Select in hand, a zoom keeps the picked words and their menu`, kind: 'works',
    async run(t) {
      const skip = only(t); if (skip) return skip; const w = await begin(t, size); const share = {}; const { page } = w;
      const words = () => page.evaluate(() => ({ text: String(getSelection()), menu: [...document.querySelectorAll('[data-text-selection-quick-menu][data-visible="true"]')].length > 0 }));
      for (const on of ['bare page', 'words on the page']) for (const [late, out] of [[40, false], [110, false], [40, true]]) {
        await w.clear(); await page.evaluate(() => getSelection().removeAllRanges()); await t.key(page, 'Shift+V', 500);
        await page.evaluate(() => { const line = [...document.querySelectorAll('.pdfjsTextLayer span, .textLayer span')].find((e) => /Sheet/.test(e.textContent)); const r = document.createRange(); r.selectNodeContents(line); getSelection().removeAllRanges(); getSelection().addRange(r); }); await t.wait(1200);
        const a = { ...await words(), wide: (await w.look()).wide }; await w.zoom(await w.spots[on](), { late, out }); await t.wait(700); const b = { ...await words(), wide: (await w.look()).wide };
        const off = []; if (!a.text || !a.menu) off.push(`before: ${JSON.stringify(a)}`); if (Math.abs(b.wide - a.wide) < 20) off.push('the page did not zoom'); if (b.text !== a.text) off.push('the words were let go'); await page.keyboard.press('Control+0'); await t.wait(700); await page.evaluate(() => { let e = document.querySelector('.survey-pdfjs-page-div'); while (e && !(e.scrollTop > 0)) e = e.parentElement; if (e) e.scrollTop = 0; }); await t.wait(1000); /* the words may stand out of sight, and the menu with them */ if (!(await words()).menu) off.push('the menu went');
        share[`first finger on ${on}, ${late} ms, ${out ? 'out' : 'in'}: ${off.join('; ') || 'same'}`] = !off.length;
      }
      return t.share(share);
    },
  });
}
cases.push({
  name: 'tablet: a finger on a file tab opens it, held on it opens the menu, dragged it moves the tab', kind: 'works',
  async run(t) {
    const skip = only(t); if (skip) return skip; const user = await t.makeUser('twotablet'); await t.admin.from('documents').delete().eq('user_id', user.id); const other = await t.makeDoc(user, { name: 'Other.pdf' }); const w = await begin(t, 'tablet'); const share = {}; const { page, send } = w;
    await t.openDoc(page, other); await t.wait(500);
    const tab = (name) => page.evaluate((n) => { const e = [...document.querySelectorAll('[data-pdf-tab-id]')].find((x) => x.getAttribute('aria-label') === n); const r = e.getBoundingClientRect(); return { x: r.x + 60, y: r.y + r.height / 2, left: r.x, active: e.dataset.tabActive === 'true' }; }, name);
    const menu = () => page.locator('[role=menu]').filter({ visible: true }).count(); let at = 'Fingers.pdf'; let from = 'Other.pdf';
    for (const rest of [30, 120, 200, 300]) { const spot = await tab(at); await send('touchStart', [spot]); await t.wait(rest); await send('touchEnd', []); await t.wait(600); share[`a tap that rests ${rest} ms opens the tab`] = (await tab(at)).active && !await menu(); [at, from] = [from, at]; }
    // The finger leaves in the very moment the tab lifts (160 ms): the drag library then tells nobody. The page's own timer hits it every time.
    for (let i = 0; i < 3; i += 1) {
      const lift = await tab(at);
      await page.evaluate(({ x, y }) => new Promise((done) => {
        const target = document.elementFromPoint(x, y); const touch = new Touch({ identifier: 1, target, clientX: x, clientY: y });
        const send = (type, touches) => target.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches, targetTouches: touches, changedTouches: [touch] }));
        send('touchstart', [touch]); setTimeout(() => { send('touchend', []); done(); }, 160);
      }), lift);
      await t.wait(500); const said = 'a tap that ends as the tab lifts opens it'; const right = (await tab(at)).active; share[said] = share[said] !== false && right; if (right) [at, from] = [from, at];
    }
    const spot = await tab(at); await send('touchStart', [spot]); await t.wait(650); await send('touchEnd', []); await t.wait(700); share['held for 650 ms, the menu is up and stays'] = await menu() > 0; await t.key(page, 'Escape', 400); share['Escape shuts it'] = !await menu();
    const a = await tab('Fingers.pdf'); const b = await tab('Other.pdf'); await send('touchStart', [a]); await t.wait(220); for (let i = 1; i <= 8; i += 1) { await send('touchMove', [{ x: a.x + (b.x - a.x) * i / 8, y: a.y }]); await t.wait(30); } await send('touchEnd', []); await t.wait(600);
    const c = await tab('Fingers.pdf'); const d = await tab('Other.pdf'); share['a drag swaps the two'] = (a.left < b.left) !== (c.left < d.left) && !await menu();
    return t.share(share);
  },
});
const PARTS = ['One', 'Two', 'Three'].map((name, i) => ({ id: `m${i}`, name: `Module ${name}`, categories: [{ id: `c${i}`, name: 'Doors', checklist: [{ id: `i${i}`, text: 'Closer fitted' }] }] }));
const rests = (t, send) => async (spot, ms) => { await send('touchStart', [spot]); await t.wait(ms); await send('touchEnd', []); await t.wait(700); };
const middle = (page, css, n = 0) => page.locator(css).filter({ visible: true }).nth(n).boundingBox().then((b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 }));
const MENU = '[role=menu]';
cases.push({
  name: 'tablet: a finger that rests on a page picture or a template’s module tab still does what a tap does', kind: 'works',
  async run(t) {
    const skip = only(t); if (skip) return skip; const user = await t.makeUser('twotablet'); await t.admin.from('templates').delete().eq('user_id', user.id); await t.rows('template', t.admin.from('templates').insert({ user_id: user.id, name: 'Tabs', config: { id: 't1', name: 'Tabs', spaces: PARTS, modules: PARTS } }));
    const w = await begin(t, 'tablet'); const { page, send } = w; const share = {}; const rest = rests(t, send); const menu = () => page.locator(MENU).filter({ visible: true }).count();
    await t.button(page, 'Pages').click(); await t.wait(900); const now = () => page.evaluate(() => document.querySelector('[data-page-card].is-active')?.dataset.pageNumber);
    for (const [ms, n] of [[60, 1], [340, 2], [340, 0]]) { await rest(await middle(page, '[data-page-card]', n), ms); share[`a page picture, ${ms} ms, goes to page ${n + 1} (${await now()})`] = await now() === String(n + 1) && !await menu(); }
    await rest(await middle(page, '[data-page-card]', 1), 700); share['a page picture held shows its menu'] = await menu() > 0;
    await t.key(page, 'Escape', 300); await page.getByText('Home', { exact: true }).filter({ visible: true }).first().click(); await t.homeReady(page); await t.button(page, /^Templates/).first().click(); await t.wait(1200); const on = () => page.evaluate(() => [...document.querySelectorAll('[data-module-tab-id]')].findIndex((e) => e.querySelector('button[aria-current]')));
    for (const [ms, n] of [[60, 1], [200, 2], [300, 0]]) { await rest(await middle(page, '[data-module-tab-id] button', n), ms); share[`a module tab, ${ms} ms, opens module ${n + 1} (${await on() + 1})`] = await on() === n && !await menu(); }
    await rest(await middle(page, '[data-module-tab-id] button', 1), 700); share['a module tab held shows its menu'] = await menu() > 0; return t.share(share);
  },
}, {
  name: 'phone: a finger that rests on a module tab in Survey picks the module', kind: 'works',
  async run(t) {
    const skip = only(t); if (skip) return skip; const user = await t.makeUser('twophone'); await t.admin.from('templates').delete().eq('user_id', user.id); await t.rows('template', t.admin.from('templates').insert({ user_id: user.id, name: 'Tabs', config: { id: 't1', name: 'Tabs', spaces: PARTS, modules: PARTS } }));
    const { page, send } = await begin(t, 'phone'); const rest = rests(t, send); const share = {}; await t.button(page, 'Open survey').tap(); await t.wait(1500); const pick = page.getByText('Tabs', { exact: true }).filter({ visible: true }); if (await pick.count()) { await pick.last().tap(); await t.wait(1800); }
    const on = () => page.evaluate(() => [...document.querySelectorAll('[data-phone-module-tabs] [role=tab]')].findIndex((e) => e.getAttribute('aria-selected') === 'true'));
    for (const [ms, n] of [[60, 1], [200, 0], [320, 1], [600, 0]]) { await rest(await middle(page, '[data-phone-module-tabs] [role=tab]', n), ms); share[`${ms} ms picks module ${n + 1} (${await on() + 1})`] = await on() === n; }
    return t.share(share);
  },
});
cases.push({
  name: 'tablet: a finger held on a row in a side panel opens the menu a right click opens', kind: 'works',
  async run(t) {
    const skip = only(t); if (skip) return skip; const user = await t.makeUser('twotablet'); await t.admin.from('templates').delete().eq('user_id', user.id);
    await t.rows('template', t.admin.from('templates').insert({ user_id: user.id, name: 'Tabs', config: { id: 't1', name: 'Tabs', spaces: PARTS, modules: PARTS } }));
    const { page, send } = await begin(t, 'tablet'); const rest = rests(t, send); const share = {};
    await t.draw(page, 'r', [0.2, 0.2, 0.3, 0.3]); await t.idle(page);
    const menu = () => page.evaluate(() => [...document.querySelectorAll('[role=menu]')].filter((e) => e.getBoundingClientRect().width > 2 && e.checkVisibility({ opacityProperty: true })).map((e) => [...e.querySelectorAll('[role^=menuitem]')].map((x) => x.innerText.trim()).join(', '))[0] || '');
    const row = async (what, css, spot = [0.5, 0.5]) => {
      const box = await page.locator(css).filter({ visible: true }).first().boundingBox({ timeout: 4000 }).catch(() => null); if (!box) { share[`${what}: a row to hold`] = false; return; }
      const at = { x: box.x + box.width * spot[0], y: box.y + box.height * spot[1] }; await page.mouse.click(at.x, at.y, { button: 'right' }); await t.wait(400); const mouse = await menu(); await t.key(page, 'Escape', 400); await page.mouse.move(700, 790);
      await rest(at, 700); const finger = await menu(); share[`${what}: a finger’s menu is the mouse’s (${mouse || 'none'} / ${finger || 'none'})`] = Boolean(mouse) && finger === mouse; if (finger) await t.key(page, 'Escape', 400);
      await send('touchStart', [at]); await t.wait(60); for (let i = 1; i <= 6; i += 1) { await send('touchMove', [{ x: at.x, y: at.y + i * 6 }]); await t.wait(20); } await t.wait(500); share[`${what}: a finger that moves opens no menu`] = !await menu(); await send('touchEnd', []); await t.wait(300);
    };
    await t.button(page, 'Annotations').click(); await t.wait(700); await row('a mark', '.markups-panel__row');
    await t.button(page, 'Layers').click(); await t.wait(700); await row('a layer', '.layers-row');
    await t.button(page, 'Bookmarks').click(); await t.wait(500); await t.button(page, 'Add bookmark').click(); await t.wait(300); await page.keyboard.type('Plan'); await page.keyboard.press('Enter'); await t.wait(700); await row('a bookmark', '[data-bookmark-drag-row]');
    await t.button(page, 'Spaces').click(); await t.wait(500); await t.button(page, 'Create space').click(); await t.wait(500); await page.keyboard.type('Lobby'); await page.keyboard.press('Enter'); await t.wait(900); await row('a Space', '.space-card__head', [0.8, 0.5]);
    await t.button(page, 'Survey').click(); await t.wait(1200); if (await page.getByText('Choose a survey template', { exact: true }).isVisible().catch(() => false)) { await page.getByText('Tabs', { exact: true }).filter({ visible: true }).last().click(); await t.wait(1500); }
    await row('a Category in Survey', '.survey-marker-category-row', [0.6, 0.5]); return t.share(share);
  },
});
cases.push({
  name: 'tablet: a finger held on a row in Home opens the menu a right click opens', kind: 'works',
  async run(t) {
    const user = await t.makeUser('holdhome'); for (const table of ['documents', 'projects', 'templates']) await t.admin.from(table).delete().eq('user_id', user.id);
    const project = await t.makeProject(user, 'Alpha'); await t.makeDoc(user, { name: 'Held.pdf', projectId: project });
    await t.rows('template', t.admin.from('templates').insert({ user_id: user.id, name: 'Tabs', config: { id: 't1', name: 'Tabs', spaces: PARTS, modules: PARTS } }));
    const page = await t.openWindow({ user, width: 1180, height: 820, context: { hasTouch: true, isMobile: true, deviceScaleFactor: 1 } }); await t.homeReady(page); await t.wait(500); const share = {};
    const cdp = await page.context().newCDPSession(page); const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points }); const rest = rests(t, send);
    const menu = () => page.evaluate(() => [...document.querySelectorAll('[role=menu]')].filter((e) => e.getBoundingClientRect().width > 2 && e.checkVisibility({ opacityProperty: true })).map((e) => [...e.querySelectorAll('[role^=menuitem]')].map((x) => x.innerText.trim()).join(', '))[0] || '');
    const row = async (what, find) => {
      const box = await find.filter({ visible: true }).first().boundingBox({ timeout: 4000 }).catch(() => null); if (!box) { share[`${what}: a row to hold`] = false; return; }
      const at = { x: box.x + Math.min(box.width / 2, 120), y: box.y + box.height / 2 }; await page.mouse.click(at.x, at.y, { button: 'right' }); await t.wait(400); const mouse = await menu(); await t.key(page, 'Escape', 400); await page.mouse.move(1170, 810);
      await rest(at, 620); const finger = await menu(); share[`${what}: a finger’s menu is the mouse’s (${mouse || 'none'} / ${finger || 'none'})`] = Boolean(mouse) && finger === mouse; if (finger) await t.key(page, 'Escape', 400);
    };
    const words = (text) => page.getByText(text, { exact: true });
    await row('a document', page.locator('[data-document-id]')); await t.button(page, /^Projects/).click(); await t.wait(800); await row('a project', page.locator('[data-project-id]'));
    await words('Alpha').filter({ visible: true }).first().click(); await t.wait(800); await row('a file in a project', words('Held.pdf'));
    await t.button(page, /^Templates/).click(); await t.wait(800); await row('a template', words('Tabs')); await words('Tabs').filter({ visible: true }).first().click(); await t.wait(800); await row('a Category', page.locator('.tpl-cat-row')); return t.share(share);
  },
});
// Every tool with a finger and no keyboard: picked from the bar, drawn, picked on the page, deleted from its bar, brought back.
const BOX = [[0.3, 0.3], [0.5, 0.3], [0.5, 0.42]];
const byTouch = (t, page) => {
  const touch = async ([x, y]) => { const q = await t.at(page, x, y); await page.mouse.click(q.x, q.y); await t.wait(300); };
  const twice = async ([x, y]) => { const q = await t.at(page, x, y); await page.mouse.dblclick(q.x, q.y); await t.wait(400); };
  const pull = async () => t.drag(page, await t.at(page, 0.3, 0.3), await t.at(page, 0.5, 0.42)); const type = async () => { await pull(); await page.keyboard.type('Words'); };
  const shut = async () => { for (const q of [...BOX, BOX[0]]) await touch(q); }; const open = async () => { await touch(BOX[0]); await touch(BOX[1]); await twice(BOX[2]); };
  return {
    Pen: ['Draw', pull], Highlighter: ['Draw', pull], Rectangle: ['Shapes', pull], Ellipse: ['Shapes', pull], Cloud: ['Shapes', pull], Line: ['Shapes', pull], Arrow: ['Shapes', pull], Polygon: ['Shapes', shut], Polyline: ['Shapes', open],
    Text: ['Text', type], Callout: ['Text', type], Length: ['Measure', pull], Polylength: ['Measure', open], Perimeter: ['Measure', shut], Area: ['Measure', shut], Angle: ['Measure', async () => { for (const q of [[0.3, 0.3], [0.4, 0.4], [0.5, 0.3]]) await touch(q); }], Counter: ['Measure', () => touch([0.4, 0.36])],
  };
};
for (const names of [['Pen', 'Highlighter', 'Rectangle', 'Ellipse', 'Cloud', 'Line'], ['Arrow', 'Polygon', 'Polyline', 'Text', 'Callout', 'Length'], ['Polylength', 'Perimeter', 'Area', 'Angle', 'Counter']]) cases.push({
  name: `tablet, no keyboard: ${names.join(', ')}: drawn, picked, deleted and brought back by finger`, kind: 'works',
  async run(t) {
    const skip = only(t); if (skip) return skip; const user = await t.makeUser(`touchkinds${names.length}${names[0].toLowerCase()}`); const doc = await t.makeDoc(user, { name: `Touch ${Date.now() % 1e6}.pdf` });
    const page = await t.openWindow({ user, ...TABLET }); await t.openDoc(page, doc); await byFinger(t, page); const tools = byTouch(t, page); const share = {}; const count = async () => (await t.marks(page)).length;
    const tap = async (b) => { const q = await b.boundingBox({ timeout: 3000 }); await page.mouse.click(q.x + q.width / 2, q.y + q.height / 2); await t.wait(350); };
    const picked = () => page.evaluate(() => [...document.querySelectorAll('[data-selection-quick-bar] button')].filter((e) => e.checkVisibility({ opacityProperty: true })).length > 3);
    for (const name of names) {
      const [group, draw] = tools[name]; const before = await count(); if (group === 'Text' || !await t.button(page, name).count()) await tap(t.button(page, group));
      const all = page.getByRole('button', { name, exact: true }).filter({ visible: true }); await tap(name === 'Text' ? all.last() : all.first()); await draw(); await t.wait(300); await tap(t.button(page, 'Rectangle Select')); await t.wait(400);
      const made = await count() - before; if (made !== (name === 'Callout' ? 2 : 1)) { // a Callout is its box and its line
         share[`${name}: one mark is made (${made})`] = false; continue; }
      for (const q of [[0.4, 0.36], [0.4, 0.3], [0.5, 0.36], [0.31, 0.31], [0.35, 0.33], [0.45, 0.39], [0.55, 0.43]]) { if (await picked()) break; const o = await t.at(page, ...q); await page.mouse.click(o.x, o.y); await t.wait(650); }
      if (!await picked()) { share[`${name}: a tap picks it`] = false; continue; } const bin = page.locator('[data-selection-quick-bar] button[aria-label^="Delete"]').filter({ visible: true }).first();
      if (!await bin.count()) { share[`${name}: Delete is on its bar`] = false; continue; } await tap(bin); await t.wait(300); share[`${name}: Delete takes it away`] = await count() === before;
      await tap(t.button(page, 'Undo')); await t.wait(400); share[`${name}: Undo brings it back`] = await count() === before + made; await tap(t.button(page, 'Redo')); await t.wait(400); share[`${name}: Redo takes it away`] = await count() === before;
    }
    return t.share(share);
  },
});
export default cases;
