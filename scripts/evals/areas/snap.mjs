// Press every button in view, one after another, and film the window: what
// stood there before may glide away, but never in one snap (suite rules,
// "Nothing jumps"). What the press itself swaps (a list sorted anew) is left out.
const NOT = /sign|log ?out|upload|import|onedrive|google|desktop|full screen|print|close tab|\.pdf$|^home$|reload|record|voice|account|eval|active users|send|^(file|project|last opened|last edited|size|created|sheet|status)( [↑↓])?$/i;
const FILM = () => {
  if (window.film) window.film.stop = true; const film = window.film = { moves: {} }; const last = new Map(); const wire = new MessageChannel();
  // Read after the paint: a look before it sees places nobody is shown.
  const look = () => {
    if (film.stop) return;
    for (const e of document.querySelectorAll('button,input,h1,h2,h3,[data-glide],[role=tab],[role=dialog],label')) {
      const r = e.getBoundingClientRect();
      if (e.closest('[role=menu],[role=tooltip],.survey-pdfjs-page-div,[data-svg-annotation-layer]') || !r.width || r.bottom < 0 || r.top > innerHeight || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) { last.delete(e); continue; }
      const was = last.get(e); const d = was ? Math.hypot(was.x - r.x, was.y - r.y) : 0;
      if (d > 0.7) (film.moves[(e.getAttribute('aria-label') || e.innerText || e.placeholder || e.tagName).toString().trim().replace(/\s+/g, ' ').slice(0, 28)] ||= []).push(d);
      last.set(e, { x: r.x, y: r.y });
    }
    requestAnimationFrame(() => wire.port2.postMessage(0));
  };
  wire.port1.onmessage = look; look();
};
const SNAPS = () => Object.entries(window.film.moves).map(([name, steps]) => ({ name, far: steps.reduce((a, d) => a + d, 0), most: Math.max(...steps), steps: steps.length })).filter((m) => m.far >= 6 && m.steps < 3 && m.most > m.far * 0.7).map((m) => `${m.name} ${Math.round(m.far)} px`);
const BUTTONS = () => [...document.querySelectorAll('button,[role=tab],[role=switch]')].filter((e) => { const r = e.getBoundingClientRect(); if (r.width < 8 || r.height < 8 || e.disabled || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false; const at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return at && e.contains(at); }).map((e) => { const r = e.getBoundingClientRect(); return { name: (e.getAttribute('aria-label') || e.innerText).trim().replace(/\s+/g, ' ').slice(0, 40), x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
const FLOATS = () => [...document.querySelectorAll('[role=dialog],[role=menu],[role=listbox]')].some((e) => e.checkVisibility() && !e.closest('.left-rail__panel'));

export default ['Documents', 'Projects', 'Templates', 'a document'].map((where) => ({
  name: `${where}: every button pressed, nothing snaps`, kind: 'look',
  async run(t) {
    const user = await t.makeUser(`snap-${where.slice(-4).toLowerCase()}`); for (const table of ['documents', 'projects', 'templates']) await t.admin.from(table).delete().eq('user_id', user.id);
    const project = await t.makeProject(user, 'Alpha'); await t.makeProject(user, 'Beta'); const pdf = await t.plainPdf(2); let doc; for (let i = 0; i < 3; i += 1) doc = await t.makeDoc(user, { name: `Plan ${i}.pdf`, pdf, ...(i < 2 ? { projectId: project } : {}) });
    const part = { id: 'm1', name: 'Whole building', categories: [1, 2, 3].map((c) => ({ id: `c${c}`, name: `Category ${c}`, checklist: [{ id: `c${c}i`, text: 'Line' }] })) };
    await t.rows('template', t.admin.from('templates').insert(['One', 'Two'].map((name, i) => ({ user_id: user.id, name, config: { id: `t${i}`, name, spaces: [part], modules: [part] } }))));
    const page = await t.openWindow({ user, width: 1440, height: 900 }); const inDoc = where === 'a document'; const place = () => t.button(page, new RegExp(`^${where}`)).first().click({ timeout: 2000 }).catch(() => {});
    if (inDoc) { await t.openDoc(page, doc); for (const [i, k] of ['r', 'o'].entries()) await t.draw(page, k, [0.2 + i * 0.2, 0.2, 0.3 + i * 0.2, 0.3]); await t.idle(page); } else { await t.homeReady(page); await place(); await t.wait(900); }
    const pressed = new Set(); const wrong = []; const end = Date.now() + 50000;
    while (Date.now() < end) {
      const next = (await page.evaluate(BUTTONS)).find((b) => b.name && !NOT.test(b.name) && !pressed.has(b.name)); if (!next) break; pressed.add(next.name);
      await page.evaluate(FILM); await page.mouse.click(next.x, next.y); await t.wait(420); for (const s of await page.evaluate(SNAPS)) wrong.push(`${next.name}: ${s}`);
      if (await page.evaluate(FLOATS)) { await page.evaluate(FILM); await t.key(page, 'Escape', 250); for (const s of await page.evaluate(SNAPS)) wrong.push(`${next.name}, shut: ${s}`); }
      if (!inDoc && pressed.size % 6 === 0) { await place(); await t.wait(400); }
    }
    const odd = new Set(wrong.map((w) => w.split(':')[0])).size;
    return { score: pressed.size > 12 ? 1 - Math.min(1, (odd * 4) / pressed.size) : 0, note: `${pressed.size} buttons pressed${wrong.length ? `; ${wrong.slice(0, 8).join('; ')}` : ''}` };
  },
}));
