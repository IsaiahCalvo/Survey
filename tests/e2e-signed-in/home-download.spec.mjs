// Download from Home (beta flag 'home-download', Drawboard PDF Pro trial audit
// 2026-11-09: Survey could not download from its file list). The row menu's
// Download saves the document with its marks and stays on Home (KAL-1001, E43).
import { E2E_ACCOUNTS } from './accounts.mjs';
import { seedSheet } from './seedSheet.mjs';
import { expect, signIn, test } from './helpers.mjs';

for (const on of [true, false]) {
  test(`Home row menu ${on ? 'downloads' : 'has no Download'}`, async ({ page }) => {
    test.setTimeout(150_000);
    if (on) await page.addInitScript(() => localStorage.setItem('survey.flag.home-download', '1'));
    const sheet = await seedSheet('Home download');
    try {
      await signIn(page, E2E_ACCOUNTS.owner);
      const row = page.getByText(sheet.name, { exact: true }).filter({ visible: true }).first();
      await row.click({ button: 'right' });
      const item = page.getByRole('menuitem', { name: 'Export PDF', exact: true });
      if (!on) {
        await expect(page.getByRole('menuitem', { name: 'Rename' })).toBeVisible();
        await expect(item).toHaveCount(0);
        return;
      }
      const [download] = await Promise.all([
        page.waitForEvent('download', { timeout: 60_000 }),
        item.click(),
      ]);
      expect(download.suggestedFilename()).toMatch(/Home download.*\.pdf$/);
      const path = await download.path();
      const { readFileSync } = await import('node:fs');
      expect(readFileSync(path).subarray(0, 5).toString()).toBe('%PDF-');
      await expect(page.getByText('Exported the PDF')).toBeVisible();
      // Still on Home: no tab opened. A second download runs from the same list.
      await expect(page.locator('.survey-pdfjs-page-div')).toHaveCount(0);
      await page.getByText(sheet.name, { exact: true }).filter({ visible: true }).first().click({ button: 'right' });
      const [again] = await Promise.all([
        page.waitForEvent('download', { timeout: 30_000 }),
        page.getByRole('menuitem', { name: 'Export PDF', exact: true }).click(),
      ]);
      expect(again.suggestedFilename()).toMatch(/\.pdf$/);
    } finally {
      await sheet.remove();
    }
  });
}
