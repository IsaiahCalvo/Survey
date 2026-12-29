// What opens and closes: icons hold still, nothing goes past and comes back,
// nothing is left behind, and no picture takes long to draw.
const EXPECTED = /^(PAGE\d+|Previous sheet|Next sheet|Sheet \d|Single sheet|List of sheets|Grid of sheets|Pin a tool|Pinned|Move pinned tools)/;
async function round(t, page, list) {
  const names = Object.keys(list); let good = 0; const notes = []; let worst = 0; const rest = async () => { await page.mouse.move(720, 470); await t.wait(300); };
  for (const name of names) {
    const { open, close } = list[name]; const bad = [];
    try {
      await rest(); const before = await page.screenshot({ caret: 'hide' });
      for (const [what, act] of [['open', open], ['close', close]]) {
        const m = await t.motion(page, act); worst = Math.max(worst, m.worstFrame);
        const wrong = m.moved.filter((x) => (EXPECTED.test(x.n) ? x.past > 1.5 || (x.step > 45 && x.total > 6) : x.total > 0.6 || x.size > 0.6));
        if (wrong.length) bad.push(`${what}: ${wrong.slice(0, 3).map((x) => `"${x.n}" moved ${x.total}${x.past > 1.5 ? `, past by ${x.past}` : ''}${x.step > 45 ? `, ${x.step}% in one frame` : ''}`).join(', ')}`); if (m.worstFrame > 120) bad.push(`${what}: one frame took ${m.worstFrame} ms`);
      }
      await rest(); const d = t.differ(before, await page.screenshot({ caret: 'hide' })); if (d.count > 60 || d.count < 0) { bad.push(`left behind ${d.count} dots at ${d.box}`); await t.picture(page, `motion-left-${name}`); }
    } catch (error) { bad.push(`stopped: ${error.message.split('\n')[0].slice(0, 90)}`); await page.keyboard.press('Escape'); await t.wait(400); }
    if (bad.length) notes.push(`${name}: ${bad.join('; ')}`); else good += 1;
  }
  return { score: good / names.length, note: notes.length ? notes.join(' || ') : `${names.length} clean, longest frame ${worst} ms` };
}
const doc = async (t, size = {}) => { const user = await t.makeUser('motion'); const file = await t.makeDoc(user, { name: 'Motion.pdf' }); const page = await t.openWindow({ user, ...size }); await t.openDoc(page, file); await t.wait(2500); return page; };
const toggles = (t, page, names) => Object.fromEntries(names.map((n) => [n, { open: () => t.button(page, n).click(), close: () => t.button(page, n).click() }]));
const menus = (t, page, names) => Object.fromEntries(names.map((n) => [n, { open: () => t.button(page, n).click(), close: () => page.keyboard.press('Escape') }]));
const PANELS = ['Pages', 'Search text', 'Bookmarks', 'Spaces', 'Layers', 'Library', 'Comments', 'Annotations', 'History'];
const MENUS = ['Toolbars', 'Keyboard shortcuts', 'Open account menu', 'Share or export', 'View', 'Pin a tool'];
const warm = async (t, page, list) => { for (const x of Object.values(list)) { await x.open().catch(() => {}); await t.wait(450); await x.close().catch(() => {}); await t.wait(400); } };
export default [
  ...[['dark', 1440, 900], ['light', 1440, 900], ['dark', 1024, 700]].flatMap(([theme, width, height]) => [
    { name: `side panels open and close, ${theme} ${width}`, kind: 'look', once: true, async run(t) { const page = await doc(t, { theme, width, height }); const l = toggles(t, page, PANELS); await warm(t, page, l); return round(t, page, l); } },
    { name: `menus and cards of a document, ${theme} ${width}`, kind: 'look', once: true, async run(t) { const page = await doc(t, { theme, width, height }); const l = menus(t, page, MENUS); await warm(t, page, l); return round(t, page, l); } },
  ]),
  {
    name: 'tool rows drop down without pushing the page', kind: 'look', once: true,
    async run(t) { const page = await doc(t); const l = Object.fromEntries(['Draw', 'Shapes', 'Text', 'Measure', 'Insert'].map((n) => [n, { open: () => t.button(page, n).click(), close: () => t.button(page, 'Pan').click() }])); await warm(t, page, l); return round(t, page, l); },
  },
  {
    name: 'the menus and places of Home', kind: 'look', once: true,
    async run(t) {
      const user = await t.makeUser('motion-home'); if (!((await t.admin.from('documents').select('id').eq('user_id', user.id).limit(1)).data || []).length) { await t.makeDoc(user, { name: 'One.pdf' }); await t.makeDoc(user, { name: 'Two.pdf' }); }
      const page = await t.openWindow({ user }); await t.wait(1500); const esc = () => page.keyboard.press('Escape'); const l = { 'New / Import': { open: () => t.button(page, 'New / Import').click(), close: esc }, Account: { open: () => t.button(page, 'Open account menu').click(), close: esc }, 'Row menu': { open: () => page.locator('.documents-ledger-row').first().click({ button: 'right', position: { x: 160, y: 12 } }), close: esc }, Settings: { open: async () => { await t.button(page, 'Open account menu').click(); await page.getByRole('menuitem', { name: /Settings/ }).click(); }, close: esc } }; await warm(t, page, l); return round(t, page, l);
    },
  },
  {
    name: 'Reduce motion: panels change at once', kind: 'look',
    async run(t) { const page = await doc(t, { context: { reducedMotion: 'reduce' } }); await t.button(page, 'Pages').click(); await t.wait(600); await t.button(page, 'Pages').click(); await t.wait(600); const moving = await page.evaluate(async () => { const b = [...document.querySelectorAll('button')].find((e) => e.getAttribute('aria-label') === 'Pages' && e.offsetParent); b.click(); await new Promise((r) => setTimeout(r, 60)); return document.getAnimations().filter((a) => a.playState === 'running' && a.effect.getTiming().duration > 1 && a.effect.getTiming().iterations !== Infinity).map((a) => a.transitionProperty || a.animationName).slice(0, 5); }); return t.right(!moving.length, moving.length ? `still moving: ${moving.join(', ')}` : 'at once'); },
  },
];
