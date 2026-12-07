import { test, expect } from '@playwright/test';

async function openFixture(page) {
  await page.routeWebSocket('**/realtime/v1/**', () => {});
  await page.route('**/rest/v1/**', (route) => {
    const pathname = new URL(route.request().url()).pathname;
    return route.fulfill({
      json: pathname.endsWith('/mark_comments') ? [{
        id: 'example-pin', document_id: '20000000-0000-4000-8000-000000000001',
        author_id: '20000000-0000-4000-8000-000000000002', page_number: 1,
        pin_x: 140, pin_y: 126, pin_kind: 'comment', body: 'Example saved pin', created_at: '2026-12-03T00:00:00Z',
      }] : [],
    });
  });
  await page.goto('/debug/scenarios/fixtures/survey-functional.html');
}

for (const phone of [false, true]) {
  test.describe(phone ? 'phone' : 'desktop', () => {
    test.use({
      viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 800 },
      hasTouch: phone, isMobile: phone, reducedMotion: 'reduce',
    });

    test('#2025: one Escape closes the focused label editor after Enter', async ({ page }) => {
      await openFixture(page);
      const opener = page.getByRole('button', { name: 'Add label…' });
      if (phone) await opener.tap();
      else await opener.click();
      const editor = page.getByRole('dialog', { name: 'Labels for Example PDF' });
      const field = editor.getByRole('textbox', { name: 'New labels' });
      await expect(field).toBeFocused();
      await field.fill('Wing B');
      await field.press('Enter');
      await expect(editor.getByRole('button', { name: 'Wing B' })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(editor).toHaveCount(0);
    });

    test('#2020–2022: page comment hint and cards clear the tools', async ({ page }) => {
      await openFixture(page);
      const start = page.getByRole('button', { name: 'Page comment', exact: true });
      if (phone) await start.tap();
      else await start.click();
      const hint = page.getByText(`${phone ? 'Tap' : 'Click'} the page where the comment goes.`, { exact: true });
      await expect(hint).toBeVisible();
      const layer = page.locator('[data-pin-tool-armed="true"]');
      await expect(layer).toBeVisible();
      if (phone) await page.touchscreen.tap(178, 420);
      else await page.mouse.click(850, 348);
      const composer = page.getByRole('dialog', { name: 'New comment' });
      const input = composer.getByRole('textbox', { name: 'Add a comment' });
      await expect(input).toBeVisible();
      await expect(hint).toHaveCount(0);
      await input.fill('New page comment');
      await expect(input).toHaveValue('New page comment');

      if (phone) {
        const rail = await page.locator('.mobile-pdf-tools').boundingBox();
        expect((await composer.boundingBox()).x).toBeGreaterThanOrEqual(rail.x + rail.width);
        await composer.getByRole('button', { name: 'Discard new comment' }).tap();
        await page.locator('[data-page-pin-id="example-pin"]').tap();
        const card = page.getByRole('dialog', { name: 'Comment', exact: true });
        await expect(card.getByText('Example saved pin')).toBeVisible();
        expect((await card.boundingBox()).x).toBeGreaterThanOrEqual(rail.x + rail.width);
      } else {
        const dock = await page.locator('[data-pinned-dock-shell="right"]').boundingBox();
        const box = await composer.boundingBox();
        expect(box.x + box.width).toBeLessThanOrEqual(dock.x);
      }
    });
  });
}

test('#2045: a desktop page menu receives clicks in front of the offline notice', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/?testPdf=order-pages.pdf');
  const pdf = page.locator('.survey-pdfjs-page-div[data-page-number="1"]').first();
  await expect(pdf.locator('canvas').first()).toBeVisible();
  await page.evaluate(async () => {
    const { showToast } = await import('/src/utils/toast.js');
    showToast('You are offline. Keep working: your changes are saved on this device and sync when you are back online.', 'info', { id: 'device-offline-notice', duration: Infinity });
  });
  const notice = page.getByText(/^You are offline\. Keep working:/);
  await expect(notice).toBeVisible();
  await page.mouse.click(570, 517, { button: 'right' });
  const menu = page.locator('[data-page-menu]');
  const rotate = menu.getByText('Rotate or mirror page', { exact: true });
  await expect(rotate).toBeVisible();
  const deletion = menu.getByText('Delete page', { exact: true });
  const row = await deletion.boundingBox();
  const banner = await notice.boundingBox();
  const left = Math.max(row.x, banner.x);
  const right = Math.min(row.x + row.width, banner.x + banner.width);
  const top = Math.max(row.y, banner.y);
  const bottom = Math.min(row.y + row.height, banner.y + banner.height);
  expect(right).toBeGreaterThan(left);
  expect(bottom).toBeGreaterThan(top);
  expect(await page.evaluate(({ x, y }) => (
    document.elementFromPoint(x, y)?.closest('[data-page-menu]') != null
  ), { x: (left + right) / 2, y: (top + bottom) / 2 })).toBe(true);
});
