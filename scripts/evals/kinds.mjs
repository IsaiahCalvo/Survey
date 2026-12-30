// One of every kind of mark, drawn as a person draws them.
/** One of the four text markups along the first line of page 1. */
export async function markWords(t, page, name) {
  await t.key(page, 't'); const tool = t.button(page, name); if (!await tool.isVisible().catch(() => false)) { console.log('no tool', name); return; }
  await tool.click(); await t.wait(400); const b = await page.evaluate(() => { const w = document.createTreeWalker([...document.querySelectorAll('.survey-pdfjs-page-div[data-page-number="1"]')].find((e) => e.checkVisibility({ visibilityProperty: true })), NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) if (/Sheet 1/.test(n.data)) { const g = document.createRange(); g.selectNodeContents(n); const r = g.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; } return null; });
  await t.drag(page, { x: b[0] + 1, y: b[1] + b[3] / 2 }, { x: b[0] + b[2] - 1, y: b[1] + b[3] / 2 }); await t.wait(500); await t.idle(page);
}
/** One of each kind of mark. `only` [from, to] draws some: 0 to 5 the drawn shapes in order, 6 text, 7 callout, 8 and 9 counters, 10 polygon, 11 polyline, 12 cloud, 13 stamp. */
export async function everyKind(t, page, { words = true, only = [0, 99] } = {}) {
  const wants = (n) => n >= only[0] && n <= only[1];
  const press = async (x, y) => { const q = await t.at(page, x, y); await page.mouse.click(q.x, q.y); await t.wait(250); };
  for (const [n, tool, x] of [[0, 'r', 0.08], [1, 'o', 0.22], [2, 'l', 0.36], [3, 'a', 0.5], [4, 'p', 0.64], [5, 'h', 0.78]]) if (wants(n)) await t.draw(page, tool, [x, 0.1, x + (tool === 'h' ? 0.12 : 0.1), 0.18]);
  if (wants(6)) { await t.draw(page, 't', [0.08, 0.25, 0.25, 0.32]); await page.keyboard.type('Words'); await t.key(page, 'Escape', 300); await t.idle(page); }
  if (wants(7)) { await t.draw(page, 'q', [0.3, 0.45, 0.4, 0.3]); await t.wait(400); await page.keyboard.type('Note'); await t.key(page, 'Escape', 300); await t.idle(page); }
  if (wants(8)) { await t.key(page, 'c'); await press(0.12, 0.5); await press(0.17, 0.5); await t.idle(page); }
  if (wants(10)) { await t.key(page, 'g'); for (const [x, y] of [[0.25, 0.5], [0.35, 0.5], [0.35, 0.6], [0.25, 0.5]]) await press(x, y); await t.key(page, 'Enter', 300); await t.idle(page); }
  if (wants(11)) { await t.key(page, 'k'); for (const [x, y] of [[0.42, 0.5], [0.5, 0.5], [0.5, 0.6]]) await press(x, y); await t.key(page, 'Enter', 300); await t.idle(page); }
  if (wants(12)) { await t.button(page, 'Shapes').click(); await t.wait(300); await t.button(page, 'Cloud').click(); await t.wait(200); await t.drag(page, await t.at(page, 0.6, 0.5), await t.at(page, 0.75, 0.62)); await t.idle(page); }
  if (wants(13)) { await t.button(page, 'Insert').click(); await t.wait(300); await t.button(page, 'Stamp').click(); await t.wait(400); await page.locator('[data-stamp-preset=approved]').click(); await press(0.2, 0.75); await t.key(page, 'Escape', 300); await t.idle(page); }
  if (words) for (const name of ['Highlight text', 'Underline text', 'Strike through text', 'Squiggle text']) await markWords(t, page, name);
}
