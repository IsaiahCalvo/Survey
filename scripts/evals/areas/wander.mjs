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
  for (const e of document.querySelectorAll('button')) if (shown(e) && !e.closest('[data-svg-annotation-layer]') && !e.innerText.trim() && !e.querySelector('svg,img,canvas,span,i,div') && getComputedStyle(e).backgroundImage === 'none' && getComputedStyle(e, '::before').content === 'none' && getComputedStyle(e).backgroundColor === 'rgba(0, 0, 0, 0)') bad.push(`a button with nothing in it: ${name(e)}`);
  const rail = {}; if (!document.querySelector('[role=dialog]')) for (const e of document.querySelectorAll('button')) { const r = e.getBoundingClientRect(); if (shown(e) && r.right <= 49 && r.width >= 20) rail[name(e)] = `${Math.round(r.x)},${Math.round(r.y)}`; }
  return { bad, rail };
};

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
    for (const [k, v] of Object.entries(now.rail)) if (home[k] && home[k] !== v) say(`the rail’s “${k}” moved from ${home[k]} to ${v}`);
    if (!await page.evaluate(() => [...document.querySelectorAll('.survey-pdfjs-page-div')].some((e) => e.offsetParent))) { say('the page is gone'); break; }
  }
  for (let i = 0; i < 5; i += 1) await t.key(page, 'Escape', 160);
  // A side panel is meant to stay.
  const left = await page.evaluate(() => [...document.querySelectorAll('[role=dialog],[role=menu],[role=listbox]')].filter((e) => !e.closest('.left-rail__panel') && !/^History$/.test(e.getAttribute('aria-label') || '') && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && e.getBoundingClientRect().width > 2).map((e) => (e.getAttribute('aria-label') || e.innerText).trim().slice(0, 40)));
  return { did, wrong, checks, left, first };
}
export { wander, dice };

const seeds = process.env.SEED ? process.env.SEED.split(',').map(Number) : [1, 2, 3];
export default seeds.map((seed) => ({
  name: `anything in any order, and the window stays whole (seed ${seed})`, kind: 'works',
  async run(t) {
    const user = await t.makeUser('wander'); const doc = await t.makeDoc(user, { name: `Wander ${seed} ${Date.now() % 1e6}.pdf`, pdf: await t.plainPdf(3) });
    const page = await t.openWindow({ user, theme: seed % 2 ? 'dark' : 'light', ...(seed % 3 ? {} : { width: 1100, height: 720 }) }); await t.openDoc(page, doc); page.faults.length = 0;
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
}));
