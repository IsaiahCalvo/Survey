// KAL-1088: every Settings section is in view at once, down the left, on a
// computer, a tablet and a phone either way up; each one opens, fits the
// screen and reads from the real server.
import { E2E_ACCOUNTS, E2E_DOCUMENT } from './accounts.mjs';
import { adminClient, expect, openSettings, signIn, test } from './helpers.mjs';

const SECTIONS = ['General', 'Sign-in and security', 'Annotations', 'Connected services', 'Sync', 'Subscription', 'Company', 'Privacy'];
const SIZES = {
  computer: { viewport: { width: 1280, height: 800 } },
  tablet: { viewport: { width: 820, height: 1180 }, hasTouch: true },
  phone: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
  'small phone': { viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true },
  'phone on its side': { viewport: { width: 667, height: 375 }, hasTouch: true, isMobile: true },
};

/** Each section's row, and whether any of it is cut off or out of view. */
const railNow = (settings) => settings.getByRole('tablist', { name: 'Settings sections' }).evaluate((rail) => {
  const box = rail.getBoundingClientRect();
  return {
    scrolls: rail.scrollHeight > rail.clientHeight + 1 || rail.scrollWidth > rail.clientWidth + 1,
    left: Math.round(box.left),
    rows: [...rail.querySelectorAll('[role="tab"]')].map((tab) => {
      const row = tab.getBoundingClientRect();
      const words = tab.querySelector('span');
      const said = words.getBoundingClientRect();
      return {
        name: words.textContent,
        inView: row.top >= box.top - 0.5 && row.bottom <= Math.min(box.bottom, window.innerHeight) + 0.5 && row.left >= 0 && row.right <= box.right + 0.5,
        cut: words.scrollWidth > words.clientWidth + 1 || said.bottom > row.bottom + 0.5 || said.top < row.top - 0.5,
        tall: tab.offsetHeight, // not the box: the window grows in from 0.98
      };
    }),
  };
});

for (const [name, use] of Object.entries(SIZES)) {
  test.describe(`Settings on a ${name}`, () => {
    test.use(use);

    test('every section is in view at once, and each one fits', async ({ page }) => {
      test.setTimeout(120_000);
      await signIn(page, E2E_ACCOUNTS.owner);
      const settings = await openSettings(page);
      // The window grows in from 0.98, which scales what it measures.
      await expect.poll(async () => (await railNow(settings)).rows.filter((row) => !row.inView || row.cut)).toEqual([]);
      const rail = await railNow(settings);
      expect(rail.rows.map((row) => row.name)).toEqual(SECTIONS);
      expect(rail.scrolls).toBe(false);
      for (const row of rail.rows) expect(row.tall, row.name).toBeGreaterThanOrEqual(use.hasTouch && name !== 'phone on its side' ? 44 : 28);
      for (const section of SECTIONS) {
        await settings.getByRole('tab', { name: section }).click();
        const pane = settings.getByRole('tabpanel', { name: section });
        await expect(pane).toBeVisible();
        await expect.poll(() => pane.evaluate((el) => el.scrollWidth - el.clientWidth), { message: section }).toBeLessThanOrEqual(1);
      }
    });
  });
}

test('Sign-in and security reads the account, and the arrow keys walk the sections', async ({ page }) => {
  await signIn(page, E2E_ACCOUNTS.owner);
  const settings = await openSettings(page);
  await settings.getByRole('tab', { name: 'General' }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(settings.getByRole('tab', { name: 'Sign-in and security' })).toBeFocused();
  const pane = settings.getByRole('tabpanel', { name: 'Sign-in and security' });
  await expect(pane.locator('[data-pref-row="security-two-step"]')).toContainText('Off');
  await expect(pane.getByRole('button', { name: 'Change password' })).toBeVisible();
  await pane.getByRole('button', { name: 'Change password' }).click();
  await expect(pane.getByLabel('Current password')).toBeVisible();
  await pane.getByRole('button', { name: 'Cancel' }).click();
  await expect(pane.getByLabel('Current password')).toBeHidden();
  await expect(pane.getByText('No connected AI agents.')).toBeVisible();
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
  const settings = await openSettings(page);
  await settings.getByRole('tab', { name: 'Sign-in and security' }).click();
  await settings.getByRole('button', { name: 'Sign out others' }).click();
  await page.getByRole('dialog', { name: 'Sign out everywhere else?' }).or(page.getByRole('alertdialog', { name: 'Sign out everywhere else?' })).getByRole('button', { name: 'Sign out others' }).click();
  await expect(settings.getByText(/Signed out everywhere else/)).toBeVisible();
  const tryToken = async (token) => (await fetch(`${process.env.E2E_SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
    method: 'POST', headers: { apikey: process.env.E2E_SUPABASE_ANON_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: token }),
  })).status;
  expect(farToken && hereToken).toBeTruthy();
  expect(await tryToken(farToken)).toBe(400);
  expect(await tryToken(hereToken)).toBe(200);
});

test('Sync lists the files that save back', async ({ page }) => {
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
    const settings = await openSettings(page);
    await settings.getByRole('tab', { name: 'Sync' }).click();
    await expect(settings.getByText('Up to date')).toBeVisible();
    await expect(settings.getByText('E2E Plan.pdf')).toBeVisible();
    await expect(settings.getByRole('button', { name: 'Save E2E Plan.pdf back to OneDrive' })).toContainText('Every 15 min');
  } finally {
    await admin.from('document_drive_links').delete().eq('document_id', E2E_DOCUMENT.id);
    if (flag) await admin.from('feature_flags').update({ mode: flag.mode }).eq('key', 'drive-sync-back');
  }
});
