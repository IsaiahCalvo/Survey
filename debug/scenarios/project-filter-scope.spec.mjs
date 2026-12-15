import { test, expect } from '@playwright/test';

for (const [width,height,touch] of [[390,844,true],[1440,900,false]]) {
  test.describe(`project selection at ${width}`, () => {
    const viewport = { width, height };
    test.use({ viewport, screen: viewport, isMobile: touch, hasTouch: touch });
    test('filtering clears hidden projects before a bulk action', async ({ page }) => {
      await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, route => route.abort());
      await page.goto('/?hubPreview=1&workflowE2E=1&signedIn=1&mobileNav=tabs&nativeShell=expo');
      const press = locator => touch ? locator.tap() : locator.click();
      const visible = selector => page.locator(selector).filter({ visible: true }).first();
      await press(page.getByRole('button', { name: 'Projects', exact: true }).filter({ visible: true }).first());
      const search = visible('input[placeholder="Search projects..."]');
      // The phone replaces search with its selection actions.
      if (touch) {
        await search.fill('Tower 5');
        await search.blur();
      }
      await press(visible('[data-testid="project-select-toggle"]'));
      await press(visible('[data-section-action="all"]'));
      if (!touch) {
        await search.fill('Tower 5');
        await expect(visible('[data-section-action="all"]')).toHaveAttribute('aria-label', 'Select none');
        await search.fill('');
        await search.blur();
        await expect(visible('[data-section-action="all"]')).toHaveAttribute('aria-label', 'Select all');
      }
      // Duplicate is non-destructive and uses the same selection as Delete.
      const duplicate = page.getByRole('button', {name: 'Duplicate', exact: true}).filter({ visible: true }).first();
      await expect(duplicate).toBeEnabled();
      await press(duplicate);
      await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('mobileWorkflowProjects') || '[]')
        .filter(p => p.name.endsWith(' (copy)')).map(p => p.name))).toEqual(['Tower 5 — Security (copy)']);
    });
  });
}
