// The internet drops: go on working, keep it, send it later.
const start = async (t, name, options = {}) => {
  const user = await t.makeUser('offline'); const doc = await t.makeDoc(user, { name: `Off ${name} ${Date.now() % 1e6}.pdf` });
  const page = await t.openWindow({ user, cache: true, ...options });
  if (options.keep) { await row(page, doc).click({ button: 'right' }); await page.getByText(/^Make available offline/).filter({ visible: true }).first().click(); await t.wait(3500); }
  await t.openDoc(page, doc); return { user, doc, page };
};
const row = (page, doc) => page.getByText(doc.name, { exact: true }).filter({ visible: true }).first();
// Each box opens with the server 1.5 s away, and the person types at once: every letter must land in it.
const press = (t, page, name) => t.button(page, name).first().click({ timeout: 4000 });
const menuRow = async (t, page, name) => { await t.wait(200); await page.getByRole('menuitem').filter({ hasText: name }).filter({ visible: true }).first().click({ timeout: 3000 }); };
const pickMark = async (t, page) => { await t.draw(page, 'r', [0.3, 0.3, 0.45, 0.42]); await t.key(page, 'v', 60); const p = await t.at(page, 0.3, 0.36); await page.mouse.click(p.x, p.y); await t.wait(150); return p; };
const panelThen = (panel, name) => async (t, page) => { await press(t, page, panel); await t.wait(300); await press(t, page, name); };
const markRow = (name) => async (t, page) => { const p = await pickMark(t, page); await page.mouse.click(p.x, p.y, { button: 'right' }); await menuRow(t, page, name); };
const homeMenu = (tab, thing, name) => async (t, page) => { await press(t, page, tab); await t.wait(300); await page.getByText(thing, { exact: true }).filter({ visible: true }).first().click({ button: 'right' }); await menuRow(t, page, name); };
const BOXES = {
  'in Home': {
    'search': async (t, page) => { await page.getByPlaceholder(/Search/).filter({ visible: true }).first().click(); },
    'rename a file': homeMenu(/^Documents/, 'Type.pdf', 'Rename'), 'add a label': homeMenu(/^Documents/, 'Type.pdf', 'Add label'),
    'new project': panelThen(/^Projects/, 'New project'), 'rename a project': async (t, page) => { await press(t, page, /^Projects/); await t.wait(300); await page.getByText('Tower', { exact: true }).filter({ visible: true }).last().click({ button: 'right' }); await menuRow(t, page, 'Rename'); },
    'new template': panelThen(/^Templates/, /New template/),
  },
  'in a side panel': {
    'search text, its button': (t, page) => press(t, page, 'Search text'), 'search text, Ctrl+F': (t, page) => page.keyboard.press('Control+f'),
    'bookmark': panelThen('Bookmarks', 'Add bookmark'), 'space': panelThen('Spaces', 'Create space'), 'layer': panelThen('Layers', /(New|Add|Create) layer/),
  },
  'over the page': {
    'a comment on a mark': async (t, page) => { await pickMark(t, page); await page.locator('[data-selection-quick-bar]').getByRole('button', { name: /comment/i }).first().click(); },
    'a page comment': async (t, page) => { await page.keyboard.press('Shift+N'); const p = await t.at(page, 0.3, 0.6); await page.mouse.click(p.x, p.y); },
    'a mark’s note': markRow('Edit note'), 'a mark’s subject': markRow('Edit subject'),
    'a text box': (t, page) => t.draw(page, 't', [0.3, 0.6, 0.5, 0.7]), 'a callout': (t, page) => t.draw(page, 'q', [0.6, 0.6, 0.7, 0.7]),
  },
};
const typedAt = (page, word) => page.evaluate((w) => [...document.querySelectorAll('input, textarea, [contenteditable]')].some((e) => e.checkVisibility() && [w, `${w}.pdf`].includes((e.value ?? e.innerText).trim())), word);

export default [
  ...Object.entries(BOXES).map(([where, boxes], part) => ({
    name: `a slow server: each box ${where} keeps the first letter typed`, kind: 'works',
    async run(t) {
      const user = await t.makeUser(`typing${part}`); if (part === 0) await t.makeProject(user, 'Tower'); const doc = await t.makeDoc(user, { name: 'Type.pdf', pdf: await t.plainPdf(2) });
      const page = await t.openWindow({ user, width: 1440, height: 900 }); await page.context().route(/(rest|storage|functions|auth)\/v1\//, async (r) => { await t.wait(1500); await r.continue().catch(() => {}); }); const checks = {}; let n = 0;
      if (part === 0) { await page.goto(t.BASE); await t.homeReady(page); await t.wait(1500); }
      for (const [name, open] of Object.entries(boxes)) {
        n += 1; const word = `Quick ${n}`;
        if (part) { await page.evaluate(() => { for (const key of Object.keys(localStorage)) if (/surveyTypedWords_|[Ss]idebar|[Pp]anel/.test(key)) localStorage.removeItem(key); }).catch(() => {}); await t.openDoc(page, doc); await t.wait(1800); }
        try { await open(t, page); } catch { checks[`${name}: opens`] = false; await t.picture?.(page, name); await t.idle(page); continue; }
        await t.wait(60); await page.keyboard.type(word, { delay: 25 });
        const first = await typedAt(page, word); await t.wait(2500); checks[name] = first && await typedAt(page, word);
        await t.key(page, 'Escape', 200); await t.key(page, 'Escape', 200);
        if (part === 0) await page.getByPlaceholder(/Search/).filter({ visible: true }).first().fill('');
      }
      return t.share(checks);
    },
  })),
  {
    name: 'marks made offline stay after a reload and reach the server once', kind: 'works',
    async run(t) {
      const { page, doc, user } = await start(t, 'marks', { keep: true }); const checks = {}; await t.draw(page, 'r', [0.1, 0.1, 0.2, 0.2]); await t.settled(doc);
      await t.goOffline(page); await t.wait(500); await t.draw(page, 'o', [0.3, 0.1, 0.4, 0.2]); await t.draw(page, 'p', [0.5, 0.1, 0.6, 0.2]); await t.idle(page); await t.wait(800);
      const before = await t.marks(page); checks['three on the page'] = before.length === 3;
      await page.reload(); const back = await t.drawn(page, 2500).then(() => true, () => false); checks['opens again offline'] = back;
      if (back) checks['same marks offline'] = t.sameMarks(await t.marks(page), before);
      await page.context().setOffline(false); await t.wait(7000);
      const other = await t.openWindow({ user }); await t.openDoc(other, doc); await t.wait(1500); checks['same marks in another window'] = t.sameMarks(await t.marks(other), before);
      return t.share(checks);
    },
  },
  {
    name: 'windows opened for the first time offline work or say why', kind: 'works',
    async run(t) {
      const { page } = await start(t, 'late'); await t.wait(2500); await page.context().setOffline(true); await t.wait(400); const checks = {};
      const open = { Layers: ['Layers'], Library: ['Library'], Comments: ['Comments'], History: ['History'], Spaces: ['Spaces'], Bookmarks: ['Bookmarks'], 'Keyboard shortcuts': ['Keyboard shortcuts'], 'Share window': ['Share or export', /^Invite people/], 'Export window': ['Share or export', /^Export PDF/], Settings: ['Open account menu', /Settings/] };
      for (const [name, [first, item]] of Object.entries(open)) {
        await page.keyboard.press('Escape'); await t.wait(250); let ok = true;
        try { await t.button(page, first).click(); await t.wait(500); if (item) { await page.getByRole('menuitem', { name: item }).filter({ visible: true }).first().click(); await t.wait(900); } } catch { ok = false; }
        const state = await page.evaluate(() => ({ crash: /Something went wrong|error code/i.test(document.body.innerText), page: !!document.querySelector('.survey-pdfjs-page-canvas') }));
        checks[name] = ok && !state.crash && state.page && !page.faults.length; page.faults.length = 0;
      }
      return t.share(checks);
    },
  },
  {
    name: 'the app and a kept document start with no internet', kind: 'works',
    async run(t) {
      const { page, doc } = await start(t, 'start', { keep: true }); await t.draw(page, 'r', [0.1, 0.1, 0.2, 0.2]); await t.settled(doc); await t.wait(2500);
      await t.goOffline(page); await page.goto('/', { waitUntil: 'domcontentloaded' }); const checks = {};
      checks['the file comes back by itself'] = await t.drawn(page, 2500).then(() => true, () => false); checks['its mark shows'] = ((await t.marks(page).catch(() => [])) || []).length === 1;
      await page.getByText('Home', { exact: true }).filter({ visible: true }).first().click(); checks['Home lists it'] = await t.button(page, 'New / Import').waitFor().then(() => row(page, doc).waitFor({ timeout: 6000 })).then(() => true, () => false);
      await row(page, doc).dblclick().catch(() => {}); checks['it opens from Home'] = await t.drawn(page, 1500).then(() => true, () => false);
      await t.picture(page, 'offline-start'); return t.share(checks);
    },
  },
  {
    name: 'a slow server: nothing lost, nothing twice', kind: 'works',
    async run(t) {
      const { page, doc, user } = await start(t, 'slow', { cache: false }); await page.context().route(/rest\/v1\//, async (r) => { await t.wait(1500); await r.continue().catch(() => {}); });
      for (let i = 0; i < 6; i += 1) await t.draw(page, 'r', [0.08 + i * 0.14, 0.2, 0.18 + i * 0.14, 0.3]);
      await t.key(page, 'Control+z', 400); await t.key(page, 'Control+z', 400); await t.key(page, 'Control+Shift+Z', 400); await t.idle(page); const here = await t.marks(page);
      await t.wait(9000); const other = await t.openWindow({ user }); await t.openDoc(other, doc); await t.wait(1500);
      return t.share({ 'five here': here.length === 5, 'same in another window': t.sameMarks(await t.marks(other), here) });
    },
  },
  ...[['delete', 'cut', 'duplicate', 'lock'], ['nudge', 'recolour', 'resize', 'drag two'], ['group', 'menu', 'comment', 'undo']].map((acts, part) => ({
    name: `a mark used before the server has its first save: ${acts.join(', ')}`, kind: 'works',
    async run(t) {
      const { page, doc, user } = await start(t, `fresh${part}`, { cache: false }); await page.context().route(/rest\/v1\//, async (r) => { await t.wait(1500); await r.continue().catch(() => {}); }); const checks = {};
      const box = [0.3, 0.3, 0.45, 0.42]; const two = [0.5, 0.3, 0.62, 0.42]; const seen = () => t.marks(page); const row = async (name) => { const p = await t.at(page, box[0], 0.36); await page.mouse.click(p.x, p.y, { button: 'right' }); await t.wait(250); await page.getByRole('menuitem', { name, exact: true }).first().click({ timeout: 3000 }); };
      const pick = async () => { await t.key(page, 'v', 60); const p = await t.at(page, box[0], 0.36); await page.mouse.click(p.x, p.y); await t.wait(120); };
      const empty = async () => { await t.idle(page); await t.key(page, 'Control+a', 200); await t.key(page, 'Delete', 300); await t.idle(page); await t.until(async () => (await seen()).length === 0, 4000); };
      const left = async (n) => { await t.wait(4200); return (await seen()).length === n; };
      for (const act of acts) {
        await t.draw(page, 'r', box); if (['drag two', 'group'].includes(act)) await t.draw(page, 'o', two); const was = await seen();
        if (act === 'delete') { await pick(); await t.key(page, 'Delete', 100); checks[act] = await left(0); }
        if (act === 'cut') { await pick(); await t.key(page, 'Control+x', 300); await t.wait(1500); const gone = (await seen()).length === 0; await t.key(page, 'Control+v', 300); checks[act] = gone && await left(1); }
        if (act === 'duplicate') { await pick(); await t.key(page, 'Control+d', 100); checks[act] = await left(2); }
        if (act === 'lock') { await row('Lock'); await t.wait(4200); await t.key(page, 'Control+a', 200); await t.key(page, 'Delete', 300); checks[act] = (await seen()).length === 1; await t.idle(page); await row('Unlock'); await t.wait(300); }
        if (act === 'nudge') { await pick(); for (let n = 0; n < 5; n += 1) await t.key(page, 'Shift+ArrowRight', 60); await t.wait(4200); checks[act] = (await seen()).length === 1 && !t.sameMarks(await seen(), was); const now = await seen(); await t.wait(1500); checks[`${act}: stays`] = t.sameMarks(await seen(), now); }
        if (act === 'recolour') { await pick(); const c = page.locator('[data-selection-quick-bar] button').filter({ visible: true }).first(); await c.click(); await t.wait(4200); const card = await page.evaluate(() => Boolean([...document.querySelectorAll('[role=dialog],[data-colour-card],[role=menu],[class*=popover]')].find((e) => e.checkVisibility()))); checks[`${act}: its card stays open while the save lands`] = card; }
        if (act === 'resize') { await pick(); const g = await page.locator('[data-resize-handle]').filter({ visible: true }).last().boundingBox(); if (g) await t.drag(page, { x: g.x + g.width / 2, y: g.y + g.height / 2 }, { x: g.x + 60, y: g.y + 50 }); const now = await seen(); await t.wait(4200); checks[act] = !t.sameMarks(now, was) && t.sameMarks(await seen(), now); }
        if (act === 'drag two') { await t.key(page, 'v', 60); await t.key(page, 'Control+a', 200); const p = await t.at(page, box[0], 0.36); await t.drag(page, p, { x: p.x + 70, y: p.y + 60 }); const now = await seen(); await t.wait(4200); checks[act] = now.length === 2 && !t.sameMarks(now, was) && t.sameMarks(await seen(), now); }
        if (act === 'group') { await t.key(page, 'v', 60); await t.key(page, 'Control+a', 200); await row('Group'); await t.wait(4200); await t.idle(page); await pick(); await t.key(page, 'Delete', 300); checks[act] = await left(0); }
        if (act === 'menu') { const p = await t.at(page, box[0], 0.36); await page.mouse.click(p.x, p.y, { button: 'right' }); await t.wait(4200); const del = page.getByRole('menuitem', { name: 'Delete', exact: true }).first(); const open = await del.count(); checks['menu: stays open while the save lands'] = open > 0; if (open) { await del.click(); checks['menu: Delete works after it'] = await left(0); } }
        if (act === 'comment') { await pick(); const c = page.locator('[data-selection-quick-bar]').getByRole('button', { name: /comment/i }).first(); if (await c.count()) { await c.click(); await t.wait(400); await page.keyboard.type('Said early'); await t.wait(4200); checks['comment: its words stay while the save lands'] = await page.evaluate(() => [...document.querySelectorAll('textarea,[contenteditable],input')].some((e) => /Said early/.test(e.value || e.innerText))); await page.keyboard.press('Enter'); await t.wait(4200); checks[act] = /Said early/.test(await page.evaluate(() => document.body.innerText)); } }
        if (act === 'undo') { await t.key(page, 'Control+z', 100); checks[act] = await left(0); }
        await empty();
      }
      await t.draw(page, 'r', box); await pick(); await t.key(page, 'Control+d', 100); await t.idle(page); const here = await seen(); await t.wait(6000);
      const other = await t.openWindow({ user }); await t.openDoc(other, doc); await t.until(async () => t.sameMarks(await t.marks(other), await seen()), 40000).catch(() => {}); checks['the same in another window'] = here.length === 2 && t.sameMarks(await t.marks(other), await seen()); return t.share(checks);
    },
  })),
  {
    name: 'a company network that blocks live updates: saved, said so, and the other window’s marks come', kind: 'works',
    async run(t) {
      const user = await t.makeUser('nolive'); const doc = await t.makeDoc(user, { name: 'No live.pdf' }); const page = await t.openWindow({ user }); await page.context().routeWebSocket(/realtime/, (ws) => ws.close({ code: 1011 }));
      await t.openDoc(page, doc); const checks = {}; const upToDate = (ms) => page.getByLabel(/^Up to date/).filter({ visible: true }).first().waitFor({ timeout: ms }).then(() => true, () => false);
      checks['opened: Up to date within 6 s'] = await upToDate(6000); await t.draw(page, 'r', [0.1, 0.1, 0.3, 0.2]); await t.idle(page); await t.wait(1500); checks['a mark: Up to date within 5 s'] = await upToDate(3500); checks['the server has it'] = await t.settled(doc).then(() => true, () => false);
      const other = await t.openWindow({ user }); await t.openDoc(other, doc); checks['the other window shows it'] = (await t.marks(other)).length === 1; await t.draw(other, 'o', [0.5, 0.1, 0.7, 0.2]); await t.idle(other);
      const until = Date.now() + 25000; while (Date.now() < until && (await t.marks(page)).length < 2) await t.wait(500); checks['the other window’s mark comes in'] = (await t.marks(page)).length === 2; checks['and nothing says it is not saved'] = await upToDate(6000);
      return t.share(checks);
    },
  },
  {
    name: 'two windows on a network that blocks live updates: marks and comments of each come to the other', kind: 'works',
    async run(t) {
      const user = await t.makeUser('nolive2'); const doc = await t.makeDoc(user, { name: 'No live twice.pdf' }); const checks = {};
      const blocked = async () => { const page = await t.openWindow({ user }); await page.context().routeWebSocket(/realtime/, (ws) => ws.close({ code: 1011 })); await t.openDoc(page, doc); return page; };
      const [one, two] = await Promise.all([blocked(), blocked()]); await t.wait(6000);
      for (const [n, from, to] of [[1, two, one], [2, one, two]]) { await t.draw(from, 'r', [0.1, 0.2 * n, 0.3, 0.2 * n + 0.1]); await t.idle(from); await t.until(async () => (await t.marks(to)).length === n, 26000); checks[`mark ${n} comes in`] = (await t.marks(to)).length === n; }
      const comment = async (page) => page.locator('[data-page-pin-anchor]').count(); await two.keyboard.press('Shift+N'); const at = await t.at(two, 0.6, 0.5); await two.mouse.click(at.x, at.y); await t.wait(500); await two.keyboard.type('Check this'); await two.keyboard.press('Control+Enter');
      await t.until(async () => (await comment(one)) === 1, 30000); checks['a comment comes in'] = (await comment(one)) === 1;
      checks['both say Up to date'] = (await Promise.all([one, two].map((page) => page.getByLabel(/^Up to date/).filter({ visible: true }).first().waitFor({ timeout: 6000 }).then(() => true, () => false)))).every(Boolean);
      return t.share(checks);
    },
  },
  {
    name: 'a company web filter holds back the files: said so, a kept document opens, and its copy stays', kind: 'works',
    async run(t) {
      const user = await t.makeUser('filter'); const doc = await t.makeDoc(user, { name: `Filtered ${Date.now() % 1e6}.pdf` }); const kept = await t.makeDoc(user, { name: `Kept ${Date.now() % 1e6}.pdf` }); const checks = {};
      const page = await t.openWindow({ user, cache: true }); await row(page, kept).click({ button: 'right' }); await page.getByText(/^Make available offline/).filter({ visible: true }).first().click(); await t.wait(3500);
      const files = (u) => /storage\/v1/.test(u.pathname); const card = () => page.locator('.pdf-open-failure-room').innerText().catch(() => '');
      for (const status of [403, 200]) {
        await page.context().route(files, (r) => r.fulfill({ status, contentType: 'text/html', headers: { 'access-control-allow-origin': '*' }, body: '<html>Blocked by your company</html>' })); await page.reload(); await row(page, doc).waitFor();
        await row(page, doc).dblclick(); await t.until(async () => /Couldn’t open/.test(await card()), 12000); checks[`${status}: says the network may be blocking it`] = /network may be blocking/.test(await card());
        await page.getByRole('button', { name: 'Back to documents' }).click(); await t.openDoc(page, kept).catch(() => {}); checks[`${status}: the kept one opens`] = await page.locator('.survey-pdfjs-page-div canvas').first().isVisible().catch(() => false);
        await page.context().unroute(files); await t.button(page, /^Home/).click(); await row(page, doc).waitFor();
      }
      await page.context().setOffline(true); await t.wait(500); await row(page, kept).dblclick(); await t.wait(3000); checks['still kept with no signal'] = await page.locator('.survey-pdfjs-page-div canvas').first().isVisible().catch(() => false);
      return t.share(checks);
    },
  },
  {
    name: 'five quick undos and five quick redos on a slow server', kind: 'works',
    async run(t) {
      const { page, doc, user } = await start(t, 'quick', { cache: false }); await page.context().route(/rest\/v1\//, async (r) => { await t.wait(1500); await r.continue().catch(() => {}); });
      for (let i = 0; i < 6; i += 1) await t.draw(page, 'r', [0.08 + i * 0.14, 0.2, 0.18 + i * 0.14, 0.3]);
      const count = async (n) => { await t.until(async () => (await t.marks(page)).length === n, 3000); return (await t.marks(page)).length; }; const checks = {};
      for (let i = 0; i < 5; i += 1) await page.keyboard.press('Control+z'); const one = await count(1); checks[`one left (${one})`] = one === 1;
      for (let i = 0; i < 5; i += 1) await page.keyboard.press('Control+Shift+Z'); const six = await count(6); checks[`six again (${six})`] = six === 6;
      for (let i = 0; i < 5; i += 1) await page.keyboard.press('Control+z'); await count(1); await t.wait(9000); checks['still one'] = (await t.marks(page)).length === 1;
      const other = await t.openWindow({ user }); await t.openDoc(other, doc); /* each step is sent in its turn, 1.5 s apart here */ let since = null; /* it passes through one mark on the way: the same for 6 s means it is done */ await t.until(async () => { since = t.sameMarks(await t.marks(other), await t.marks(page)) ? since || Date.now() : null; return since && Date.now() - since > 6000; }, 60000); checks['one in another window'] = t.sameMarks(await t.marks(other), await t.marks(page)); return t.share(checks);
    },
  },
  {
    name: 'the start with the files kept on the computer', kind: 'speed',
    async run(t) {
      const { page } = await start(t, 'speed'); await t.wait(2500); await t.goOffline(page); const s = Date.now(); await page.goto('/').catch(() => {}); await page.getByText('Home', { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 20000 }); return t.fast(Date.now() - s, 1500, 5000);
    },
  },
];
