// A person who tries things in any order. Every step is drawn from a seed, so
// a fault comes back with the same one: SEED=7 ONLY="wander" node … run.mjs wander.
// After each step the window must still be whole; at the end undo must give the
// first page back, redo the last one, and a reload what was on screen.
const dice = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let v = Math.imul(seed ^ (seed >>> 15), 1 | seed); v = (v + Math.imul(v ^ (v >>> 7), 61 | v)) ^ v; return ((v ^ (v >>> 14)) >>> 0) / 4294967296; };
/** Buttons that leave the file, ask the system, or wait on a server that isn't here. */
const NOT = /sign (in|out)|log out|delete account|upload|import|connect|google|microsoft|onedrive|drive|upgrade|manage plan|desktop|full screen|print|close tab|^close .*\.pdf|^home$|\.pdf|send to|reload|record|audio|voice|microphone|camera|photo|video|help|agent|assistant|documents|version|download|export|share|new tab|open file|active users|account menu|install/i;
const TOOLS = ['r', 'o', 'l', 'a', 'p', 'h', 'c', 'q', 't', 'e', 'v', 'm'];

/** What is wrong with the window now, as a list of words. */
const LOOK = () => {
  const bad = []; const shown = (e) => { const r = e.getBoundingClientRect(); return r.width > 2 && r.height > 2 && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }); };
  const name = (e) => (e.getAttribute('aria-label') || e.innerText || e.className?.baseVal || e.className || e.tagName).toString().trim().replace(/\s+/g, ' ').slice(0, 40);
  const text = document.body.innerText; const odd = text.match(/.{0,24}(\bundefined\b|\bNaN\b|\[object Object\]|Something went wrong).{0,24}/); if (odd) bad.push(`words: ${odd[0]}`);
  const floats = [...document.querySelectorAll('[role=dialog],[role=menu],[role=listbox],[role=tooltip]')].filter(shown).filter((e) => !e.parentElement.closest('[role=dialog],[role=menu],[role=listbox]'));
  for (const e of floats) { const r = e.getBoundingClientRect(); if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) bad.push(`out of the window: ${name(e)}`); }
  const menus = floats.filter((e) => e.matches('[role=menu],[role=listbox]')); if (menus.length > 2) bad.push(`${menus.length} menus at once: ${menus.map(name).join(' | ')}`);
  for (const e of document.querySelectorAll('.left-rail__panel')) if (shown(e) && !e.innerText.trim() && !e.querySelector('input,img,canvas,svg')) bad.push('an empty side panel');
  for (const e of document.querySelectorAll('button')) if (shown(e) && !e.closest('[data-svg-annotation-layer]') && !e.innerText.trim() && !e.querySelector('svg,img,canvas,span,i,div') && getComputedStyle(e).backgroundImage === 'none' && ['::before', '::after'].every((part) => getComputedStyle(e, part).content === 'none') && getComputedStyle(e).backgroundColor === 'rgba(0, 0, 0, 0)') bad.push(`a button with nothing in it: ${name(e)}`);
  const rail = {}; if (!document.querySelector('[role=dialog]')) for (const e of document.querySelectorAll('button')) { const r = e.getBoundingClientRect(); if (shown(e) && r.right <= 49 && r.width >= 20) rail[name(e)] = `${Math.round(r.x)},${Math.round(r.y)}`; }
  return { bad, rail };
};

/** The same walk with a finger: every mouse call of the page is made by a real touch. */
async function byFinger(t, page) {
  const cdp = await page.context().newCDPSession(page); let at = [0, 0]; let down = false; let ctrl = 0;
  const send = (type, points = []) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  const tap = async (x, y, ms = 50) => { await send('touchStart', [[x, y]]); await t.wait(ms); await send('touchEnd'); };
  Object.assign(page.mouse, {
    click: async (x, y, o = {}) => { at = [x, y]; await tap(x, y, o.button === 'right' ? 620 : 50); },
    dblclick: async (x, y) => { await tap(x, y); await t.wait(90); await tap(x, y); },
    move: async (x, y, { steps = 1 } = {}) => { const [a, b] = at; at = [x, y]; if (down) for (let i = 1; i <= steps; i += 1) { await send('touchMove', [[a + (x - a) * i / steps, b + (y - b) * i / steps]]); await t.wait(12); } },
    down: async () => { down = true; await send('touchStart', [at]); }, up: async () => { down = false; await send('touchEnd'); },
    // Four turns of the wheel are one pinch.
    wheel: async (dx, dy) => { ctrl += 1; if (ctrl % 4) return; const [x, y] = at; const two = (d) => [[x - d, y], [x + d, y]]; const [a, b] = dy < 0 ? [50, 110] : [110, 50]; await send('touchStart', two(a)); for (let i = 1; i <= 8; i += 1) { await send('touchMove', two(a + (b - a) * i / 8)); await t.wait(14); } await send('touchEnd'); await t.wait(250); },
  });
}
const TABLET = { width: 1180, height: 820, context: { hasTouch: true, isMobile: true, deviceScaleFactor: 1 } };

async function wander(t, page, doc, seed, steps, after = null) {
  const next = dice(seed); const pick = (list) => list[Math.floor(next() * list.length)]; const did = []; const wrong = []; let checks = 0;
  const spot = async () => t.at(page, 0.12 + next() * 0.7, 0.12 + next() * 0.7); const first = await t.marks(page); const home = (await page.evaluate(LOOK)).rail;
  const say = (what) => { const line = `step ${did.length} (${did.slice(-2).join(', then ')}): ${what}`; if (!wrong.some((w) => w.endsWith(what))) wrong.push(line); };
  const acts = {
    draw: async () => { const k = pick(TOOLS); did.push(`tool ${k} and a drag`); await t.key(page, k); await t.drag(page, await spot(), await spot(), { after: 200 }); if (k === 't' || k === 'q') await page.keyboard.type('Door 4', { delay: 5 }); if (next() < 0.5) await t.key(page, 'Escape'); },
    press: async () => { const at = await spot(); did.push('a press on the page'); await page.mouse.click(at.x, at.y); },
    double: async () => { const at = await spot(); did.push('a double press on the page'); await page.mouse.dblclick(at.x, at.y); },
    right: async () => { const at = await spot(); did.push('a right click'); await page.mouse.click(at.x, at.y, { button: 'right' }); await t.wait(200); },
    zoom: async () => { const at = await spot(); const way = next() < 0.5 ? -1 : 1; did.push(way < 0 ? 'zoom in' : 'zoom out'); await page.mouse.move(at.x, at.y); await page.keyboard.down('Control'); for (let i = 0; i < 4; i += 1) { await page.mouse.wheel(0, 40 * way); await t.wait(25); } await page.keyboard.up('Control'); await t.wait(500); },
    keys: async () => { const k = pick(['Control+z', 'Control+z', 'Control+Shift+z', 'Control+a', 'Control+c', 'Control+v', 'Control+d', 'Delete', 'Escape', 'Enter', 'Tab', 'ArrowRight', 'Control+0', 'PageDown', 'PageUp', 'Control+f', 'Shift+n']); did.push(k); await page.keyboard.press(k); },
    button: async () => {
      // What lies on top is what a person can press: a window, else a menu, else all.
      const list = await page.evaluate(() => { const seen = [...document.querySelectorAll('button,[role=menuitem],[role=option],[role=tab],[role=menuitemcheckbox]')].filter((e) => { const r = e.getBoundingClientRect(); if (r.width < 8 || r.height < 8 || e.disabled || e.getAttribute('aria-disabled') === 'true') return false; const at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return at && (e.contains(at) || at.contains(e)); }); return seen.map((e) => { const r = e.getBoundingClientRect(); return { name: (e.getAttribute('aria-label') || e.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 50), x: r.x + r.width / 2, y: r.y + r.height / 2 }; }); });
      const can = list.filter((b) => b.name && !NOT.test(b.name)); if (!can.length) return acts.keys(); const b = pick(can); did.push(`“${b.name}”`); await page.mouse.click(b.x, b.y);
    },
  };
  const odds = ['draw', 'draw', 'draw', 'press', 'double', 'right', 'zoom', 'keys', 'keys', 'keys', 'button', 'button', 'button', 'button', 'button', 'button'];
  for (let i = 0; i < steps; i += 1) {
    await acts[pick(odds)](); await t.wait(380); checks += 1; if (after) await after(did);
    const now = await page.evaluate(LOOK); now.bad.forEach(say); page.faults.splice(0).forEach(say);
    if (did.slice(-2).some((step) => /“(Compact|Hide|Show)[^”]*tool ?bar/i.test(step))) Object.assign(home, now.rail); // A lower bar moves what stands in it, on purpose.
    if (Object.entries(now.rail).some(([k, v]) => home[k] && home[k] !== v)) { await t.wait(700); now.rail = (await page.evaluate(LOOK)).rail; } // Still on its way on a busy computer.
    for (const [k, v] of Object.entries(now.rail)) if (home[k] && home[k] !== v) say(`the rail’s “${k}” moved from ${home[k]} to ${v}`);
    const page1 = () => page.evaluate(() => [...document.querySelectorAll('.survey-pdfjs-page-div')].some((e) => e.offsetParent && e.checkVisibility({ visibilityProperty: true })));
    if (!await page1()) { // A row such as “Create a template” goes Home on purpose: back to the file by its tab.
      await t.key(page, 'Escape'); await page.getByRole('tab', { name: /\.pdf/ }).or(page.getByText(/^(Two|Wander) .*\.pdf$/)).filter({ visible: true }).first().click({ timeout: 3000 }).catch(() => {}); await t.wait(900);
      if (!await page1()) { say('the page is gone'); break; }
    }
  }
  for (let i = 0; i < 5; i += 1) await t.key(page, 'Escape', 160);
  // A side panel is meant to stay.
  const left = await page.evaluate(() => [...document.querySelectorAll('[role=dialog],[role=menu],[role=listbox]')].filter((e) => !e.closest('.left-rail__panel') && !/^History$/.test(e.getAttribute('aria-label') || '') && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && e.getBoundingClientRect().width > 2).map((e) => (e.getAttribute('aria-label') || e.innerText).trim().slice(0, 40)));
  return { did, wrong, checks, left, first };
}

/** Home: what asks the system, spends, signs out, mails somebody or leaves for a website. */
const NOT_HOME = /sign (in|out)|log out|delete (my )?account|upload|import|connect|link|google|microsoft|onedrive|drive|upgrade|subscri|plan$|billing|desktop|print|send|invite|reload|help|agent|install|website|terms|privacy|contact|report|status|new tab|download|export|password|email|photo|picture/i;
async function wanderHome(t, page, seed, steps) {
  const next = dice(seed); const pick = (list) => list[Math.floor(next() * list.length)]; const did = []; const wrong = [];
  const say = (what) => { const line = `step ${did.length} (${did.slice(-3).join(', then ')}): ${what}`; if (!wrong.some((w) => w.endsWith(what))) wrong.push(line); };
  const inFile = () => page.evaluate(() => [...document.querySelectorAll('[data-viewer-tab]:not([data-tab-behind])')].some((e) => e.checkVisibility()));
  const goHome = async () => { if (await inFile()) { did.push('Home'); await page.mouse.click(40, 16); await t.until(async () => !await inFile(), 6000); await t.wait(400); } };
  const rows = () => page.evaluate(() => [...document.querySelectorAll('[data-document-id],[data-project-id],[data-template-id],.projects-file-rows > *,tr,[role=row]')].filter((e) => { const r = e.getBoundingClientRect(); const at = document.elementFromPoint(r.x + r.width / 3, r.y + r.height / 2); return r.width > 80 && r.height > 20 && at && e.contains(at); }).map((e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 3, y: r.y + r.height / 2 }; }));
  const acts = {
    right: async () => { const list = await rows(); if (!list.length) return acts.keys(); const at = pick(list); did.push('a right click on a row'); await page.mouse.click(at.x, at.y, { button: 'right' }); await t.wait(150); },
    row: async () => { const list = await rows(); if (!list.length) return acts.keys(); const at = pick(list); did.push('a press on a row'); await page.mouse.click(at.x, at.y); },
    drag: async () => { const list = await rows(); if (list.length < 2) return acts.keys(); const a = pick(list); const b = pick(list); did.push('a row dragged to another'); await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(a.x + 8, a.y + 8, { steps: 3 }); await page.mouse.move(b.x, b.y, { steps: 6 }); await t.wait(120); await page.mouse.up(); await t.wait(300); },
    keys: async () => { const k = pick(['Escape', 'Escape', 'Enter', 'Tab', 'ArrowDown', 'ArrowUp', 'Control+a', 'Control+f', 'Control+z', 'F2', 'Space']); did.push(k); await page.keyboard.press(k); },
    type: async () => { const word = pick(['Tower', 'Plan 2', 'zzz', 'A name that is rather long for one small box in a window']); if (!await page.evaluate(() => document.activeElement?.matches('input:not([type=checkbox]):not([type=email]),textarea'))) return acts.keys(); did.push(`“${word.slice(0, 12)}” typed`); await page.keyboard.type(word); },
    button: async () => {
      const list = await page.evaluate(() => [...document.querySelectorAll('button,a[href],[role=button],[role=menuitem],[role=option],[role=tab],[role=menuitemcheckbox],[role=radio],[role=switch]')].filter((e) => { const r = e.getBoundingClientRect(); if (r.width < 8 || r.height < 8 || e.disabled || e.getAttribute('aria-disabled') === 'true') return false; const at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return at && (e.contains(at) || at.contains(e)); }).map((e) => { const r = e.getBoundingClientRect(); return { name: (e.getAttribute('aria-label') || e.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 40), x: r.x + r.width / 2, y: r.y + r.height / 2 }; }));
      const can = list.filter((b) => b.name && !NOT_HOME.test(b.name)); if (!can.length) return acts.keys(); const b = pick(can); did.push(`“${b.name}”`); await page.mouse.click(b.x, b.y);
    },
  };
  const odds = ['button', 'button', 'button', 'button', 'button', 'button', 'right', 'right', 'row', 'row', 'drag', 'keys', 'keys', 'type', 'type'];
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
  for (let i = 0; i < steps; i += 1) {
    await acts[pick(odds)](); await t.wait(420); const now = await page.evaluate(LOOK); now.bad.forEach(say); page.faults.splice(0).forEach(say); if (await wide()) say('the window scrolls sideways');
    if (!await page.evaluate(() => document.body.innerText.trim().length > 20)) { say('an empty window'); break; } await goHome();
  }
  for (let i = 0; i < 5; i += 1) await t.key(page, 'Escape', 160);
  const left = await page.evaluate(() => [...document.querySelectorAll('[role=dialog],[role=menu],[role=listbox]')].filter((e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && e.getBoundingClientRect().width > 2).map((e) => (e.getAttribute('aria-label') || e.innerText).trim().slice(0, 40)));
  if (left.length) wrong.push(`after Escape five times still open: ${left.join(' | ')} (${did.slice(-6).join(', ')})`);
  return { did, wrong };
}
export { wander, dice, byFinger, TABLET };

const seeds = process.env.SEED ? process.env.SEED.split(',').map(Number) : [1, 2, 3];
export default [...[false, true].flatMap((touch) => seeds.map((seed) => ({
  name: `${touch ? 'tablet, by finger: ' : ''}anything in any order, and the window stays whole (seed ${seed})`, kind: 'works',
  async run(t) {
    const user = await t.makeUser(touch ? 'wandertouch' : 'wander'); const doc = await t.makeDoc(user, { name: `Wander ${seed} ${Date.now() % 1e6}.pdf`, pdf: await t.plainPdf(3) });
    const page = await t.openWindow({ user, theme: seed % 2 ? 'dark' : 'light', ...(touch ? TABLET : seed % 3 ? {} : { width: 1100, height: 720 }) }); await t.openDoc(page, doc); if (touch) await byFinger(t, page); page.faults.length = 0;
    const walk = await wander(t, page, doc, seed, Number(process.env.STEPS || 45)); const wrong = walk.wrong;
    if (walk.left.length) wrong.push(`after Escape five times still open: ${walk.left.join(' | ')}`);
    await t.idle(page); const all = async () => [await t.marks(page, 1), await t.marks(page, 2), await t.marks(page, 3)]; // An undo may have been the last step: bring that back first, or the redos below go past the start.
    for (let i = 0; i < 12 && await t.button(page, 'Redo').isEnabled().catch(() => false); i += 1) await t.key(page, 'Control+Shift+z', 260);
    const end = await all();
    const turns = 6; for (let i = 0; i < turns; i += 1) await t.key(page, 'Control+z', 260); const back = await all(); for (let i = 0; i < turns; i += 1) await t.key(page, 'Control+Shift+z', 260); await t.wait(500);
    // A page out of sight has no marks to read; only what was read both times counts.
    const same = (a, b) => a.every((m, n) => !m || !b[n] || t.sameMarks(m, b[n])); const redone = await all(); if (!same(end, redone)) wrong.push(`${turns} undos and ${turns} redos do not give the page back: ${end.map((m) => m?.length)} marks, after undo ${back.map((m) => m?.length)}, then ${redone.map((m) => m?.length)}; steps: ${walk.did.join(', ')}`);
    await t.idle(page); await t.settled(doc, 9000);
    await page.reload({ waitUntil: 'domcontentloaded' }); await t.drawn(page, 1800); await t.idle(page); const again = await all();
    redone.forEach((m, n) => { if (m && again[n] && !t.sameMarks(m, again[n])) wrong.push(`after a reload page ${n + 1} is not what it was: ${m.length} marks, then ${again[n].length}${m.length === again[n].length ? ` (${m.findIndex((x, k) => JSON.stringify(x) !== JSON.stringify(again[n][k]))} differs)` : ''}; steps: ${walk.did.join(', ')}`); });
    // One fault costs a tenth: a walk of 45 steps must not hide it.
    return { score: Math.max(0, 1 - wrong.length / 10), note: wrong.join('; ') || `${walk.checks} steps` };
  },
}))), ...[false, true].flatMap((touch) => seeds.map((seed) => ({
  name: `${touch ? 'tablet, by finger: ' : ''}Home: anything in any order, and the window stays whole (seed ${seed})`, kind: 'works',
  async run(t) {
    const user = await t.makeUser(`wanderhome${touch ? 'touch' : ''}${seed}`); for (const table of ['documents', 'projects', 'templates']) await t.admin.from(table).delete().eq('user_id', user.id);
    const ids = []; for (const name of ['Tower', 'School']) ids.push(await t.makeProject(user, name));
    const file = await t.plainPdf(1); for (let i = 0; i < 7; i += 1) await t.makeDoc(user, { name: `Plan ${i}.pdf`, pdf: file, ...(i < 4 ? { projectId: ids[i % 2] } : {}) });
    const part = { id: 'm1', name: 'Doors', categories: [{ id: 'c1', name: 'Door', checklist: [{ id: 'i1', text: 'Closes' }] }] }; await t.rows('template', t.admin.from('templates').insert({ user_id: user.id, name: 'Walk list', config: { id: 't1', name: 'Walk list', spaces: [part], modules: [part] } }));
    const page = await t.openWindow({ user, theme: seed % 2 ? 'dark' : 'light', ...(touch ? TABLET : seed % 3 ? {} : { width: 1024, height: 720 }) }); await t.homeReady(page); if (touch) await byFinger(t, page); page.faults.length = 0;
    const walk = await wanderHome(t, page, seed, Number(process.env.STEPS || 60)); if (process.env.EVAL_SAY) console.log(walk.did.join(', ')); await t.picture(page, `wander-home-${seed}`);
    // What Home shows must be what the server holds: the same lists after a reload.
    const read = async () => { const out = {}; for (const place of ['Documents', 'Projects', 'Templates']) { await t.button(page, new RegExp(`^${place}`)).first().click(); await t.wait(700); if (place === 'Documents') { const all = t.button(page, /^All files/).first(); if (await all.count()) await all.click(); await t.wait(300); } out[place] = await page.evaluate(() => [...new Set((document.querySelector('main') || document.body).innerText.split('\n').map((l) => l.trim()).filter((l) => /\.pdf$|^(Tower|School|Walk list)$/.test(l) && !/added/.test(l)))].sort().join(' | ')); } return out; };
    const before = await read(); await t.wait(1500); await page.reload({ waitUntil: 'domcontentloaded' }); await t.button(page, /^Documents/).first().waitFor(); await t.wait(2500); await page.keyboard.press('Escape'); const after = await read();
    for (const place of Object.keys(before)) if (before[place] !== after[place]) walk.wrong.push(`${place} is not the same after a reload: ${before[place]} / then ${after[place]}; steps: ${walk.did.join(', ')}`);
    if (process.env.EVAL_SAY) console.log(JSON.stringify(after));
    return { score: Math.max(0, 1 - walk.wrong.length / 10), note: walk.wrong.join('; ') || `${walk.did.length} steps` };
  },
})))];
