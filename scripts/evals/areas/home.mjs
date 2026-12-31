// The list of files: names, moves, archive, search, big lists.
const row = (page, name) => page.locator('.documents-ledger-row').filter({ has: page.getByText(name, { exact: true }) }).first();
const act = async (t, page, name, item) => { await row(page, name).click({ button: 'right', position: { x: 160, y: 12 } }); await t.wait(300); await page.getByRole('menuitem', { name: item, exact: true }).filter({ visible: true }).first().click(); await t.wait(700); };
const fresh = async (t, key) => { const user = await t.makeUser(key); await t.admin.from('documents').delete().eq('user_id', user.id); return user; };
const names = (page) => page.locator('.documents-ledger-row').evaluateAll((l) => l.map((e) => e.innerText.split('\n')[0]));
export default [
  {
    name: 'a project’s photo still on its way when the page goes is sent by the next open', kind: 'works',
    async run(t) {
      const user = await fresh(t, 'home-photo'); const name = `Tower ${Date.now() % 1e6}`; const project = await t.makeProject(user, name); const page = await t.openWindow({ user, width: 1440, height: 900 }); await page.goto(t.BASE); await t.homeReady(page); let slow = true; let held = 0; const checks = {};
      const photos = async () => { await page.getByRole('button', { name: /^Projects/ }).filter({ visible: true }).first().click(); await page.getByText(name, { exact: true }).filter({ visible: true }).first().click(); await page.getByRole('tab', { name: /^Photos/ }).click(); await t.wait(800); };
      await page.context().route(/storage\/v1\/(object|upload)/, async (r) => { if (slow && r.request().method() !== 'GET') { held += 1; await t.wait(15000); await r.abort().catch(() => {}); } else await r.continue().catch(() => {}); });
      await photos(); const png = Buffer.from(await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 800; c.height = 600; const x = c.getContext('2d'); x.fillStyle = '#37c'; x.fillRect(0, 0, 800, 600); return c.toDataURL('image/png').split(',')[1]; }), 'base64');
      await page.locator('[data-photo-input]').setInputFiles({ name: 'wall.png', mimeType: 'image/png', buffer: png }); await t.wait(1500); checks['the photo was on its way'] = held > 0;
      slow = false; await page.reload(); await t.wait(1500); await photos();
      const row = async () => (await t.admin.from('project_photos').select('id').eq('project_id', project)).data?.length === 1;
      checks['it is on the server, once'] = (await t.until(row, 12000)) != null; checks['and in the project'] = (await t.until(() => page.locator('.photo-tile-open').count(), 5000)) != null; await t.picture(page, 'home-project-photo');
      return t.share(checks);
    },
  },
  {
    name: 'rename, duplicate, delete, undo: kept after a reload', kind: 'works',
    async run(t) {
      const user = await fresh(t, 'home'); await t.makeDoc(user, { name: 'First.pdf' }); await t.makeDoc(user, { name: 'Second.pdf' }); const page = await t.openWindow({ user }); const checks = {}; const has = (n) => page.getByText(n, { exact: true }).filter({ visible: true }).count().then((c) => c > 0);
      await act(t, page, 'First.pdf', 'Rename'); await page.keyboard.press('Control+a'); await page.keyboard.type('Ground floor'); await page.keyboard.press('Enter'); await t.wait(1500); checks.renamed = await has('Ground floor.pdf') || await has('Ground floor'); await page.reload(); await t.homeReady(page); await t.wait(1000); checks['name kept'] = await has('Ground floor.pdf') || await has('Ground floor');
      await act(t, page, 'Second.pdf', 'Duplicate'); checks.copied = (await t.until(async () => (await names(page)).length === 3, 9000)) != null; await act(t, page, 'Second.pdf', 'Delete'); const yes = page.getByRole('dialog').getByRole('button', { name: /^(Delete|Move)/ }).filter({ visible: true }); if (await yes.count()) await yes.last().click(); await t.wait(1200); checks.deleted = !await has('Second.pdf');
      const undo = page.getByRole('button', { name: /^Undo/ }).filter({ visible: true }).first(); if (await undo.count()) await undo.click(); checks['Undo brings it back'] = (await t.until(() => has('Second.pdf'), 6000)) != null; return t.share(checks);
    },
  },
  {
    name: 'the list keeps Project and Labels while the preview is open', kind: 'look',
    async run(t) {
      const user = await fresh(t, 'home-columns'); const project = await t.makeProject(user, `Tower ${Date.now() % 1e6}`); const doc = await t.makeDoc(user, { name: 'Columns.pdf' });
      await t.rows('documents', t.admin.from('documents').update({ project_id: project }).eq('id', doc.id)); await t.rows('document_tags', t.admin.from('document_tags').insert({ user_id: user.id, document_id: doc.id, tag: 'Level 2' })); const checks = {};
      for (const [width, height] of [[1400, 900], [1024, 768]]) { const page = await t.openWindow({ user, width, height }); await t.homeReady(page); await page.reload(); await t.homeReady(page); await t.wait(900); const line = row(page, 'Columns.pdf'); checks[`labels at ${width}`] = await line.getByText('Level 2', { exact: true }).filter({ visible: true }).count() > 0; if (width === 1400) checks[`project at ${width}`] = await line.getByText(/^Tower /).filter({ visible: true }).count() > 0; checks[`name fits at ${width}`] = await line.getByText('Columns.pdf', { exact: true }).evaluate((e) => e.scrollWidth <= e.clientWidth + 1); await t.picture(page, `home-columns-${width}`); await page.context().close(); }
      return t.share(checks);
    },
  },
  {
    name: 'search: finds, says when nothing matches, clears', kind: 'works',
    async run(t) { const user = await fresh(t, 'home-find'); for (const n of ['Roof plan.pdf', 'Door list.pdf', 'Site photo.pdf']) await t.makeDoc(user, { name: n }); const page = await t.openWindow({ user }); await t.wait(800); const f = page.locator('input[placeholder^="Search documents"]').first(); const checks = {}; await f.fill('door'); await t.wait(900); checks.finds = (await names(page)).length === 1; await f.fill('zzqq'); await t.wait(900); const body = await page.evaluate(() => document.body.innerText); checks['says what was searched'] = /You searched for “zzqq”/.test(body); await page.getByRole('button', { name: /Clear search/ }).filter({ visible: true }).first().click(); await t.wait(700); checks['all back'] = (await names(page)).length === 3; return t.share(checks); },
  },
  {
    name: 'after a search, one press picks a file, opens a tab and presses a button', kind: 'works',
    async run(t) {
      const user = await fresh(t, 'home-press'); await t.makeProject(user, `Tower ${Date.now() % 1e6}`); /* with no project there is no search box there */ for (const n of [1, 2, 3]) await t.makeDoc(user, { name: `Found ${n}.pdf` }); const page = await t.openWindow({ user }); await page.goto(t.BASE); await t.homeReady(page); const checks = {}; const go = async (tab) => { await t.button(page, tab).first().click(); await t.wait(600); };
      const find = async (words) => { const box = page.getByPlaceholder(/^Search/).filter({ visible: true }).first(); await box.click(); await box.fill(''); await page.keyboard.type(words); await t.wait(500); }; const has = (locator) => locator.filter({ visible: true }).count().then((c) => c > 0);
      await go(/^Documents/); await find('found'); await row(page, 'Found 2.pdf').click(); await t.wait(400); checks['a file'] = await row(page, 'Found 2.pdf').evaluate((e) => e.classList.contains('is-selected'));
      await find('found'); await go(/^Projects/); checks['a tab'] = await has(page.getByPlaceholder('Search projects'));
      await find('x'); await t.button(page, 'New project').first().click(); await t.wait(500); checks['a button'] = await has(page.getByLabel('Project name'));
      return t.share(checks);
    },
  },
  {
    name: 'a view pressed while Home still loads is the view that opens', kind: 'works',
    async run(t) {
      const user = await fresh(t, 'home-early'); await t.makeDoc(user, { name: 'Early.pdf' }); const page = await t.openWindow({ user }); await page.goto(t.BASE); await t.homeReady(page); const checks = {};
      const fold = page.locator('[data-home-nav]').filter({ visible: true }).first(); if (!await fold.count()) { await page.getByRole('button', { name: /Documents/ }).filter({ visible: true }).first().click(); await t.wait(500); }
      await page.evaluate(() => localStorage.setItem('kalvoe.home.docsNavOpen', '1'));
      for (const view of ['Shared by me', 'Shared with me']) {
        let open; const held = new Promise((ok) => { open = ok; }); const hold = async (route) => { await held; await route.continue().catch(() => {}); };
        await page.route(/rest\/v1\/(documents|rpc)/, hold); await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (/^survey\.(libraryList|home\.extras)/.test(k)) localStorage.removeItem(k); }); await page.reload({ waitUntil: 'commit' });
        const button = page.locator('[data-home-nav]').getByRole('button', { name: new RegExp(view) }).filter({ visible: true }).first(); await button.waitFor({ timeout: 20000 }); const loading = page.locator('.hub-loading-region'); checks[`${view}: pressed while loading`] = await loading.count() > 0;
        await button.click(); await t.wait(200); const picked = () => page.locator('[data-home-nav]').getByRole('button', { name: new RegExp(view) }).filter({ visible: true }).first().evaluate((e) => e.getAttribute('aria-current') || e.getAttribute('aria-pressed') || e.className); checks[`${view}: shows as picked`] = /true|page|active|is-on/.test(await picked());
        open(); await page.unroute(/rest\/v1\/(documents|rpc)/, hold); await loading.waitFor({ state: 'detached', timeout: 20000 }); await t.wait(800); checks[`${view}: opens on it`] = /true|page|active|is-on/.test(await picked()) && !(await names(page)).includes('Early.pdf');
      }
      return t.share(checks);
    },
  },
  {
    name: 'from the address to a list to use', kind: 'speed',
    async run(t) { const user = await t.makeUser('home-many'); await many(t, user); const page = await t.openWindow({ user }); await t.wait(1500); const times = []; for (let i = 0; i < 3; i += 1) { const s = Date.now(); await page.goto('/', { waitUntil: 'commit' }); await page.locator('.documents-ledger-row').first().waitFor({ timeout: 20000 }); times.push(Date.now() - s); await t.wait(500); } return t.fast(t.middle(times), 1200, 5000); },
  },
  {
    name: 'with 300 files: a document from a link is drawn', kind: 'speed',
    async run(t) { const user = await t.makeUser('home-many'); await many(t, user); const doc = await t.makeDoc(user, { name: `Link ${Date.now() % 1e6}.pdf`, pdf: await t.plainPdf(1, 'Sheet') }); const page = await t.openWindow({ user }); await t.wait(1500); const times = []; for (let i = 0; i < 3; i += 1) { const s = Date.now(); await page.goto(`/?docId=${doc.id}`, { waitUntil: 'commit' }); await page.locator('.survey-pdfjs-page-div canvas').filter({ visible: true }).first().waitFor({ timeout: 40000 }); times.push(Date.now() - s); await t.wait(1500); } return t.fast(t.middle(times), 2500, 8000); },
  },
  {
    name: 'a long list is whole when Home comes to the front', kind: 'works',
    async run(t) { const user = await t.makeUser('home-many'); await many(t, user); const doc = await t.makeDoc(user, { name: `Whole ${Date.now() % 1e6}.pdf`, pdf: await t.plainPdf(1, 'Sheet') }); const page = await t.openWindow({ user }); const rows = () => page.locator('.documents-ledger-row').count(); const checks = {}; checks['all rows after a start'] = (await t.until(async () => (await rows()) >= 301, 6000)) != null; await page.goto(`/?docId=${doc.id}`, { waitUntil: 'commit' }); await page.locator('.survey-pdfjs-page-div canvas').filter({ visible: true }).first().waitFor({ timeout: 40000 }); await t.wait(1500); checks['short while the document covers it'] = (await rows()) < 100; await page.getByText('Home', { exact: true }).filter({ visible: true }).first().click(); checks['all rows when Home is back'] = (await t.until(async () => (await rows()) >= 301, 6000)) != null; await page.goto('/?docId=00000000-0000-4000-8000-000000000000', { waitUntil: 'commit' }); checks['all rows when the link leads nowhere'] = (await t.until(async () => (await rows()) >= 301, 12000)) != null; return t.share(checks); },
  },
  {
    name: 'typing in the search over 300 files', kind: 'speed',
    async run(t) { const user = await t.makeUser('home-many'); await many(t, user); const page = await t.openWindow({ user }); await t.wait(1500); const f = page.locator('input[placeholder^="Search documents"]').first(); await f.click(); await page.evaluate(() => { window.__keys = []; new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__keys.push(e.duration))).observe({ type: 'event', durationThreshold: 16, buffered: false }); }); await page.keyboard.type('drawing 12', { delay: 120 }); await t.wait(900); const times = await page.evaluate(() => window.__keys); return t.fast(Math.max(16, ...times), 80, 400); },
  },
  {
    name: 'scrolling 300 files', kind: 'speed',
    async run(t) { const user = await t.makeUser('home-many'); await many(t, user); const page = await t.openWindow({ user }); await t.wait(1500); await page.mouse.move(700, 500); const g = page.evaluate(() => new Promise((ok) => { const gaps = []; let last = performance.now(); const end = last + 1600; const f = (n) => { gaps.push(n - last); last = n; if (n < end) requestAnimationFrame(f); else ok(gaps.slice(1).sort((a, b) => a - b)); }; requestAnimationFrame(f); })); for (let i = 0; i < 40; i += 1) { await page.mouse.wheel(0, 140); await t.wait(28); } const s = await g; return t.fast(s[Math.floor(s.length * 0.95)], 34, 180); },
  },
];
async function many(t, user) { const { count } = await t.admin.from('documents').select('id', { count: 'exact', head: true }).eq('user_id', user.id); if (count >= 300) return; const doc = await t.makeDoc(user, { name: 'Drawing 000.pdf' }); const [one] = await t.rows('doc', t.admin.from('documents').select('*').eq('id', doc.id)); await t.rows('many', t.admin.from('documents').insert(Array.from({ length: 299 }, (_, i) => ({ user_id: user.id, name: `Drawing ${String(i + 1).padStart(3, '0')}.pdf`, file_path: one.file_path.replace(doc.id, crypto.randomUUID()), file_size: one.file_size, page_count: one.page_count, content_sha256: one.content_sha256.slice(0, 58) + String(i).padStart(6, '0') })))); }
