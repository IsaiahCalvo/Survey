// Things that lie on each other. The look score reads one screen at a time and
// misses a bar over a grabber or a notice under a panel: here every tool, pick
// and side panel is tried together, in three window sizes, and each button and
// grabber must be free to press.

/** Every button and grabber something else covers, as words. */
const COVERED = () => {
  const bad = []; const name = (e) => (e.getAttribute('aria-label') || e.innerText || [...e.attributes].find((a) => a.name.startsWith('data-'))?.name || e.className?.baseVal || e.className || e.tagName).toString().trim().replace(/\s+/g, ' ').slice(0, 32);
  // The part of a box its scrolling parents leave in sight.
  const seen = (e) => {
    const r = e.getBoundingClientRect(); let [l, t, x, b] = [Math.max(0, r.left), Math.max(0, r.top), Math.min(innerWidth, r.right), Math.min(innerHeight, r.bottom)];
    for (let up = e.parentElement; up; up = up.parentElement) { const s = getComputedStyle(up); if (s.overflowX !== 'visible' || s.overflowY !== 'visible') { const u = up.getBoundingClientRect(); l = Math.max(l, u.left); t = Math.max(t, u.top); x = Math.min(x, u.right); b = Math.min(b, u.bottom); } }
    return x - l > 6 && b - t > 6 ? { l, t, x, b } : null;
  };
  const layer = (e) => e.closest('[role=dialog],[role=menu],[role=listbox],.selection-quick-bar,.pinned-dock,.props-panel,.left-rail,#survey-rail-panel,.measure-no-scale-chip,.marks-hidden-chip,.app-toast,.undo-toast,.sheet-set-bar') || e;
  const parts = [...document.querySelectorAll('button,[role=menuitem],[role=tab],input,[data-resize-handle]:not([data-handle-hit-pad]),[data-rotation-handle="mtr"],[data-line-grabber],[data-callout-grabber],[data-text-edit-action]')];
  for (const e of parts) {
    if (e.closest('[inert],[aria-hidden=true],[data-tab-behind]') || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || e.disabled || getComputedStyle(e).pointerEvents === 'none') continue; const s = seen(e); if (!s) continue;
    const dots = [[0.5, 0.5], [0.15, 0.2], [0.85, 0.2], [0.15, 0.8], [0.85, 0.8]].map(([x, y]) => document.elementFromPoint(s.l + (s.x - s.l) * x, s.t + (s.b - s.t) * y));
    const over = dots.filter((d) => d && d !== e && !e.contains(d) && !d.contains(e) && layer(d) !== layer(e)); if (over.length < 2) continue;
    if (e.closest('svg') && over.every((d) => d.closest('svg') === e.closest('svg'))) continue; // a grabber on a grabber of the same pick
    // On purpose: the pinned tools lie where a person dragged them; a long bar in a small window lies over a side panel, on as little of it as it can.
    const top = layer(over[0]); if (top.matches('.pinned-dock')) continue; if (innerWidth < 1000 && top.matches('.selection-quick-bar') && e.closest('.left-rail,#survey-rail-panel')) continue;
    bad.push(`${name(e)} under ${name(layer(over[0]))}${over.length < 5 ? ` (${over.length} of 5 points)` : ''}`);
  }
  for (const e of document.querySelectorAll('.selection-quick-bar[data-visible=true],.pinned-dock,.props-panel,.measure-no-scale-chip,.marks-hidden-chip,.app-toast,.undo-toast')) {
    if (!e.checkVisibility()) continue; const r = e.getBoundingClientRect(); if (r.left < 0 || r.top < 0 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5) bad.push(`${name(e)} out of the window`);
  }
  return [...new Set(bad)];
};
export { COVERED };

const SIZES = [[1440, 900], [1180, 820], [920, 760]];
const PANELS = { 'no panel': async () => {}, Pages: async (t, p) => { await t.button(p, /^Pages/).first().click(); }, Survey: async (t, p) => { await t.button(p, /^Survey$/).first().click(); } };
/** Marks in the four corners and the middle, one of each kind that stands out differently. */
async function marksOn(t, p) {
  await t.draw(p, 'r', [0.06, 0.08, 0.2, 0.2]); await t.draw(p, 'l', [0.7, 0.1, 0.93, 0.1]); await t.draw(p, 'r', [0.4, 0.4, 0.6, 0.55]); await t.draw(p, 'o', [0.8, 0.45, 0.95, 0.6]);
  await t.key(p, 't'); await t.drag(p, await t.at(p, 0.06, 0.45), await t.at(p, 0.26, 0.52)); await p.keyboard.type('Door 4'); await t.key(p, 'Escape', 250);
  await t.key(p, 'q'); await t.drag(p, await t.at(p, 0.45, 0.75), await t.at(p, 0.6, 0.68)); await p.keyboard.type('Check'); await t.key(p, 'Escape', 250); await t.idle(p);
}
const PICKS = { 'top left': [0.06, 0.14], 'a line at the right': [0.8, 0.1], 'the middle': [0.4, 0.47], 'a circle at the right': [0.8, 0.525], 'a text box': [0.1, 0.485] };

const cases = [];
for (const [width, height] of SIZES) for (const [panel, open] of Object.entries(PANELS)) {
  cases.push({ name: `nothing covers a button or a grabber: ${width} by ${height}, ${panel}`, kind: 'look', async run(t) {
    const user = await t.makeUser('clash'); const doc = await t.makeDoc(user, { name: `Clash ${Date.now() % 1e6}.pdf`, pdf: await t.plainPdf(3) }); const p = await t.openWindow({ user, width, height, theme: width === 1180 ? 'light' : 'dark' }); await t.openDoc(p, doc);
    await marksOn(t, p); await open(t, p); await t.wait(900); const checks = {};
    const look = async (when) => { const bad = await p.evaluate(COVERED); checks[bad.length ? `${when}: ${bad.slice(0, 5).join(', ')}${bad.length > 5 ? ` and ${bad.length - 5} more` : ''}` : when] = !bad.length; };
    await t.key(p, 'Escape', 300); await look('nothing picked');
    for (const [what, [x, y]] of Object.entries(PICKS)) { await t.key(p, 'v', 250); const q = await t.at(p, x, y); await p.mouse.click(q.x, q.y); await p.mouse.move(q.x + 3, q.y + 60); await t.wait(700); await look(`picked: ${what}`); await t.key(p, 'Escape', 250); }
    await t.key(p, 'v', 250); await t.key(p, 'Control+a', 600); await look('all picked'); await t.key(p, 'Delete', 900); await look('just deleted'); await t.key(p, 'Control+z', 900); await t.key(p, 'Escape', 250);
    for (const name of ['Draw', 'Shapes', 'Text', 'Measure', 'Insert']) { await t.button(p, new RegExp(`^${name}$`)).first().click(); await t.wait(450); await look(`${name} tools`); }
    return t.share(checks);
  } });
}
// Notices that stay up (locked, may only look, no connection) and Home's last message, which must not follow a document in over its tools.
for (const [width, height] of [...SIZES, [390, 844]]) {
  cases.push({ name: `a notice that stays covers no button: ${width} by ${height}`, kind: 'look', async run(t) {
    const phone = width < 600; const user = await t.makeUser('clashnote'); const mate = await t.makeUser('clashmate'); const pdf = await t.plainPdf(3); const checks = {};
    const look = async (page, when) => { const bad = await page.evaluate(COVERED); checks[bad.length ? `${when}: ${bad.slice(0, 5).join(', ')}${bad.length > 5 ? ` and ${bad.length - 5} more` : ''}` : when] = !bad.length; };
    const make = async (name, set = {}) => { const doc = await t.makeDoc(user, { name, pdf }); if (Object.keys(set).length) { const { error } = await t.admin.from('documents').update(set).eq('id', doc.id); if (error) throw error; } return doc; };
    const panels = async (page, when) => { await look(page, when); if (phone) return; for (const name of ['Pages', 'Survey']) { await t.button(page, new RegExp(`^${name}`)).first().click(); await t.wait(700); await look(page, `${when}, ${name} open`); } };
    const open = { user, width, height, theme: width === 1180 ? 'light' : 'dark', ...(phone ? { context: { viewport: { width, height }, hasTouch: true, isMobile: true } } : {}) };
    // The phone layout is the installed app's: a browser on a phone is sent to the store.
    const go = async (page, doc) => { if (!phone) return t.openDoc(page, doc); const to = () => page.goto(`/?docId=${doc.id}&nativeShell=expo`, { waitUntil: 'domcontentloaded' }); await to().catch(to); await t.drawn(page); await t.wait(1200); return null; };
    const locked = await make('Clash locked.pdf', { locked_at: new Date().toISOString(), locked_by: user.id }); const own = await t.openWindow(open); await go(own, locked); await own.getByText(/locked/i).filter({ visible: true }).first().waitFor({ timeout: 8000 }); await t.wait(500); await panels(own, 'locked');
    const free = await make('Clash offline.pdf'); await go(own, free); await t.goOffline(own); await t.wait(1500); await panels(own, 'no connection');
    const shared = await make('Clash shared.pdf'); await t.rows('share', t.admin.from('document_collaborators').insert({ document_id: shared.id, user_id: mate.id, role: 'viewer', email: mate.email, status: 'active', invited_by: user.id }));
    const other = await t.openWindow({ ...open, user: mate }); await go(other, shared); await t.wait(1200); await panels(other, 'may only look');
    return t.share(checks);
  } });
}
export default cases;
