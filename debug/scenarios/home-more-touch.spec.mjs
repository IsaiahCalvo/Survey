import { test, expect } from '@playwright/test';

// docs/DISMISS-RULES.md R1 / R6. Home row menus toggle on their own
// opener, but a tap on another visible row also opens that row.
test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

for (const [tab, selector] of [
  ['documents', '.mobile-doc-card'],
  ['projects', '.projects-mobile-folder-row.drill.reorderable'],
  ['templates', '.templates-mobile-row.reorderable'],
]) {
  test(`mobile ${tab} More toggles closed and passes an outside tap to the visible row`, async ({ page, baseURL }) => {
    await page.route('**/*', (route) => new URL(route.request().url()).origin === new URL(baseURL).origin
      ? route.continue() : route.abort());
    await page.goto(`/?hubPreview=1&tab=${tab}&mobileNav=tabs&nativeShell=expo`);
    const rows = page.locator(selector);
    const openerRow = tab === 'documents' ? rows.first() : rows.last();
    const opener = openerRow.getByLabel('More', { exact: true });
    const target = tab === 'documents' ? rows.nth(1) : rows.first();
    const menu = page.locator('body > [role="menu"]');
    await opener.tap();
    await expect(menu).toBeVisible();
    await opener.tap();
    await expect(menu).toHaveCount(0);
    await expect(target).toBeVisible();
    await opener.tap();
    await expect(menu).toBeVisible();

    // The menu can cover a row's center. Confirm a real,
    // uncovered touch target inside the row before tapping.
    const position = await target.evaluate((row) => {
      const box = row.getBoundingClientRect();
      const y = Math.round(box.height / 2);
      for (const fraction of [0.25, 0.75]) {
        const x = Math.round(box.width * fraction);
        if (row.contains(document.elementFromPoint(box.x + x, box.y + y))) return { x, y };
      }
      return null;
    });
    expect(position).not.toBeNull();
    await target.tap({ position });
    await expect(menu).toHaveCount(0);
    if (tab === 'documents') await expect(page).toHaveURL(/testPdf=/);
    else {
      await expect(rows).toHaveCount(0);
      if (tab === 'templates') await expect(page.locator('.templates-mobile-detail')).toBeVisible();
    }
  });
}
