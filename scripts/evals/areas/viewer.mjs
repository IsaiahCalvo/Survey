// Opening, moving round, finding words, and the pages of a set.
import { PDFDocument, StandardFonts } from 'pdf-lib';
const start = async (t, name, pdf = null) => { const user = await t.makeUser('viewer'); const doc = await t.makeDoc(user, { name: `View ${name} ${Date.now() % 1e6}.pdf`, pdf }); const page = await t.openWindow({ user }); return { user, doc, page }; };
const frames = (page, ms) => page.evaluate((time) => new Promise((ok) => { const gaps = []; let last = performance.now(); const end = last + time; const f = (n) => { gaps.push(n - last); last = n; if (n < end) requestAnimationFrame(f); else ok(gaps.slice(1).sort((a, b) => a - b)); }; requestAnimationFrame(f); }), ms);
const p95 = (g) => g[Math.floor(g.length * 0.95)];
const pageMenu = async (t, page, n, item) => { if (!await t.button(page, `Page ${n}`).isVisible().catch(() => false)) { await t.button(page, 'Pages').click(); await t.wait(700); } await t.button(page, `Page ${n}`).click({ button: 'right' }); await t.wait(250); await page.getByRole('menuitem', { name: item, exact: true }).filter({ visible: true }).first().click(); await t.wait(1500); };
const count = (page) => page.evaluate(() => Math.max(0, ...[...document.querySelectorAll('.survey-pdfjs-page-div[data-page-number]')].filter((e) => e.offsetParent).map((e) => +e.dataset.pageNumber)));
const words = (page, n) => page.evaluate((num) => [...document.querySelectorAll(`.survey-pdfjs-page-div[data-page-number="${num}"] .pdfjsTextLayer`)].map((e) => e.textContent).join(' '), n);
const mixedSet = async () => { const pdf = await PDFDocument.create(); const font = await pdf.embedFont(StandardFonts.Helvetica); for (let i = 1; i <= 30; i += 1) pdf.addPage(i % 3 === 0 ? [1224, 792] : i % 5 === 0 ? [400, 600] : [612, 792]).drawText(`Sheet ${i}`, { x: 60, y: 300, size: 60, font }); return Buffer.from(await pdf.save()); };
const reloads = (sets) => async (t) => {
  const user = await t.makeUser('viewer'); const checks = {}; const plain = await t.plainPdf(24); const mixed = await mixedSet();
  const spot = (page) => page.evaluate(() => { const v = [...document.querySelectorAll('[data-viewer-tab]')].find((e) => !e.dataset.tabBehind); const mx = innerWidth / 2; const my = innerHeight / 2; const away = (r) => Math.hypot(Math.max(r.left - mx, 0, mx - r.right), Math.max(r.top - my, 0, my - r.bottom)); const near = [...(v?.querySelectorAll('.survey-pdfjs-page-div[data-page-number]') || [])].map((e) => ({ n: +e.dataset.pageNumber, r: e.getBoundingClientRect() })).sort((a, b) => away(a.r) - away(b.r) || a.n - b.n)[0]; return near ? [near.n, Math.round(near.r.x), Math.round(near.r.y), Math.round(near.r.width)] : null; });
  const one = async ([name, pdf, picks]) => {
    const doc = await t.makeDoc(user, { name: `Layout ${name} ${Date.now() % 1e6}.pdf`, pdf }); const page = await t.openWindow({ user }); await t.openDoc(page, doc); await t.wait(1200);
    const go = async () => { await page.mouse.move(700, 500); const across = picks.includes('Across'); if (picks.includes('Page by page')) for (let i = 0; i < 4; i += 1) { await page.keyboard.press('PageDown'); await t.wait(400); } else for (let i = 0; i < 30; i += 1) { await page.mouse.wheel(across ? 250 : 0, across ? 0 : 250); await t.wait(20); } await t.wait(900); };
    if (picks[0] === 'at the place') await go();
    for (const pick of picks.filter((p) => p !== 'at the place')) { if (pick === 'own zoom') { await page.mouse.move(700, 500); await page.keyboard.down('Control'); for (let i = 0; i < 3; i += 1) { await page.mouse.wheel(0, -60); await t.wait(120); } await page.keyboard.up('Control'); await t.wait(900); continue; } await page.getByRole('button', { name: 'View', exact: true }).filter({ visible: true }).last().click(); await t.wait(400); await page.getByRole('radio', { name: pick, exact: true }).filter({ visible: true }).first().click(); await t.wait(500); await page.keyboard.press('Escape'); await t.wait(700); }
    if (picks[0] !== 'at the place') await go();
    const was = await spot(page); await page.goto('/'); const seen = []; let end = Date.now() + 15000; while (Date.now() < end) { const at = await spot(page).catch(() => null); if (at && !seen.length) end = Date.now() + 3000; if (at && JSON.stringify(at) !== JSON.stringify(seen.at(-1))) seen.push(at); await t.wait(40); }
    checks[`${name}: page ${was} to ${seen.join(' then ') || 'nothing'}`] = was?.[0] > 1 && seen.length === 1 && seen[0].every((n, i) => Math.abs(n - was[i]) <= (i ? 2 : 0)); await page.context().close();
  };
  const all = sets(plain, mixed);
  for (let i = 0; i < all.length; i += 3) await Promise.all(all.slice(i, i + 3).map(one));
  return t.share(checks);
};
export default [
  { name: 'a press on Open to a drawn page', kind: 'speed', async run(t) { const { doc, page } = await start(t, 'open'); const times = []; for (let i = 0; i < 3; i += 1) { await page.goto('/'); await t.homeReady(page); await t.wait(800); const row = page.getByText(doc.name, { exact: true }).filter({ visible: true }).first(); await row.click(); await t.wait(300); const s = Date.now(); await row.dblclick(); await page.locator('.survey-pdfjs-page-div canvas').filter({ visible: true }).first().waitFor({ timeout: 20000 }); times.push(Date.now() - s); } return t.fast(t.middle(times), 900, 4000); } },
  // The start's drawing of the last screen (rail-paint.js) must go once the document is up.
  { name: 'after a reload the page stands where it was, in every page layout', kind: 'works', run: reloads((plain, mixed) => [['Single', plain, []], ['Double', plain, ['Double']], ['Cover', plain, ['Cover']], ['Grid', plain, ['Grid']], ['Across', plain, ['Across']], ['Double, across', plain, ['Double', 'Across']], ['Page by page', plain, ['Page by page']], ['Fit width', plain, ['Fit width']], ['sheets of mixed sizes', mixed, []], ['mixed sizes, a wide sheet fitted', mixed, ['at the place', 'Fit page']]]) },
  // The last sheets' sizes come in after the kept place is taken: letting go of it too soon left a Grid 59 px to the side.
  { name: 'after a reload at a zoom of your own the page stands where it was, with sheets of mixed sizes', kind: 'works', run: reloads((plain, mixed) => [['mixed sizes, Grid, own zoom', mixed, ['Grid', 'own zoom']], ['mixed sizes, Double, own zoom', mixed, ['Double', 'own zoom']], ['mixed sizes, Across, own zoom', mixed, ['Across', 'own zoom']]]) },
  // The sizes of the later sheets come in after the first is drawn: nothing may be fitted or placed by the first one's size.
  {
    name: 'sheets of mixed sizes: opens on the first, turns to the seventh and comes back to it, in every page layout', kind: 'works',
    async run(t) {
      const user = await t.makeUser('viewer'); const checks = {}; const mixed = await mixedSet(); const plain = await t.plainPdf(2);
      const box = (page, n) => page.evaluate((num) => { const v = [...document.querySelectorAll('[data-viewer-tab]')].find((e) => !e.dataset.tabBehind); const r = v?.querySelector(`.survey-pdfjs-page-div[data-page-number="${num}"]`)?.getBoundingClientRect(); return r?.width ? [r.x, r.y, r.width].map(Math.round) : null; }, n);
      const pick = async (page, name) => { await page.getByRole('button', { name: 'View', exact: true }).filter({ visible: true }).last().click(); await t.wait(400); await page.getByRole('radio', { name, exact: true }).filter({ visible: true }).first().click(); await t.wait(500); await page.keyboard.press('Escape'); await t.wait(900); };
      const same = (a, b) => Boolean(a && b) && a.every((n, i) => Math.abs(n - b[i]) <= 3);
      const one = async (picks) => {
        const name = picks.join(', ').toLowerCase(); const first = await t.makeDoc(user, { name: `Before ${name} ${Date.now() % 1e6}.pdf`, pdf: plain }); const doc = await t.makeDoc(user, { name: `Mixed ${name} ${Date.now() % 1e6}.pdf`, pdf: mixed }); const page = await t.openWindow({ user });
        await t.openDoc(page, first); await t.wait(1000); for (const layout of picks) await pick(page, layout);
        await page.goto('/'); await t.wait(1200); await page.goto(`/?docId=${doc.id}`); await t.drawn(page, 3000); const opened = await box(page, 1); await pick(page, 'Fit page'); const fitted = await box(page, 1); checks[`${name}: opens on sheet 1, fitted (${opened}, a new fit ${fitted})`] = same(opened, fitted);
        await t.button(page, /^Page \d+, click to jump/).click(); await t.wait(200); await page.keyboard.type('7'); await page.keyboard.press('Enter'); await t.wait(1400); const at = await box(page, 7);
        if (picks.includes('Page by page')) { await pick(page, 'Fit page'); const again = await box(page, 7); checks[`${name}: sheet 7's row is fitted (${at}, a new fit ${again})`] = same(at, again); } else checks[`${name}: sheet 7 in sight (${at})`] = Boolean(at) && at[0] >= 40 && at[0] + at[2] <= 1400 && at[1] >= 100 && at[1] < 500;
        const was = await box(page, 7); await page.goto('/'); await t.drawn(page, 3000); const back = await box(page, 7); checks[`${name}: sheet 7 after a reload (${was} to ${back})`] = same(was, back); await page.context().close();
      };
      const all = [['Double'], ['Grid'], ['Across'], ['Double', 'Across'], ['Page by page'], ['Cover', 'Page by page']];
      for (let i = 0; i < all.length; i += 3) await Promise.all(all.slice(i, i + 3).map(one));
      return t.share(checks);
    },
  },
  {
    name: 'open tabs keep their order after a drag, a reload and a link', kind: 'works',
    async run(t) {
      const user = await t.makeUser('viewer'); const pdf = await t.plainPdf(2); const page = await t.openWindow({ user }); const docs = []; for (const n of ['AAA', 'BBB', 'CCC']) docs.push(await t.makeDoc(user, { name: `${n} ${Date.now() % 1e6}.pdf`, pdf }));
      for (const [i, doc] of docs.entries()) { if (i) { await page.mouse.click(16, 16); await t.wait(700); } await t.openDoc(page, doc); await t.wait(900); }
      const order = () => page.evaluate(() => [...document.querySelectorAll('[data-pdf-tab-id]')].filter((e) => e.checkVisibility() && /AAA|BBB|CCC/.test(e.textContent)).map((e) => [e.textContent.match(/AAA|BBB|CCC/)[0], e.getBoundingClientRect().left]).sort((a, b) => a[1] - b[1]).map((e) => e[0]).join(' '));
      const checks = {}; const has = async (what, want) => { const now = await order(); checks[`${what}: ${now}`] = now === want; }; await has('opened', 'AAA BBB CCC');
      const box = (n) => page.locator('[data-pdf-tab-id]', { hasText: n }).filter({ visible: true }).first().boundingBox(); const from = await box('BBB'); const to = await box('AAA'); await page.mouse.move(from.x + 40, from.y + 10); await page.mouse.down(); for (let i = 1; i <= 15; i += 1) { await page.mouse.move(from.x + 40 + ((to.x - 10 - from.x) * i) / 15, from.y + 10); await t.wait(20); } await page.mouse.up(); await t.wait(900); await has('dragged', 'BBB AAA CCC');
      await page.reload(); await t.drawn(page, 3000); await has('reloaded', 'BBB AAA CCC'); await page.goto(`/?docId=${docs[2].id}`); await t.drawn(page, 3500); await has('opened by a link to the last', 'BBB AAA CCC'); return t.share(checks);
    },
  },
  // Each way to go to a place turns to its page, and a side panel that closes keeps the page you read.
  {
    name: 'go to a page, a thumbnail, a word found and a listed mark, in every page layout', kind: 'works',
    async run(t) {
      const user = await t.makeUser('viewer'); const checks = {}; const plain = await t.plainPdf(24);
      const one = async (picks) => {
        const name = picks.join(', ').toLowerCase() || 'single'; const doc = await t.makeDoc(user, { name: `Going ${name} ${Date.now() % 1e6}.pdf`, pdf: plain }); const page = await t.openWindow({ user }); await t.openDoc(page, doc); await t.wait(1200);
        for (const pick of picks) { await page.getByRole('button', { name: 'View', exact: true }).filter({ visible: true }).last().click(); await t.wait(400); await page.getByRole('radio', { name: pick, exact: true }).filter({ visible: true }).first().click(); await t.wait(500); await page.keyboard.press('Escape'); await t.wait(700); }
        // The share of the page in sight between the side panels (at 100% the whole page fits, but for a word found: there the word is in the middle).
        const seen = (n) => page.evaluate((num) => { const v = [...document.querySelectorAll('[data-viewer-tab]')].find((e) => !e.dataset.tabBehind); const r = v?.querySelector(`.survey-pdfjs-page-div[data-page-number="${num}"]`)?.getBoundingClientRect(); if (!r?.width) return 0; const left = Math.max(48, ...[...document.querySelectorAll('.left-rail')].filter((e) => e.checkVisibility()).map((e) => e.getBoundingClientRect().right)); return Math.round(100 * (Math.max(0, Math.min(r.right, innerWidth - 48) - Math.max(r.left, left)) * Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 100))) / (r.width * r.height)); }, n);
        const check = async (what, n, least) => { const share = await seen(n); checks[`${name}: ${what} (${share}%)`] = share >= least; };
        await t.button(page, /^Page \d+, click to jump/).click(); await t.wait(200); await page.keyboard.type('14'); await page.keyboard.press('Enter'); await t.wait(1200); await check('page 14 typed', 14, 95);
        await t.draw(page, 'r', [0.3, 0.3, 0.6, 0.5], 14); await t.idle(page); checks[`${name}: a mark lands on page 14`] = (await t.marks(page, 14)).length === 1;
        await t.button(page, 'Pages').click(); await t.wait(1000); await check('Pages open', 14, 95); await page.evaluate(() => [...document.querySelectorAll('button[aria-label="Page 17"]')].find((e) => e.checkVisibility())?.scrollIntoView({ block: 'center' })); await t.wait(400); await t.button(page, 'Page 17').click(); await t.wait(1200); await check('thumbnail 17', 17, 95); await t.button(page, 'Pages').click(); await t.wait(1000); await check('Pages closed', 17, 95);
        await t.button(page, 'Search text').click(); await t.wait(600); const field = page.locator('input[placeholder*=earch]').filter({ visible: true }).first(); await field.fill('Sheet 21'); await page.keyboard.press('Enter'); await t.wait(2000); await check('a word on page 21', 21, 35); const before = await seen(21); await t.button(page, 'Search text').click(); await t.wait(1000); await check('Search closed', 21, Math.min(before, 95));
        await t.button(page, 'Annotations').click(); await t.wait(900); await page.getByText(/^Rectangle/).filter({ visible: true }).last().click(); await t.wait(1600); await check('the mark picked in the list', 14, 35);
        await page.context().close();
      };
      const all = [[], ['Double'], ['Cover'], ['Grid'], ['Across'], ['Double', 'Across'], ['Page by page'], ['Double', 'Page by page']];
      for (let i = 0; i < all.length; i += 3) await Promise.all(all.slice(i, i + 3).map(one));
      return t.share(checks);
    },
  },
  {
    name: 'a page’s menu, "Text on this page": on a big page, a small one and a scan', kind: 'works',
    async run(t) {
      const user = await t.makeUser('viewer'); const checks = {};
      for (const [name, grid, pdf, words] of [['big page', false, await t.plainPdf(6), 'Sheet 1'], ['small page in a grid', true, await t.plainPdf(24), 'Sheet 1'], ['scan', false, `${t.FIX}/ocr-scan-clear.pdf`, 'scanned']]) {
        const doc = await t.makeDoc(user, { name: `Words ${name} ${Date.now() % 1e6}.pdf`, pdf }); const page = await t.openWindow({ user }); await t.openDoc(page, doc); await t.wait(1200);
        if (grid) { await page.getByRole('button', { name: 'View', exact: true }).filter({ visible: true }).last().click(); await t.wait(400); await page.getByRole('radio', { name: 'Grid', exact: true }).filter({ visible: true }).first().click(); await t.wait(500); await page.keyboard.press('Escape'); await t.wait(500); await t.button(page, 'Pages').click(); await t.wait(1000); }
        const spot = await page.evaluate(() => { const r = [...document.querySelectorAll('.survey-pdfjs-page-div[data-page-number="1"]')].find((e) => e.checkVisibility()).getBoundingClientRect(); return [r.left + r.width * 0.7, r.top + Math.min(r.height * 0.75, 500)]; });
        await page.mouse.click(...spot, { button: 'right' }); await t.wait(400); await page.getByRole('menuitem', { name: 'Select all', exact: true }).filter({ visible: true }).first().hover(); await t.wait(500); await page.getByRole('menuitem', { name: 'Text on this page' }).filter({ visible: true }).first().click();
        checks[name] = (await t.until(() => page.evaluate((want) => String(getSelection()).includes(want), words), 25000)) != null; await page.context().close();
      }
      return t.share(checks);
    },
  },
  { name: 'after a reload each document comes back on its page, at its zoom, with no jump', kind: 'works', async run(t) {
    const { user, doc, page } = await start(t, 'back a', await mixedSet()); const other = await t.makeDoc(user, { name: `View back b ${Date.now() % 1e6}.pdf`, pdf: await mixedSet() });
    const spot = () => page.evaluate(() => { const v = [...document.querySelectorAll('[data-viewer-tab]')].find((e) => !e.dataset.tabBehind); const mid = innerHeight / 2; const at = [...(v?.querySelectorAll('.survey-pdfjs-page-div[data-page-number]') || [])].map((e) => ({ n: +e.dataset.pageNumber, b: e.getBoundingClientRect() })).find(({ b }) => b.width > 50 && b.top <= mid && b.bottom >= mid); return at ? { n: at.n, y: Math.round(at.b.top), w: Math.round(at.b.width) } : null; });
    const scroll = (share) => page.evaluate((part) => { const v = [...document.querySelectorAll('[data-viewer-tab]')].find((e) => !e.dataset.tabBehind); const el = [...v.querySelectorAll('*')].find((e) => e.scrollHeight > e.clientHeight + 2000 && /auto|scroll/.test(getComputedStyle(e).overflowY) && e.querySelector('.survey-pdfjs-page-div')); el.scrollTop = el.scrollHeight * part; }, share);
    await t.openDoc(page, doc); await t.wait(1500); await scroll(0.55); await t.wait(60); /* left at once: the place still counts */ const first = await spot();
    await page.goto(`/?docId=${other.id}`); await t.until(async () => (await spot())?.n === 1, 9000); await t.wait(1500); await scroll(0.7); await t.wait(700); await t.key(page, 'Control+Equal', 500); await t.key(page, 'Control+Equal', 1500); const second = await spot();
    await page.goto('/'); const seen = []; const until = Date.now() + 9000; while (Date.now() < until && seen.length < 60) { const now = await spot().catch(() => null); if (now) seen.push(now); await t.wait(30); }
    const same = (x, y) => x && y && x.n === y.n && Math.abs(x.y - y.y) <= 3 && Math.abs(x.w - y.w) <= 3; const back = seen.at(-1); const moved = seen.filter((x) => !same(x, back)).length;
    await page.getByText(/^View back a/).filter({ visible: true }).first().click(); await t.wait(2500); const firstBack = await spot(); await t.picture(page, 'viewer-back'); const say = (x) => (x ? `page ${x.n} at ${x.y}, ${x.w} wide` : 'nothing');
    return t.share({ [`zoomed in: ${say(second)}, back as ${say(back)}`]: second?.n > 5 && same(second, back), [`no jump (${moved} of ${seen.length} looks elsewhere)`]: seen.length > 5 && moved === 0, [`the other tab: ${say(first)}, back as ${say(firstBack)}`]: first?.n > 5 && firstBack?.n === first.n && Math.abs(firstBack.w - first.w) <= 3 });
  } },
  { name: 'the first page is drawn once, at its last size and place', kind: 'look', async run(t) {
    const checks = {};
    for (const [name, width, height, context] of [['wide', 1440, 900, {}], ['small', 1024, 700, {}], ['phone', 390, 844, t.ENGINE === 'firefox' ? {} : { isMobile: true, hasTouch: true }]]) {
      const user = await t.makeUser('viewer'); const doc = await t.makeDoc(user, { name: `View once ${name}.pdf`, pdf: await t.plainPdf(12) }); const page = await t.openWindow({ user, width, height, context });
      await page.addInitScript(() => { window.drawnAt = []; const look = () => { const v = [...document.querySelectorAll('[data-viewer-tab]')].find((e) => !e.dataset.tabBehind); const e = v?.querySelector('.survey-pdfjs-page-div[data-page-number]'); if (e?.checkVisibility({ visibilityProperty: true, opacityProperty: true })) { const r = e.getBoundingClientRect(); const now = [r.x, r.y, r.width].map(Math.round); const last = window.drawnAt.at(-1); if (!last || now.some((n, i) => Math.abs(n - last[i]) > 1)) window.drawnAt.push(now); } requestAnimationFrame(look); }; requestAnimationFrame(look); });
      for (const how of ['from a link', 'after a reload']) { await page.goto(how === 'from a link' ? `/?docId=${doc.id}` : '/'); await t.until(async () => (await page.evaluate(() => window.drawnAt.length)) > 0, 15000); await t.wait(2500); const at = await page.evaluate(() => window.drawnAt); checks[`${name}, ${how}: ${at.map((x) => x.join(' ')).join(', then ')}`] = at.length === 1; }
      await page.context().close();
    }
    return t.share(checks);
  } },
  {
    name: 'what is pressed before the page has drawn does its job', kind: 'works',
    async run(t) {
      const { doc, page } = await start(t, 'early'); const checks = {}; const slow = async (route) => { await t.wait(700); await route.continue().catch(() => {}); };
      const armed = (word) => page.evaluate((w) => [...document.querySelectorAll('button[aria-pressed="true"]')].some((e) => e.getBoundingClientRect().width && e.getAttribute('aria-label') === w), word);
      const panel = () => page.locator('.left-rail__panel').filter({ visible: true }).count(); const seen = (role) => page.locator(`[role="${role}"]`).filter({ visible: true }).count();
      const cases = [['Shapes', () => t.button(page, 'Shapes').click(), () => armed('Shapes')], ['Pages', () => t.button(page, 'Pages').click(), panel], ['Layers', () => t.button(page, 'Layers').click(), panel], ['Share or export', () => t.button(page, 'Share or export').click(), () => seen('menu')], ['the R key', () => page.keyboard.press('r'), () => armed('Rectangle')], ['the pen’s key', () => page.keyboard.press('p'), () => armed('Pen')], ['Find', () => page.keyboard.press('Control+f'), () => page.evaluate(() => document.activeElement?.tagName === 'INPUT')]];
      for (const [name, act, check] of cases) {
        await page.goto('/', { waitUntil: 'domcontentloaded' }); await t.homeReady(page); await page.route(/(storage|rest)\/v1/, slow); await page.goto(`/?docId=${doc.id}`, { waitUntil: 'commit' });
        await t.button(page, 'Share or export').waitFor({ timeout: 20000 }); const drawn = await page.locator('.survey-pdfjs-page-div canvas').count(); let told = ''; try { await act(); } catch (e) { told = e.message.split('\n')[0]; }
        await page.unroute(/(storage|rest)\/v1/, slow); await page.locator('.survey-pdfjs-page-div canvas').filter({ visible: true }).first().waitFor({ timeout: 20000 }); await t.wait(900); checks[`${name}${drawn ? ' (the page was up already)' : ''}${told ? `: ${told}` : ''}`] = !!await check();
      }
      return t.share(checks);
    },
  },
  { name: 'a link opens its document over the one left open', kind: 'works', async run(t) { const { user, doc, page } = await start(t, 'left'); await t.openDoc(page, doc); await t.wait(2500); const checks = {}; for (const n of [1, 2]) { const next = await t.makeDoc(user, { name: `Linked ${n} ${Date.now() % 1e6}.pdf`, pdf: await t.plainPdf(2, `Linked ${n}`) }); await page.goto(`/?docId=${next.id}`, { waitUntil: 'commit' }); checks[`${n}: drawing gone, its tab in front`] = await t.until(() => page.evaluate((name) => !document.querySelector('[data-rail-paint]') && [...document.querySelectorAll('.survey-pdfjs-page-div canvas')].some((c) => { const b = c.getBoundingClientRect(); return b.width > 50 && b.left > 0 && b.left < innerWidth; }) && [...document.querySelectorAll('.tab-bar *')].some((e) => e.textContent.trim() === name), next.name), 5000) != null; await t.wait(2500); } return t.share(checks); } },
  { name: 'another tab picked while the first still opens', kind: 'works', async run(t) { const { user, doc, page } = await start(t, 'pick'); const other = await t.makeDoc(user, { name: `Other ${Date.now() % 1e6}.pdf`, pdf: await t.plainPdf(2, 'Other') }); await t.openDoc(page, doc); await t.openDoc(page, other); await t.wait(2500); await page.goto('/', { waitUntil: 'commit' }); const tab = page.locator('.tab-bar').getByText(doc.name, { exact: true }).first(); await tab.waitFor(); await tab.click({ force: true }); const ok = await t.until(() => page.evaluate(() => !document.querySelector('[data-rail-paint]') && [...document.querySelectorAll('.survey-pdfjs-page-div canvas')].some((c) => { const b = c.getBoundingClientRect(); return b.width > 50 && b.left > 0 && b.left < innerWidth; })), 5000); return t.right(ok != null, ok == null ? 'the start drawing still stands after 5 s' : `${ok} ms`); } },
  {
    // The browser keeps its file cache here (routing turns it off), so the time is the app's own.
    name: 'a 36-sheet set: opened from a link until the first sheet shows its lines', kind: 'speed',
    async run(t) {
      const user = await t.makeUser('viewer'); const doc = await t.makeDoc(user, { name: `View set ${Date.now() % 1e6}.pdf`, pdf: `${t.FIX}/package2-rev4.pdf` }); const page = await t.openWindow({ user, cache: true });
      await page.addInitScript(() => { const look = () => { for (const c of document.querySelectorAll('.survey-pdfjs-page-div[data-page-number="1"] canvas')) { if (c.width < 11 || c.height < 11) continue; try { const d = c.getContext('2d').getImageData(0, 0, c.width, Math.min(c.height, 400)).data; let ink = 0; for (let n = 0; n < d.length; n += 400) if (d[n + 3] > 200 && d[n] < 128) ink += 1; if (ink > 3) { window.__drawn = performance.now(); return; } } catch { /* another kind of canvas */ } } requestAnimationFrame(look); }; requestAnimationFrame(look); });
      const times = []; for (let n = 0; n < 3; n += 1) { await page.goto(`/?docId=${doc.id}`, { waitUntil: 'commit' }); times.push(await page.waitForFunction(() => window.__drawn, null, { timeout: 40000 }).then((h) => h.jsonValue())); await t.wait(2500); }
      return t.fast(times.sort((a, b) => a - b)[1], 2000, 8000);
    },
  },
  { name: 'scrolling through a 36-sheet set', kind: 'speed', async run(t) { const { doc, page } = await start(t, 'scroll', `${t.FIX}/package2-rev4.pdf`); await t.openDoc(page, doc); await t.wait(2500); await page.mouse.move(720, 500); const g = frames(page, 2600); for (let i = 0; i < 70; i += 1) { await page.mouse.wheel(0, 110); await t.wait(28); } return t.fast(p95(await g), 34, 180); } },
  { name: 'zooming in and out with the wheel', kind: 'speed', async run(t) { const { doc, page } = await start(t, 'zoom', `${t.FIX}/package2-rev4.pdf`); await t.openDoc(page, doc); await t.wait(2500); await page.mouse.move(720, 500); const g = frames(page, 2400); await page.keyboard.down('Control'); for (let i = 0; i < 60; i += 1) { await page.mouse.wheel(0, i < 30 ? -60 : 60); await t.wait(28); } await page.keyboard.up('Control'); return t.fast(p95(await g), 34, 180); } },
  {
    name: 'finds words on every sheet and goes there', kind: 'works',
    async run(t) { const { doc, page } = await start(t, 'find', await t.plainPdf(12, 'Level')); await t.openDoc(page, doc); await t.button(page, 'Search text').click(); await t.wait(500); const f = page.locator('input[placeholder*=earch]').filter({ visible: true }).first(); await f.fill('Level 11'); await page.keyboard.press('Enter'); const there = await t.until(() => page.evaluate(() => { const e = [...document.querySelectorAll('.survey-pdfjs-page-div[data-page-number="11"]')].find((x) => x.offsetParent); const r = e?.getBoundingClientRect(); return !!r && r.top < innerHeight - 80 && r.bottom > 120; }), 9000); await f.fill('zebra'); await page.keyboard.press('Enter'); await t.wait(1500); return t.share({ 'goes to the sheet': there != null, 'says when there is none': /no (results|matches)|nothing|not found|0 (of|results|matches)/i.test(await page.evaluate(() => document.body.innerText)) }); },
  },
  {
    name: 'pages: copy, blank, turn, delete; the marks go with their page', kind: 'works',
    async run(t) {
      const { doc, page, user } = await start(t, 'pages'); await t.openDoc(page, doc); const checks = {}; await page.evaluate(() => [...document.querySelectorAll('.survey-pdfjs-page-div[data-page-number="2"]')].find((e) => e.offsetParent)?.scrollIntoView({ block: 'center' })); await t.wait(900); await t.draw(page, 'r', [0.4, 0.4, 0.6, 0.6], 2); await t.idle(page); const mark = (await t.marks(page, 2))[0]; checks['a mark on sheet 2'] = !!mark;
      await pageMenu(t, page, 1, 'Blank page below'); checks['blank page in'] = (await t.until(async () => (await count(page)) === 5, 9000)) != null; checks['mark now on page 3'] = (await t.until(async () => (await t.marks(page, 3))?.[0]?.id === mark?.id, 9000)) != null;
      await pageMenu(t, page, 3, 'Duplicate'); checks.copied = (await t.until(async () => (await count(page)) === 6, 9000)) != null; await pageMenu(t, page, 2, 'Delete'); const yes = page.getByRole('dialog').getByRole('button', { name: /^Delete/ }).filter({ visible: true }); if (await yes.count()) await yes.last().click(); checks.deleted = (await t.until(async () => (await count(page)) === 5, 9000)) != null; checks['mark back on page 2'] = (await t.until(async () => (await t.marks(page, 2))?.[0]?.id === mark?.id, 9000)) != null;
      await t.wait(4000); const other = await t.openWindow({ user }); await t.openDoc(other, doc); await t.wait(1500); checks['same pages after opening anew'] = (await count(other)) === 5; await other.evaluate(() => [...document.querySelectorAll('.survey-pdfjs-page-div[data-page-number="2"]')].find((e) => e.offsetParent)?.scrollIntoView({ block: 'center' })); checks['and the mark'] = (await t.until(async () => (await t.marks(other, 2))?.[0]?.id === mark?.id, 9000)) != null; checks['and its words'] = (await t.until(async () => /Sheet 2 of 4/.test(await words(other, 2)), 6000)) != null; return t.share(checks);
    },
  },
  {
    name: 'a turned page: marks land where they are drawn', kind: 'works',
    async run(t) { const { doc, page } = await start(t, 'turn', `${t.FIX}/e2e/prog-04-rotated-pages.pdf`); await t.openDoc(page, doc); const checks = {}; const N = Math.min(4, await count(page)); for (let n = 1; n <= N; n += 1) { await page.evaluate((k) => [...document.querySelectorAll(`.survey-pdfjs-page-div[data-page-number="${k}"]`)].find((e) => e.offsetParent)?.scrollIntoView({ block: 'center' }), n); await t.wait(900); const old = new Set((await t.marks(page, n)).map((m) => m.id)); await t.draw(page, 'r', [0.4, 0.45, 0.6, 0.55], n); await t.idle(page); const a = await t.at(page, 0.4, 0.45, n); const b = await t.at(page, 0.6, 0.55, n); const r = await page.evaluate(([k, ids]) => { const g = [...document.querySelectorAll(`.survey-pdfjs-page-div[data-page-number="${k}"] [data-annotation-id][data-annotation-index]`)].find((e) => !ids.includes(e.getAttribute('data-annotation-id'))); if (!g) return null; const q = (g.querySelector('path,rect') || g).getBoundingClientRect(); return [q.left, q.top, q.right, q.bottom]; }, [n, [...old]]); checks[`page ${n}`] = !!r && Math.abs(r[0] - a.x) < 6 && Math.abs(r[1] - a.y) < 6 && Math.abs(r[2] - b.x) < 6 && Math.abs(r[3] - b.y) < 6; } return t.share(checks); },
  },
  {
    name: 'a laptop with an enlarged display gets the laptop layout, a phone the phone layout', kind: 'works',
    async run(t) {
      const user = await t.makeUser('viewer'); const doc = await t.makeDoc(user, { name: `Small screen ${Date.now() % 1e6}.pdf` }); const checks = {};
      const phone = (page) => page.evaluate(() => [...document.querySelectorAll('.mobile-pdf-header, [data-mobile-pdf-header]')].some((e) => e.checkVisibility()));
      for (const [name, width, height, touch] of [['laptop at 125%', 1093, 526, false], ['laptop at 150%', 911, 512, false], ['laptop at 200%', 683, 384, false], ['phone upright', 393, 852, true], ['phone on its side', 852, 393, true]]) {
        // Playwright can't make Firefox a phone: its pointer stays a mouse.
        if (touch && t.ENGINE === 'firefox') continue;
        const page = await t.openWindow({ user, width, height, context: { screen: { width, height }, ...(touch ? { hasTouch: true, isMobile: true } : {}) } }); await t.openDoc(page, doc); await t.wait(1200); await t.picture(page, `viewer-${name.replace(/[ %]+/g, '-')}`); checks[name] = (await phone(page)) === touch; await page.context().close();
      }
      return t.share(checks);
    },
  },
  {
    name: 'the hand: a click still picks, a drag moves the page under a closed hand (Pan, held Space, middle button)', kind: 'works',
    async run(t) {
      const user = await t.makeUser('hand'); const page = await t.openWindow({ user });
      await t.openDoc(page, await t.makeDoc(user, { name: 'Hand.pdf' })); const checks = {};
      const top = () => page.evaluate(() => document.querySelector('svg[data-svg-annotation-layer]').getBoundingClientRect().top);
      const hand = (p) => page.evaluate(({ x, y }) => getComputedStyle(document.elementFromPoint(x, y)).cursor, p);
      const picked = () => page.evaluate(() => document.querySelectorAll('[data-resize-handle]').length > 0);
      await t.draw(page, 'r', [0.3, 0.3, 0.5, 0.4]); await t.idle(page); await t.key(page, 'Escape', 300);
      const drag = async (what, button) => {
        const p = { x: 720, y: 480 }; const from = await top(); await page.mouse.move(p.x, p.y);
        await page.mouse.down({ button }); await t.wait(60); checks[`${what}: closed at the press`] = await hand(p) === 'grabbing';
        await page.mouse.move(p.x, p.y - 3); checks[`${what}: closed after a small move`] = await hand({ x: p.x, y: p.y - 3 }) === 'grabbing';
        await page.mouse.move(p.x, p.y - 90, { steps: 6 }); checks[`${what}: closed over anything`] = await hand({ x: p.x, y: p.y - 90 }) === 'grabbing';
        const moved = from - await top(); checks[`${what}: the page went along (${Math.round(moved)} px)`] = Math.abs(moved - 90) < 25;
        await page.mouse.up({ button }); await t.wait(900); checks[`${what}: open again`] = await hand(p) !== 'grabbing';
      };
      await t.key(page, 'm', 400);
      const mark = await t.at(page, 0.3, 0.35); await page.mouse.click(mark.x, mark.y); await t.wait(400); checks['Pan: a click picks the mark'] = await picked();
      const away = await t.at(page, 0.7, 0.2); await page.mouse.click(away.x, away.y); await t.wait(400); checks['Pan: a click beside it lets go'] = !await picked();
      await drag('Pan', 'left');
      await t.key(page, 'v', 400); await page.keyboard.down('Space'); await t.wait(100); await drag('Space', 'left'); await page.keyboard.up('Space');
      await drag('middle button', 'middle');
      return t.share(checks);
    },
  },
  {
    name: 'a page keeps its own scale when the page before it is deleted, after Undo and after a reload', kind: 'works',
    async run(t) {
      const user = await t.makeUser('ownscale'); const page = await t.openWindow({ user }); await t.openDoc(page, await t.makeDoc(user, { name: 'Own scale.pdf' })); const checks = {};
      const pages = async () => { if (!await t.button(page, 'Page 1').isVisible().catch(() => false)) { await t.button(page, 'Pages').click(); await t.wait(700); } };
      const go = async (n) => { await pages(); await t.button(page, `Page ${n}`).click(); await t.wait(1100); };
      const length = async () => { await t.button(page, 'Measure').click(); await t.wait(300); await t.button(page, 'Length').click(); await t.wait(300); };
      // "Set scale" shows on a page that has none.
      const unscaled = async (count) => { const out = []; for (let n = 1; n <= count; n += 1) { await go(n); if (await page.locator('[data-measure-no-scale]').filter({ visible: true }).count()) out.push(n); } return out.join(' '); };
      await go(2); await length(); await page.locator('[data-measure-no-scale]').getByRole('button', { name: 'Set scale' }).click();
      const dialog = page.getByRole('dialog', { name: 'Set page scale' }); await dialog.locator('[data-measure-preset-option="1/4"]').click(); await dialog.locator('[data-measure-apply]').click(); await t.wait(700);
      let none = await unscaled(3); checks[`set on page 2 (none on ${none})`] = none === '1 3';
      await t.button(page, 'Page 1').click({ button: 'right' }); await t.wait(300); await page.getByRole('menuitem', { name: /^Delete/ }).filter({ visible: true }).first().click(); await t.wait(600);
      const sure = page.getByRole('dialog').getByRole('button', { name: /^Delete/ }); if (await sure.isVisible().catch(() => false)) await sure.click(); await t.wait(1800);
      none = await unscaled(2); checks[`page 1 deleted (none on ${none})`] = none === '2';
      await page.keyboard.press('Control+z'); await t.wait(1800); await t.key(page, 'Escape'); await length();
      none = await unscaled(3); checks[`after Undo (none on ${none})`] = none === '1 3';
      await t.idle(page); await page.reload(); await t.drawn(page); await t.wait(1500); await length();
      none = await unscaled(3); checks[`after a reload (none on ${none})`] = none === '1 3';
      return t.share(checks);
    },
  },
  {
    // Windows people run at 125% or 150%, and drag windows between screens.
    name: 'a browser zoom or a sharper screen: the sheet, its close view and its thumbnails are drawn again, the pick and the place stay', kind: 'look',
    async run(t) {
      const user = await t.makeUser('density'); const page = await t.openWindow({ user }); await t.openDoc(page, await t.makeDoc(user, { name: 'Density.pdf' })); const checks = {};
      await t.draw(page, 'r', [0.4, 0.4, 0.55, 0.5]); await t.key(page, 'v', 300); const q = await t.at(page, 0.4, 0.45); await page.mouse.click(q.x, q.y); await t.button(page, 'Pages').click(); await t.wait(1500);
      const screen = await page.context().newCDPSession(page);
      const read = () => page.evaluate(() => { const sheet = document.querySelector('.survey-pdfjs-page-div[data-page-number="1"]').getBoundingClientRect(); const wash = document.querySelector('[data-pick-wash]')?.getBoundingClientRect();
        const dots = (sel) => { const el = [...document.querySelectorAll(sel)].find((e) => e.checkVisibility() && e.width > 1 && e.getBoundingClientRect().width > 20 && e.getBoundingClientRect().top < innerHeight); return el ? el.width / el.getBoundingClientRect().width : 0; };
        return { sheet: dots('.survey-pdfjs-page-canvas'), close: dots('.survey-pdfjs-detail-tile'), pick: wash ? [(wash.x - sheet.x) / sheet.width, (wash.y - sheet.y) / sheet.height] : null, sideways: document.documentElement.scrollWidth > innerWidth,
          thumb: Math.min(...[...document.querySelectorAll('[aria-label^="Page "] img')].filter((e) => e.checkVisibility() && e.getBoundingClientRect().width > 40 && e.getBoundingClientRect().bottom < innerHeight).map((e) => e.naturalWidth / e.getBoundingClientRect().width)) }; });
      const near = (a, b, by = 0.02) => Math.abs(a - b) <= by;
      for (const z of [1.25, 1.5, 2, 0.8, 1]) {
        await screen.send('Emulation.setDeviceMetricsOverride', { width: Math.round(1440 / z), height: Math.round(900 / z), deviceScaleFactor: z, mobile: false }); await t.wait(2000); const now = await read();
        checks[`at ${z * 100}% the sheet has ${now.sheet.toFixed(2)} dots`] = near(now.sheet, z); checks[`at ${z * 100}% the thumbnails have ${now.thumb.toFixed(2)} dots`] = now.thumb > Math.min(z, 1.9) - 0.05; checks[`at ${z * 100}% the pick stands still`] = Boolean(now.pick) && near(now.pick[0], 0.4) && near(now.pick[1], 0.4); checks[`at ${z * 100}% nothing runs off the side`] = !now.sideways;
      }
      const middle = await t.at(page, 0.5, 0.5); await page.mouse.move(middle.x, middle.y); await page.keyboard.down('Control'); for (let i = 0; i < 12; i += 1) { await page.mouse.wheel(0, -120); await t.wait(40); } await page.keyboard.up('Control'); await t.wait(1500);
      await screen.send('Emulation.setDeviceMetricsOverride', { width: 960, height: 600, deviceScaleFactor: 1.5, mobile: false }); await t.wait(1800); const close = await read(); checks[`close up at 150% (${close.close.toFixed(2)} dots)`] = near(close.close, 1.5);
      return t.share(checks);
    },
  },
  {
    // 150% and 200% in the browser leave a 960 or 720 px window. Not a phone: a mouse, and the computer's screens.
    name: 'at 150% and 200% in the browser the bar over a pick stays off an open panel, and every window and menu fits', kind: 'look',
    async run(t) {
      const user = await t.makeUser('zoomed'); const checks = {};
      for (const [width, height] of [[960, 600], [720, 450]]) {
        const page = await t.openWindow({ user, width, height }); const at = `${width} px`;
        const fits = async (name) => { const off = await page.evaluate(() => { const gone = []; const boxes = [...document.querySelectorAll('[role=dialog],[role=menu],.selection-quick-bar[data-visible=true]')].filter((e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true })); for (const e of boxes) { const b = e.getBoundingClientRect(); if (b.width < 20) continue; if (b.left < -1 || b.top < -1 || b.right > innerWidth + 1 || b.bottom > innerHeight + 1) gone.push(`${e.getAttribute('aria-label') || e.className} ${[b.left, b.top, b.right, b.bottom].map(Math.round)}`); } if (!boxes.length) gone.push('nothing opened'); if (document.documentElement.scrollWidth > innerWidth) gone.push('the page scrolls sideways'); return gone; }); checks[`${at}, ${name}: ${off.join('; ') || 'fits'}`] = !off.length; };
        await t.button(page, 'Open account menu').first().click(); await t.wait(400); await fits('the account menu'); await page.getByRole('menuitem', { name: 'Settings' }).filter({ visible: true }).first().click(); await t.wait(900); await fits('Settings'); await t.key(page, 'Escape', 400);
        await t.openDoc(page, await t.makeDoc(user, { name: `Zoomed ${width}.pdf` })); await t.draw(page, 'r', [0.3, 0.3, 0.5, 0.5]); await t.key(page, 'v', 300);
        for (const name of ['Pages', 'Layers', 'Comments', 'Spaces']) {
          await t.button(page, name).first().click(); await t.wait(700); const q = await t.at(page, 0.3, 0.4); await page.mouse.click(q.x, q.y); await t.wait(500); await fits(`the bar with ${name} open`);
          const over = await page.evaluate(() => { const bar = document.querySelector('.selection-quick-bar[data-visible=true]')?.getBoundingClientRect(); const edge = Math.max(...[...document.querySelectorAll('#chrome-left-host, #chrome-left-host *')].filter((e) => e.checkVisibility()).map((e) => e.getBoundingClientRect()).filter((b) => b.height > 200 && b.width > 20).map((b) => b.right)); return bar && edge > 100 ? Math.round(Math.max(edge - bar.left, 0)) : -1; });
          checks[`${at}, the bar lies ${over} px over ${name}`] = over === 0; await t.key(page, 'Escape', 300); await t.button(page, name).first().click(); await t.wait(500);
        }
        await t.button(page, 'Share or export').click(); await t.wait(400); await fits('the Share menu'); await page.getByRole('menuitem', { name: /^Export PDF/ }).filter({ visible: true }).first().click(); await t.wait(900); await fits('Export PDF'); await page.close();
      }
      return t.share(checks);
    },
  },
  {
    name: 'a page that fits stays in the middle after every zoom, a side panel open or not', kind: 'look',
    async run(t) {
      const user = await t.makeUser('viewer-mid'); const page = await t.openWindow({ user }); await t.openDoc(page, await t.makeDoc(user, { name: 'Middle.pdf' }));
      const off = () => page.evaluate(() => { const g = document.querySelector('.survey-pdfjs-page-div').getBoundingClientRect(); const p = document.querySelector('.left-rail__panel')?.getBoundingClientRect(); const a = p && p.width > 60 ? p.right : 48; return { fits: g.width <= 1392 - a, off: Math.round(Math.abs(g.x + g.width / 2 - (a + 1392) / 2)) }; });
      const zoom = async (x, dy, n) => { await page.mouse.move(x, 420); await page.keyboard.down('Control'); for (let i = 0; i < n; i += 1) { await page.mouse.wheel(0, dy); await t.wait(30); } await page.keyboard.up('Control'); await t.wait(700); };
      const checks = {};
      for (const panel of [null, 'Pages']) {
        if (panel) { await t.button(page, panel).click(); await t.wait(800); }
        for (const [name, act] of [['out at the right edge', () => zoom(1330, 40, 6)], ['far in at the left, then out at the right', async () => { await zoom(480, -40, 10); await zoom(1330, 40, 14); }], ['out in small steps', async () => { await zoom(1330, -6, 25); await zoom(1330, 6, 60); }], ['the zoom buttons', async () => { for (const b of ['Zoom in', 'Zoom in', 'Zoom out']) { await t.button(page, b).click(); await t.wait(400); } }]]) {
          await act(); const at = await off(); if (!at.fits) { checks[`${name}: the page never fitted`] = false; continue; } checks[`${name}${panel ? `, ${panel} open` : ''}: ${at.off} px off the middle`] = at.off <= 1;
        }
      }
      return t.share(checks);
    },
  },
];
