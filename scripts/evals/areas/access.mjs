// Who may do what, access that ends, a sign-in that ends, a full device.
async function shared(t, role, name) {
  const owner = await t.makeUser('access-a'); const other = await t.makeUser('access-b'); const doc = await t.makeDoc(owner, { name: `Acc ${name} ${Date.now() % 1e6}.pdf` });
  await t.rows('share', t.admin.from('document_collaborators').insert({ document_id: doc.id, user_id: other.id, role, email: other.email, status: 'active', invited_by: owner.id }));
  return { owner, other, doc };
}
const setRole = (t, doc, user, role) => (role ? t.admin.from('document_collaborators').update({ role }) : t.admin.from('document_collaborators').delete()).eq('document_id', doc.id).eq('user_id', user.id);
export default [
  {
    name: 'a viewer can look, not draw', kind: 'works',
    async run(t) { const { other, doc } = await shared(t, 'viewer', 'view'); const p = await t.openWindow({ user: other }); await t.openDoc(p, doc); await t.wait(1200); await t.draw(p, 'r', [0.2, 0.2, 0.4, 0.4]); await t.wait(2500); return t.share({ 'no mark': (await t.marks(p)).length === 0, 'nothing saved': (await t.saves(doc)) === 0, 'no page errors': !p.faults.length }); },
  },
  {
    // Plot's view-only panels still offered changes (Dec 31); here Spaces told somebody with Pro to buy it.
    name: 'a viewer is offered no change: words, keys, paste, drop, panels, menus', kind: 'works',
    async run(t) {
      const { owner, other, doc } = await shared(t, 'viewer', 'offer'); const checks = {};
      const a = await t.openWindow({ user: owner }); await t.openDoc(a, doc); await t.draw(a, 'r', [0.1, 0.2, 0.3, 0.35]); await t.idle(a);
      await t.draw(a, 't', [0.4, 0.2, 0.7, 0.3]); await a.keyboard.type('Owner words'); await t.idle(a); await t.settled(doc); await a.context().close();
      const p = await t.openWindow({ user: other }); await t.openDoc(p, doc); await t.wait(1200); const before = JSON.stringify(await t.marks(p)); const saves = await t.saves(doc);
      const press = async (x, y, how) => { const at = await t.at(p, x, y); await p.mouse[how === 'double' ? 'dblclick' : 'click'](at.x ?? at[0], at.y ?? at[1], how === 'right' ? { button: 'right' } : {}); await t.wait(400); };
      const shows = (words) => p.evaluate((source) => { const re = new RegExp(source, 'i'); return [...document.querySelectorAll('button,[role=menuitem]')].filter((e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !e.disabled && e.getAttribute('aria-disabled') !== 'true').map((e) => (e.getAttribute('aria-label') || e.innerText || '').trim()).filter((name) => re.test(name)); }, words);
      await press(0.45, 0.23, 'double'); await t.wait(300); checks['a double-click opens no editor'] = !(await p.evaluate(() => document.activeElement?.matches('textarea,[contenteditable=true]'))); await p.keyboard.press('Escape');
      await press(0.2, 0.2); for (const k of ['Delete', 'Control+a', 'Delete', 'Control+v', 'Control+d', 'Enter', 'Escape']) await t.key(p, k, 120);
      await p.evaluate(async () => {
        const c = document.createElement('canvas'); c.width = 60; c.height = 40; c.getContext('2d').fillRect(0, 0, 60, 40); const blob = await new Promise((ok) => { c.toBlob(ok); });
        const data = () => { const d = new DataTransfer(); d.items.add(new File([blob], 'photo.png', { type: 'image/png' })); return d; };
        document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data(), bubbles: true, cancelable: true }));
        const page = document.querySelector('.survey-pdfjs-page-div'); const box = page.getBoundingClientRect(); const on = { bubbles: true, cancelable: true, clientX: box.x + 300, clientY: box.y + 300, dataTransfer: data() };
        for (const type of ['dragenter', 'dragover', 'drop']) page.dispatchEvent(new DragEvent(type, on));
      });
      await t.wait(900); await p.keyboard.press('Escape'); await t.wait(300); // a dropped picture becomes a new document of their own, after a window that asks
      await press(0.2, 0.27, 'right'); checks['right-click a mark'] = !(await shows('^(cut|delete|duplicate|edit|lock|group|arrange)')).length; await p.keyboard.press('Escape');
      const offers = '^(new|add|create|rename|delete|insert|upgrade|edit|rotate|cut|paste|move)\\b(?! label)'; const own = /bookmark/i; // a bookmark they add is their own
      for (const name of ['Pages', 'Bookmarks', 'Spaces', 'Layers', 'Library', 'Comments', 'Annotations']) {
        const tab = t.button(p, new RegExp(`^${name}`)).first(); const shut = await shows(offers); await tab.click(); await t.wait(600);
        const now = (await shows(offers)).filter((label) => !shut.includes(label) && !own.test(label)); checks[`${name} offers no change${now.length ? ` (${now.join(', ')})` : ''}`] = !now.length;
        if (name === 'Pages') { await p.getByRole('button', { name: 'Page 1 actions' }).click(); await t.wait(400); const menu = (await shows(offers)).filter((label) => !shut.includes(label)); checks[`a page's menu${menu.length ? ` (${menu.join(', ')})` : ''}`] = !menu.length; await p.keyboard.press('Escape'); await t.wait(200); }
        await tab.click(); await t.wait(350);
      }
      await t.wait(800); return t.share({ ...checks, 'marks as they were': JSON.stringify(await t.marks(p)) === before, 'nothing saved': (await t.saves(doc)) === saves, 'no page errors': !p.faults.length });
    },
  },
  {
    name: 'an editor made viewer: told so, tools go, and come back', kind: 'works',
    async run(t) {
      const { other, doc } = await shared(t, 'editor', 'role'); const p = await t.openWindow({ user: other }); await t.openDoc(p, doc); await t.wait(1500); const checks = {}; await t.draw(p, 'r', [0.1, 0.1, 0.2, 0.2]); await t.idle(p); await t.settled(doc);
      await setRole(t, doc, other, 'viewer'); checks['told so'] = (await t.until(async () => /view|access/i.test(await t.said(p)), 9000)) != null; await t.draw(p, 'r', [0.4, 0.1, 0.5, 0.2]); await t.wait(1200); checks['no new mark'] = (await t.marks(p)).length === 1;
      await setRole(t, doc, other, 'editor'); await t.wait(6000); await t.draw(p, 'r', [0.6, 0.1, 0.7, 0.2]); await t.wait(1200); checks['draws again'] = (await t.marks(p)).length === 2; return t.share(checks);
    },
  },
  {
    name: 'removed while the file is open: told so, the file closes to them', kind: 'works',
    async run(t) {
      const { other, doc } = await shared(t, 'editor', 'gone'); const p = await t.openWindow({ user: other }); await t.openDoc(p, doc); await t.wait(1500); await setRole(t, doc, other, null); const checks = {};
      checks['told so'] = (await t.until(async () => /access|removed|shared/i.test(await t.said(p)), 12000)) != null; const again = await t.openWindow({ user: other }); await again.goto(`/?docId=${doc.id}`); await t.wait(5000); checks['cannot open it again'] = !(await again.locator('.survey-pdfjs-page-div canvas').filter({ visible: true }).count()); checks['words say why'] = /access|not found|can.t|couldn.t|shared|permission/i.test(await t.said(again) + await again.evaluate(() => document.body.innerText)); return t.share(checks);
    },
  },
  {
    name: 'the sign-in ends while drawing: work kept, sent after signing in', kind: 'works',
    async run(t) {
      const user = await t.makeUser('access-end'); t.forgetSignIn(user); const doc = await t.makeDoc(user, { name: `End ${Date.now() % 1e6}.pdf` }); const p = await t.openWindow({ user }); await t.openDoc(p, doc); await t.wait(1500); await t.draw(p, 'r', [0.1, 0.1, 0.2, 0.2]); await t.idle(p); await t.settled(doc); const checks = {};
      const dead = await p.evaluate(() => { const k = Object.keys(localStorage).find((x) => /^sb-.*-auth-token$/.test(x)); const v = JSON.parse(localStorage[k]); const old = v.access_token; v.expires_at = Math.floor(Date.now() / 1000) - 10; v.refresh_token = 'gone'; localStorage[k] = JSON.stringify(v); return old; });
      await t.admin.auth.admin.signOut(dead, 'global').catch(() => {});
      await p.context().route(/rest\/v1|storage\/v1/, (r) => ((r.request().headers().authorization || '').includes(dead) ? r.fulfill({ status: 401, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"code":"PGRST303","message":"JWT expired"}' }) : r.fallback()));
      await t.draw(p, 'r', [0.3, 0.1, 0.4, 0.2]); await t.draw(p, 'r', [0.5, 0.1, 0.6, 0.2]); await t.idle(p); checks['told so'] = (await t.until(async () => /sign/i.test(await t.said(p)), 20000)) != null; checks['no window over the drawing'] = !await p.getByRole('dialog').filter({ visible: true }).count(); checks['marks still there'] = (await t.marks(p)).length === 3;
      const link = p.getByRole('button', { name: 'Sign in again', exact: true }).filter({ visible: true }).first(); if (await link.count()) await link.click(); await t.wait(900); const pw = p.getByLabel('Password', { exact: true }).filter({ visible: true }).first(); checks['can sign in there'] = !!await pw.count();
      if (await pw.count()) { const email = p.getByLabel('Email').filter({ visible: true }).first(); if (await email.count() && !await email.inputValue()) await email.fill(user.email); await pw.fill(user.password); await p.keyboard.press('Enter'); await t.wait(8000); }
      t.forgetSignIn(user); const other = await t.openWindow({ user }); await t.openDoc(other, doc); await t.wait(2000); checks['all three sent'] = (await t.marks(other)).length === 3; return t.share(checks);
    },
  },
  {
    name: 'a company web filter answers when the sign-in key renews: still signed in, and the kept file still opens', kind: 'works',
    async run(t) {
      const user = await t.makeUser('renewal'); const kept = await t.makeDoc(user, { name: `Kept ${Date.now() % 1e6}.pdf` }); const checks = {};
      const page = await t.openWindow({ user, cache: true }); const row = page.getByText(kept.name, { exact: true }).filter({ visible: true }).first();
      await row.click({ button: 'right' }); await page.getByText(/^Make available offline/).filter({ visible: true }).first().click(); await t.wait(3500);
      await page.evaluate(() => { for (const key of Object.keys(localStorage)) { let held = null; try { held = JSON.parse(localStorage[key]); } catch { /* not a sign-in */ } if (held?.refresh_token) localStorage[key] = JSON.stringify({ ...held, expires_at: Math.floor(Date.now() / 1000) - 60 }); } });
      await page.context().route((u) => /\/(rest|functions|auth|storage)\/v1/.test(u.pathname), (r) => r.fulfill({ status: 403, contentType: 'text/html', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: '<html>Blocked</html>' }));
      await page.reload(); await t.wait(7000); checks['still signed in'] = !/Guest/.test(await page.evaluate(() => document.body.innerText));
      await row.dblclick({ timeout: 4000 }).catch(() => {}); checks['the kept file opens'] = await page.locator('.survey-pdfjs-page-div canvas').first().waitFor({ timeout: 9000 }).then(() => true, () => false);
      return t.share(checks);
    },
  },
  {
    name: 'a computer whose clock runs behind: a finished sign-in key is renewed, lists load, marks save', kind: 'works',
    async run(t) {
      const user = await t.makeUser('access-late'); t.forgetSignIn(user); const doc = await t.makeDoc(user, { name: `Late ${Date.now() % 1e6}.pdf` }); const p = await t.openWindow({ user }); const checks = {}; let asked = 0;
      const old = await p.evaluate(() => { const k = Object.keys(localStorage).find((x) => /^sb-.*-auth-token$/.test(x)); return JSON.parse(localStorage[k]).access_token; });
      await p.goto('about:blank'); p.on('request', (r) => { if (/auth\/v1\/token/.test(r.url()) && r.method() === 'POST') asked += 1; });
      await p.context().route(/rest\/v1/, (r) => ((r.request().headers().authorization || '').includes(old) ? r.fulfill({ status: 401, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"code":"PGRST303","message":"JWT expired"}' }) : r.fallback()));
      await p.clock.install({ time: new Date(Date.now() - 3 * 36e5) }); await p.goto('/'); await t.homeReady(p).catch(() => {}); checks['Home lists the document'] = (await t.until(async () => (await p.evaluate(() => document.body.innerText)).includes(doc.name.replace('.pdf', '')), 9000)) != null;
      await t.openDoc(p, doc).catch(() => {}); await t.wait(1200); await t.draw(p, 'r', [0.2, 0.2, 0.4, 0.4]).catch(() => {}); await t.idle(p).catch(() => {}); checks['the mark is saved'] = (await t.until(async () => (await t.saves(doc)) > 0, 9000, 300)) != null; checks[`asked for a key ${asked} time(s)`] = asked >= 1 && asked <= 2; checks['no page errors'] = !p.faults.length; t.forgetSignIn(user); return t.share(checks);
    },
  },
  {
    name: 'a computer whose clock runs ahead asks for one sign-in key, not one for each request', kind: 'works',
    async run(t) {
      const user = await t.makeUser('access-early'); t.forgetSignIn(user); const doc = await t.makeDoc(user, { name: `Early ${Date.now() % 1e6}.pdf` }); const p = await t.openWindow({ user }); let asked = 0; await p.goto('about:blank'); p.on('request', (r) => { if (/auth\/v1\/token/.test(r.url()) && r.method() === 'POST') asked += 1; });
      await p.clock.install({ time: new Date(Date.now() + 3 * 864e5) }); await p.goto('/'); await t.homeReady(p); await t.openDoc(p, doc); await t.wait(1200); await t.draw(p, 'r', [0.2, 0.2, 0.4, 0.4]); await t.idle(p); const saved = (await t.until(async () => (await t.saves(doc)) > 0, 9000, 300)) != null; t.forgetSignIn(user); return t.share({ 'the mark is saved': saved, [`asked ${asked} time(s)`]: asked >= 1 && asked <= 2 });
    },
  },
  {
    name: 'a full device is said out loud, the mark stays on the page', kind: 'works',
    async run(t) {
      const user = await t.makeUser('access-full'); const doc = await t.makeDoc(user, { name: `Full ${Date.now() % 1e6}.pdf` }); const p = await t.openWindow({ user }); await t.openDoc(p, doc); await t.wait(1500);
      await p.evaluate(() => { for (const m of ['put', 'add']) { const real = IDBObjectStore.prototype[m]; IDBObjectStore.prototype[m] = function full(...a) { const r = real.apply(this, a); const tx = this.transaction; Object.defineProperty(tx, 'error', { configurable: true, get: () => new DOMException('full', 'QuotaExceededError') }); queueMicrotask(() => { try { tx.abort(); } catch { /* already over */ } }); return r; }; } }); await p.context().setOffline(true); await t.wait(400); await t.draw(p, 'r', [0.2, 0.2, 0.4, 0.4]); await t.idle(p); const checks = { 'mark on the page': (await t.marks(p)).length === 1 };
      const words = async () => `${await t.said(p)} ${await p.evaluate(() => [...document.querySelectorAll('[data-sync-badge],[data-sync-badge] *')].map((e) => e.getAttribute('aria-label') || '').join(' '))}`; checks['told so'] = (await t.until(async () => /full|storage|space|not saved|isn.t saved/i.test(await words()), 9000)) != null; checks['never "saved on this device"'] = !/saved on this device/i.test(await words()); return t.share(checks);
    },
  },
  {
    name: 'a list that fails to load says so and tries again', kind: 'works',
    async run(t) {
      const user = await t.makeUser('access-list'); if (!((await t.admin.from('documents').select('id').eq('user_id', user.id).limit(1)).data || []).length) await t.makeDoc(user, { name: 'List.pdf' });
      const p = await t.openWindow({ user, context: { serviceWorkers: 'block' } }); await p.evaluate(async () => { for (const d of await indexedDB.databases()) indexedDB.deleteDatabase(d.name); for (const k of Object.keys(localStorage)) if (!/^sb-/.test(k)) localStorage.removeItem(k); });
      let fail = true; await p.context().route(/rest\/v1\/(rpc\/[a-z_]*documents|documents|projects|rpc\/[a-z_]*home)/, (r) => (fail ? r.fulfill({ status: 500, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"message":"boom"}' }) : r.fallback())); await p.reload(); await t.wait(9000);
      const body = () => p.evaluate(() => document.body.innerText); const one = await body(); const checks = { 'says it failed': /couldn.t|could not|didn.t load|not load/i.test(one), 'no "yet"': !/No documents yet|nothing here yet/i.test(one), 'no raw error': !/boom|\b500\b/.test(one), 'a Try again button': !!(await p.getByRole('button', { name: /try again|retry/i }).filter({ visible: true }).count()) };
      fail = false; if (checks['a Try again button']) { await p.getByRole('button', { name: /try again|retry/i }).filter({ visible: true }).first().click(); checks['then it loads'] = (await t.until(async () => /List\.pdf/.test(await body()), 12000)) != null; } return t.share(checks);
    },
  },
  {
    name: 'a shared project: what a viewer, commenter and editor may do', kind: 'works',
    async run(t) {
      const owner = await t.makeUser('access-a'); const other = await t.makeUser('access-b'); const name = `Shared ${Date.now() % 1e6}`; const id = await t.makeProject(owner, name); const doc = await t.makeDoc(owner, { name: `Plan ${Date.now() % 1e6}.pdf`, projectId: id }); const checks = {};
      for (const role of ['viewer', 'commenter', 'editor']) {
        await t.rows('share a project', t.admin.from('project_collaborators').upsert({ project_id: id, user_id: other.id, role, email: other.email, status: 'active', invited_by: owner.id }, { onConflict: 'project_id,user_id' }));
        const page = await t.openWindow({ user: other }); await t.homeReady(page); await t.button(page, /^Projects/).click(); const row = page.getByText(name, { exact: true }).filter({ visible: true }).last(); await row.waitFor(); await row.click();
        const menuOf = async (on) => { await on.click({ button: 'right' }); await t.wait(350); const rows = await page.getByRole('menuitem').filter({ visible: true }).evaluateAll((all) => all.map((el) => [el.innerText.split('\n')[0].trim(), !(el.disabled || el.getAttribute('aria-disabled') === 'true')])); await page.keyboard.press('Escape'); await t.wait(250); return Object.fromEntries(rows); };
        const project = await menuOf(row); const file = await menuOf(page.getByText(doc.name, { exact: true }).filter({ visible: true }).last()); const edits = role === 'editor';
        checks[`${role}: project menu`] = project.Open === true && project['Leave project'] === true && project.Delete === false && project.Share === false && project.Rename === edits && (project['New / Import'] ?? project['Upload files']) === edits;
        checks[`${role}: file menu`] = file.Open === true && file.Delete === false && Object.keys(file).some((row) => /^(Share|Invite people)/.test(row) && file[row]) === false && Boolean(file.Duplicate) === edits;
        await t.openDoc(page, doc); await t.wait(1200); const before = (await t.marks(page)).length; await t.draw(page, 'r', [0.2, 0.2, 0.4, 0.4]); await t.wait(1500); checks[`${role}: ${edits ? 'draws' : 'does not draw'}`] = (await t.marks(page)).length - before === (edits ? 1 : 0);
        const says = await page.evaluate(() => document.body.innerText); checks[`${role}: told what they may do`] = edits ? !/(View|Comment)-only access/.test(says) : says.includes(role === 'viewer' ? 'View-only access' : 'Comment-only access'); checks[`${role}: no page errors`] = !page.faults.length; await page.context().close();
      }
      return t.share(checks);
    },
  },
  { name: 'a password reset link opened on another device', kind: 'works', async run(t) { const user = await t.makeUser('reset'); const { data, error } = await t.admin.auth.admin.generateLink({ type: 'recovery', email: user.email, options: { redirectTo: `${t.BASE}/reset-password` } }); if (error) throw error; const page = await t.openWindow({}); await page.goto(data.properties.action_link); const ok = await t.until(() => page.evaluate(() => document.querySelector('[data-reset-password-phase]')?.dataset.resetPasswordPhase === 'ready'), 8000); return t.right(ok != null, ok == null ? 'it says the link is no longer valid' : ''); } },
  {
    name: 'a browser that keeps no site data: says so, signs in, draws, and the mark reaches the server', kind: 'works',
    async run(t) {
      if (/webkit|firefox/.test(t.ENGINE)) return t.right(true, 'Chrome only');
      const user = await t.makeUser('keeps-nothing'); const doc = await t.makeDoc(user, { name: `No store ${Date.now() % 1e6}.pdf` }); const page = await t.keepsNothing(); const checks = {};
      try {
        await page.goto('/'); await t.button(page, 'Sign in').click(); await t.wait(600); checks['says what to change'] = /set to keep no site data/.test(await page.evaluate(() => document.body.innerText)); await t.picture(page, 'access-keeps-nothing');
        await t.signIn(page, user); await t.homeReady(page); await page.locator('.documents-ledger-row', { hasText: doc.name }).first().dblclick(); await t.drawn(page); checks['says to stay online'] = (await t.until(async () => /Local saving is offline/.test(await t.said(page)), 6000)) != null;
        await t.draw(page, 'r', [0.2, 0.3, 0.4, 0.5]); checks['the mark is drawn'] = (await t.until(async () => (await t.marks(page)).length === 1, 5000)) != null; checks['and saved'] = (await t.until(async () => (await t.saves(doc)) > 0, 12000)) != null; checks['no page errors'] = !page.faults.length;
      } finally { await page.context().close(); }
      return t.share(checks);
    },
  },
  {
    name: 'signed out elsewhere with a document open: the card stands over all, one sign-in, and "Up to date" again', kind: 'works',
    async run(t) {
      const user = await t.makeUser('access-elsewhere'); t.forgetSignIn(user); const doc = await t.makeDoc(user, { name: `Elsewhere ${Date.now() % 1e6}.pdf` }); const p = await t.openWindow({ user }); await p.clock.install(); await t.openDoc(p, doc); await t.draw(p, 'r', [0.1, 0.1, 0.2, 0.2]); await t.idle(p); await t.settled(doc); const checks = {};
      const key = await p.evaluate(() => JSON.parse(localStorage[Object.keys(localStorage).find((x) => /^sb-.*-auth-token$/.test(x))]).access_token); await t.admin.auth.admin.signOut(key, 'global');
      await p.clock.pauseAt(new Date(Date.now() + 5000)); await p.clock.fastForward(2 * 3600e3); await p.clock.resume();
      checks['told so'] = (await t.until(async () => /Your sign-in expired/.test(await t.said(p)), 20000)) != null; await t.idle(p); await t.draw(p, 'r', [0.4, 0.4, 0.5, 0.5]); await p.getByRole('button', { name: 'Sign in again', exact: true }).filter({ visible: true }).first().click(); await t.wait(700);
      const email = p.getByLabel('Email').filter({ visible: true }).first(); const pass = p.getByLabel('Password', { exact: true }).filter({ visible: true }).first(); checks['the email is there'] = (await email.inputValue()) === user.email;
      checks['nothing lies over the card'] = await p.evaluate(() => { const card = document.querySelector('.re-signin-modal'); const r = card.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && [0.03, 0.5, 0.97].every((x) => [0.03, 0.5, 0.97].every((y) => card.contains(document.elementFromPoint(r.x + r.width * x, r.y + r.height * y)))); }); await t.picture(p, 'access-elsewhere');
      await pass.fill(user.password); await p.keyboard.press('Enter'); checks['the card goes'] = (await t.until(async () => !(await pass.count()), 8000)) != null;
      checks['up to date again'] = (await t.until(async () => /Up to date/.test(await p.evaluate(() => [...document.querySelectorAll('[data-presence-own-badge] *')].map((e) => e.getAttribute('aria-label')).join(' '))), 12000)) != null;
      t.forgetSignIn(user); const other = await t.openWindow({ user }); await t.openDoc(other, doc); checks['another computer has both'] = (await t.until(async () => (await t.marks(other)).length === 2, 8000)) != null; checks['no page errors'] = !p.faults.length; return t.share(checks);
    },
  },
];
