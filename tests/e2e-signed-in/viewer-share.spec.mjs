// Share from inside a document (beta flag 'viewer-share', Drawboard PDF Pro
// trial audit 2026-11-09: Drawboard shares from its viewer; Survey only from
// Home). The owner gets the Manage access dialog, as on Home.
import { E2E_ACCOUNTS } from './accounts.mjs';
import { seedSheet } from './seedSheet.mjs';
import { expect, signIn, test } from './helpers.mjs';

for (const on of [true, false]) {
  test(`viewer Share menu ${on ? 'offers sharing' : 'offers export only'}`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.addInitScript((enabled) => localStorage.setItem('survey.flag.viewer-share', enabled ? '1' : '0'), on);
    const sheet = await seedSheet('Viewer share');
    try {
      await signIn(page, E2E_ACCOUNTS.owner);
      await page.getByText(sheet.name, { exact: true }).filter({ visible: true }).first().click();
      await page.getByRole('button', { name: 'Open file' }).click();
      await expect(page.getByText('Viewer share sheet').filter({ visible: true })).toBeVisible({ timeout: 60_000 });
      await page.getByRole('button', { name: 'Share or export', exact: true }).click();
      const share = page.getByRole('menuitem', { name: 'Invite people or copy link…', exact: true });
      if (!on) {
        await expect(page.getByRole('menuitem', { name: 'Export PDF…', exact: true })).toBeVisible();
        await expect(share).toHaveCount(0);
        return;
      }
      await share.click();
      const dialog = page.getByRole('dialog').filter({ visible: true }).first();
      await expect(dialog).toBeVisible({ timeout: 10_000 });
      await expect(dialog).toContainText(sheet.name.replace(/\.pdf$/, ''));
      await page.waitForTimeout(400);
      const r = await dialog.boundingBox();
      // The dialog paints over the viewer, not under it.
      const onTop = await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('[role="dialog"]'), { x: r.x + r.width / 2, y: r.y + r.height / 2 });
      expect(onTop).toBe(true);
      await page.screenshot({ path: test.info().outputPath('viewer-share.png') });
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(page.getByText('Viewer share sheet').filter({ visible: true })).toBeVisible();
    } finally {
      await sheet.remove();
    }
  });
}

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  // Owner 2026-12-08: on a phone Share (with every export inside) sits at
  // the foot of the left tool rail, where the hand was; the top bar has none.
  test('phone rail Share opens the access dialog', async ({ page }) => {
    test.setTimeout(120_000);
    await page.addInitScript(() => localStorage.setItem('survey.flag.viewer-share', '1'));
    const sheet = await seedSheet('Phone share');
    try {
      await signIn(page, E2E_ACCOUNTS.owner);
      await page.getByText(sheet.name, { exact: true }).filter({ visible: true }).first().tap();
      await page.waitForTimeout(1200);
      const open = page.getByRole('button', { name: 'Open file' });
      if (await open.isVisible().catch(() => false)) await open.tap();
      await expect(page.locator('.survey-pdfjs-page-div[data-page-number="1"] canvas').filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 });
      await expect(page.locator('[data-mobile-pdf-header] [data-viewer-share]')).toHaveCount(0);
      const rail = page.locator('aside.mobile-pdf-tools');
      const share = rail.locator('[data-viewer-share]').filter({ visible: true });
      await expect(share).toHaveCount(1);
      await expect(share).toHaveAccessibleName('Share or export');
      // Inside the screen, just above More at the rail foot (the rail's
      // buttons are tight, so compare centres, not edges).
      const sb = await share.boundingBox();
      const more = await rail.getByRole('button', { name: 'More document options' }).filter({ visible: true }).boundingBox();
      expect(sb.x).toBeGreaterThanOrEqual(0);
      expect(sb.y + sb.height / 2).toBeLessThan(more.y + more.height / 2);
      expect(more.y - sb.y).toBeLessThan(80);
      await share.tap();
      await page.getByRole('menuitem', { name: 'Invite people or copy link…', exact: true }).tap();
      const dialog = page.getByRole('dialog').filter({ visible: true }).first();
      await expect(dialog).toBeVisible({ timeout: 10_000 });
      await page.waitForTimeout(400);
      const r = await dialog.boundingBox();
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.x + r.width).toBeLessThanOrEqual(391);
      const onTop = await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('[role="dialog"]'), { x: r.x + r.width / 2, y: r.y + r.height / 2 });
      expect(onTop).toBe(true);
      await page.screenshot({ path: test.info().outputPath('phone-share.png') });
    } finally {
      await sheet.remove();
    }
  });
});
