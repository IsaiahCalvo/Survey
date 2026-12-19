import { test, expect } from '@playwright/test';

// Linked questions and type IDs must survive a filtered move and must point
// to the new copies after a copy, including when their controls are hidden.
const templates = [
  { id: 'src', name: 'Source', entities: [{ id: 'e1', name: 'Crew', color: '#577acc', opacity: 0.4 }], modules: [
    { id: 'one', name: 'Phase one', categories: [
      { id: 'c1', name: 'Lights', types: [{ id: 'ct1', name: 'Wall', libraryEntryId: 'fixture' }], checklist: [
        { id: 'q1', text: 'Installed?' },
        { id: 'q2', text: 'Condition?', showIf: { itemId: 'q1', value: 'Yes' } },
      ] },
      { id: 'c2', name: 'Doors', checklist: [{ id: 'q3', text: 'Opens?' }] },
    ] },
  ] },
  { id: 'dest', name: 'Destination', entities: [{ id: 'e2', name: 'Staff', color: '#ffc123', opacity: 0.6 }],
    modules: [{ id: 'two', name: 'Phase two', categories: [{ id: 'c3', name: 'Windows', checklist: [] }] }] },
];
const button = (where, name) => where.getByRole('button', { name, exact: true });
const readTemplates = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('mobileWorkflowTemplates')));
for (const phone of [true, false]) test.describe(phone ? 'phone search' : 'desktop More', () => {
  test.use({ hasTouch: phone, isMobile: phone, viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 } });

  for (const action of ['Move', 'Copy']) {
    test(`${action} transfers only the chosen category and keeps linked answers after reload`, async ({ page, baseURL }) => {
      await page.route(url => url.origin !== new URL(baseURL).origin, route => route.abort());
      await page.routeWebSocket(url => url.host !== new URL(baseURL).host, socket => socket.close());
      await page.addInitScript((seed) => {
        if (!localStorage.getItem('mobileWorkflowTemplates')) localStorage.setItem('mobileWorkflowTemplates', JSON.stringify(seed));
      }, templates);
      const press = target => phone ? target.tap() : target.click();
      await page.goto('/?hubPreview=1&workflowE2E=1&tab=templates' + (phone ? '&mobileNav=tabs&nativeShell=expo' : ''));
      const row = (name) => page.locator(phone ? '.templates-mobile-row.reorderable' : '.tpl-list-row', { hasText: name });
      await press(row('Source'));
      const categories = page.locator(phone ? 'input[data-mobile-category-id]' : 'input[data-category-name-id]');
      if (phone) {
        const section = page.locator('.templates-mobile-categories-section');
        await button(section, 'Select').tap();
        await button(section, 'Select all').tap();
        const search = page.getByPlaceholder('Search template...', { exact: true });
        await search.fill('Lights');
        await search.blur();
        await expect(section.locator('.templates-mobile-category-row')).toHaveCount(1);
        await button(section, action).tap();
      } else {
        await button(page.locator('.tpl-cat-row[aria-label="Lights"]'), 'More').click();
        await page.getByRole('menuitem', { name: action, exact: true }).click();
      }
      const dialog = page.getByRole('dialog', { name: `${action} items` });
      await expect(dialog.getByRole('heading')).toHaveText(phone ? '1 Category' : 'Lights');
      await press(button(dialog, 'Destination template'));
      await press(page.locator('.value-select__menu').getByText('Destination', { exact: true }));
      await expect(button(dialog, 'Destination module')).toContainText('Phase two');
      await press(button(dialog, action));
      await press(button(page, 'Save'));
      await expect.poll(async () => (await readTemplates(page))[1].modules[0].categories.length).toBeGreaterThan(1);
      await page.reload();
      await press(row('Destination'));
      const saved = await readTemplates(page);
      const [source, destination] = saved;
      const moved = action === 'Move';
      expect(saved.map(t => t.id)).toEqual(['src', 'dest']);
      expect(source.modules[0].categories.map(c => c.id)).toEqual(moved ? ['c2'] : ['c1', 'c2']);
      expect(destination.modules[0].categories.map(c => c.name)).toEqual(['Windows', moved ? 'Lights' : 'Lights copy']);
      const item = destination.modules[0].categories[1];
      const ids = [item.id, item.types[0].id, ...item.checklist.map(q => q.id)];
      expect(new Set(ids).size).toBe(4);
      for (const id of ids) expect(id).toBeTruthy();
      expect(item.id === 'c1').toBe(moved);
      expect(item.types[0].id === 'ct1').toBe(moved);
      expect(item.types[0].libraryEntryId).toBe('fixture');
      expect(item.checklist.map(q => q.text)).toEqual(['Installed?', 'Condition?']);
      expect(item.checklist[0].id === 'q1').toBe(moved);
      expect(item.checklist[1].id === 'q2').toBe(moved);
      expect(item.checklist[1].showIf).toEqual({ itemId: item.checklist[0].id, value: 'Yes' });
      expect(saved.map(t => t.entities.map(e => [e.id, e.color.toLowerCase(), e.opacity]))).toEqual([
        [['e1', '#577acc', 0.4]], [['e2', '#ffc123', 0.6]],
      ]);
      await expect(categories.last()).toHaveValue(item.name);
      if (phone) await page.locator('.templates-mobile-back-button').tap();
      await press(row('Source'));
      await expect(categories.last()).toHaveValue('Doors');
    });
  }
});
