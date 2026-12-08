// #2349: the top bar's Share or export menu works from the keyboard. Enter
// opens it with focus on the first row, the arrows move between rows, Escape
// closes it with focus back on the button, and Tab out closes it.
import { E2E_ACCOUNTS } from './accounts.mjs';
import { seedSheet } from './seedSheet.mjs';
import { expect, signIn, test } from './helpers.mjs';

const focusedName = (page) => page.evaluate(() => {
  const el = document.activeElement;
  return el ? (el.getAttribute('aria-label') || el.textContent || '').trim() : '';
});

test('Share or export: Enter, arrows, Escape and Tab work from the keyboard', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  const sheet = await seedSheet('Share keys');
  try {
    await signIn(page, E2E_ACCOUNTS.owner);
    await page.getByText(sheet.name, { exact: true }).filter({ visible: true }).first().click();
    await page.getByRole('button', { name: 'Open file' }).click();
    await expect(page.getByText('Share keys sheet').filter({ visible: true })).toBeVisible({ timeout: 60_000 });

    const share = page.getByRole('button', { name: 'Share or export', exact: true }).filter({ visible: true });
    await share.focus();
    await page.keyboard.press('Enter');
    const menu = page.locator('[data-export-menu]').filter({ visible: true });
    await expect(menu).toBeVisible();
    const rows = menu.getByRole('menuitem');
    const names = await rows.evaluateAll((els) => els.map((el) => el.textContent.trim()));
    expect(names.length).toBeGreaterThan(2);
    await expect.poll(() => focusedName(page)).toBe(names[0]);
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => focusedName(page)).toBe(names[1]);
    await page.keyboard.press('End');
    await expect.poll(() => focusedName(page)).toBe(names[names.length - 1]);
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => focusedName(page)).toBe(names[0]);

    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(share).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(menu).toBeVisible();
    await expect.poll(() => focusedName(page)).toBe(names[0]);
    await page.keyboard.press('Tab');
    await expect(menu).toBeHidden();
    // Focus moved on past the menu, not into a closed one.
    const inMenu = await page.evaluate(() => !!document.activeElement?.closest('[data-export-menu]'));
    expect(inMenu).toBe(false);
  } finally {
    await sheet.remove();
  }
});
