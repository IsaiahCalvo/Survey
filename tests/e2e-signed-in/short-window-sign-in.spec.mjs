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

// #2797: with the bot check on, the card is about 90px taller and the last row
// went out of sight at 1366x768. The suite runs with the check off, so a box
// of its class and size stands in for it.
test('every row of the sign-in card shows with the bot check in it', async ({ page }) => {
  for (const [width, height] of [[1440, 870], [1440, 850], [1366, 768], [1280, 700], [1366, 680], [1280, 620]]) {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    const card = page.getByRole('dialog', { name: 'Welcome back' });
    const last = card.getByRole('button', { name: 'Continue without an account' });
    await expect(last).toBeVisible({ timeout: 30_000 });
    await card.evaluate((e) => {
      const box = document.createElement('div');
      box.className = 'turnstile-widget';
      box.style.cssText = 'margin-top: 12px; min-height: 65px';
      e.querySelector('.auth-submit-btn').before(box);
    });
    await expect(last).toBeInViewport({ ratio: 1 });
    expect(await card.evaluate((e) => e.scrollHeight - e.clientHeight), `scroll left at ${width}x${height}`).toBeLessThanOrEqual(1);
  }
});

// #2797: the first card offered to go on without an account, but the one Guest,
// Sign in opens afterwards had only its cross.
test('Sign in from the Guest menu still offers to go on without an account', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/');
  const card = page.getByRole('dialog', { name: 'Welcome back' });
  const skip = card.getByRole('button', { name: 'Continue without an account' });
  await skip.click({ timeout: 30_000 });
  await expect(card).toBeHidden();
  for (const mode of ['Welcome back', 'Create account']) {
    await page.getByRole('button', { name: 'Open account menu' }).click();
    await page.getByRole('menu', { name: 'Account menu' }).getByRole('menuitem', { name: 'Sign in' }).click();
    await expect(skip).toBeInViewport({ ratio: 1 });
    if (mode === 'Create account') await card.getByRole('button', { name: 'Create an account' }).click();
    const open = page.getByRole('dialog', { name: mode });
    await open.getByRole('button', { name: 'Continue without an account' }).click();
    await expect(open).toBeHidden();
  }
  // The choice still holds for the tab: a reload doesn't bring the card back.
  await page.reload();
  await expect(page.getByRole('button', { name: 'Open account menu' })).toBeVisible({ timeout: 30_000 });
  await expect(card).toBeHidden();
});
