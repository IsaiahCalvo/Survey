// #2602: in a short window the sign-in card hid "Create an account" and
// "Continue without an account" below its own edge, and looked whole.
import { expect, test } from './helpers.mjs';

test('every row of the sign-in card shows in a short window', async ({ page }) => {
  for (const [width, height] of [[1366, 768], [1280, 600], [800, 500]]) {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    const card = page.getByRole('dialog', { name: 'Welcome back' });
    const last = card.getByRole('button', { name: 'Continue without an account' });
    await expect(last).toBeVisible({ timeout: 30_000 });
    await expect(card.getByRole('button', { name: 'Create an account' })).toBeInViewport({ ratio: 1 });
    await expect(last).toBeInViewport({ ratio: 1 });
    expect(await card.evaluate((e) => e.scrollHeight - e.clientHeight), `scroll left at ${width}x${height}`).toBeLessThanOrEqual(1);
  }
});
