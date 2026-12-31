// Every button, tab and menu row a mouse can reach: it must change when the
// mouse is over it, change again when it is pressed, and show the hand
// (SUITE-RULES "One look for every control"). Read off the painted picture, so
// a strip that glides behind a row, or a glyph that shrinks, counts too.
const LIST = (within) => {
  const seen = (e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !e.closest('[inert],[aria-hidden=true]') && !e.disabled && e.getAttribute('aria-disabled') !== 'true';
  const out = [];
  for (const e of document.querySelectorAll('button,[role=button],[role=menuitem],[role=tab],[role=option],[role=radio]')) {
    if (!seen(e) || (within && !e.closest(within))) continue; const r = e.getBoundingClientRect(); const x = r.x + r.width / 2; const y = r.y + r.height / 2;
    if (r.width < 6 || r.height < 6 || x < 0 || y < 0 || x > innerWidth || y > innerHeight || !e.contains(document.elementFromPoint(x, y))) continue;
    // A colour swatch keeps its colour under the finger, on purpose. A grip is held, not pressed.
    if (e.matches('[aria-label="Edit color"],[title="Edit color"],.hero-swatch,.props-panel__colour') || /^(Drag to|Move pinned)/.test(e.getAttribute('aria-label') || '')) continue;
    const chosen = ['aria-pressed', 'aria-selected', 'aria-checked'].some((a) => e.getAttribute(a) === 'true') || e.hasAttribute('aria-current') || /\b(is-)?(active|selected)\b/.test(e.className);
    e.dataset.evalState = out.length; out.push({ x, y, w: r.width, h: r.height, chosen, swatch: e.matches('[data-ink-swatch], [data-quick-colour-preset], [data-quick-colour-custom], [data-quick-paint-swatch]'), name: (e.getAttribute('aria-label') || e.textContent.trim() || '?').slice(0, 30) });
  }
  // Tick boxes, switches, lists and links are only asked for the hand.
  for (const e of document.querySelectorAll('input[type=checkbox],input[type=radio],input[type=range],input[type=color],[role=switch],[role=checkbox],label:has(input[type=checkbox],input[type=radio]),select,summary,a[href]')) {
    if (!seen(e) || (within && !e.closest(within)) || e.matches('button') || (e.matches('label') && e.querySelector('input:disabled'))) continue; const r = e.getBoundingClientRect(); const x = r.x + r.width / 2; const y = r.y + r.height / 2;
    if (r.width < 6 || r.height < 6 || x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue; const at = document.elementFromPoint(x, y);
    if (!at || !(e.contains(at) || at.contains(e))) continue; const cursor = getComputedStyle(at).cursor; const plain = e.matches('select') && getComputedStyle(e).appearance !== 'none';
    if (!/pointer|grab/.test(cursor) || plain) out.push({ soft: plain ? 'the browser’s own arrow' : `no hand (${cursor})`, name: `${e.tagName.toLowerCase()} ${(e.getAttribute('aria-label') || e.closest('label')?.textContent || e.textContent || '?').trim().slice(0, 30)}` });
    else out.push({ soft: '', name: '' });
  }
  return out;
};
/** The grey a control is filled with: the brightness most of its picture has. */
const fillOf = (t, png) => {
  const { data, width, height } = t.PNG.sync.read(png); const seen = new Map();
  for (let y = 5; y < height - 5; y += 1) for (let x = 5; x < width - 5; x += 1) { const i = (y * width + x) * 4; const v = Math.round((data[i] + data[i + 1] + data[i + 2]) / 3); seen.set(v, (seen.get(v) || 0) + 1); }
  return [...seen].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
};
/** A change a person can see: #f5f5f5 on #f4f4f6 is none. */
const seen = (t, a, b) => {
  if (a.equals(b)) return false;
  const [one, two] = [a, b].map((png) => t.PNG.sync.read(png).data); let count = 0;
  for (let i = 0; i < one.length; i += 4) if (Math.max(Math.abs(one[i] - two[i]), Math.abs(one[i + 1] - two[i + 1]), Math.abs(one[i + 2] - two[i + 2])) > 5 && (count += 1) > 8) return true;
  return false;
};
/** The controls that show no hover, no press or no hand; a chosen one that loses its fill; a press that lightens. */
async function scan(t, page, within, theme) {
  const away = [Math.round(page.viewportSize().width / 2), 2]; const wrong = []; const all = await page.evaluate(LIST, within);
  for (const [i, c] of all.entries()) {
    if (c.soft !== undefined) { if (c.soft) wrong.push(`${c.name}: ${c.soft}`); continue; }
    const picture = () => page.screenshot({ clip: { x: Math.max(0, c.x - c.w / 2 - 3), y: Math.max(0, c.y - c.h / 2 - 3), width: c.w + 6, height: c.h + 6 } });
    await page.mouse.move(...away); await t.wait(170); const rest = await picture(); const fill = () => page.evaluate((n) => { const e = document.querySelector(`[data-eval-state="${n}"]`); return e ? getComputedStyle(e).backgroundColor : ''; }, i); const plain = await fill(); await page.mouse.move(c.x, c.y); await t.wait(190);
    const hand = await page.evaluate((n) => { const e = document.querySelector(`[data-eval-state="${n}"]`); return e?.matches(':hover') ? getComputedStyle(e).cursor : 'moved away'; }, i); const over = await picture(); const lit = await fill();
    await page.mouse.down(); await t.wait(30); const down = await picture(); const held = await fill(); await page.mouse.move(...away); await page.mouse.up();
    if (hand === 'moved away') { wrong.push(`${c.name}: moved away`); continue; }
    const no = [!c.chosen && !seen(t, rest, over) && 'hover', !seen(t, over, down) && 'press', !c.chosen && !/pointer|grab/.test(hand) && 'hand'].filter(Boolean); if (no.length) wrong.push(`${c.name}: no ${no.join(', no ')}`);
    // Words that turn darker hide a fill that hardly moves (#f4f4f6 to #f5f5f5).
    const [was, now] = [plain, lit].map((v) => (/^rgb\(/.test(v) ? v.match(/\d+/g).map(Number) : null));
    if (!c.chosen && was && now && plain !== lit && Math.max(...was.map((v, k) => Math.abs(v - now[k]))) < 5) wrong.push(`${c.name}: the mouse hardly changes its fill (${plain} to ${lit})`);
    const [atRest, atOver, atDown] = [rest, over, down].map((png) => fillOf(t, png));
    // (A tooltip's shadow over it is not its fill.)
    if (c.chosen && plain !== lit && Math.abs(atRest - atOver) > 2) wrong.push(`${c.name}: chosen, and the mouse changes its fill (${atRest} to ${atOver})`);
    // A colour swatch keeps its colour, whatever the mouse does: its ring shows the press.
    if (c.swatch && !/, 0\)$/.test(plain) && (plain !== lit || plain !== held)) wrong.push(`${c.name}: a swatch lost its colour (${plain}, ${lit}, ${held})`);
    if (!/, 0\)$|^transparent$|^$/.test(plain) && /, 0\)$|^transparent$/.test(held)) wrong.push(`${c.name}: a press takes its fill away (${plain})`);
    if (!c.swatch && (theme === 'light' ? atDown > atOver + 2 : atDown > atRest + 2 && atDown > atOver)) wrong.push(`${c.name}: a press makes it lighter (${atOver} to ${atDown})`);
  }
  return { count: all.length, wrong };
}
/** A finger's tap leaves :hover on a button: with nothing that hovers, it may not change its look. */
async function tapped(page, within) {
  await page.evaluate(LIST, within);
  const looks = () => page.evaluate(() => [...document.querySelectorAll('[data-eval-state]')].map((e) => { const s = getComputedStyle(e); return { name: (e.getAttribute('aria-label') || e.textContent.trim() || '?').slice(0, 30), look: [s.backgroundColor, s.color, s.borderColor, s.boxShadow, s.transform, s.opacity, s.textDecorationLine].join(' ') }; }));
  const still = await page.addStyleTag({ content: '*{transition:none!important}' }); const rest = await looks();
  const cdp = await page.context().newCDPSession(page); await cdp.send('DOM.enable'); await cdp.send('CSS.enable');
  const { root } = await cdp.send('DOM.getDocument'); const { nodeIds } = await cdp.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: '[data-eval-state]' });
  for (const nodeId of nodeIds) await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['hover'] });
  const after = await looks(); await cdp.detach(); await still.evaluate((e) => e.remove());
  return { count: rest.length, wrong: rest.flatMap(({ name, look }, i) => (after[i]?.look === look ? [] : [`${name}: still lit after a tap`])) };
}
const PANEL = '.left-rail__panel'; const MENU = '[role=menu],[data-annotation-context-menu]'; const WINDOW = '[role=dialog]';
const right = async (t, page, x, y) => { const at = await t.at(page, x, y); await page.mouse.click(at.x, at.y, { button: 'right' }); };
const row = (page, name) => page.getByRole('menuitem').filter({ hasText: name }).filter({ visible: true }).first();
const panel = (name, then) => [name, 'document', PANEL, async (t, page) => { await t.button(page, name).first().click(); await t.wait(600); if (then) await then(t, page); }];
/** [name, where it stands, only inside, how to get there] */
const insert = async (t, page, group, name) => { if (!await t.button(page, name).isVisible()) await t.button(page, group).click(); await t.wait(300); await t.button(page, name).click(); await t.wait(500); };

const PARTS = {
  'Home': [
    ['Documents', 'home', null, async () => {}],
    ['a project', 'home', null, async (t, page) => { await t.button(page, /^Projects/).first().click(); await t.wait(900); await page.getByText('Tower', { exact: true }).filter({ visible: true }).last().click(); }],
    ['Archive', 'home', null, async (t, page) => { await t.button(page, /^Archive/).first().click(); }],
  ],
  'Templates and the windows over Home': [
    ['a new template', 'home', null, async (t, page) => { await t.button(page, /^Templates/).first().click(); await t.wait(600); await t.button(page, /New template/).first().click(); await t.wait(500); }],
    ['Settings', 'home', WINDOW, async (t, page) => { await t.button(page, 'Open account menu').first().click(); await t.wait(300); await row(page, 'Settings').click(); }],
    ['New / Import', 'home', '[data-home-new-sheet]', async (t, page) => { await t.button(page, 'New / Import').click(); }],
  ],
  'menus': [
    ['the account menu', 'home', MENU, async (t, page) => { await t.button(page, 'Open account menu').first().click(); }],
    ['a file’s menu', 'home', MENU, async (t, page) => { await page.getByText('States.pdf').filter({ visible: true }).first().click({ button: 'right' }); }],
    ['Share', 'document', MENU, async (t, page) => { await t.button(page, 'Share or export').click(); }],
    ['the page’s menu', 'document', MENU, async (t, page) => { await right(t, page, 0.6, 0.5); }],
    ['a menu in the page’s menu', 'document', '.annotation-menu-submenu', async (t, page) => { await right(t, page, 0.6, 0.5); await t.wait(300); await row(page, 'Insert page').hover(); }],
    ['a mark’s menu', 'document', MENU, async (t, page) => { await t.draw(page, 'r', [0.3, 0.3, 0.5, 0.5]); await t.idle(page); await right(t, page, 0.3, 0.4); }],
  ],
  'a document’s bars': [
    ['the frame', 'document', null, async () => {}],
    ['the pen’s settings', 'document', '#chrome-sub-toolbar-host', async (t, page) => { await t.key(page, 'p'); }],
    ['a picked mark’s bar', 'document', '[class*=selection-quick]', async (t, page) => { await t.draw(page, 'r', [0.3, 0.3, 0.5, 0.5]); await t.key(page, 'v', 400); const at = await t.at(page, 0.3, 0.4); await page.mouse.click(at.x, at.y); }],
    ['the cross and the tick over a text box', 'document', '[data-text-edit-actions]', async (t, page) => { await t.draw(page, 't', [0.3, 0.3, 0.5, 0.4]); await page.keyboard.type('Words'); await t.wait(400); }],
    ['View', 'document', '.view-drawer', async (t, page) => { await t.button(page, 'View').last().click(); }],
    ['Pin a tool', 'document', '.pinned-dock-menu', async (t, page) => { await t.button(page, 'Pin a tool').click(); }],
  ],
  'the insert and measure tools’ cards': [
    ...[['Insert', 'Signature'], ['Insert', 'Stamp'], ['Insert', 'Audio note'], ['Measure', 'Page scale'], ['Measure', 'Volume']].map(([group, name]) => [name, 'document', `${WINDOW},.props-panel`, async (t, page) => { await insert(t, page, group, name); }]),
    ['Add signature', 'document', WINDOW, async (t, page) => { await insert(t, page, 'Insert', 'Signature'); await page.locator('.signature-card__add').click(); }],
    ['Add signature, typed', 'document', WINDOW, async (t, page) => { await insert(t, page, 'Insert', 'Signature'); await page.locator('.signature-card__add').click(); await t.wait(300); await page.getByRole('tab', { name: 'Type' }).click(); }],
    ['a measure’s words', 'document', WINDOW, async (t, page) => { await insert(t, page, 'Measure', 'Length'); for (const x of [0.3, 0.7]) { const at = await t.at(page, x, 0.7); await page.mouse.click(at.x, at.y); await t.wait(300); } await page.keyboard.press('Enter'); await t.wait(400); await t.key(page, 'v', 400); const on = await t.at(page, 0.45, 0.7); await page.mouse.click(on.x, on.y); await t.wait(500); await page.locator('[data-selection-quick-bar]').getByRole('button', { name: 'Measurement' }).click(); }],
    ['the colours of two picked marks', 'document', '.props-panel__colours', async (t, page) => { await t.draw(page, 'r', [0.3, 0.2, 0.4, 0.3]); await t.draw(page, 'h', [0.5, 0.2, 0.7, 0.3]); await t.key(page, 'v', 400); await page.keyboard.press('Control+a'); await t.wait(500); const open = t.button(page, 'Expand menu'); if (await open.count()) await open.first().click(); }],
    ['New hyperlink', 'document', WINDOW, async (t, page) => { await insert(t, page, 'Insert', 'Hyperlink'); await t.drag(page, await t.at(page, 0.4, 0.5), await t.at(page, 0.6, 0.6)); }],
    ['a comment being written', 'document', '[data-pin-composer]', async (t, page) => { await page.keyboard.press('Shift+N'); const at = await t.at(page, 0.3, 0.3); await page.mouse.click(at.x, at.y); await t.wait(500); await page.keyboard.type('Words'); }],
    ['a comment, open', 'document', '[data-pin-card]', async (t, page) => { await page.keyboard.press('Shift+N'); const at = await t.at(page, 0.3, 0.3); await page.mouse.click(at.x, at.y); await t.wait(500); await page.keyboard.type('Words'); await page.keyboard.press('Control+Enter'); await t.wait(700); if (!await page.locator('[data-pin-card]').isVisible().catch(() => false)) await page.locator('[data-page-pin-anchor]').first().click(); await t.wait(400); }],
  ],
  'the settings of every tool': [['p', 'Pen'], ['h', 'Highlighter'], ['t', 'Text box'], ['r', 'Rectangle'], ['a', 'Arrow'], ['e', 'Eraser'], ['q', 'Callout'], ['o', 'Circle'], ['c', 'Counter'], ['l', 'Line']].map(([key, name]) => [name, 'document', '#chrome-sub-toolbar-host', async (t, page) => { await t.key(page, key, 500); }]),
  'the windows over a document': [
    ...[['Invite people', /^Invite people/], ['Export PDF', /^Export PDF/]].map(([name, item]) => [name, 'document', WINDOW, async (t, page) => { await t.button(page, 'Share or export').click(); await t.wait(350); await page.getByRole('menuitem', { name: item }).filter({ visible: true }).first().click(); await t.wait(1500); }]),
    ...['Toolbars', 'Keyboard shortcuts'].map((name) => [name, 'document', WINDOW, async (t, page) => { await t.button(page, name).click(); }]),
    ['a picked mark’s full panel', 'document', '.props-panel', async (t, page) => { await t.draw(page, 'r', [0.3, 0.3, 0.5, 0.5]); await t.key(page, 'v', 400); const at = await t.at(page, 0.3, 0.4); await page.mouse.click(at.x, at.y); await t.wait(500); const open = t.button(page, 'Expand menu'); if (await open.count()) await open.first().click(); }],
  ],
  'Settings': ['Annotations', 'Connected services', 'Subscription', 'Company', 'Crash reports', 'Privacy'].map((name) => [name, 'home', WINDOW, async (t, page) => { await t.button(page, 'Open account menu').first().click(); await t.wait(300); await row(page, 'Settings').click(); await t.wait(900); await page.getByRole('dialog').getByText(name, { exact: true }).filter({ visible: true }).first().click(); }]),
  'a document’s panels': [
    panel('Pages'), panel('Layers'), panel('Annotations', async (t, page) => { await t.draw(page, 'r', [0.2, 0.2, 0.4, 0.4]); await t.idle(page); }),
    panel('Bookmarks', async (t, page) => { await t.button(page, 'Add bookmark').click(); await t.wait(300); await page.keyboard.type('Plan'); await page.keyboard.press('Enter'); }),
    panel('Spaces', async (t, page) => { await t.button(page, 'Create space').click(); await t.wait(400); await page.keyboard.press('Enter'); }),
    panel('Library', async (t, page) => { await page.getByText('Stamps', { exact: true }).filter({ visible: true }).first().click(); }),
    panel('Search text', async (t, page) => { await page.keyboard.type('Sheet'); await t.wait(600); }),
  ],
};
const FINGER = { viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true };
const LOOKS = [['dark'], ['light'], ['dark', true]];
export default Object.entries(PARTS).flatMap(([part, scenes]) => LOOKS.map(([theme, finger]) => ({ name: finger ? `a finger’s tap leaves no button lit: ${part}` : `every button shows its hover and its press: ${part}, ${theme}`, kind: 'look', run: async (t) => {
  const user = await t.makeUser('states'); if (!(await t.rows('projects', t.admin.from('projects').select('id').eq('user_id', user.id).limit(1))).length) await t.makeProject(user, 'Tower');
  if (!(await t.rows('documents', t.admin.from('documents').select('id').eq('user_id', user.id).eq('name', 'States.pdf').limit(1))).length) await t.makeDoc(user, { name: 'States.pdf', pdf: await t.plainPdf(3) });
  // The files of earlier runs make Home slow and its list long.
  await t.rows('old files', t.admin.from('documents').delete().eq('user_id', user.id).like('name', 'States %').lt('created_at', new Date(Date.now() - 36e5).toISOString()).select('id'));
  let count = 0; const wrong = [];
  // Three windows at a time: all at once is too much for a small machine.
  const todo = [...scenes]; const next = async () => { while (todo.length) await one(todo.shift()); };
  const one = async ([name, where, within, go]) => {
    const page = await t.openWindow({ user, theme, ...(finger && { context: FINGER }) }); if (where === 'home') { await t.homeReady(page); await t.wait(2600); } else { await t.openDoc(page, await t.makeDoc(user, { name: `States ${name}.pdf`, pdf: await t.plainPdf(3) })); await t.drawn(page); }
    await go(t, page); await t.wait(where === 'home' ? 1300 : 700); const got = finger ? await tapped(page, within) : await scan(t, page, within, theme); count += got.count; wrong.push(...got.wrong.map((w) => `${name}, ${w}`)); if (!got.count) wrong.push(`${name}: nothing opened`); await page.context().close();
  };
  await Promise.all([next(), next(), next()]);
  return { score: count ? Math.max(0, 1 - wrong.length / count) : 0, note: wrong.slice(0, 40).join('; ') || `${count} buttons` };
} })));
