// A document goes to Plot and Walkthru whole, and a job from Plot comes in.
// The transfer store is a small stand-in here (port 9100); the functions server
// is started with SUITE_TRANSFER_R2_ENDPOINT=https://qa-eval.r2.cloudflarestorage.com
// and SUITE_TRANSFER_R2_SERVER_ENDPOINT=http://127.0.0.1:9100.
import http from 'node:http';
import JSZip from 'jszip';

const STORE = 'https://qa-eval.r2.cloudflarestorage.com'; const kept = new Map(); let server = null;
const keyOf = (url) => decodeURIComponent(new URL(url, STORE).pathname);
async function store() {
  if (server) return;
  server = http.createServer((q, a) => { const b = kept.get(keyOf(q.url)); if (q.method === 'PUT' || q.method === 'POST') { q.resume(); a.writeHead(200).end(); return; } if (!b) { a.writeHead(404).end(); return; } a.writeHead(200, { 'content-length': b.length, 'content-type': 'application/zip' }); a.end(q.method === 'HEAD' ? undefined : b); });
  await new Promise((ok, no) => { server.once('error', no); server.listen(9100, '127.0.0.1', ok); }); server.unref();
}
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
/** WebKit does not show the test a file that is sent, so there it goes out as text. */
const sendText = (to) => { const real = window.fetch; window.fetch = async (url, init) => { if (!String(url?.url || url).startsWith(to) || !(init?.body instanceof Blob)) return real(url, init); const b = new Uint8Array(await init.body.arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return real(url, { ...init, headers: { 'Content-Type': 'text/plain' }, body: `b64:${btoa(s)}` }); }; };
const asText = async (page, t) => { if (t.ENGINE !== 'webkit') return; await page.context().addInitScript(sendText, STORE); await page.evaluate(sendText, STORE); };
const sent = (q) => { const text = q.postData() || ''; return text.startsWith('b64:') ? Buffer.from(text.slice(4), 'base64') : q.postDataBuffer(); };
const join = async (page, t) => { await asText(page, t); await page.context().route(`${STORE}/**`, async (r) => { const q = r.request(); if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors }); if (q.method() === 'PUT') { kept.set(keyOf(q.url()), sent(q)); return r.fulfill({ status: 200, headers: cors }); } const b = kept.get(keyOf(q.url())); return b ? r.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/zip' }, body: b }) : r.fulfill({ status: 404, headers: cors }); }); };

/** A file with two marks, and two doors whose lines are answered. */
async function walk(t, name) {
  await store(); const user = await t.makeUser('handoff'); await t.admin.from('templates').delete().eq('user_id', user.id);
  const part = { id: 'm1', name: 'Doors walk', categories: [{ id: 'c1', name: 'Doors', checklist: [{ id: 'i1', text: 'Closer fitted' }, { id: 'i2', text: 'Lock model', kind: 'text' }] }] };
  await t.rows('template', t.admin.from('templates').insert({ user_id: user.id, name: 'Eval doors', config: { id: 't1', name: 'Eval doors', spaces: [part], modules: [part] } }));
  const doc = await t.makeDoc(user, { name: `Handoff ${name} ${Date.now() % 1e6}.pdf` }); const page = await t.openWindow({ user }); await join(page, t); await t.openDoc(page, doc);
  await t.draw(page, 'r', [0.1, 0.6, 0.3, 0.8]); await t.draw(page, 'o', [0.5, 0.6, 0.7, 0.8]); await t.idle(page);
  await t.button(page, 'Survey').click(); await t.wait(1200); const pick = page.getByText('Choose a survey template', { exact: true }); if (await pick.isVisible().catch(() => false)) { await page.getByText('Eval doors', { exact: true }).filter({ visible: true }).last().click(); await t.wait(1500); }
  for (const [n, b] of [['D-101', [0.2, 0.2, 0.3, 0.32]], ['D-102', [0.5, 0.2, 0.6, 0.32]]]) { await t.button(page, /^(Pinned )?Rectangle marker$/).click(); await t.wait(200); await t.drag(page, await t.at(page, b[0], b[1]), await t.at(page, b[2], b[3])); await t.wait(500); await page.keyboard.type(n); await page.keyboard.press('Enter'); await t.wait(600); }
  const lock = page.getByPlaceholder('Type').filter({ visible: true }).first(); await lock.fill('Mortice 5 lever'); await lock.press('Tab'); await t.wait(500); await t.settled(doc); await t.wait(1200); return { user, doc, page };
}
async function send(t, page, app) {
  const opened = []; page.context().on('request', (r) => { if (/transfer=/.test(r.url())) opened.push(r.url()); }); const before = new Set(kept.keys());
  await t.button(page, 'Share or export').click(); await page.getByRole('menuitem', { name: `Send to ${app}` }).click(); const card = page.locator('[data-suite-send]'); await card.waitFor(); await t.picture(page, `handoff-${app}`);
  const start = Date.now(); await card.getByRole('button', { name: 'Send', exact: true }).click(); await t.until(() => [...kept.keys()].some((k) => !before.has(k)), 25000); const ms = Date.now() - start; await t.wait(2500);
  const key = [...kept.keys()].find((k) => !before.has(k)); if (!key) return { ms, said: await t.said(page) }; const zip = await JSZip.loadAsync(kept.get(key)); return { ms, zip, job: JSON.parse(await zip.file('package.json').async('string')), opened, windowShut: !(await card.isVisible().catch(() => false)) };
}
const whole = async (t, got, app) => {
  if (!got.job) return t.right(false, `nothing was sent: ${got.said}`); const { job, zip, opened } = got; const items = job.items || []; const pdfs = await Promise.all((job.pages || []).map(async (p) => (await t.PDFDocument.load(await zip.file(p.file).async('nodebuffer'))).getPageCount() > (p.pageIndex || 0)));
  return t.share({ 'four pages, each with its PDF': pdfs.length === 4 && pdfs.every(Boolean), 'two devices': items.length === 2, 'their names': items.map((i) => i.tag || i.name).sort().join() === 'D-101,D-102', 'one shared id each': new Set(items.map((i) => i.suiteId)).size === 2, 'their Category': items.every((i) => i.library?.categoryName === 'Doors'), 'their spot': items.some((i) => Math.abs(i.position?.x - 0.25) < 0.03 && Math.abs(i.position?.y - 0.26) < 0.03), 'the answer': JSON.stringify(job).includes('Mortice 5 lever'), 'the two marks': JSON.stringify(job).match(/"(rect|ellipse|rectangle|square|circle)"/gi)?.length >= 2, [`${app} opens with it`]: opened.some((u) => u.includes(app === 'Plot' ? 'plot.kalvoe.com' : 'walkthru.kalvoe.com')), 'the window shuts': got.windowShut });
};
export default [
  ...['Plot', 'Walkthru'].map((app) => ({ name: `Send to ${app}: the job holds pages, devices, answers and marks`, kind: 'works', async run(t) { const { page } = await walk(t, app); return whole(t, await send(t, page, app), app); } })),
  { name: 'a job from Plot arrives: its pages, devices and tags', kind: 'works', async run(t) {
    await store(); const user = await t.makeUser('handoff'); await t.admin.from('templates').delete().eq('user_id', user.id); const page = await t.openWindow({ user }); await join(page, t);
    const zip = new JSZip(); const id = `${Date.now()}`; const tags = ['C-1-01', 'C-1-02', 'R-1-01'];
    zip.file('pages/p1.pdf', await t.plainPdf(2)); zip.file('package.json', JSON.stringify({ format: 'kalvoe.job', version: 1, sourceApp: 'plot', job: { id: `plot-${id}`, name: `Plot job ${id.slice(-6)}` }, pages: [0, 1].map((n) => ({ pageId: `p${n + 1}`, file: 'pages/p1.pdf', pageIndex: n })), items: tags.map((tag, i) => ({ suiteId: `s-${id}-${i}`, tag, library: { categoryName: i < 2 ? 'Camera' : 'Reader' }, pageId: i < 2 ? 'p1' : 'p2', position: { x: 0.2 + i * 0.2, y: 0.4 } })) }));
    const blob = await zip.generateAsync({ type: 'nodebuffer' }); const ask = (body) => page.evaluate(async (b) => { const k = Object.keys(localStorage).find((x) => /^sb-.*-auth-token$/.test(x)); const r = await fetch('/functions/v1/suite-transfer', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${JSON.parse(localStorage[k]).access_token}` }, body: JSON.stringify(b) }); return r.json(); }, body);
    const up = await ask({ op: 'upload', sourceApp: 'plot', targetApp: 'survey', title: 'Plot job', bytes: blob.length, metadata: {} }); if (!up.uploadUrl) return t.right(false, `not taken: ${JSON.stringify(up).slice(0, 160)}`);
    kept.set(keyOf(up.uploadUrl), blob); await ask({ op: 'commit', transferId: up.transferId, bytes: blob.length });
    await page.goto(`/?transfer=${up.transferId}`); const card = page.getByRole('dialog').filter({ hasText: 'Add from a job file' }).last(); await card.waitFor({ timeout: 20000 }); await t.picture(page, 'handoff-arrives'); const words = await card.innerText();
    await card.getByRole('button', { name: 'Make a Template from this job' }).click(); await t.wait(2500); await card.getByRole('button', { name: 'Add job' }).click(); await card.waitFor({ state: 'hidden', timeout: 30000 }); await t.wait(4000);
    const { data } = await t.admin.from('documents').select('id,name,page_count').eq('user_id', user.id).order('created_at', { ascending: false }).limit(1); const doc = data[0]; const checks = { 'the window counts the devices': /3 of 3|\b3 devices/.test(words), 'its two pages': doc?.page_count === 2, 'named as the job': doc?.name.includes(id.slice(-6)) };
    if (!await page.locator('.survey-pdfjs-page-div').count()) await t.openDoc(page, doc); await t.drawn(page, 1500); const pick = t.button(page, 'Survey'); if (await pick.count()) { await pick.click(); await t.wait(2500); }
    const body = await page.evaluate(() => document.body.innerText); checks['its Categories'] = /Camera/.test(body) && /Reader/.test(body); await t.picture(page, 'handoff-arrived');
    await t.button(page, 'Show Survey Markers in Camera').click(); await t.wait(700); checks['their tags'] = (await page.locator('input.survey-marker-name-inline').evaluateAll((e) => e.map((x) => x.value).join())) === 'C-1-01,C-1-02'; checks['two dots on page 1, on their spots'] = await page.evaluate(() => { const box = document.querySelector('.survey-pdfjs-page-div').getBoundingClientRect(); const dots = [...document.querySelectorAll('[data-survey-marker-shape]')].map((e) => e.getBoundingClientRect()).map((r) => [(r.x + r.width / 2 - box.x) / box.width, (r.y + r.height / 2 - box.y) / box.height]); return [0.2, 0.4].every((x) => dots.some((d) => Math.abs(d[0] - x) < 0.01 && Math.abs(d[1] - 0.4) < 0.01)); }); return t.share(checks);
  } },
  ...['Plot', 'Walkthru'].map((app) => ({ name: `a whole project goes to ${app}, and one file of it`, kind: 'works', async run(t) {
    await store(); const user = await t.makeUser('handoff'); const name = `Tower ${app} ${Date.now() % 1e6}`; const id = await t.makeProject(user, name); const north = await t.makeDoc(user, { name: `North ${Date.now() % 1e6}.pdf`, projectId: id }); await t.makeDoc(user, { name: `South ${Date.now() % 1e6}.pdf`, projectId: id });
    const page = await t.openWindow({ user }); await join(page, t); await t.homeReady(page); await t.button(page, /^Projects/).first().click(); await t.wait(1200); const row = page.getByText(name, { exact: true }).filter({ visible: true }).last(); const checks = {};
    const go = async () => { const before = new Set(kept.keys()); await page.getByRole('menuitem', { name: `Send to ${app}`, exact: true }).filter({ visible: true }).click(); const card = page.locator('[data-suite-send]'); if (await card.waitFor({ timeout: 3000 }).then(() => true, () => false)) { await t.picture(page, `handoff-project-${app}`); await card.getByRole('button', { name: 'Send', exact: true }).click(); } await t.until(() => [...kept.keys()].some((k) => !before.has(k)), 25000); await t.wait(1200); const keys = [...kept.keys()].filter((k) => !before.has(k)); return Promise.all(keys.map(async (k) => JSON.parse(await (await JSZip.loadAsync(kept.get(k))).file('package.json').async('string')))); };
    const sources = (jobs) => jobs.reduce((n, j) => n + (j.pages || []).length, 0);
    await row.click({ button: 'right' }); await t.wait(300); const all = await go(); checks['both files, all eight pages'] = sources(all) === 8; checks['the project’s name goes with it'] = JSON.stringify(all).includes(name);
    await page.goto('/'); await t.homeReady(page); await t.button(page, /^Projects/).first().click(); await t.wait(1000); await page.getByText(name, { exact: true }).filter({ visible: true }).last().dblclick(); await t.wait(1500); await page.getByText(north.name, { exact: true }).filter({ visible: true }).last().click({ button: 'right' }); await t.wait(300); const one = await go(); checks['one file, its four pages only'] = sources(one) === 4; if (!all.length || !one.length) checks[`said: ${(await t.said(page)).slice(0, 2).join(' / ')}`] = false; return t.share(checks);
  } })),
  { name: 'Send: from the press to the file on its way', kind: 'speed', async run(t) { const { page } = await walk(t, 'speed'); const got = await send(t, page, 'Plot'); return t.fast(got.ms, 1500, 8000); } },
];
