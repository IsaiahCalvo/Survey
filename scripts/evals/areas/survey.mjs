// Survey mode: place a marker, answer its lines, keep them, take them to Excel.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { markWords } from '../kinds.mjs';

async function setUp(t) {
  const user = await t.makeUser('survey'); await t.admin.from('templates').delete().eq('user_id', user.id);
  const part = { id: 'm1', name: 'Doors walk', categories: [{ id: 'c1', name: 'Doors', checklist: [{ id: 'i1', text: 'Closer fitted' }, { id: 'i2', text: 'Lock model', kind: 'text' }] }] };
  await t.rows('template', t.admin.from('templates').insert({ user_id: user.id, name: 'Eval doors', config: { id: 't1', name: 'Eval doors', spaces: [part], modules: [part] } })); return user;
}
async function start(t, name) {
  const user = await setUp(t); const doc = await t.makeDoc(user, { name: `Walk ${name} ${Date.now() % 1e6}.pdf` }); const page = await t.openWindow({ user }); await t.openDoc(page, doc); await mode(t, page); return { user, doc, page };
}
async function mode(t, page) { await t.button(page, 'Survey').click(); await t.wait(1200); const pick = page.getByText('Choose a survey template', { exact: true }); if (await pick.isVisible().catch(() => false)) { await page.getByText('Eval doors', { exact: true }).filter({ visible: true }).last().click(); await t.wait(1500); } }
async function place(t, page, box, name) { await t.button(page, /^(Pinned )?Rectangle marker$/).click(); await t.wait(200); await t.drag(page, await t.at(page, box[0], box[1]), await t.at(page, box[2], box[3])); await t.wait(500); await page.keyboard.type(name); await page.keyboard.press('Enter'); await t.wait(600); }
const markers = (page) => page.evaluate(() => [...new Map([...document.querySelectorAll('[data-survey-marker-id]')].filter((e) => e.getBoundingClientRect().width > 2).map((e) => { const r = e.getBoundingClientRect(); const s = e.closest('.survey-pdfjs-page-div')?.getBoundingClientRect(); return [e.dataset.surveyMarkerId, s ? [(r.x - s.x) / s.width, (r.y - s.y) / s.height].map((v) => v.toFixed(2)).join() : '']; }))]);
const listed = (page) => page.locator('input.survey-marker-name-inline').evaluateAll((e) => e.map((x) => x.value));
export default [
  {
    name: 'markers with answers: kept after a reload and in another window', kind: 'works',
    async run(t) {
      const { page, doc, user } = await start(t, 'keep'); const checks = {}; await place(t, page, [0.2, 0.2, 0.3, 0.32], 'D-101'); await page.getByRole('button', { name: 'Y', exact: true }).or(page.getByRole('radio', { name: 'Y', exact: true })).or(page.getByText('Y', { exact: true })).filter({ visible: true }).first().click(); await t.wait(300);
      const lock = page.getByPlaceholder('Type').filter({ visible: true }).first(); await lock.fill('Mortice 5 lever'); await lock.press('Tab'); await t.wait(400); await place(t, page, [0.5, 0.2, 0.6, 0.32], 'D-102'); await t.wait(400); checks['two on the plan'] = (await markers(page)).length === 2; checks['two in the list'] = (await listed(page)).filter((n) => /^D-10[12]$/.test(n)).length === 2;
      const here = await markers(page); await t.settled(doc); await t.wait(1500); await page.reload(); await t.drawn(page, 2500); await mode(t, page); await t.wait(1200); checks['same places after a reload'] = JSON.stringify((await markers(page)).sort()) === JSON.stringify([...here].sort());
      const other = await t.openWindow({ user }); await t.openDoc(other, doc); await t.wait(1500); await mode(t, other); await t.wait(1500); checks['both in another window'] = (await markers(other)).length === 2; if (!(await listed(other)).length) await t.button(other, 'Show Survey Markers in Doors').click(); await t.wait(900); await t.picture(other, 'survey-answers'); const text = await other.evaluate(() => document.body.innerText + [...document.querySelectorAll('input,textarea')].map((e) => e.value).join(' ')); checks['both answers there'] = /2\/2/.test(text); return t.share(checks);
    },
  },
  {
    name: 'a reload while still typing keeps what the field holds: a marker’s name, an answer', kind: 'works',
    async run(t) {
      const { page } = await start(t, 'typing'); const checks = {}; await place(t, page, [0.2, 0.2, 0.3, 0.32], 'D-101');
      const again = async () => { await page.reload(); await t.drawn(page, 1200); await mode(t, page); if (!(await listed(page)).length) await t.button(page, 'Show Survey Markers in Doors').click(); await t.until(async () => (await listed(page)).length > 0, 5000); };
      const answer = () => page.getByLabel('Lock model answer').filter({ visible: true }).first();
      await answer().click(); await page.keyboard.type('Mortice 5 lever'); await again();
      const name = page.locator('input.survey-marker-name-inline').filter({ visible: true }).first(); if (!(await answer().isVisible().catch(() => false))) { const p = await t.at(page, 0.25, 0.26); await page.mouse.click(p.x, p.y); await t.wait(700); }
      checks['an answer'] = (await answer().inputValue({ timeout: 3000 }).catch(() => 'not shown')) === 'Mortice 5 lever'; await t.picture(page, 'survey-typing');
      await name.click(); await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.type('D-202'); await again(); checks['a marker’s name'] = (await listed(page)).includes('D-202');
      return t.share(checks);
    },
  },
  {
    name: 'an answer still being typed is kept, wherever the next press goes', kind: 'works',
    async run(t) {
      const { page } = await start(t, 'exits'); const checks = {}; await place(t, page, [0.2, 0.2, 0.3, 0.32], 'D-101'); await t.key(page, 'v');
      const answer = () => page.getByLabel('Lock model answer').filter({ visible: true }).first(); const spot = async (x, y) => { const p = await t.at(page, x, y); await page.mouse.click(p.x, p.y); };
      const back = async () => { // The panel may be shut, or its list folded.
        const rail = page.locator('button').filter({ visible: true }); for (let i = 0; i < 3 && !(await answer().isVisible().catch(() => false)); i += 1) {
          if (!(await t.button(page, 'Close Survey').isVisible().catch(() => false))) { const all = await rail.evaluateAll((e) => e.map((b, k) => [k, b.getAttribute('aria-label') || b.textContent, b.getBoundingClientRect().x]).filter((b) => /^Survey/.test(b[1]) && b[2] > innerWidth - 60)); if (all[0]) await rail.nth(all[0][0]).click(); }
          await t.wait(700); const show = t.button(page, 'Show Survey Markers in Doors'); if (await show.isVisible().catch(() => false)) await show.click(); await t.wait(400);
          if (!(await answer().isVisible().catch(() => false))) { await spot(0.25, 0.26); await t.wait(500); }
        }
      };
      const exits = {
        'the page': () => spot(0.7, 0.7), 'Close Survey': () => t.button(page, 'Close Survey').click(), 'another panel': () => t.button(page, 'Layers').click(), 'the Home tab and back': async () => { await page.mouse.click(60, 16); await t.wait(1000); await page.mouse.click(230, 16); await t.wait(1000); },
        'a tool in the bar': () => t.button(page, /^Rectangle/).click(), 'Zoom in': () => t.button(page, 'Zoom in').click(), 'the marker itself': () => spot(0.25, 0.26), 'Enter': () => page.keyboard.press('Enter'), 'Tab': () => page.keyboard.press('Tab'),
      };
      let n = 0;
      for (const [how, go] of Object.entries(exits)) {
        await back(); if (how === 'a tool in the bar') await t.key(page, 'v'); n += 1; const word = `Lock ${n}`; await answer().click({ timeout: 4000 }); await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.type(word);
        await go().catch((e) => { checks[`${how}: could not press (${String(e.message).split('\n')[0].slice(0, 60)})`] = false; }); await t.wait(700); await back();
        checks[how] = (await answer().inputValue({ timeout: 3000 }).catch(() => 'not shown')) === word;
      }
      return t.share(checks);
    },
  },
  {
    name: 'photos still on their way when the page goes are sent by the next open', kind: 'works',
    async run(t) {
      const user = await t.makeUser('survey'); await t.admin.from('templates').delete().eq('user_id', user.id);
      const part = { id: 'm1', name: 'Doors walk', categories: [{ id: 'c1', name: 'Doors', checklist: [{ id: 'i1', text: 'Door photo', kind: 'photo' }] }] };
      await t.rows('template', t.admin.from('templates').insert({ user_id: user.id, name: 'Eval doors', config: { id: 't1', name: 'Eval doors', spaces: [part], modules: [part] } }));
      const doc = await t.makeDoc(user, { name: `Photo ${Date.now() % 1e6}.pdf` }); const page = await t.openWindow({ user }); await t.openDoc(page, doc); await mode(t, page); await place(t, page, [0.2, 0.2, 0.3, 0.32], 'D-101'); const checks = {}; let slow = true; let held = 0;
      await page.context().route(/storage\/v1\/(object|upload)/, async (r) => { if (slow && r.request().method() !== 'GET') { held += 1; await t.wait(20000); await r.abort().catch(() => {}); } else await r.continue().catch(() => {}); });
      const png = Buffer.from(await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 800; c.height = 600; const x = c.getContext('2d'); x.fillStyle = '#c33'; x.fillRect(0, 0, 800, 600); return c.toDataURL('image/png').split(',')[1]; }), 'base64');
      for (const input of [page.locator('[data-testid="line-photo-input-i1"]').first(), page.locator('input[type=file][accept*=image]').last()]) await input.setInputFiles({ name: 'door.png', mimeType: 'image/png', buffer: png }); await t.wait(1500); checks['no word of waiting while it is sent'] = !(await page.getByText(/^Waiting|No signal/).filter({ visible: true }).count());
      checks['both photos were on their way'] = held > 1; slow = false; await page.reload(); await t.drawn(page, 1200); await mode(t, page);
      const show = t.button(page, 'Show Survey Markers in Doors'); if (await show.isVisible().catch(() => false)) await show.click(); await t.until(async () => (await listed(page)).length > 0, 5000);
      const shown = () => page.evaluate(() => [...document.querySelectorAll('[aria-label*="Door photo photo 1"]')].some((i) => i.getBoundingClientRect().width > 10));
      if (!(await shown())) { const p = await t.at(page, 0.25, 0.26); await page.mouse.click(p.x, p.y); await t.wait(500); } checks['one is on its line'] = (await t.until(shown, 12000)) != null; checks['one is on the note'] = (await t.until(() => page.locator('.survey-media-thumb.is-photo').filter({ visible: true }).count(), 5000)) != null; await t.picture(page, 'survey-photo-kept');
      const { data } = await t.admin.storage.from('survey-media').list(doc.id, { limit: 5 }); const files = await Promise.all((data || []).map((d) => t.admin.storage.from('survey-media').list(`${doc.id}/${d.name}`))); checks['each is on the server once'] = files.flatMap((f) => f.data || []).length === 2;
      return t.share(checks);
    },
  },
  {
    name: 'Export data: the workbook holds the names and the answers', kind: 'works',
    async run(t) {
      const { page } = await start(t, 'excel'); await place(t, page, [0.2, 0.2, 0.3, 0.32], 'D-201'); const lock = page.getByPlaceholder('Type').filter({ visible: true }).first(); await lock.fill('Mortice 5 lever'); await lock.press('Tab'); await t.wait(600);
      const next = page.waitForEvent('download', { timeout: 30000 }); await t.button(page, /^Export data/).click(); const file = await next; const f = `/tmp/eval-${process.pid}.xlsx`; await file.saveAs(f); const all = execFileSync('unzip', ['-p', f]).toString(); fs.rmSync(f); return t.share({ 'its name': /D-201/.test(all), 'the line': /Lock model/.test(all), 'the answer': /Mortice 5 lever/.test(all) });
    },
  },
  {
    name: 'every row of the Share menu, with survey items on the plan: it opens a window or saves a file', kind: 'works',
    async run(t) {
      const { page } = await start(t, 'share'); await place(t, page, [0.2, 0.2, 0.3, 0.32], 'D-301'); await t.idle(page); const checks = {}; let files = 0; page.on('download', () => { files += 1; }); await page.evaluate(() => { window.printed = 0; window.print = () => { window.printed += 1; }; });
      const open = async () => { await t.button(page, 'Share or export').click(); await t.wait(300); }; await open(); const rows = await page.getByRole('menuitem').filter({ visible: true }).evaluateAll((els) => els.map((e) => ({ name: e.innerText.trim(), off: e.disabled || e.getAttribute('aria-disabled') === 'true' })));
      const names = rows.map((x) => x.name).join('|'); for (const [what, re] of [['invite', /^Invite/], ['Walkthru', /Send to Walkthru/], ['Plot', /Send to Plot/], ['PDF', /Export PDF…/], ['PowerPoint', /PowerPoint/], ['Excel', /Export Excel/], ['the survey report', /survey report…/], ['OneDrive', /Save to OneDrive…/], ['Google Drive', /Save to Google Drive…/], ['the live sheet', /Sync Excel/], ['a copy', /Save a copy/]]) checks[`has ${what}`] = re.test(names); checks['no row is off'] = rows.every((x) => !x.off); await t.key(page, 'Escape', 250);
      for (const { name } of rows.filter((x) => !x.off)) {
        const got = files; await open(); await page.getByRole('menuitem', { name, exact: true }).filter({ visible: true }).first().click();
        const done = await t.until(() => page.evaluate(() => window.printed > 0 || [...document.querySelectorAll('[role=dialog],[aria-modal=true]')].some((e) => e.checkVisibility() && e.getBoundingClientRect().width > 200)).then((seen) => seen || files > got), 9000).then(() => true, () => false);
        checks[name] = done; await t.wait(500); const raw = await page.evaluate(() => (document.body.innerText.match(/\b(undefined|NaN|\[object)\b/) || [])[0]); if (raw) checks[`${name}: shows "${raw}"`] = false; if (process.env.EVAL_PICTURES) await t.picture(page, `share-${name.replace(/\W+/g, ' ').trim()}`);
        await page.evaluate(() => { window.printed = 0; }); for (let i = 0; i < 2; i += 1) await t.key(page, 'Escape', 250);
      }
      return t.share(checks);
    },
  },
  {
    name: 'Export survey report from the Share menu: all four files count the item', kind: 'works',
    async run(t) {
      const { page } = await start(t, 'report'); await place(t, page, [0.2, 0.2, 0.3, 0.32], 'D-501'); await t.idle(page); const checks = {}; const names = async () => page.locator('.survey-report-dialog__row').allInnerTexts();
      const open = async () => { await t.button(page, 'Share or export').click(); await t.wait(300); await page.getByRole('menuitem', { name: /survey report/ }).filter({ visible: true }).first().click(); await page.locator('.survey-report-dialog__row').first().waitFor(); };
      await open(); const kinds = (await names()).map((x) => x.trim()); checks[`four kinds: ${kinds.join(', ')}`] = kinds.length === 4; await t.key(page, 'Escape', 300);
      for (const kind of kinds) {
        await open(); const next = page.waitForEvent('download', { timeout: 40000 }); next.catch(() => {}); await page.locator('.survey-report-dialog__row', { hasText: kind }).first().click(); const file = await next; const f = `/tmp/eval-${process.pid}-${file.suggestedFilename().split('.').pop()}`; await file.saveAs(f);
        const ext = f.split('-').pop(); const text = ext === 'csv' ? fs.readFileSync(f, 'utf8') : ext === 'pdf' ? execFileSync('pdftotext', [f, '-']).toString() : execFileSync('unzip', ['-p', f], { maxBuffer: 1e8 }).toString('latin1'); fs.rmSync(f);
        // The slides and their PDF count the items by category; the tables name each one.
        checks[`${file.suggestedFilename()}: the item is counted`] = /\.(pptx|pdf)$/.test(file.suggestedFilename()) ? /1 item\b/.test(text) && /Doors/.test(text) : /D-501/.test(text); await t.until(() => page.locator('.survey-report-dialog__row').count().then((n) => n === 0), 6000); await t.wait(300);
      }
      return t.share(checks);
    },
  },
  {
    name: 'a right click on a marker opens its own menu, in Pan and in Rectangle Select', kind: 'works',
    async run(t) { const { page } = await start(t, 'menu'); await place(t, page, [0.6, 0.3, 0.75, 0.45], 'D-401'); const checks = {}; for (const tool of ['Pan', 'Rectangle Select']) for (const [spot, x, want] of [['its middle', 0.675, 'Survey Marker actions'], ['its edge', 0.6, 'Survey Marker actions'], ['the page beside it', 0.4, 'Page 1 actions']]) { await page.keyboard.press('Escape'); await t.key(page, 'Escape', 250); await t.button(page, tool).click(); await t.wait(200); const q = await t.at(page, x, 0.375); await page.mouse.click(q.x, q.y, { button: 'right' }); await t.wait(350); const got = await page.getByRole('menu').filter({ visible: true }).first().getAttribute('aria-label', { timeout: 1500 }).catch(() => 'nothing'); checks[`${tool}, ${spot}: ${got}`] = got === want; } return t.share(checks); },
  },
  {
    name: 'undo takes back a marker, redo brings it back', kind: 'works',
    async run(t) { const { page } = await start(t, 'undo'); await place(t, page, [0.2, 0.2, 0.3, 0.32], 'D-301'); const checks = { placed: (await markers(page)).length === 1 }; const a = await t.at(page, 0.8, 0.8); await page.mouse.move(a.x, a.y); let gone = false; for (let i = 0; i < 3 && !gone; i += 1) { await t.key(page, 'Control+z', 700); gone = !(await markers(page)).length; } checks['undo takes it back'] = gone; for (let i = 0; i < 3 && !(await markers(page)).length; i += 1) await t.key(page, 'Control+Shift+Z', 700); checks['redo brings it back'] = (await markers(page)).length === 1; return t.share(checks); },
  },
  {
    name: 'a marker, a highlight, a shape and a callout picked together: Delete takes all, one Undo brings all back', kind: 'works',
    async run(t) {
      const { page } = await start(t, 'together'); await place(t, page, [0.2, 0.5, 0.3, 0.62], 'D-401'); await t.idle(page); await t.draw(page, 'r', [0.5, 0.5, 0.6, 0.6]); await t.draw(page, 'q', [0.4, 0.8, 0.5, 0.7]); await t.wait(400); await page.keyboard.type('Note'); await t.key(page, 'Escape', 300); await t.idle(page); await markWords(t, page, 'Highlight text');
      const count = async () => `${(await markers(page)).length} marker, ${new Set((await t.marks(page)).map((m) => m.id)).size} marks`; const had = await count(); await t.key(page, 'v'); const p = await t.at(page, 0.95, 0.95); await page.mouse.click(p.x, p.y); await t.drag(page, await t.at(page, 0.03, 0.01), await t.at(page, 0.8, 0.95)); await t.wait(500); await t.picture(page, 'survey-together-picked'); await t.key(page, 'Delete', 1500); const gone = await count(); await t.key(page, 'Control+z', 1500); const back = await count();
      return t.share({ [`all there (${had})`]: had === '1 marker, 3 marks', [`Delete takes all (${gone})`]: gone === '0 marker, 0 marks', [`one Undo (${back})`]: back === had });
    },
  },
  {
    name: 'a marker on page 14: it lands there, and "Locate on page" goes to it, in every page layout', kind: 'works',
    async run(t) {
      const checks = {}; const plain = await t.plainPdf(24); const user = await setUp(t);
      const one = async (picks) => {
        const name = picks.join(', ').toLowerCase() || 'single'; const doc = await t.makeDoc(user, { name: `Walk ${name} ${Date.now() % 1e6}.pdf`, pdf: plain }); const page = await t.openWindow({ user }); await t.openDoc(page, doc); await t.wait(800); const go = async (n) => { await t.button(page, /^Page \d+, click to jump/).click(); await t.wait(200); await page.keyboard.type(String(n)); await page.keyboard.press('Enter'); await t.wait(1200); };
        for (const pick of picks) { await page.getByRole('button', { name: 'View', exact: true }).filter({ visible: true }).last().click(); await t.wait(400); await page.getByRole('radio', { name: pick, exact: true }).filter({ visible: true }).first().click(); await t.wait(500); await page.keyboard.press('Escape'); await t.wait(700); }
        const spot = () => page.evaluate(() => { const r = [...document.querySelectorAll('.survey-pdfjs-page-div[data-page-number="14"] [data-survey-marker-id]')].map((e) => e.getBoundingClientRect()).find((b) => b.width > 2); return r ? [r.x + r.width / 2, r.y + r.height / 2].map(Math.round) : null; });
        await go(14); await mode(t, page); await t.button(page, /^(Pinned )?Rectangle marker$/).click(); await t.wait(200); await t.drag(page, await t.at(page, 0.3, 0.3, 14), await t.at(page, 0.4, 0.42, 14)); await t.wait(600); await page.keyboard.type('D-14'); await page.keyboard.press('Enter'); await t.wait(700); checks[`${name}: on page 14`] = Boolean(await spot());
        await go(2); await t.button(page, 'Locate on page').click(); await t.wait(1800); const at = await spot(); checks[`${name}: found (${at})`] = Boolean(at) && at[0] > 60 && at[0] < 1100 && at[1] > 110 && at[1] < 860; await page.context().close();
      };
      const all = [[], ['Double'], ['Grid'], ['Across'], ['Double', 'Across'], ['Page by page'], ['Double', 'Page by page']];
      for (let i = 0; i < all.length; i += 3) await Promise.all(all.slice(i, i + 3).map(one));
      return t.share(checks);
    },
  },
  {
    name: 'Survey opens beside the plan', kind: 'speed',
    async run(t) { const { page } = await start(t, 'speed'); await t.button(page, 'Close Survey').click(); await t.wait(900); const rail = page.getByRole('button', { name: 'Survey', exact: true }).filter({ visible: true }).last(); const s = Date.now(); await rail.click(); await page.getByText('Export data').filter({ visible: true }).first().waitFor(); return t.fast(Date.now() - s, 400, 2500); },
  },
];
