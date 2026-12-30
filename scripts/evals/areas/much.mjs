// Long lists of everything: how fast each opens, and that every row is there.
const list = (n, make) => Array.from({ length: n }, (_, i) => make(i + 1));
const pour = async (t, table, all, size = 500) => { for (let i = 0; i < all.length; i += size) await t.rows(table, t.admin.from(table).insert(all.slice(i, i + size))); };
const LONG = 'Averyveryverylongnamewithoutasinglespaceinitthatgoesonandonandon'.repeat(2);
const tab = (page, name) => page.getByRole('tab', { name }).filter({ visible: true }).first();
/** Press, then the time until `seen` holds. */
async function timed(t, press, seen, ms = 15000) { const s = Date.now(); await press(); const ok = await t.until(seen, ms, 20); return ok == null ? null : Date.now() - s; }
/** Letters typed one by one: the slowest one, to the next picture. */
async function typing(page, field, words) {
  await field.click(); let worst = 0;
  for (const letter of words) { const s = Date.now(); await page.keyboard.type(letter); await page.evaluate(() => new Promise((r) => { requestAnimationFrame(() => setTimeout(r, 0)); })); worst = Math.max(worst, Date.now() - s); await page.waitForTimeout(40); }
  return worst;
}
const wide = (page) => page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
/** Words of a long name that run past the box that cuts them, with no "…". */
const cut = (page) => page.evaluate(() => { const out = new Set(); const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { if (!/Averyvery/.test(n.data)) continue; const el = n.parentElement; if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue; const r = document.createRange(); r.selectNodeContents(n); const box = r.getBoundingClientRect(); if (box.bottom < 0 || box.top > innerHeight) continue; let a = el; let dots = false; let edge = innerWidth; while (a && a !== document.body) { const c = getComputedStyle(a); if (c.overflowX !== 'visible') { if (c.textOverflow === 'ellipsis' || c.webkitLineClamp !== 'none') dots = true; edge = Math.min(edge, a.getBoundingClientRect().right); if (box.right > edge + 1) break; } a = a.parentElement; } if (box.right > edge + 1 && !dots) out.add(String(el.className).slice(0, 40)); } return [...out]; });
const says = (page, re) => page.evaluate((s) => new RegExp(s).test(document.body.innerText), re.source);

/** Someone with 900 files on Home. */
async function files900(t) {
  const user = await t.makeUser('much-files'); const { count } = await t.admin.from('documents').select('id', { count: 'exact', head: true }).eq('user_id', user.id);
  if (count < 900) await pour(t, 'documents', list(900 - count, (i) => { const id = crypto.randomUUID(); return { id, user_id: user.id, name: i === 5 ? `${LONG}.pdf` : `Floor plan ${String(i).padStart(3, '0')}.pdf`, file_path: `${user.id}/${id}.pdf`, file_size: 48000 + i, page_count: 1 + (i % 9), content_sha256: id.replaceAll('-', '').repeat(2) }; }));
  return user;
}

export default [
  { name: 'Home with 900 files: the first rows, and the longest the page stands still', kind: 'speed', async run(t) {
    const user = await files900(t); const page = await t.openWindow({ user }); await page.addInitScript(() => { window.stood = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.stood = Math.max(window.stood, e.duration); }).observe({ type: 'longtask', buffered: true }); });
    await page.reload(); const start = Date.now(); await t.until(() => says(page, /Floor plan 0?\d\d/), 20000, 20); const ms = Date.now() - start; await t.wait(2500); const all = await page.evaluate(() => [...document.querySelectorAll('.documents-ledger-scroll')].find((e) => e.checkVisibility())?.scrollHeight); const stood = await page.evaluate(() => Math.round(window.stood)); await t.picture(page, 'much-files');
    if (!(all > 900 * 30)) return { score: 0, note: `the list is ${all}px tall` };
    const a = t.fast(ms, 900, 6000), b = t.fast(stood, 250, 2000); return a.score < b.score ? a : { ...b, note: `rows ${ms} ms, still ${stood} ms` };
  } },
  { name: 'Home with 900 files: the line you read stays when files arrive above', kind: 'look', async run(t) {
    const user = await files900(t); const page = await t.openWindow({ user }); await t.homeReady(page); await t.wait(2500);
    const line = () => page.evaluate(() => { const row = document.querySelector('.eval-line'); return row?.isConnected ? Math.round(row.getBoundingClientRect().top) : null; });
    const got = await page.evaluate(() => { const box = [...document.querySelectorAll('.documents-ledger-scroll')].find((e) => e.checkVisibility()); box.scrollTop = 4000; return box.scrollTop; }); await t.wait(700);
    await page.evaluate(() => { const box = [...document.querySelectorAll('.documents-ledger-scroll')].find((e) => e.checkVisibility()).getBoundingClientRect(); let row = document.elementFromPoint(box.left + 200, box.top + box.height / 2); while (row.parentElement && row.parentElement.getBoundingClientRect().height < 120) row = row.parentElement; row.classList.add('eval-line'); });
    const was = await line(); const name = `Newest ${Date.now() % 1e6}.pdf`; await t.makeDoc(user, { name }); await page.evaluate(() => window.dispatchEvent(new CustomEvent('survey:document-versions-changed', { detail: { restored: true } })));
    const came = await t.until(() => page.evaluate((n) => document.body.textContent.includes(n), name), 20000); await t.wait(800); const now = await line(); await t.picture(page, 'much-files-stay');
    return t.share({ [`scrolled (${got})`]: got > 3000, 'the new file came': came != null, [`the line stayed (${was} to ${now})`]: now != null && Math.abs(now - was) <= 2 });
  } },
  { name: 'a project of 120 files: the line you read stays when a file arrives above', kind: 'look', async run(t) {
    const user = await t.makeUser('much-inside'); const name = `Inside ${Date.now() % 1e6}`; const id = await t.makeProject(user, name);
    await pour(t, 'documents', list(120, (i) => { const doc = crypto.randomUUID(); return { id: doc, user_id: user.id, project_id: id, name: `Sheet ${String(i).padStart(3, '0')}.pdf`, file_path: `${user.id}/${doc}.pdf`, file_size: 48000 + i, page_count: 2, content_sha256: doc.replaceAll('-', '').repeat(2) }; }));
    const page = await t.openWindow({ user }); await t.homeReady(page); await t.button(page, /^Projects/).first().click(); const row = page.getByText(name, { exact: true }).filter({ visible: true }).last(); await row.waitFor(); await row.click(); await t.until(() => says(page, /Sheet \d\d\d/), 9000); await t.wait(1200);
    const rows = () => page.evaluate(() => [...document.querySelectorAll('.projects-file-rows [data-document-id]')].filter((e) => e.checkVisibility()).map((e) => e.dataset.documentId));
    const line = () => page.evaluate(() => { const at = document.querySelector('.eval-line'); return at?.isConnected ? Math.round(at.getBoundingClientRect().top) : null; });
    await page.evaluate(() => { const all = [...document.querySelectorAll('.projects-file-rows [data-document-id]')].filter((e) => e.checkVisibility()); all[70].scrollIntoView({ block: 'center' }); all[70].classList.add('eval-line'); }); await t.wait(600);
    const was = await line(); const top = `Newest ${Date.now() % 1e6}.pdf`; const doc = await t.makeDoc(user, { name: top, projectId: id }); await page.evaluate(() => window.dispatchEvent(new CustomEvent('survey:document-versions-changed', { detail: { restored: true } })));
    await t.until(async () => (await rows()).includes(doc.id), 20000); await t.wait(800); const at = (await rows()).indexOf(doc.id); const now = await line(); await t.picture(page, 'much-inside');
    return t.share({ [`the new file came, line ${at}`]: at >= 0, [`the line stayed (${was} to ${now})`]: now != null && Math.abs(now - was) <= 2 });
  } },
  { name: '300 projects: the list opens', kind: 'speed', async run(t) {
    const user = await t.makeUser('much-projects'); const have = (await t.admin.from('projects').select('id').eq('user_id', user.id).limit(301)).data || [];
    if (have.length < 300) await pour(t, 'projects', list(300 - have.length, (i) => ({ id: crypto.randomUUID(), user_id: user.id, name: i === 7 ? LONG : `Tower ${String(i).padStart(3, '0')}` })));
    const page = await t.openWindow({ user }); await t.homeReady(page); const ms = await timed(t, () => t.button(page, /^Projects/).first().click(), () => says(page, /300 projects/)); await t.wait(600); await t.picture(page, 'much-projects');
    return t.fast(ms ?? 9999, 700, 4000);
  } },
  { name: '300 projects: typing in search', kind: 'speed', async run(t) {
    const user = await t.makeUser('much-projects'); const page = await t.openWindow({ user }); await t.homeReady(page); await t.button(page, /^Projects/).first().click(); await t.wait(1500); return t.fast(await typing(page, page.getByPlaceholder('Search projects').filter({ visible: true }).first(), 'tower 299'), 100, 600);
  } },
  { name: 'a project with 400 issues: the list opens whole', kind: 'speed', async run(t) {
    const user = await t.makeUser('much-issues'); const name = `Issues ${Date.now() % 1e6}`; const id = await t.makeProject(user, name);
    await pour(t, 'project_items', list(400, (i) => ({ project_id: id, kind: 'issue', number: i, title: i === 3 ? LONG : `Door ${i} does not close`, status: ['open', 'pending', 'in_review', 'closed'][i % 4], created_by: user.id })));
    const page = await t.openWindow({ user }); await t.homeReady(page); await t.button(page, /^Projects/).first().click(); const row = page.getByText(name, { exact: true }).filter({ visible: true }).last(); await row.waitFor(); await row.click(); await t.wait(1200);
    const ms = await timed(t, () => tab(page, /^Issues/).click(), () => says(page, /Door (400|1) does not close/)); await t.wait(500); await t.picture(page, 'much-issues'); return t.fast(ms ?? 9999, 700, 4000);
  } },
  { name: 'a document with 2,000 history lines: History opens', kind: 'speed', async run(t) {
    const user = await t.makeUser('much-history'); const doc = await t.makeDoc(user, { name: `History ${Date.now() % 1e6}.pdf` });
    await pour(t, 'document_history_events', list(2000, (i) => ({ document_id: doc.id, user_id: user.id, client_event_id: `eval:${doc.id}:${i}`, event_type: 'local_annotation_history_added', source: 'local annotation history', page_number: 1 + (i % 4), annotation_id: crypto.randomUUID(), summary: `Eval much-history created a rectangle on page ${1 + (i % 4)}`, payload: {}, occurred_at: new Date(Date.now() - i * 60000).toISOString() })));
    const page = await t.openWindow({ user }); await t.openDoc(page, doc); await t.wait(1500); const ms = await timed(t, () => t.button(page, 'History').click(), () => says(page, /edited a mark/)); await t.wait(500); await t.picture(page, 'much-history'); return t.fast(ms ?? 9999, 500, 4000);
  } },
  { name: 'reading old History lines while new marks are made: the line stays put', kind: 'look', async run(t) {
    const user = await t.makeUser('much-reading'); const doc = await t.makeDoc(user, { name: `Reading ${Date.now() % 1e6}.pdf` });
    await pour(t, 'document_history_events', list(200, (i) => ({ document_id: doc.id, user_id: user.id, client_event_id: `eval:${doc.id}:${i}`, event_type: 'local_annotation_history_added', source: 'local annotation history', page_number: 1 + (i % 4), annotation_id: crypto.randomUUID(), summary: `Eval much-reading created a rectangle on page ${1 + (i % 4)}`, payload: {}, occurred_at: new Date(Date.now() - (i + 1) * 60000).toISOString() })));
    const page = await t.openWindow({ user }); await t.openDoc(page, doc); await t.wait(1500); await t.button(page, 'History').click(); await t.until(() => says(page, /a rectangle/), 6000);
    const line = () => page.evaluate(() => { const row = document.querySelector('.dh-row.eval-line'); return row ? Math.round(row.getBoundingClientRect().top) : null; });
    await page.evaluate(() => { const rows = [...document.querySelectorAll('.dh-row')].filter((e) => e.checkVisibility()); const row = rows[Math.min(80, rows.length - 1)]; row.scrollIntoView({ block: 'center' }); row.classList.add('eval-line'); }); await t.wait(600);
    const was = await line(); const rows = () => page.locator('.dh-row').count(); const had = await rows(); const other = await t.openWindow({ user }); await t.openDoc(other, doc); for (let i = 0; i < 3; i += 1) { await t.draw(other, 'r', [0.1 + i * 0.2, 0.1, 0.2 + i * 0.2, 0.2]); await t.wait(700); }
    await t.until(async () => (await rows()) >= had + 3, 12000); await t.wait(500); const now = await line(); await t.picture(page, 'much-reading'); return t.share({ [`new lines came (${had} to ${await rows()})`]: await rows() >= had + 3, [`the line stayed (${was} to ${now})`]: now != null && Math.abs(now - was) <= 2 });
  } },
  { name: 'a document with 400 comments: Comments opens', kind: 'speed', async run(t) {
    const user = await t.makeUser('much-comments'); const doc = await t.makeDoc(user, { name: `Comments ${Date.now() % 1e6}.pdf` });
    await pour(t, 'mark_comments', list(400, (i) => ({ document_id: doc.id, author_id: user.id, page_number: 1 + (i % 4), body: i === 2 ? LONG : `Check the height of door ${i}`, pin_kind: 'comment', pin_x: 40 + (i % 20) * 30, pin_y: 40 + Math.floor(i / 20) * 24 })));
    const page = await t.openWindow({ user }); await t.openDoc(page, doc); await t.wait(1500); const ms = await timed(t, () => t.button(page, 'Comments').click(), () => says(page, /height of door/)); await t.wait(500); await t.picture(page, 'much-comments'); return t.fast(ms ?? 9999, 500, 4000);
  } },
  { name: 'a template of 40 categories and 1,000 lines: opens to edit', kind: 'speed', async run(t) {
    const user = await t.makeUser('much-template'); await t.admin.from('templates').delete().eq('user_id', user.id); const part = { id: 'm1', name: 'Whole building', categories: list(40, (c) => ({ id: `c${c}`, name: c === 2 ? LONG : `Category ${c}`, checklist: list(25, (i) => ({ id: `c${c}i${i}`, text: `Line ${i} of ${c}` })) })) };
    await t.rows('template', t.admin.from('templates').insert({ user_id: user.id, name: 'Much template', config: { id: 't1', name: 'Much template', spaces: [part], modules: [part] } }));
    const page = await t.openWindow({ user }); await t.homeReady(page); await t.button(page, /^Templates/).first().click(); const row = page.getByText('Much template', { exact: true }).filter({ visible: true }).first(); await row.waitFor(); await t.wait(500);
    const ms = await timed(t, () => row.click(), () => page.evaluate(() => [...document.querySelectorAll('input,textarea')].some((el) => el.value === 'Category 1'))); await t.wait(600); await t.picture(page, 'much-template'); return t.fast(ms ?? 9999, 700, 4000);
  } },
  { name: 'long names never push the page sideways', kind: 'look', async run(t) {
    const checks = {}; const user = await t.makeUser('much-long'); const id = await t.makeProject(user, LONG); const doc = await t.makeDoc(user, { name: `${LONG}.pdf`, projectId: id }); const page = await t.openWindow({ user, width: 1024, height: 768 }); await t.homeReady(page);
    checks.Documents = !(await wide(page)); await page.getByText(`${LONG}.pdf`, { exact: true }).filter({ visible: true }).first().click(); await t.wait(700); checks['the preview shows it whole'] = !(await cut(page)).length; await t.button(page, /^Projects/).first().click(); await t.wait(1200); await page.getByText(LONG, { exact: true }).filter({ visible: true }).last().click(); await t.wait(800); checks.Projects = !(await wide(page)) && !(await cut(page)).length; await t.picture(page, 'much-long-project');
    await t.openDoc(page, doc); await t.wait(800); checks['the document'] = !(await wide(page)) && !(await cut(page)).length; await t.picture(page, 'much-long-doc'); return t.share(checks);
  } },
  { name: 'eight plan sets open in tabs: the eighth opens like the first', kind: 'speed', async run(t) {
    const user = await t.makeUser('much-tabs'); let docs = (await t.admin.from('documents').select('id,name').eq('user_id', user.id).order('name')).data || [];
    if (docs.length < 8) { for (let i = docs.length + 1; i <= 8; i += 1) await t.makeDoc(user, { name: `Tab ${String(i).padStart(2, '0')}.pdf`, pdf: `${t.FIX}/package2-rev4.pdf` }); docs = (await t.admin.from('documents').select('id,name').eq('user_id', user.id).order('name')).data; }
    const page = await t.openWindow({ user }); await t.homeReady(page); const took = [];
    for (const doc of docs.slice(0, 8)) {
      await page.mouse.click(16, 16); await t.until(() => page.evaluate(() => !document.querySelector('[data-viewer-tab]:not([data-tab-behind])')), 6000, 20); await t.wait(400);
      took.push(await timed(t, () => page.getByText(doc.name, { exact: true }).filter({ visible: true }).first().dblclick(), () => page.evaluate(() => Boolean(document.querySelector('[data-viewer-tab]:not([data-tab-behind])')?.querySelector('.survey-pdfjs-page-div canvas'))), 20000) ?? 20000); await t.wait(900);
    }
    await t.picture(page, 'much-tabs'); if (page.faults.length) return { score: 0, note: page.faults[0].slice(0, 160) }; return t.fast(t.middle(took.slice(5)), 2500, 9000);
  } },
];
