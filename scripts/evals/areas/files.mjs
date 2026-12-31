// What comes in and what goes out. Each file is read back by another reader.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { everyKind } from '../kinds.mjs';

const start = async (t, name, pdf = null) => { const user = await t.makeUser('files'); const doc = await t.makeDoc(user, { name: `Files ${name} ${Date.now() % 1e6}.pdf`, pdf }); const page = await t.openWindow({ user }); await t.openDoc(page, doc); return { user, doc, page }; };
async function menuFile(page, t, item, act = null) {
  await t.button(page, 'Share or export').click(); await t.wait(350); const next = page.waitForEvent('download', { timeout: 60000 }); next.catch(() => {});
  await page.getByRole('menuitem', { name: item }).filter({ visible: true }).first().click(); if (act) { await t.wait(700); await act(page.getByRole('dialog').last()); }
  const pressed = page.exportPressed || Date.now(); const file = await next; const ms = Date.now() - pressed; const kept = `/tmp/eval-out-${process.pid}-${Math.random().toString(36).slice(2)}`; await file.saveAs(kept); const bytes = fs.readFileSync(kept); fs.rmSync(kept); await t.wait(700); return { name: file.suggestedFilename(), bytes, ms };
}
const exportPdf = (page, t, mode, pages = null) => menuFile(page, t, /^Export PDF/, async (d) => { await d.getByText(mode, { exact: true }).first().click(); if (pages) await d.getByText(pages).first().click(); page.exportPressed = Date.now(); await d.getByRole('button', { name: 'Export', exact: true }).click(); });
const notes = async (t, bytes) => { const { PDFName } = await import('pdf-lib'); const d = await t.PDFDocument.load(bytes); return d.getPages().map((p) => { const a = p.node.lookup(PDFName.of('Annots')); return a ? Array.from({ length: a.size() }, (_, i) => a.lookup(i).lookup(PDFName.of('Subtype'))?.toString().slice(1)) : []; }); };
/** Dots of a colour on page 1, drawn by poppler: a reader that is not ours. */
function dots(bytes, test, t) { const f = `/tmp/eval-${process.pid}-${Math.random().toString(36).slice(2)}`; fs.writeFileSync(`${f}.pdf`, bytes); execFileSync('pdftoppm', ['-r', '72', '-png', '-f', '1', '-l', '1', '-singlefile', `${f}.pdf`, f]); const p = t.PNG.sync.read(fs.readFileSync(`${f}.png`)); let n = 0; for (let i = 0; i < p.data.length; i += 4) if (test(p.data[i], p.data[i + 1], p.data[i + 2])) n += 1; fs.rmSync(`${f}.pdf`); fs.rmSync(`${f}.png`); return n; }
const red = (r, g, b) => r > 180 && g < 110 && b < 110;
/** Where the red box stands on page 1, as parts of the page: [left, top, right, bottom], read by poppler. */
function redBox(bytes, t) {
  const f = `/tmp/eval-${process.pid}-${Math.random().toString(36).slice(2)}`; fs.writeFileSync(`${f}.pdf`, bytes);
  execFileSync('pdftoppm', ['-cropbox', '-scale-to', '800', '-png', '-f', '1', '-l', '1', '-singlefile', `${f}.pdf`, f]);
  const p = t.PNG.sync.read(fs.readFileSync(`${f}.png`)); fs.rmSync(`${f}.pdf`); fs.rmSync(`${f}.png`); const b = [1e9, 1e9, -1, -1];
  for (let y = 0; y < p.height; y += 1) for (let x = 0; x < p.width; x += 1) { const i = (y * p.width + x) * 4; if (red(p.data[i], p.data[i + 1], p.data[i + 2])) { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x + 1); b[3] = Math.max(b[3], y + 1); } }
  return [b[0] / p.width, b[1] / p.height, b[2] / p.width, b[3] / p.height];
}
// media box, crop box, turn, the size of one unit
const ODD_PAGES = {
  'cropped and turned': [[0, 0, 1000, 800], [200, 100, 800, 500], 90], 'counted from below zero, turned': [[-300, -200, 500, 400], null, 270],
  'units twice as big': [[0, 0, 400, 300], null, 0, 2], 'an inch square': [[0, 0, 72, 72]], 'ten metres wide': [[0, 0, 12000, 8000]],
  'cropped larger than the page': [[0, 0, 600, 400], [-50, -50, 900, 900]], 'corners the wrong way round': [[600, 400, 0, 0]],
};
/** Brings the document's file back in from Home, as its next version, and opens it. */
async function newVersion(t, page, user, doc, bytes, checks) {
  await page.getByText('Home', { exact: true }).filter({ visible: true }).first().click(); await t.homeReady(page); await t.wait(500);
  await t.button(page, 'New / Import').click(); const pick = page.locator('[data-home-new-sheet]:not([inert] *)').getByRole('button', { name: 'Choose a file', exact: true });
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), pick.click()]); await chooser.setFiles({ name: doc.name, buffer: bytes, mimeType: 'application/pdf' });
  await page.getByRole('dialog').getByRole('button', { name: 'Upload', exact: true }).click({ timeout: 9000 });
  const version = page.getByRole('button', { name: 'Upload as new version' }).filter({ visible: true }).first(); checks['offers a new version'] = (await t.until(() => version.isVisible(), 9000)) != null;
  if (!checks['offers a new version']) return false;
  await version.click(); checks['a second version'] = (await t.until(async () => (await t.admin.from('documents').select('id').eq('user_id', user.id).neq('id', doc.id)).data?.length > 0, 15000)) != null;
  await t.wait(3000); if (!await page.locator('.survey-pdfjs-page-canvas').filter({ visible: true }).count()) await page.getByText(doc.name, { exact: true }).filter({ visible: true }).first().dblclick();
  await t.drawn(page, 3000); return true;
}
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
    name: 'a mark on an odd page lands where it was drawn: cropped, turned, tiny, huge', kind: 'works',
    async run(t) {
      const { PDFName, degrees } = await import('pdf-lib'); const user = await t.makeUser('files'); const page = await t.openWindow({ user }); const checks = {};
      for (const [name, [media, crop, turn, unit]] of Object.entries(ODD_PAGES)) {
        const d = await t.PDFDocument.create(); const g = d.addPage([400, 300]); g.node.set(PDFName.of('MediaBox'), d.context.obj(media)); if (crop) g.node.set(PDFName.of('CropBox'), d.context.obj(crop)); if (turn) g.setRotation(degrees(turn)); if (unit) g.node.set(PDFName.of('UserUnit'), d.context.obj(unit));
        const doc = await t.makeDoc(user, { name: `Odd ${name}.pdf`, pdf: Buffer.from(await d.save({ useObjectStreams: false })) }); await t.openDoc(page, doc); await t.draw(page, 'r', [0.3, 0.3, 0.5, 0.5]); await t.idle(page);
        const box = redBox((await exportPdf(page, t, 'Annotated')).bytes, t); checks[name] = [0.3, 0.3, 0.5, 0.5].every((at, k) => Math.abs(box[k] - at) < 0.012);
      }
      return t.share(checks);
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
    name: 'XFDF, review package, PowerPoint and a saved copy open', kind: 'works',
    async run(t) {
      const { page, doc } = await start(t, 'others'); await t.draw(page, 'r', [0.1, 0.1, 0.25, 0.25]); await t.idle(page); await t.settled(doc); const checks = {};
      const zip = (b) => { const f = `/tmp/eval-${process.pid}.zip`; fs.writeFileSync(f, b); try { return execFileSync('unzip', ['-Z1', f]).toString().split('\n').filter(Boolean); } finally { fs.rmSync(f); } };
      const x = await menuFile(page, t, /XFDF/).catch((e) => ({ bytes: Buffer.from(e.message) })); checks.XFDF = /<square /.test(x.bytes.toString()); const get = async (label, item, test, act = null) => { try { const f = await menuFile(page, t, item, act); checks[label] = test(zip(f.bytes)); } catch { checks[label] = false; await page.keyboard.press('Escape'); } };
      await get('review package', /review package/, (n) => ['manifest.json', 'annotations.xfdf', 'audit-log.json', 'thumbnails/page-001.png'].every((f) => n.includes(f))); await get('PowerPoint', /PowerPoint/, (n) => n.filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f)).length === 4, (d) => d.getByRole('button', { name: 'Export', exact: true }).click()); await get('a copy to open again', /^Save a copy/, (n) => n.includes('package.json') && n.some((f) => /^pages\/.*\.pdf$/.test(f))); return t.share(checks);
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
    // KAL-978, on for everyone: an export changed in Adobe or Bluebeam, taken
    // back as a new version. The other app moves the drawing but never
    // Survey's own copy of the mark.
    name: 'an export changed in another PDF app comes back as it was changed', kind: 'works',
    async run(t) {
      const { PDFDict, PDFName, PDFString } = await import('pdf-lib'); const key = (k) => PDFName.of(k);
      const { user, doc, page } = await start(t, 'outside'); await t.admin.from('documents').delete().eq('user_id', user.id).neq('id', doc.id);
      await t.draw(page, 'r', [0.1, 0.1, 0.25, 0.2]); await t.draw(page, 'l', [0.1, 0.3, 0.3, 0.3]); await t.draw(page, 'o', [0.1, 0.4, 0.25, 0.5]); await t.draw(page, 'p', [0.1, 0.6, 0.3, 0.65]); await t.draw(page, 't', [0.5, 0.1, 0.8, 0.2]); await page.keyboard.type('Old words'); await t.idle(page); await t.draw(page, 'q', [0.5, 0.6, 0.65, 0.45]); await t.wait(400); await page.keyboard.type('Old note'); await t.key(page, 'Escape', 400); await t.idle(page); await t.settled(doc);
      const before = await t.marks(page); const out = await exportPdf(page, t, 'Annotated'); const pdf = await t.PDFDocument.load(out.bytes); const sheet = pdf.getPage(0); const word = (d, k) => { const v = pdf.context.lookup(d.get(key(k))); return v?.decodeText?.() ?? String(v ?? ''); };
      const keep = []; const seen = {}; const touched = PDFString.of("D:20261229120000-05'00'");
      for (const ref of sheet.node.Annots().asArray()) {
        const d = pdf.context.lookup(ref, PDFDict); const kind = word(d, 'Subtype').replace('/', ''); seen[kind] = true; if (kind === 'Ink') continue;
        if (['Square', 'Line', 'Circle', 'FreeText'].includes(kind)) d.set(key('M'), touched);
        if (kind === 'Square') d.set(key('Rect'), pdf.context.obj(d.lookup(key('Rect')).asArray().map((n, i) => n.asNumber() + (i % 2 ? 0 : 60))));
        if (kind === 'Line') d.set(key('C'), pdf.context.obj([0, 0, 1]));
        if (kind === 'Circle') { d.set(key('BS'), pdf.context.obj({ W: 6, S: 'S' })); d.delete(key('Border')); }
        if (kind === 'FreeText') { d.set(key('Contents'), PDFString.of(/note/.test(word(d, 'Contents')) ? 'New note with far more words in it than before' : 'New words')); d.delete(key('RC')); }
        keep.push(ref);
      }
      keep.push(pdf.context.register(pdf.context.obj({ Type: 'Annot', Subtype: 'Square', Rect: [400, 100, 480, 160], C: [0, 0.6, 0], F: 4, NM: PDFString.of('from-bluebeam'), T: PDFString.of('Someone else'), BS: { W: 2 } })));
      sheet.node.set(key('Annots'), pdf.context.obj(keep)); const bytes = Buffer.from(await pdf.save()); const checks = { [`all five went out (${Object.keys(seen)})`]: ['Square', 'Line', 'Circle', 'FreeText', 'Ink'].every((k) => seen[k]) };
      if (!await newVersion(t, page, user, doc, bytes, checks)) return t.share(checks); const words = () => page.evaluate(() => [...document.querySelectorAll('svg[data-svg-annotation-layer]')].filter((e) => e.checkVisibility({ visibilityProperty: true })).map((e) => e.textContent).join(' ')); await t.until(async () => /New words/.test(await words()), 15000); const after = await t.marks(page); await t.picture(page, 'files-outside-edits'); const of = (id) => after.find((m) => m.id === id); const x = (m) => +m.box.split(',')[0];
      const [box, line, oval, pen] = before.filter((m) => !m.id.startsWith('C')); checks['the moved box moved'] = !!of(box.id) && Math.abs(x(of(box.id)) - x(box) - 60) < 4; checks['the line is blue'] = /0000ff|0,\s*0,\s*255/i.test(of(line.id)?.paint || ''); checks['the oval is thicker'] = !!of(oval.id) && /stroke-width6/.test(of(oval.id).paint.replace(/\.0+\b/g, '')); checks['the deleted pen stroke stays away'] = !of(pen.id); checks['the new words'] = /New words/.test(await words()); checks['no word is cut off'] = await page.evaluate(() => [...document.querySelectorAll('svg[data-svg-annotation-layer] foreignObject div')].every((e) => e.scrollHeight <= e.clientHeight + 1)); checks['the callout\'s new words'] = /New note with far more words in it than before/.test(await words()); checks['the other app\'s mark is there'] = after.some((m) => m.box === '400,452,80,60');
      return t.share(checks);
    },
  },
  ...['back unchanged: the same marks, once each', 'deleted there: gone here'].map((what, way) => ({
    name: `every kind of mark through another PDF app, ${what}`, kind: 'works',
    async run(t) {
      const { PDFName } = await import('pdf-lib'); const checks = {}; const { user, doc, page } = await start(t, 'every'); await t.admin.from('documents').delete().eq('user_id', user.id).neq('id', doc.id);
      await everyKind(t, page); await t.settled(doc); const before = await t.marks(page); await t.picture(page, 'files-every-kind'); checks[`all drawn (${before.length})`] = before.length >= 19;
      const annots = async (bytes) => (await t.PDFDocument.load(bytes)).getPage(0).node.Annots()?.size() || 0; let { bytes } = await exportPdf(page, t, 'Annotated'); const first = await annots(bytes);
      if (way) { const pdf = await t.PDFDocument.load(bytes); pdf.getPage(0).node.set(PDFName.of('Annots'), pdf.context.obj([])); bytes = Buffer.from(await pdf.save()); }
      if (!await newVersion(t, page, user, doc, bytes, checks)) return t.share(checks);
      if (way) { await t.until(async () => (await t.marks(page)).length === 0, 40000); const left = await t.marks(page); await t.picture(page, 'files-every-kind-deleted'); checks[`all gone (${left.map((m) => m.id.slice(0, 12))})`] = left.length === 0; return t.share(checks); }
      await t.wait(5000); const after = await t.marks(page); await t.picture(page, 'files-every-kind-unchanged'); const news = after.filter((m) => !before.some((b) => b.id === m.id)); checks[`the same marks (${before.length} to ${after.length}, new: ${news.map((m) => m.id.slice(0, 12))})`] = t.sameMarks(before, after);
      const second = await annots((await exportPdf(page, t, 'Annotated')).bytes); checks[`exported again, once each (${first} then ${second})`] = first === second;
      await t.key(page, 'v'); await page.mouse.click(...Object.values(await t.at(page, 0.9, 0.9)).slice(0, 2)); await t.key(page, 'Control+a', 500); await t.picture(page, 'files-every-kind-picked'); await t.key(page, 'Delete', 800); await t.until(async () => (await t.marks(page)).length === 0, 4000); const still = await t.marks(page); await t.picture(page, 'files-every-kind-cleared'); checks[`all deleted here (${still.map((m) => m.id.slice(0, 12))})`] = still.length === 0;
      const third = await annots((await exportPdf(page, t, 'Annotated')).bytes); checks[`then none are exported (${third})`] = third === 0; return t.share(checks);
    },
  })),
  {
    name: 'pages moved, turned and mirrored, exported and brought back: each once, marks in place', kind: 'works',
    async run(t) {
      const { user, doc, page } = await start(t, 'turned'); await t.admin.from('documents').delete().eq('user_id', user.id).neq('id', doc.id); const checks = {};
      const show = async (n) => { await page.evaluate((k) => [...document.querySelectorAll(`.survey-pdfjs-page-div[data-page-number="${k}"]`)].find((e) => e.checkVisibility({ visibilityProperty: true }))?.scrollIntoView({ block: 'center' }), n); await t.wait(700); await t.until(() => page.evaluate((k) => /Sheet/.test([...document.querySelectorAll(`.survey-pdfjs-page-div[data-page-number="${k}"]`)].find((e) => e.checkVisibility({ visibilityProperty: true }))?.innerText || ''), n), 5000); };
      const act = async (n, item) => { if (!await t.button(page, `Page ${n}`).isVisible().catch(() => false)) { await t.button(page, 'Pages').click(); await t.wait(700); } await t.button(page, `Page ${n}`).click({ button: 'right' }); await t.wait(250); await page.getByRole('menuitem', { name: item, exact: true }).filter({ visible: true }).first().click(); await t.wait(1800); };
      /** Each page: its shape, its words, and where its mark sits, in shares of the page. */
      const look = async () => { const out = []; for (const n of [1, 2, 3, 4]) { await show(n); out.push(await page.evaluate((k) => { const div = [...document.querySelectorAll(`.survey-pdfjs-page-div[data-page-number="${k}"]`)].find((e) => e.checkVisibility({ visibilityProperty: true })); const b = div.getBoundingClientRect(); const share = (e) => { const r = e.getBoundingClientRect(); return [(r.left - b.left) / b.width, (r.top - b.top) / b.height, (r.right - b.left) / b.width, (r.bottom - b.top) / b.height].map((v) => v.toFixed(2)).join(' '); }; return [b.width > b.height ? 'wide' : 'tall', div.innerText.match(/Sheet \d/)?.[0], [...div.querySelectorAll('[data-annotation-id][data-annotation-index]')].map((g) => share(g.querySelector('path,rect') || g)).join(' + ')].join(' | '); }, n)); } return out; };
      for (const n of [1, 2, 3]) { await show(n); await t.draw(page, 'r', [0.15, 0.2, 0.35, 0.3], n); await t.idle(page); }
      await act(1, 'Cut'); await act(2, 'Paste below'); await act(1, 'Rotate right'); await act(3, 'Mirror horizontally'); await t.settled(doc); const before = await look(); await show(3); await t.picture(page, 'files-turned-before'); checks[`moved and turned (${before.join(' / ')})`] = /^tall \| Sheet 2/.test(before[0]) && /Sheet 1/.test(before[1]);
      const { bytes } = await exportPdf(page, t, 'Annotated'); const out = (await t.PDFDocument.load(bytes)).getPages().map((p) => p.getRotation().angle); checks[`the file is turned once (${out})`] = out[0] % 180 === 90 && !out[1];
      if (!await newVersion(t, page, user, doc, bytes, checks)) return t.share(checks);
      await page.getByText('v2', { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 20000 }); await t.wait(2000); const after = await look(); await show(3); await t.picture(page, 'files-turned-after'); after.forEach((now, i) => { checks[`page ${i + 1}: ${before[i]} is ${now}`] = now === before[i]; }); return t.share(checks);
    },
  },
  {
    name: 'New / Import: every quick paper, both turns, More, a picked file and a dropped file', kind: 'works',
    async run(t) {
      const user = await t.makeUser('files-new'); const wipe = () => t.admin.from('documents').delete().eq('user_id', user.id); await wipe();
      const page = await t.openWindow({ user }); await page.goto('/'); await t.homeReady(page); const checks = {}; const lost = []; page.on('pageerror', (e) => lost.push(e.message.slice(0, 80)));
      const open = async () => { await page.keyboard.press('Escape'); const home = page.getByText('Home', { exact: true }).first(); await home.click(); await t.wait(700); await t.button(page, /New \/ Import/).click(); await page.getByRole('dialog').first().waitFor(); await t.wait(350); };
      const got = async (ask, every) => { let v = null; await t.until(async () => Boolean(v = await ask()), 12000, every); return v; };
      const saved = (like) => got(async () => ((await t.admin.from('documents').select('id,name,page_count').eq('user_id', user.id).ilike('name', `${like}%`)).data || [])[0], 250);
      const shown = () => got(() => page.evaluate(() => { const e = [...document.querySelectorAll('.survey-pdfjs-page-div')].filter((x) => x.offsetParent && x.checkVisibility({ visibilityProperty: true, opacityProperty: true })); const r = e[0]?.getBoundingClientRect(); return r?.width > 50 ? { ratio: r.width / r.height, pages: Number(document.body.innerText.match(/\/\s*(\d+)/)?.[1] || e.length) } : null; }), 200);
      const near = (v, want) => Math.abs(v - want) < 0.012;
      for (const [label, name, sideways] of [['Blank document', 'Blank document', false], ['Notebook paper', 'Notebook paper', true], ['Grid paper', 'Grid paper', true], ['Dot paper', 'Dot paper', false]]) {
        await open(); const turn = page.getByRole('button', { name: /^(Portrait|Landscape)$/ }).filter({ visible: true }).first(); // Its name is what a press turns to, or what stands: read the sheet.
        const wide = () => page.evaluate((n) => { const b = [...document.querySelectorAll('[role=dialog] button')].find((x) => (x.getAttribute('aria-label') || x.innerText).trim() === n); const r = b?.querySelector('svg')?.getBoundingClientRect(); return r ? r.width > r.height : null; }, label);
        if (await wide() !== sideways) { await turn.click(); await t.wait(250); } checks[`${label}: the small sheet turns`] = await wide() === sideways;
        await t.button(page, label).click(); await t.until(async () => Math.abs((await shown())?.ratio - (sideways ? 11 / 8.5 : 8.5 / 11)) < 0.012, 6000, 150); const doc = await shown(); checks[`${label}: opens at once, ${sideways ? 'lying' : 'standing'} (${doc?.ratio?.toFixed(3)})`] = Boolean(doc) && near(doc.ratio, sideways ? 11 / 8.5 : 8.5 / 11);
        checks[`${label}: kept in the account`] = Boolean(await saved(name));
      }
      await open(); await t.button(page, 'More papers').click(); await t.wait(500); const box = page.getByRole('dialog').last(); await box.getByText('Graph 1 cm', { exact: true }).click();
      await box.locator('input[type=text],input:not([type])').first().fill('My graph'); await box.locator('input[type=number]').fill('3'); await box.getByRole('radio', { name: 'Landscape', exact: true }).click(); await t.button(page, 'Create').click();
      const graph = await shown(); checks[`More: a graph page, lying (${graph?.ratio?.toFixed(3)})`] = Boolean(graph) && near(graph.ratio, 11 / 8.5); const row = await saved('My graph'); checks[`More: its name and three pages (${row?.page_count})`] = row?.page_count === 3;
      const pdf = await t.plainPdf(2); // A look at the sheet names comes first; its button sends the file.
      const send = async () => { const b = page.getByRole('dialog').getByRole('button', { name: /^(Import|Add|Create|Upload)\b/ }).filter({ visible: true }).last(); await b.click({ timeout: 6000 }).catch(() => {}); };
      await open(); await page.locator('[role=dialog] input[type=file]').first().setInputFiles({ name: 'Picked file.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdf) }); await send(); checks['a picked file is kept'] = Boolean(await saved('Picked file'));
      await open(); const files = await page.evaluateHandle((data) => { const d = new DataTransfer(); d.items.add(new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], 'Dropped file.pdf', { type: 'application/pdf' })); return d; }, Buffer.from(await t.plainPdf(3, 'Dropped')).toString('base64')); // Not the same bytes, or it says you have it already.
      for (const kind of ['dragenter', 'dragover', 'drop']) await page.locator('[role=dialog]').first().dispatchEvent(kind, { dataTransfer: files }); await send(); checks['a file dropped on the window is kept'] = Boolean(await saved('Dropped file'));
      checks[`nothing broke ${lost.join('; ')}`] = !lost.length; return t.share(checks);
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
  ...['the window closed', 'the page loaded again', 'a new project of three files, the window closed'].map((how, n) => ({
    name: `a PDF on its way up, ${how}: it is whole at the next open`, kind: 'works',
    async run(t) {
      const user = await t.makeUser(`files-cut${n}`); await t.admin.from('documents').delete().eq('user_id', user.id); let page = await t.openWindow({ user }); await t.homeReady(page); const context = page.context(); let going = 0;
      const pdfs = await Promise.all((n === 2 ? [1, 2, 3] : [2]).map(async (pages, i) => ({ name: `Eval cut ${i}.pdf`, mimeType: 'application/pdf', buffer: Buffer.from(await t.plainPdf(pages)) }))); const up = /\/storage\/v1\/object\/documents\//;
      const stop = (r) => { if (r.request().method() !== 'POST') return r.fallback(); going += 1; return undefined; }; await context.route(up, stop);
      if (n === 2) { await t.button(page, /^Projects/).first().click(); await t.wait(900); await page.getByRole('button', { name: 'New project' }).filter({ visible: true }).first().click(); await t.wait(500); const card = page.getByRole('dialog').last(); await card.getByRole('textbox').first().fill(`Eval cut ${Date.now() % 1e6}`); await page.locator('input[type=file]').last().setInputFiles(pdfs); await t.wait(1000); await card.getByRole('button', { name: /^Create/ }).click(); }
      else { await page.locator('input[type=file]').first().setInputFiles(pdfs); await page.getByRole('button', { name: 'Upload', exact: true }).click(); }
      const cut = await t.until(() => going > 0, 15000); await t.wait(300); const stored = async () => { const { data } = await t.admin.from('documents').select('*').eq('user_id', user.id); return Promise.all((data || []).map(async (d) => Boolean((await t.admin.storage.from('documents').download(d.file_path)).data))); }; const half = await stored();
      if (n === 1) { await context.unroute(up, stop); await page.reload(); } else { const next = await context.newPage(); await page.close(); await context.unroute(up, stop); page = next; await page.goto('/'); }
      const whole = await t.until(async () => { const now = await stored(); return now.length === pdfs.length && now.every(Boolean); }, 15000, 500); const checks = { 'it was cut off': cut != null && !half.some(Boolean), 'every file is in, once': whole != null };
      if (n === 1) { await t.drawn(page, 800); checks['the open tab shows its page'] = await page.locator('.survey-pdfjs-page-div canvas').count() > 0; } return t.share(checks);
    },
  })),
  {
    name: 'an Annotated copy of a 36-sheet set, from the press to the file', kind: 'speed',
    async run(t) { const { page } = await start(t, 'big', `${t.FIX}/package2-rev4.pdf`); await t.draw(page, 'r', [0.1, 0.1, 0.25, 0.25]); await t.idle(page); return t.fast((await exportPdf(page, t, 'Annotated')).ms, 3000, 15000); },
  },
  {
    name: 'the message that a package is being made leaves when the answer comes', kind: 'look',
    async run(t) {
      const { page } = await start(t, 'message'); await t.button(page, 'Share or export').click(); await t.wait(350); await page.getByRole('menuitem', { name: /review package/ }).filter({ visible: true }).first().click();
      const up = () => page.locator('.app-toast').allTextContents(); const answered = await t.until(async () => (await up()).some((words) => /to export yet/.test(words)), 15000); await t.wait(500); const left = await up();
      return t.share({ 'an answer comes': Boolean(answered), [`only the answer is left: ${left.join(' + ')}`]: left.length === 1 && /to export yet/.test(left[0]) });
    },
  },
  {
    name: 'a signed PDF: the seal, a button and a watermark show on the page, close up, in the page list, turned and mirrored; Plain leaves the file as it is', kind: 'works',
    async run(t) {
      const { PDFName, PDFString } = await import('pdf-lib'); const d = await t.PDFDocument.create(); const checks = {};
      for (let n = 0; n < 2; n += 1) {
        const g = d.addPage([600, 400]); g.drawText(`Sheet ${n + 1}`, { x: 40, y: 340, size: 20 }); const { context } = d;
        const drawn = (rgb) => { const s = context.stream(`${rgb} rg 0 0 100 60 re f`, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 60] }); return context.obj({ N: context.register(s) }); };
        const mark = (Rect, rgb, more) => context.register(context.obj({ Type: 'Annot', Rect, F: 4, AP: drawn(rgb), ...more }));
        const list = [mark([100, 200, 200, 260], '1 0 0', { Subtype: 'Widget', FT: 'Sig', T: PDFString.of(`Seal ${n}`) }), mark([300, 200, 400, 260], '0 0 1', { Subtype: 'Widget', FT: 'Btn', Ff: 65536, T: PDFString.of(`Go ${n}`) }), mark([100, 80, 200, 140], '0 0.6 0', { Subtype: 'Watermark' })];
        g.node.set(PDFName.of('Annots'), context.obj(list)); if (!n) d.catalog.set(PDFName.of('AcroForm'), context.obj({ Fields: list.slice(0, 2), SigFlags: 3 })); else d.catalog.lookup(PDFName.of('AcroForm')).lookup(PDFName.of('Fields')).push(list[0]);
      }
      const given = Buffer.from(await d.save({ useObjectStreams: false })); const { page, doc } = await start(t, 'signed', given); await t.wait(600);
      /** Parts of a picture that are the seal's red, the button's blue and the watermark's green, and the middle of the red. */
      const colours = (png) => { const p = t.PNG.sync.read(png); const n = [0, 0, 0]; let x = 0; let y = 0; for (let i = 0; i < p.data.length; i += 4) { const [r, g, b] = p.data.subarray(i, i + 3); if (r > 200 && g < 60 && b < 60) { n[0] += 1; x += (i / 4) % p.width; y += Math.floor(i / 4 / p.width); } else if (b > 200 && r < 60 && g < 60) n[1] += 1; else if (g > 120 && r < 60 && b < 60) n[2] += 1; } return { parts: n.map((c) => c / (p.width * p.height)), at: [x / n[0] / p.width, y / n[0] / p.height] }; };
      const sheet = (n) => page.locator(`.survey-pdfjs-page-div[data-page-number="${n}"]`).filter({ visible: true }).first();
      const near = (a, b, by) => Math.abs(a - b) < by; const all = (c) => c.parts.every((v) => near(v, 0.025, 0.004));
      const flat = colours(await sheet(1).screenshot()); checks[`on the page (${flat.parts.map((v) => v.toFixed(3))})`] = all(flat) && near(flat.at[0], 0.25, 0.01) && near(flat.at[1], 0.425, 0.01);
      const file = await exportPdf(page, t, 'Plain'); checks['Plain is the same file, byte for byte'] = file.bytes.subarray(0, given.length).equals(given) && /^\s*%eval \S+\s*$/.test(file.bytes.subarray(given.length).toString()); // the bench adds one line, so no two files are the same
      checks['no words about marks that are not shown'] = !/not displayed|aren.t displayed/i.test(await t.said(page));
      await t.button(page, 'Pages').click(); await t.wait(1500); const small = colours(await t.button(page, 'Page 1').screenshot()); checks[`in the page list (${small.parts.map((v) => v.toFixed(3))})`] = small.parts.every((v) => v > 0.008);
      const act = async (item) => { await t.button(page, 'Page 1').click({ button: 'right' }); await t.wait(250); await page.getByRole('menuitem', { name: item, exact: true }).filter({ visible: true }).first().click(); await t.wait(2200); };
      await act('Mirror horizontally'); const flipped = colours(await sheet(1).screenshot()); checks[`mirrored (${flipped.at.map((v) => v.toFixed(2))})`] = all(flipped) && near(flipped.at[0], 0.75, 0.01); await act('Mirror horizontally');
      await act('Rotate right'); const box = await sheet(1).boundingBox(); const seen = { x: box.x, y: box.y, width: box.width, height: 880 - box.y }; const turned = colours(await page.screenshot({ clip: seen })); turned.at[1] *= seen.height / box.height; // a picture of the whole sheet would make the window taller, and the sheet fit anew
      checks[`turned (${turned.at.map((v) => v.toFixed(2))})`] = turned.parts.every((v) => near(v, 0.025 * box.height / seen.height, 0.004)) && near(turned.at[0], 0.575, 0.01) && near(turned.at[1], 0.25, 0.01); await t.button(page, 'Pages').click(); await t.wait(1500);
      const over = await t.at(page, 0.575, 0.25); await page.mouse.move(over.x, over.y); await page.keyboard.down('Control'); for (let i = 0; i < 20; i += 1) { await page.mouse.wheel(0, -120); await t.wait(40); } await page.keyboard.up('Control'); await t.wait(2500);
      const close = colours(await page.screenshot({ clip: { x: over.x - 40, y: over.y - 40, width: 80, height: 80 } })); await t.picture(page, `files-signed-close${close.parts[0] > 0.97 ? '' : '-wrong'}`); checks[`close up (${close.parts.map((v) => v.toFixed(2))})`] = close.parts[0] > 0.97;
      await t.settled(doc).catch(() => {}); return t.share(checks);
    },
  },
];
