import { test, expect } from '@playwright/test';

for (const phone of [false, true]) {
  test.describe(phone ? 'Phone bookmarks' : 'Desktop bookmarks', () => {
    test.use(phone ? {
      viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1',
    } : { viewport: { width: 1440, height: 900 } });

    test('rejects the wrong page and keeps the destination when an edit is canceled', async ({ page }) => {
      await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, route => route.abort());
      await page.goto('/?testPdf=order-pages.pdf' + (phone ? '&mobileNav=tabs&nativeShell=expo' : ''));
      await expect(page.locator('.survey-pdfjs-page-div').first()).toBeVisible({ timeout: 30000 });
      const button = name => page.getByRole('button', { name, exact: true }).filter({ visible: true }).first();
      const press = name => phone ? button(name).tap() : button(name).click();
      if (phone) await press('Open pages, search, and bookmarks');
      await press('Bookmarks');
      await press('Add bookmark');
      const name = page.getByLabel('Bookmark name', { exact: true });
      const destination = page.getByLabel('Bookmark page', { exact: true });
      await expect(name).toBeFocused();
      await name.fill('West');
      for (const invalid of ['2.5', '99']) {
        await destination.fill(invalid);
        await destination.press('Enter');
        await expect(destination).toHaveValue(invalid);
        await expect(name).toHaveValue('West');
      }
      await destination.fill('6');
      await destination.press('Enter');
      await expect(button('Add bookmark')).toBeFocused();
      await press('Edit bookmarks');
      if (phone) await press('Edit bookmark West');
      await expect(destination).toHaveValue('6');
      await destination.fill('3');
      if (phone) await press('Cancel');
      else await destination.press('Escape');
      await press('Done editing bookmarks');
      if (phone) await press('Open bookmark West');
      else await page.locator('[data-bookmark-row-id]').getByText('West', { exact: true }).click();
      await expect(button(phone ? 'Jump to page' : 'Edit page number')).toHaveText(/^6\b/, { useInnerText: true });
    });
  });
}
