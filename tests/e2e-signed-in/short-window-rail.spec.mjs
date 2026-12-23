// KAL-975: in a short desktop window (a small laptop, or a zoomed browser) the
// left rail was taller than the window and cut your picture, with its save dot,
// off the foot.
import { E2E_ACCOUNTS } from './accounts.mjs';
import { expect, signIn, test } from './helpers.mjs';
import { seedSheet } from './seedSheet.mjs';

test('the whole left rail shows in a short window', async ({ page }) => {
  const sheet = await seedSheet('Short window rail');
  try {
    await page.setViewportSize({ width: 1366, height: 768 });
    await signIn(page, E2E_ACCOUNTS.owner);
    await page.getByText(sheet.name, { exact: true }).filter({ visible: true }).first().click();
    await page.getByRole('button', { name: 'Open file' }).click();
    await expect(page.locator('.survey-pdfjs-page-div[data-page-number="1"] canvas').filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 });
    const foot = page.locator('[data-presence-footer="collapsed"]').filter({ visible: true });
    await expect(foot).toBeVisible();

    // With the pinned bar hidden the rail gains its "Show pinned tools"
    // button: that is the rail at its tallest.
    const showPins = page.locator('[data-pinned-tools-show="rail"]');
    if (!await showPins.isVisible()) {
      const toggle = page.getByRole('button', { name: 'Pinned tools', exact: true });
      if (await toggle.isVisible()) await toggle.click();
    }

    // Under 600px tall the app shows its phone layout instead.
    for (const height of [625, 600]) {
      await page.setViewportSize({ width: 1366, height });
      await expect.poll(
        async () => (await foot.boundingBox()).y + (await foot.boundingBox()).height,
        { message: `the rail's foot at ${height}px tall` },
      ).toBeLessThanOrEqual(height + 0.5);
    }
  } finally {
    await sheet.remove();
  }
});
