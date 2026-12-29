// What comes in and what goes out. Each file is read back by another reader.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const start = async (t, name, pdf = null) => { const user = await t.makeUser('files'); const doc = await t.makeDoc(user, { name: `Files ${name} ${Date.now() % 1e6}.pdf`, pdf }); const page = await t.openWindow({ user }); await t.openDoc(page, doc); return { user, doc, page }; };
async function menuFile(page, t, item, act = null) {
  await t.button(page, 'Share or export').click(); await t.wait(350); const next = page.waitForEvent('download', { timeout: 60000 }); next.catch(() => {});
  await page.getByRole('menuitem', { name: item }).filter({ visible: true }).first().click(); if (act) { await t.wait(700); await act(page.getByRole('dialog').last()); }
  const pressed = page.exportPressed || Date.now(); const file = await next; const ms = Date.now() - pressed; const bytes = fs.readFileSync(await file.path()); await t.wait(700); return { name: file.suggestedFilename(), bytes, ms };
}
const exportPdf = (page, t, mode, pages = null) => menuFile(page, t, /^Export PDF/, async (d) => { await d.getByText(mode, { exact: true }).first().click(); if (pages) await d.getByText(pages).first().click(); page.exportPressed = Date.now(); await d.getByRole('button', { name: 'Export', exact: true }).click(); });
const notes = async (t, bytes) => { const { PDFName } = await import('pdf-lib'); const d = await t.PDFDocument.load(bytes); return d.getPages().map((p) => { const a = p.node.lookup(PDFName.of('Annots')); return a ? Array.from({ length: a.size() }, (_, i) => a.lookup(i).lookup(PDFName.of('Subtype'))?.toString().slice(1)) : []; }); };
/** Dots of a colour on page 1, drawn by poppler: a reader that is not ours. */
function dots(bytes, test, t) { const f = `/tmp/eval-${process.pid}-${Math.random().toString(36).slice(2)}`; fs.writeFileSync(`${f}.pdf`, bytes); execFileSync('pdftoppm', ['-r', '72', '-png', '-f', '1', '-l', '1', '-singlefile', `${f}.pdf`, f]); const p = t.PNG.sync.read(fs.readFileSync(`${f}.png`)); let n = 0; for (let i = 0; i < p.data.length; i += 4) if (test(p.data[i], p.data[i + 1], p.data[i + 2])) n += 1; fs.rmSync(`${f}.pdf`); fs.rmSync(`${f}.png`); return n; }
const red = (r, g, b) => r > 180 && g < 110 && b < 110;
export default [
  {
    name: 'Annotated, Flattened and Plain hold what they say', kind: 'works',
    async run(t) {
      const { page, doc } = await start(t, 'modes'); await t.draw(page, 'r', [0.1, 0.1, 0.25, 0.25]); await t.draw(page, 'p', [0.4, 0.1, 0.55, 0.25]); await t.draw(page, 'q', [0.6, 0.6, 0.75, 0.45]); await t.wait(400); await page.keyboard.type('Move this'); await t.idle(page); await t.settled(doc); const checks = {};
      const a = await exportPdf(page, t, 'Annotated'); const list = (await notes(t, a.bytes))[0]; checks['three marks to edit'] = list.filter((x) => x !== 'Popup').sort().join() === 'FreeText,Ink,Line,Line,Square'; checks['its name says annotated'] = /-annotated\.pdf$/.test(a.name); const ink = dots(a.bytes, red, t); checks['its ink shows in another reader'] = ink > 100;
      const f = await exportPdf(page, t, 'Flattened'); checks['no marks to edit when flattened'] = (await notes(t, f.bytes))[0].length === 0; const flat = dots(f.bytes, red, t); checks['the same ink when flattened'] = Math.abs(flat - ink) / ink < 0.15;
      const p = await exportPdf(page, t, 'Plain'); checks['nothing on the plain one'] = dots(p.bytes, red, t) === 0 && (await notes(t, p.bytes))[0].length === 0; return t.share(checks);
    },
  },
  {
    name: 'marks go out and come back in as the same marks', kind: 'works',
    async run(t) {
      const { page, user } = await start(t, 'round'); for (const [k, x] of [['r', 0.08], ['o', 0.28], ['l', 0.48], ['p', 0.68]]) await t.draw(page, k, [x, 0.12, x + 0.14, 0.28]); await t.idle(page); const first = await t.marks(page);
      const out = await exportPdf(page, t, 'Annotated'); const doc = await t.makeDoc(user, { name: `Files back ${Date.now() % 1e6}.pdf`, pdf: out.bytes }); await t.openDoc(page, doc); await t.until(async () => (await t.marks(page)).length >= 4, 12000); await t.wait(800); const back = await t.marks(page); const checks = { 'four marks': back.length === 4 };
      const near = (a, b) => a.split(',').every((v, i) => Math.abs(v - b.split(',')[i]) <= 3); for (const m of first) checks[`at ${m.box}`] = back.some((b) => near(m.box, b.box)); return t.share(checks);
    },
  },
  {
    name: 'only the pages picked, rotated and odd-sized pages too', kind: 'works',
    async run(t) {
      const { page } = await start(t, 'pages', `${t.FIX}/e2e/prog-04-rotated-pages.pdf`); await t.wait(1500); const full = (await notes(t, (await exportPdf(page, t, 'Annotated')).bytes)); await t.draw(page, 'r', [0.4, 0.4, 0.6, 0.6]); await t.idle(page); const some = await exportPdf(page, t, 'Annotated', /^This page/); const one = await notes(t, some.bytes);
      return t.share({ 'all pages': full.length > 1, 'one page': one.length === 1, 'its marks and the new one': one[0].filter((x) => x !== 'Popup').length === full[0].filter((x) => x !== 'Popup').length + 1 });
    },
  },
  {
    name: 'XFDF, review package, PowerPoint and job file open', kind: 'works',
    async run(t) {
      const { page, doc } = await start(t, 'others'); await t.draw(page, 'r', [0.1, 0.1, 0.25, 0.25]); await t.idle(page); await t.settled(doc); const checks = {};
      const zip = (b) => { const f = `/tmp/eval-${process.pid}.zip`; fs.writeFileSync(f, b); try { return execFileSync('unzip', ['-Z1', f]).toString().split('\n').filter(Boolean); } finally { fs.rmSync(f); } };
      const x = await menuFile(page, t, /XFDF/).catch((e) => ({ bytes: Buffer.from(e.message) })); checks.XFDF = /<square /.test(x.bytes.toString()); const get = async (label, item, test, act = null) => { try { const f = await menuFile(page, t, item, act); checks[label] = test(zip(f.bytes)); } catch { checks[label] = false; await page.keyboard.press('Escape'); } };
      await get('review package', /review package/, (n) => ['manifest.json', 'annotations.xfdf', 'audit-log.json', 'thumbnails/page-001.png'].every((f) => n.includes(f))); await get('PowerPoint', /PowerPoint/, (n) => n.filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f)).length === 4, (d) => d.getByRole('button', { name: 'Export', exact: true }).click()); await get('job file', /job file/, (n) => n.includes('package.json') && n.some((f) => /^pages\/.*\.pdf$/.test(f))); return t.share(checks);
    },
  },
  {
    name: 'a file brought in: PDF, picture, a broken one', kind: 'works',
    async run(t) {
      const user = await t.makeUser('files-in'); await t.admin.from('documents').delete().eq('user_id', user.id); const page = await t.openWindow({ user }); const checks = {}; const png = new t.PNG({ width: 300, height: 200 }); png.data.fill(180);
      const pick = async (name, buffer, mimeType) => { const sheet = page.locator('[data-home-new-sheet]:not([inert] *)'); if (!await sheet.isVisible().catch(() => false)) await t.button(page, 'New / Import').click(); const [c] = await Promise.all([page.waitForEvent('filechooser'), sheet.getByRole('button', { name: 'Choose a file', exact: true }).click()]); await c.setFiles({ name, buffer, mimeType }); };
      const listed = async (name) => (await t.until(async () => { const go = page.getByRole('button', { name: /^(Import|Add|Create|Upload)\b/ }).filter({ visible: true }); if (await go.count()) await go.last().click({ timeout: 800 }).catch(() => {}); return !!((await t.admin.from('documents').select('id').eq('user_id', user.id).ilike('name', `${name}%`)).data || []).length; }, 14000, 400)) != null;
      const home = async () => { await page.goto('/'); await page.getByText('Home', { exact: true }).filter({ visible: true }).first().click(); await t.homeReady(page); await t.wait(600); };
      await pick('Eval plan.pdf', await t.plainPdf(2), 'application/pdf'); checks.PDF = await listed('Eval plan'); await home(); await pick('Eval photo.png', t.PNG.sync.write(png), 'image/png'); checks.picture = await listed('Eval photo'); await home();
      await pick('Eval broken.pdf', Buffer.from('%PDF-1.7\nnot a pdf at all'), 'application/pdf'); checks['broken: says so'] = (await t.until(async () => /damaged|couldn.t|can.t|isn.t a|not a PDF|broken/i.test(await t.said(page)), 9000)) != null; return t.share(checks);
    },
  },
  {
    name: 'a file with a password: skipped, a wrong password, the right one', kind: 'works',
    async run(t) {
      const user = await t.makeUser('files-in'); await t.admin.from('documents').delete().eq('user_id', user.id); const page = await t.openWindow({ user }); const checks = {}; const f = `/tmp/eval-lock-${process.pid}.pdf`; fs.writeFileSync(f, await t.plainPdf(2)); execFileSync('python3', ['-c', "import sys,pypdf;w=pypdf.PdfWriter(clone_from=sys.argv[1]);w.encrypt('open sesame');w.write(sys.argv[1])", f]); const locked = { name: 'Eval locked.pdf', buffer: fs.readFileSync(f), mimeType: 'application/pdf' }; fs.unlinkSync(f);
      const pick = async (files) => { await page.goto('/'); await t.homeReady(page); await t.wait(500); const dt = await page.evaluateHandle((list) => { const d = new DataTransfer(); for (const x of list) d.items.add(new File([Uint8Array.from(atob(x.data), (c) => c.charCodeAt(0))], x.name, { type: x.type })); return d; }, files.map((x) => ({ name: x.name, type: x.mimeType, data: Buffer.from(x.buffer).toString('base64') }))); const main = page.locator('main').filter({ visible: true }).first(); for (const type of ['dragenter', 'dragover', 'drop']) await main.dispatchEvent(type, { dataTransfer: dt }); };
      const has = async (name) => !!((await t.admin.from('documents').select('id').eq('user_id', user.id).ilike('name', `${name}%`)).data || []).length;
      const go = async () => { const b = page.getByRole('button', { name: /^(Import|Add|Create|Upload)\b/ }).filter({ visible: true }); if (await b.count()) await b.last().click({ timeout: 800 }).catch(() => {}); };
      const skip = page.getByRole('button', { name: 'Skip this file', exact: true }).filter({ visible: true }); const asked = async () => (await t.until(async () => { if (await skip.count()) return true; await go(); return false; }, 12000, 400)) != null;
      await pick([locked, { name: 'Eval beside.pdf', buffer: await t.plainPdf(1), mimeType: 'application/pdf' }]); checks['asks for the password'] = await asked(); await t.picture(page, 'locked-file'); await skip.click().catch(() => {}); checks['the other file still comes in'] = (await t.until(async () => { await go(); return has('Eval beside'); }, 12000, 400)) != null; checks['the skipped one does not'] = !(await has('Eval locked'));
      await pick([locked]); checks['asks again'] = await asked(); const word = page.locator('input[type=password]').filter({ visible: true }).last(); await word.fill('wrong'); await word.press('Enter'); checks['says the password is wrong'] = (await t.until(async () => /wrong|didn.t|doesn.t|incorrect|not right|try again/i.test((await t.said(page)).toString()), 6000)) != null; await word.fill('open sesame'); await word.press('Enter'); checks['opens with the right one'] = (await t.until(async () => { if (!await word.isVisible().catch(() => false)) await go(); return has('Eval locked'); }, 15000, 400)) != null; return t.share(checks);
    },
  },
  {
    name: 'an Annotated copy of a 36-sheet set, from the press to the file', kind: 'speed',
    async run(t) { const { page } = await start(t, 'big', `${t.FIX}/package2-rev4.pdf`); await t.draw(page, 'r', [0.1, 0.1, 0.25, 0.25]); await t.idle(page); return t.fast((await exportPdf(page, t, 'Annotated')).ms, 3000, 15000); },
  },
];
