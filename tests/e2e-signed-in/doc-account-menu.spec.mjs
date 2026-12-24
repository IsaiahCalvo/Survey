// KAL-999 (owner 2026-12-24): in an open document your picture sits at the foot
// of the left rail and nowhere else, as in Walkthru and Plot (suite rules,
// "Where things sit"). A press on it opens Home's account menu: Settings opens
// over the document, and Sign out asks first.
import { E2E_ACCOUNTS } from './accounts.mjs';
import { seedSheet } from './seedSheet.mjs';
import { expect, signIn, test } from './helpers.mjs';

test('your picture is at the left rail foot only and opens the account menu; Settings opens over the document', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1400, height: 900 });
  const sheet = await seedSheet('Doc account');
  try {
    await signIn(page, E2E_ACCOUNTS.owner);
    await page.getByText(sheet.name, { exact: true }).filter({ visible: true }).first().click();
    await page.getByRole('button', { name: 'Open file' }).click();
    await expect(page.getByText('Doc account sheet').filter({ visible: true })).toBeVisible({ timeout: 60_000 });

    const account = page.locator('[data-doc-account-menu]').filter({ visible: true });
    await expect(account).toHaveCount(1);
    await expect(account).toHaveAccessibleName('Open account menu');
    // The bottom left corner, and no picture in the top bar.
    const box = await account.boundingBox();
    expect(box.x + box.width).toBeLessThanOrEqual(48);
    expect(box.y + box.height).toBeGreaterThan(900 - 24);
    await expect(page.locator('#chrome-top-host [data-user-avatar], .tab-bar [data-user-avatar]')).toHaveCount(0);
    // The sync dot is on it.
    await expect(page.locator('[data-presence-own-badge]').filter({ visible: true })).toHaveCount(1);

    await account.click();
    const menu = page.getByRole('menu', { name: 'Account menu' }).filter({ visible: true });
    await expect(menu).toBeVisible();
    // Beside the rail, inside the window.
    const m = await menu.boundingBox();
    expect(m.x).toBeGreaterThanOrEqual(48);
    expect(m.y + m.height).toBeLessThanOrEqual(900);
    // Painted on top, not clipped by the rail.
    const menuOnTop = await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('[role="menu"]'), { x: m.x + m.width / 2, y: m.y + m.height / 2 });
    expect(menuOnTop).toBe(true);
    await expect(menu.getByRole('menuitem', { name: 'Settings' })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'Sign out' })).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('doc-account-menu.png'), clip: { x: 0, y: 480, width: 700, height: 420 } });

    // Escape closes it and gives focus back to the button.
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();

    await account.click();
    await menu.getByRole('menuitem', { name: 'Settings' }).click();
    await expect(menu).toBeHidden();
    const settings = page.getByRole('dialog').filter({ hasText: 'General' }).filter({ visible: true }).first();
    await expect(settings).toBeVisible({ timeout: 15_000 });
    const s = await settings.boundingBox();
    const onTop = await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('[role="dialog"]'), { x: s.x + s.width / 2, y: s.y + s.height / 2 });
    expect(onTop).toBe(true);
    await page.keyboard.press('Escape');
    await expect(settings).toBeHidden();
    // Still in the document.
    await expect(page.getByText('Doc account sheet').filter({ visible: true })).toBeVisible();

    // Sign out asks first; Cancel keeps you signed in.
    await account.click();
    await menu.getByRole('menuitem', { name: 'Sign out' }).click();
    const confirm = page.getByRole('group', { name: 'Sign out of Survey?' });
    await expect(confirm).toBeVisible();
    await confirm.getByRole('button', { name: 'Cancel' }).click();
    await expect(account).toBeVisible();
  } finally {
    await sheet.remove();
  }
});

// The picture shows hover, press and open on the ring round it (a fill would
// cover the person's own colour), Tab out closes the menu, and the menu fades
// out (--motion-menu-exit) instead of vanishing. Under the suite look.
test('the account picture presses, stays chosen while open, and Tab out closes its menu', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.addInitScript(() => localStorage.setItem('survey.flag.one-look', '1'));
  const sheet = await seedSheet('Doc account states');
  try {
    await signIn(page, E2E_ACCOUNTS.owner);
    await page.getByText(sheet.name, { exact: true }).filter({ visible: true }).first().click();
    await page.getByRole('button', { name: 'Open file' }).click();
    await expect(page.getByText('Doc account states sheet').filter({ visible: true })).toBeVisible({ timeout: 60_000 });
    await expect(page.locator('html')).toHaveAttribute('data-look', 'suite');

    const account = page.locator('[data-doc-account-menu]').filter({ visible: true });
    const tokens = await page.evaluate(() => {
      const probe = document.createElement('div');
      document.body.appendChild(probe);
      const read = (v) => { probe.style.backgroundColor = `var(${v})`; return getComputedStyle(probe).backgroundColor; };
      const out = { hover: read('--hover'), pressed: read('--pressed'), selected: read('--surface-3') };
      probe.remove();
      return out;
    });
    // The ring is the face's 2px spread shadow.
    const fill = (loc) => loc.evaluate((el) => getComputedStyle(el.firstElementChild).boxShadow.match(/rgba?\([^)]*\)/)?.[0]);
    const pressFills = async (loc) => {
      const b = await loc.boundingBox();
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await expect.poll(() => fill(loc)).toBe(tokens.hover);
      await page.mouse.down();
      const pressed = await fill(loc);
      await page.mouse.move(b.x + 300, b.y - 300);
      await page.mouse.up();
      return pressed;
    };
    expect(await pressFills(account)).toBe(tokens.pressed);

    // Open: the selected fill, which hover does not repaint.
    await account.click();
    const menu = page.getByRole('menu', { name: 'Account menu' }).filter({ visible: true });
    await expect(menu).toBeVisible();
    await expect.poll(() => fill(account)).toBe(tokens.selected);
    await page.mouse.move(400, 100);
    await expect.poll(() => fill(account)).toBe(tokens.selected);

    // Escape: the menu fades out over the menu exit, then leaves the page.
    await page.keyboard.press('Escape');
    await expect(page.locator('.profile-menu-popup[data-motion-state="closing"]')).toHaveCount(1);
    await expect(page.locator('.profile-menu-popup')).toHaveCount(0);
    await expect.poll(() => fill(account)).not.toBe(tokens.selected);

    // From the keyboard: Enter opens it with focus inside; Tab closes it and
    // moves on past the picture.
    await account.focus();
    await page.keyboard.press('Enter');
    await expect(menu).toBeVisible();
    await expect.poll(() => menu.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    await page.keyboard.press('Tab');
    await expect(page.locator('.profile-menu-popup:not([data-motion-state="closing"])')).toHaveCount(0);
    await expect(account).toHaveAttribute('aria-expanded', 'false');
    expect(await page.evaluate(() => !document.activeElement?.closest('.profile-menu-popup'))).toBe(true);
  } finally {
    await sheet.remove();
  }
});
