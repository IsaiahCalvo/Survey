import { test, expect } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';

test.use({
  viewport: { width: 320, height: 780 }, isMobile: true, hasTouch: true,
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1',
});

test('a four-digit page jump shows every digit and the total, then lands on the requested page', async ({ page }) => {
  test.setTimeout(90000);
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, route => route.abort());
  const doc = await PDFDocument.create();
  for (let i = 1; i <= 1500; i++) doc.addPage([600, 792]);
  const body = Buffer.from(await doc.save());
  await page.route('**/debug-fixtures/long-plan.pdf', route => route.fulfill({ body, contentType: 'application/pdf' }));
  await page.goto('/?testPdf=long-plan.pdf&mobileNav=tabs&nativeShell=expo');
  const jump = page.getByRole('button', { name: 'Jump to page' });
  await expect(jump).toContainText('1500', { timeout: 30000 });
  for (const [width, target] of [[320, '1234'], [390, '1399']]) {
    await page.setViewportSize({ width, height: 780 });
    await jump.tap();
    const input = page.getByLabel('Page number', { exact: true });
    await input.fill(target);
    await expect.poll(() => input.evaluate(field => {
      const frac = field.parentElement;
      const total = field.nextElementSibling;
      const view = frac.nextElementSibling;
      return field.scrollWidth <= field.clientWidth && field.scrollLeft === 0
        && frac.scrollWidth <= frac.clientWidth
        && field.getBoundingClientRect().right <= total.getBoundingClientRect().left
        && total.getBoundingClientRect().right <= view.getBoundingClientRect().left;
    })).toBe(true);
    if (width === 320) await input.press('Enter');
    else await input.blur();
    await expect(jump).toHaveText(new RegExp('^' + target + '\\s*/\\s*1500$'));
    await expect(page.locator('.survey-pdfjs-page-div[data-page-number="' + target + '"]')).toBeInViewport();
  }
});
