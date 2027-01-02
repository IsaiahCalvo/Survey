// #2358: on a phone, every control on Projects' header and in Settings takes
// a 44px press, each section on its list too. Compact 28px header controls keep
// their look and get a
// transparent 44px pad (hub.css); the Settings buttons have a pad too.
import { E2E_ACCOUNTS } from './accounts.mjs';
import { expect, openSettingsSection, signIn, test } from './helpers.mjs';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

// The area a press lands on, measured from the control's centre outwards.
const hitArea = (page, locator) => locator.evaluate((el) => {
  const r = el.getBoundingClientRect();
  const cx = r.x + r.width / 2;
  const cy = r.y + r.height / 2;
  const on = (x, y) => { const t = document.elementFromPoint(x, y); return !!t && (t === el || el.contains(t)); };
  let up = 0; let down = 0; let left = 0; let right = 0;
  while (up < 40 && on(cx, cy - up - 1)) up += 1;
  while (down < 40 && on(cx, cy + down + 1)) down += 1;
  while (left < 200 && on(cx - left - 1, cy)) left += 1;
  while (right < 200 && on(cx + right + 1, cy)) right += 1;
  return { w: left + right + 1, h: up + down + 1 };
});

test('phone Projects header and Settings: 44px presses', async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => localStorage.setItem('survey.flag.one-look', '1'));
  await signIn(page, E2E_ACCOUNTS.owner);
  await page.waitForLoadState('networkidle');
  await page.locator('.hub-title-switch').first().tap();
  await page.getByRole('menuitem', { name: /Projects/ }).or(page.getByRole('button', { name: /^Projects/ })).first().tap();
  const create = page.locator('.projects-mobile-create-button').filter({ visible: true }).first();
  await expect(create).toBeVisible({ timeout: 15_000 });

  const header = {
    account: page.locator('.mobile-profile [aria-label="Open account menu"]').filter({ visible: true }).first(),
    'New project': create,
    search: page.locator('.projects-mobile-search-actions .hub-search').filter({ visible: true }).first(),
  };
  for (const [name, loc] of Object.entries(header)) {
    const area = await hitArea(page, loc);
    expect(area.h, `${name} press height`).toBeGreaterThanOrEqual(44);
    expect(area.w, `${name} press width`).toBeGreaterThanOrEqual(44);
  }

  await header.account.tap();
  await page.getByRole('menuitem', { name: 'Settings' }).filter({ visible: true }).first().tap();
  // Settings opens on its list: the sections (settings-sections.spec.mjs holds
  // that they all fit), the X, then a page with its own way back and its X.
  const settings = page.getByRole('dialog', { name: 'Settings' });
  const pressable = async (loc, name) => {
    await expect(loc, name).toBeInViewport({ timeout: 15_000 });
    // Polled: the dialog grows in from 0.98 and a page slides in.
    await expect.poll(async () => { const { w, h } = await hitArea(page, loc); return Math.min(w, h); }, { message: name }).toBeGreaterThanOrEqual(44);
  };
  await pressable(settings.locator('.kvset-top').getByRole('button', { name: 'Close' }), 'Close on the list');
  for (const row of await settings.locator('.kvset-item').all()) await pressable(row, await row.innerText());
  await openSettingsSection(page, 'Account');
  await pressable(settings.getByRole('button', { name: 'Back to all settings' }), 'Back');
  await pressable(settings.locator('.kvset-head__close'), 'Close on a page');
  for (const name of ['Change your name', 'Sign out of Survey', 'Delete account']) {
    await pressable(settings.getByRole('button', { name, exact: true }), name);
  }
  await openSettingsSection(page, 'Privacy and data');
  const download = settings.locator('[data-setting="download-data"]').getByRole('button');
  await download.scrollIntoViewIfNeeded();
  await pressable(download, 'Download my data');
});
