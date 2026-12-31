// Any menu, then another: the first one goes and only the second stands open
// (a fault first found in Plot: a right click makes no click, so a menu that
// shuts on a click elsewhere stayed).
const OPEN = () => [...document.querySelectorAll('[role=menu],[role=listbox],[role=dialog],[role=alertdialog],[data-testid=compact-color-picker]')]
  .filter((e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && e.getBoundingClientRect().height > 8 && !e.closest('[inert]') && !e.parentElement.closest('[role=menu],[role=listbox],[role=dialog]'))
  .map((e) => e.getAttribute('aria-label') || e.dataset.testid || e.innerText.trim().split('\n')[0].slice(0, 24) || e.className);

async function pairs(t, page, openers, ready = async () => {}) {
  const spots = {}; const alone = {}; const checks = {};
  // Some of a picked mark's buttons go while another menu is open.
  const there = (name) => page.evaluate(({ at, is }) => { const e = document.elementFromPoint(at.x, at.y); return (e?.closest('button,[role=button]')?.getAttribute('aria-label') || '') === is; }, spots[name]);
  const press = async (name) => { const { at, right } = spots[name]; await page.mouse.click(at.x, at.y, { button: right ? 'right' : 'left' }); await t.wait(330); };
  const clear = async () => { for (let i = 0; i < 3 && (await page.evaluate(OPEN)).length; i += 1) await t.key(page, 'Escape', 220); };
  for (const [name, [where, right]] of Object.entries(openers)) {
    await ready();
    const box = await where.boundingBox({ timeout: 3000 }).catch(() => null);
    if (!box) { checks[`${name}: not there`] = false; continue; }
    spots[name] = { right, at: { x: box.x + box.width / 2, y: box.y + Math.min(box.height / 2, 200) } };
    spots[name].is = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('button,[role=button]')?.getAttribute('aria-label') || '', spots[name].at);
    await press(name); alone[name] = await page.evaluate(OPEN);
    if (process.env.EVAL_PICTURES) await t.picture(page, `menus-${name}`);
    if (alone[name].length !== 1) checks[`${name} alone: ${alone[name].join(' + ') || 'nothing opens'}`] = false;
    await clear(); const left = await page.evaluate(OPEN); if (left.length) checks[`${name}: Escape leaves ${left}`] = false;
  }
  const names = Object.keys(alone).filter((n) => alone[n].length === 1);
  for (const a of names) for (const b of names) {
    if (a === b) continue;
    await ready(); await press(a);
    // A menu that lies over the second one's button takes the press itself.
    const covered = await page.evaluate(({ x, y }) => Boolean(document.elementFromPoint(x, y)?.closest('[role=menu],[role=listbox],[role=dialog],[data-testid=compact-color-picker]')), spots[b].at);
    if (!covered && await there(b)) { await press(b); const now = await page.evaluate(OPEN); checks[`${a}, then ${b}: ${now.join(' + ') || 'nothing'}`] = now.length === 1 && now[0] === alone[b][0]; }
    await clear();
  }
  const got = t.share(checks); return { ...got, note: got.note || `${Object.keys(checks).length} pairs` };
}

export default [
  { name: 'a document: any menu, then another', kind: 'works', once: true, async run(t) {
    const user = await t.makeUser('menus-doc'); const doc = await t.makeDoc(user, { name: 'Menus.pdf' }); const page = await t.openWindow({ user, width: 1440, height: 900 });
    await t.openDoc(page, doc); await t.draw(page, 'r', [0.45, 0.3, 0.6, 0.4]); await t.key(page, 'v', 100); await t.button(page, 'Pages').first().click(); await t.idle(page); await t.wait(500);
    const b = (name) => [t.button(page, name).first()]; const mark = await t.at(page, 0.52, 0.35);
    return pairs(t, page, {
      Share: b('Share or export'), Toolbars: b('Toolbars'), Picture: b('Open account menu'), View: b('View'), 'Pinned tools menu': b('Pinned tools menu'), 'Pin a tool': b('Pin a tool'),
      'Page dots': b('Page 1 actions'), 'Page picture, right': [t.button(page, 'Page 1 actions').first().locator('xpath=ancestor::*[@data-page-number or @data-page-id or self::li][1]'), true],
      'File tab, right': [page.getByText('Menus.pdf').filter({ visible: true }).first(), true], 'Mark, right': [{ boundingBox: async () => ({ x: mark.x, y: mark.y, width: 0, height: 0 }) }, true],
    });
  } },
  { name: 'a picked mark: any menu, then another', kind: 'works', once: true, async run(t) {
    const user = await t.makeUser('menus-mark'); const doc = await t.makeDoc(user, { name: 'Marks.pdf' }); const page = await t.openWindow({ user, width: 1440, height: 900 });
    await t.openDoc(page, doc); await t.draw(page, 'r', [0.45, 0.3, 0.6, 0.4]); await t.key(page, 'v', 100); const mark = await t.at(page, 0.45, 0.35); await page.mouse.click(mark.x, mark.y); await t.wait(800);
    const row = (name) => [t.button(page, name).first()]; const bar = (name) => [page.locator('.selection-quick-bar').getByRole('button', { name, exact: true }).first()];
    return pairs(t, page, {
      'Row colours': row('Border and fill colors'), 'Row width': row(/^Width/), 'Row opacity': row(/^Border opacity/), 'Row style': row(/^Style/), 'Save status': row(/^Up to date/),
      'Bar colours': bar('Border and fill colors'), 'Bar line': bar('Line'), 'Bar fill': bar('Fill'), 'Bar more': bar('More'), Share: row('Share or export'), 'Page, right': [{ boundingBox: async () => ({ ...(await t.at(page, 0.2, 0.7)), width: 0, height: 0 }) }, true],
    }, async () => { if (!(await page.locator('.selection-quick-bar').isVisible())) { await page.mouse.click(mark.x, mark.y); await t.wait(500); } });
  } },
  { name: 'Home: any menu, then another', kind: 'works', once: true, async run(t) {
    const user = await t.makeUser('menus-home'); await t.makeProject(user, 'Alpha'); for (let i = 0; i < 3; i += 1) await t.makeDoc(user, { name: `Row ${i} ${Date.now() % 1e5}.pdf` });
    const page = await t.openWindow({ user, width: 1440, height: 900 }); await t.homeReady(page); await t.button(page, /^Documents/).first().click(); await t.wait(1200);
    const b = (name, i = 0) => [t.button(page, name).nth(i)]; const row = (i) => [page.getByText(new RegExp(`^Row ${i} `)).filter({ visible: true }).first(), true];
    return pairs(t, page, {
      Picture: b('Open account menu'), Filter: b('Filter documents'), 'List view': b('List view'), 'Row dots': b('More'), 'Row, right': row(0), 'Second row, right': row(1), 'Review status': b(/^Review status/), 'Review owner': b(/^Review owner/), 'Add label': b('Add label'),
    });
  } },
];
