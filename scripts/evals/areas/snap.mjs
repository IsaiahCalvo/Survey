// Press every button in view, one after another, and film the window: what
// stood there before may glide away, but never in one snap (suite rules,
// "Nothing jumps"). What the press itself swaps (a list sorted anew) is left out.
const NOT = /sign|delete|open all|^open |^(grid|list)$|log ?out|upload|import|onedrive|google|desktop|full screen|print|close tab|\.pdf$|^home$|reload|record|voice|account|eval|active users|send|^(file|project|last opened|last edited|size|created|sheet|status)( [↑↓])?$/i;
const FILM = () => {
  if (window.film) window.film.stop = true; const film = window.film = { moves: {}, from: performance.now() }; const last = new Map(); const wire = new MessageChannel();
  // Read after the paint: a look before it sees places nobody is shown.
  const look = () => {
    if (film.stop) return;
    for (const e of document.querySelectorAll('button,input,h1,h2,h3,[data-glide],[role=tab],[role=dialog],label')) {
      const r = e.getBoundingClientRect();
      if (e.closest('[role=menu],[role=tooltip],.survey-pdfjs-page-div,[data-svg-annotation-layer]') || !r.width || r.bottom < 0 || r.top > innerHeight || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) { last.delete(e); continue; }
      const was = last.get(e);
      // By its corner or by its middle, whichever held still: a button that changes size about its middle has not moved.
      const d = was ? Math.min(Math.hypot(was.x - r.x, was.y - r.y), Math.hypot(was.x + was.w / 2 - r.x - r.width / 2, was.y + was.h / 2 - r.y - r.height / 2)) : 0;
      // What lies behind a document or a window is not seen to move; the picked mark's bar goes with the mark.
      const top = d > 0.7 && document.elementFromPoint(Math.min(innerWidth - 2, Math.max(1, r.x + r.width / 2)), Math.min(innerHeight - 2, Math.max(1, r.y + r.height / 2)));
      // A glide that runs under a panel for a while is still one glide.
      if (d > 0.7 && !e.closest('[data-selection-quick-bar]')) (film.moves[(e.getAttribute('aria-label') || e.innerText || e.placeholder || e.tagName).toString().trim().replace(/\s+/g, ' ').slice(0, 28)] ||= []).push({ d, at: performance.now(), seen: Boolean(top && (e.contains(top) || top.contains(e))) });
      last.set(e, { x: r.x, y: r.y, w: r.width, h: r.height });
    }
    requestAnimationFrame(() => wire.port2.postMessage(0));
  };
  wire.port1.onmessage = look; look();
};
// A glide that ran as the film began or ended is cut off, so it is not judged.
const SNAPS = () => Object.entries(window.film.moves).filter(([, steps]) => steps[0].at - window.film.from > 50 && performance.now() - steps.at(-1).at > 50).map(([name, steps]) => ({ name, far: steps.reduce((a, s) => a + s.d, 0), most: Math.max(0, ...steps.map((s) => (s.seen ? s.d : 0))), steps: steps.length })).filter((m) => m.far >= 2 && m.steps < 3 && m.most > m.far * 0.7).map((m) => `${m.name} ${Math.round(m.far)} px`);
const BUTTONS = (only) => [...document.querySelectorAll('button,[role=tab],[role=switch]')].filter((e) => { const r = e.getBoundingClientRect(); if ((only && !e.closest(only)) || r.width < 8 || r.height < 8 || e.disabled || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false; const at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return at && e.contains(at); }).map((e) => { const r = e.getBoundingClientRect(); return { name: (e.getAttribute('aria-label') || e.innerText).trim().replace(/\s+/g, ' ').slice(0, 40), x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
const FLOATS = () => [...document.querySelectorAll('[role=dialog],[role=menu],[role=listbox]')].some((e) => e.checkVisibility() && !e.closest('.left-rail__panel'));

export default ['Documents', 'Projects', 'Templates', 'a document', 'a project', 'Settings', 'a picked mark', 'an empty Home'].map((where) => ({
  name: `${where}: every button pressed, nothing snaps`, kind: 'look',
  async run(t) {
    const user = await t.makeUser(`snap-${where.slice(-4).toLowerCase().replace(/\W/g, '')}`); for (const table of ['documents', 'projects', 'templates']) await t.admin.from(table).delete().eq('user_id', user.id);
    const empty = where === 'an empty Home'; const project = empty ? null : await t.makeProject(user, 'Alpha'); if (!empty) await t.makeProject(user, 'Beta'); const pdf = await t.plainPdf(2); let doc; for (let i = 0; i < (empty ? 0 : 3); i += 1) doc = await t.makeDoc(user, { name: `Plan ${i}.pdf`, pdf, ...(i < 2 ? { projectId: project } : {}) });
    const part = { id: 'm1', name: 'Whole building', categories: [1, 2, 3].map((c) => ({ id: `c${c}`, name: `Category ${c}`, checklist: [{ id: `c${c}i`, text: 'Line' }] })) };
    if (!empty) await t.rows('template', t.admin.from('templates').insert(['One', 'Two'].map((name, i) => ({ user_id: user.id, name, config: { id: `t${i}`, name, spaces: [part], modules: [part] } }))));
    const page = await t.openWindow({ user, width: 1440, height: 900 }); const inDoc = where === 'a document' || where === 'a picked mark';
    const place = where === 'an empty Home' ? async () => {} : where === 'a project' ? async () => { await t.button(page, /^Projects/).first().click({ timeout: 2000 }).catch(() => {}); await page.getByText('Alpha', { exact: true }).filter({ visible: true }).first().click({ timeout: 2000 }).catch(() => {}); }
      : where === 'Settings' ? async () => { if (await page.evaluate(FLOATS)) return; await t.button(page, 'Open account menu').first().click({ timeout: 2000 }).catch(() => {}); await page.getByRole('menuitem', { name: /^Settings/ }).filter({ visible: true }).first().click({ timeout: 2000 }).catch(() => {}); }
      : where === 'a picked mark' ? async () => { if (await page.evaluate(() => document.querySelectorAll('[data-selection-quick-bar] button').length > 3)) return; await t.key(page, 'v', 150); const at = await t.at(page, 0.25, 0.2, 1); await page.mouse.click(...(Array.isArray(at) ? at : [at.x, at.y])); await t.wait(600); }
      : () => t.button(page, new RegExp(`^${where}`)).first().click({ timeout: 2000 }).catch(() => {});
    if (inDoc) { await t.openDoc(page, doc); for (const [i, k] of ['r', 'o'].entries()) await t.draw(page, k, [0.2 + i * 0.2, 0.2, 0.3 + i * 0.2, 0.3]); await t.idle(page); if (where === 'a picked mark') { await t.wait(500); await place(); } } else { await t.homeReady(page); await place(); await t.wait(900); }
    const pressed = new Set(); const wrong = []; const sections = ['General', 'Annotations', 'Subscription', 'Company', 'Privacy']; const end = Date.now() + 50000;
    while (Date.now() < end) {
      if (where === 'Settings' || where === 'a picked mark') await place();
      const next = (await page.evaluate(BUTTONS, where === 'Settings' ? '[role=dialog]' : where === 'a picked mark' ? '[data-selection-quick-bar],[data-selection-quick-bar-popover]' : '')).find((b) => b.name && !NOT.test(b.name) && !pressed.has(b.name)); if (!next) { const section = where === 'Settings' && sections.shift(); if (!section) break; await page.getByRole('dialog').getByText(section, { exact: true }).first().click({ timeout: 1500 }).catch(() => {}); await t.wait(300); }
      if (!next) continue; pressed.add(next.name);
      await page.evaluate(FILM); await page.mouse.click(next.x, next.y, { delay: 70 }); await t.wait(420); for (const s of await page.evaluate(SNAPS)) wrong.push(`${next.name}: ${s}`);
      if (where !== 'Settings' && await page.evaluate(FLOATS)) { await page.evaluate(FILM); await t.key(page, 'Escape', 250); for (const s of await page.evaluate(SNAPS)) wrong.push(`${next.name}, shut: ${s}`); }
      if (!inDoc && pressed.size % 6 === 0) { await place(); await t.wait(400); }
    }
    const odd = new Set(wrong.map((w) => w.split(':')[0])).size;
    return { score: pressed.size > (/picked|Settings|empty/.test(where) ? 7 : 12) ? 1 - Math.min(1, (odd * 4) / pressed.size) : 0, note: `${pressed.size} buttons pressed${wrong.length ? `; ${wrong.slice(0, 8).join('; ')}` : ''}` };
  },
}));
