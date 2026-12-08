// #2331: OneDrive has one button on Home and one in the project header, each
// opening a menu with the same two rows; the phone New sheet uses the same
// words; at 1280 the project header keeps Manage team on its one row.
import crypto from 'node:crypto';
import { E2E_ACCOUNTS } from './accounts.mjs';
import { RUN, must } from './accountFixtures.mjs';
import { adminClient, expect, signIn, test } from './helpers.mjs';

const LINK = 'Link PDF from OneDrive';
const IMPORT = 'Import from OneDrive / SharePoint';
const visible = (locator) => locator.filter({ visible: true });

test.beforeEach(async ({ context }) => {
  await context.addInitScript(() => { try { localStorage.setItem('survey.flag.drive-sync-back', '1'); } catch { /* */ } });
});

test.describe('desktop at 1280', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('Home and the project header each have one OneDrive button with both rows', async ({ page }) => {
    test.setTimeout(150_000);
    const admin = adminClient();
    const { data: users } = await admin.auth.admin.listUsers({ perPage: 1000 });
    const ownerId = users.users.find((u) => u.email === E2E_ACCOUNTS.owner.email).id;
    const projectId = crypto.randomUUID();
    await must('project', admin.from('projects').insert({ id: projectId, user_id: ownerId, name: `One OneDrive ${RUN}`.slice(0, 60) }));
    try {
      await signIn(page, E2E_ACCOUNTS.owner);
      await expect(page.getByRole('heading', { name: 'Documents' }).first()).toBeVisible({ timeout: 30_000 });

      // Home: one trigger whose name speaks of OneDrive, and its menu holds both rows.
      await expect(visible(page.getByRole('button', { name: /OneDrive/ }))).toHaveCount(1);
      await visible(page.getByRole('button', { name: 'OneDrive', exact: true })).first().click();
      let menu = page.getByRole('menu');
      await expect(menu.getByRole('menuitem', { name: LINK, exact: true })).toBeVisible();
      await expect(menu.getByRole('menuitem', { name: IMPORT, exact: true })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);

      // The project header: the same.
      const tab = visible(page.getByRole('button', { name: 'Projects', exact: true })).first();
      const row = visible(page.locator(`[data-project-id="${projectId}"]`)).first();
      await expect(async () => {
        await tab.click();
        await expect(row).toBeVisible({ timeout: 3_000 });
      }).toPass({ timeout: 45_000 });
      await row.click();
      const header = page.locator('.projects-open-actions');
      await expect(visible(header.getByRole('button', { name: /OneDrive/ }))).toHaveCount(1);
      const trigger = visible(header.getByRole('button', { name: 'OneDrive', exact: true })).first();
      const team = visible(header.getByRole('button', { name: 'Manage team', exact: true })).first();
      await expect(team).toBeVisible();
      // Manage team stays on the header's one row (it wrapped to a second one).
      const [a, b] = [await trigger.boundingBox(), await team.boundingBox()];
      expect(Math.abs(a.y - b.y)).toBeLessThanOrEqual(2);
      await trigger.click();
      menu = page.getByRole('menu');
      await expect(menu.getByRole('menuitem', { name: LINK, exact: true })).toBeVisible();
      await expect(menu.getByRole('menuitem', { name: IMPORT, exact: true })).toBeVisible();
    } finally {
      await admin.from('projects').delete().eq('id', projectId);
    }
  });
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('the New sheet uses the same two words', async ({ page }) => {
    test.setTimeout(120_000);
    await signIn(page, E2E_ACCOUNTS.owner);
    await visible(page.locator('[data-home-new="phone"]')).first().tap();
    const sheet = page.locator('[data-home-new-sheet]');
    await expect(sheet.getByRole('menuitem', { name: LINK, exact: true })).toBeVisible();
    await expect(sheet.getByRole('menuitem', { name: IMPORT, exact: true })).toBeVisible();
  });
});
