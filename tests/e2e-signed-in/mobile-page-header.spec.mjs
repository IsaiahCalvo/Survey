import { PDFDocument } from 'pdf-lib';
import { expect, test } from './helpers.mjs';

test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
test('phone page jump stays centered, tappable and clear of history', async ({ page }) => {
  const pdf = await PDFDocument.create();
  for (let i = 0; i < 123; i++) pdf.addPage([612, 792]);
  const body = Buffer.from(await pdf.save());
  // Vite inlines the one-page sample as a data URL in production.
  await page.addInitScript(encoded => {
    const fetchOriginal = window.fetch.bind(window);
    window.fetch = (url, options) => {
      if (typeof url === 'string' && /^(data:application\/pdf)|sample-floor-plan.*\.pdf/.test(url)) {
        return fetchOriginal('data:application/pdf;base64,' + encoded);
      }
      return fetchOriginal(url, options);
    };
  }, body.toString('base64'));
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Continue without an account' }).click();
  await page.getByRole('button', { name: 'Try a sample drawing' }).filter({ visible: true }).first().click();
  const header = page.locator('.mobile-pdf-header');
  const pill = header.locator('.mobile-pdf-header__page-pill');
  await expect(pill).toContainText('123', { timeout: 30000 });
  const fits = () => header.evaluate(el => {
    const box = suffix => el.querySelector('.mobile-pdf-header__' + suffix).getBoundingClientRect();
    const face = box('page-pill'), pages = box('pages'), left = box('document'), right = box('history');
    const centered = Math.abs(face.left + face.width / 2 - innerWidth / 2) <= 0.5;
    const room = pages.width + 2 * Math.max(left.width, right.width) <= el.clientWidth;
    const clear = room
      ? pages.top === right.top && pages.left >= left.right && pages.right <= right.left
      : pages.top >= Math.max(left.bottom, right.bottom);
    const targets = ['page-frac', 'page-chevron', 'page-nav'].map(box);
    return centered && clear && face.height <= 30 && targets.every(t => t.width >= 44 && t.height >= 44);
  });
  for (const width of [390, 320, 360, 375, 430]) {
    await page.setViewportSize({ width, height: 844 });
    await expect.poll(fits).toBe(true);
    const initialHeight = (await header.boundingBox()).height;
    await pill.locator('button.mobile-pdf-header__page-frac').tap();
    const input = header.getByRole('textbox', { name: 'Page number' });
    await input.fill('122');
    await expect.poll(fits).toBe(true);
    expect((await header.boundingBox()).height).toBe(initialHeight);
    await input.press('Enter');
    await expect(pill).toContainText('122');
    await header.getByRole('button', { name: 'Next page' }).tap();
    await expect(pill).toHaveText(/123\s*\/\s*123/);
    await expect.poll(fits).toBe(true);
    await header.getByRole('button', { name: 'Previous page' }).tap();
    await expect(pill).toContainText('122');
    // Let the scroll animation land before simulating the next orientation.
    await expect(page.locator('.survey-pdfjs-page-div[data-page-number="122"]').first()).toBeInViewport({ ratio: .95 });
  }
});
