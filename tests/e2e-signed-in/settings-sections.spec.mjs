// KAL-1088: every Settings section is in view at once, on a computer, a tablet
// and a phone either way up; each one opens, fits the screen and reads from the
// real server. The search takes plain words and goes to the setting itself.
import { E2E_ACCOUNTS, E2E_DOCUMENT } from './accounts.mjs';
import { adminClient, expect, openSettings, openSettingsSection, settingsSectionRow, signIn, test } from './helpers.mjs';

const SECTIONS = [
  'Account', 'Sign-in and security', 'Notifications', 'Plan and billing',
  'General', 'Annotations', 'Photos and audio',
  'Connected services', 'Sync and storage', 'Company',
  'Privacy and data', 'Help and about',
];
// `tall`: the least height of a row. Twelve rows of 44 do not fit 568px, and
// all in view comes first (owner), so the smallest phone has a little less.
const SIZES = {
  computer: { use: { viewport: { width: 1280, height: 800 } }, tall: 28 },
  'low window': { use: { viewport: { width: 911, height: 512 } }, tall: 28 },
  tablet: { use: { viewport: { width: 820, height: 1180 }, hasTouch: true }, tall: 28 },
  phone: { use: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, tall: 44 },
  'small phone': { use: { viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true }, tall: 36 },
  'phone on its side': { use: { viewport: { width: 667, height: 375 }, hasTouch: true, isMobile: true }, tall: 44 },
};

/** Each section's row, and whether any of it is cut off or out of view. */
const listNow = (settings) => settings.getByRole('navigation', { name: 'Settings sections' }).evaluate((list) => {
  const box = list.getBoundingClientRect();
  return {
    scrolls: list.scrollHeight > list.clientHeight + 1 || list.scrollWidth > list.clientWidth + 1,
    rows: [...list.querySelectorAll('.kvset-item')].map((item) => {
      const row = item.getBoundingClientRect();
      const words = item.querySelector('.kvset-item__name');
      const said = words.getBoundingClientRect();
      return {
        name: words.textContent,
        inView: row.top >= box.top - 0.5 && row.bottom <= Math.min(box.bottom, window.innerHeight) + 0.5 && row.left >= 0 && row.right <= Math.min(box.right, window.innerWidth) + 0.5,
        cut: words.scrollWidth > words.clientWidth + 1 || said.bottom > row.bottom + 0.5 || said.top < row.top - 0.5,
        tall: item.offsetHeight, // not the box: the window grows in from 0.98
      };
    }),
  };
});

for (const [name, { use, tall }] of Object.entries(SIZES)) {
  test.describe(`Settings on a ${name}`, () => {
    test.use(use);

    test('every section is in view at once, and each one fits', async ({ page }) => {
      test.setTimeout(120_000);
      await signIn(page, E2E_ACCOUNTS.owner);
      const settings = await openSettings(page);
      // The window grows in from 0.98, which scales what it measures.
      await expect.poll(async () => (await listNow(settings)).rows.filter((row) => !row.inView || row.cut)).toEqual([]);
      const list = await listNow(settings);
      expect(list.rows.map((row) => row.name)).toEqual(SECTIONS);
      expect(list.scrolls).toBe(false);
      const finger = name === 'tablet' && await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
      for (const row of list.rows) expect(row.tall, row.name).toBeGreaterThanOrEqual(finger ? 44 : tall);
      for (const section of SECTIONS) {
        await openSettingsSection(page, section);
        const pane = settings.locator('.kvset-scroll');
        await expect(pane).toBeInViewport({ ratio: 0.99 }); // a phone's page slides in
        await expect.poll(() => pane.evaluate((el) => el.scrollWidth - el.clientWidth), { message: section }).toBeLessThanOrEqual(1);
      }
    });
  });
}

test('Sign-in and security reads the account, and the arrow keys walk the sections', async ({ page }) => {
  await signIn(page, E2E_ACCOUNTS.owner);
  const settings = await openSettings(page);
  await expect(settingsSectionRow(settings, 'Account')).toHaveAttribute('aria-current', 'page');
  await settingsSectionRow(settings, 'Account').focus();
  await page.keyboard.press('ArrowDown');
  await expect(settingsSectionRow(settings, 'Sign-in and security')).toBeFocused();
  await expect(settingsSectionRow(settings, 'Sign-in and security')).toHaveAttribute('aria-current', 'page');
  await expect(settings.getByRole('heading', { name: 'Sign-in and security', level: 2 })).toBeVisible();
  await expect(settings.locator('[data-setting="two-step"]')).toContainText('Off');
  // Off kalvoe.com the password has its own form here.
  await settings.locator('[data-setting="password"]').getByRole('button', { name: 'Change' }).click();
  await expect(settings.getByLabel('Current password')).toBeVisible();
  await settings.getByRole('button', { name: 'Cancel' }).click();
  await expect(settings.getByLabel('Current password')).toBeHidden();
  await openSettingsSection(page, 'Connected services');
  await expect(settings.locator('[data-setting="agents"]')).toContainText('None. An AI agent');
});

test('Search takes plain words, goes to the setting and never changes it', async ({ page }) => {
  await signIn(page, E2E_ACCOUNTS.owner);
  const settings = await openSettings(page);
  const find = settings.getByRole('combobox', { name: 'Search settings' });
  const found = settings.getByRole('option');
  await page.keyboard.press('ControlOrMeta+f');
  await expect(find).toBeFocused();
  // The owner's own three.
  await find.fill('link');
  await expect(found.filter({ hasText: 'Connected services' }).first()).toBeVisible();
  for (const words of ['security', 'password']) {
    await find.fill(words);
    await expect(found.filter({ hasText: 'Sign-in and security' }).first()).toBeVisible();
    await expect(found.filter({ hasText: 'Passkeys' }).first()).toBeVisible();
  }
  await find.fill('zxqwv');
  await expect(settings.getByText('We found no setting for it.', { exact: false })).toBeVisible();
  await settings.getByRole('button', { name: 'Clear search' }).first().click();
  await expect(find).toHaveValue('');

  await find.fill('help us improve');
  await expect(found.first()).toBeVisible();
  await found.filter({ hasText: 'Send usage statistics' }).click();
  await expect(settings.getByRole('heading', { name: 'Privacy and data', level: 2 })).toBeVisible();
  const row = settings.locator('[data-setting="usage-stats"]');
  await expect(row).toBeFocused();
  await expect(row).toBeInViewport({ ratio: 1 });
  await expect(row.getByRole('switch')).toHaveAttribute('aria-checked', 'true');
});

test.describe('on a phone', () => {
  test.use(SIZES.phone.use);

  test('Settings opens on the list, and Back and Escape go a step at a time', async ({ page }) => {
    await signIn(page, E2E_ACCOUNTS.owner);
    const settings = await openSettings(page);
    const back = settings.getByRole('button', { name: 'Back to all settings' });
    await expect(settingsSectionRow(settings, 'Annotations')).toBeInViewport();
    await settingsSectionRow(settings, 'Annotations').tap();
    await expect(settings.locator('[data-setting="hold-to-shape"]')).toBeInViewport();
    await back.tap();
    await expect(settingsSectionRow(settings, 'Annotations')).toBeFocused();
    await settingsSectionRow(settings, 'Help and about').tap();
    await expect(settings.locator('[data-setting="support"]')).toBeInViewport();
    await page.keyboard.press('Escape');
    await expect(settings).toBeVisible();
    await expect(settingsSectionRow(settings, 'Help and about')).toBeInViewport();
    await page.keyboard.press('Escape');
    await expect(settings).toBeHidden();
  });
});

test('Sign out everywhere else ends another browser and keeps this one', async ({ page, browser }) => {
  test.setTimeout(120_000);
  const other = await browser.newContext();
  const far = await other.newPage();
  await signIn(far, E2E_ACCOUNTS.editor);
  await signIn(page, E2E_ACCOUNTS.editor);
  const refresh = (from) => from.evaluate(async () => {
    const key = Object.keys(localStorage).find((one) => /auth-token$/.test(one) || one.startsWith('kv_sb_auth'));
    return key ? JSON.parse(localStorage.getItem(key)).refresh_token : null;
  });
  const [farToken, hereToken] = [await refresh(far), await refresh(page)];
  await other.close();
  const settings = await openSettingsSection(page, 'Sign-in and security');
  await settings.locator('[data-setting="sign-out-others"]').getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('dialog', { name: 'Sign out everywhere else?' }).or(page.getByRole('alertdialog', { name: 'Sign out everywhere else?' })).getByRole('button', { name: 'Sign out others' }).click();
  await expect(settings.getByText(/Signed out everywhere else/)).toBeVisible();
  const tryToken = async (token) => (await fetch(`${process.env.E2E_SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
    method: 'POST', headers: { apikey: process.env.E2E_SUPABASE_ANON_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: token }),
  })).status;
  expect(farToken && hereToken).toBeTruthy();
  expect(await tryToken(farToken)).toBe(400);
  expect(await tryToken(hereToken)).toBe(200);
});

test('Sync says the work is online, and Connected services lists the files that save back', async ({ page }) => {
  const admin = adminClient();
  const { data: owner } = await admin.from('documents').select('user_id').eq('id', E2E_DOCUMENT.id).single();
  // The OneDrive specs leave this switch off on the shared test server.
  const flag = (await admin.from('feature_flags').select('mode').eq('key', 'drive-sync-back').maybeSingle()).data;
  await admin.from('feature_flags').update({ mode: 'on' }).eq('key', 'drive-sync-back');
  try {
    const made = await admin.from('document_drive_links').upsert({
      document_id: E2E_DOCUMENT.id, provider: 'msgraph', drive_id: 'e2e', item_id: 'e2e', name: 'E2E Plan.pdf', linked_by: owner.user_id, sync_minutes: 15,
    });
    expect(made.error).toBeNull();
    await signIn(page, E2E_ACCOUNTS.owner);
    const settings = await openSettingsSection(page, 'Sync and storage');
    await expect(settings.locator('[data-setting="sync-now"]')).toContainText('Up to date');
    await openSettingsSection(page, 'Connected services');
    await expect(settings.locator('[data-setting="save-back"]')).toContainText('E2E Plan.pdf');
    await expect(settings.getByRole('button', { name: 'Save E2E Plan.pdf back to OneDrive' })).toContainText('Every 15 min');
  } finally {
    await admin.from('document_drive_links').delete().eq('document_id', E2E_DOCUMENT.id);
    if (flag) await admin.from('feature_flags').update({ mode: flag.mode }).eq('key', 'drive-sync-back');
  }
});
