// Alt+Shift+L / P / A pick a measure tool (beta flag 'measure-keys',
// Drawboard PDF Pro trial audit 2026-11-10). The old menu shows the key labels.
import { E2E_ACCOUNTS } from './accounts.mjs';
import { seedSheet } from './seedSheet.mjs';
import { expect, signIn, test } from './helpers.mjs';

for (const { on, legacy } of [{ on: true }, { on: false }, { on: true, legacy: true }]) {
  test(`Alt+Shift+L ${on ? 'picks' : 'does not pick'} Length${legacy ? ' in the old Measure menu' : ''}`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.addInitScript(({ enabled, oldMenu }) => {
      localStorage.setItem('survey.flag.measure-keys', enabled ? '1' : '0');
      if (oldMenu) localStorage.setItem('survey.flag.tool-groups-five', '0');
    }, { enabled: on, oldMenu: Boolean(legacy) });
    const sheet = await seedSheet('Measure keys');
    try {
      await signIn(page, E2E_ACCOUNTS.owner);
      await page.getByText(sheet.name, { exact: true }).filter({ visible: true }).first().click();
      await page.getByRole('button', { name: 'Open file' }).click();
      const pageDiv = page.locator('.survey-pdfjs-page-div[data-page-number="1"]').filter({ visible: true }).first();
      await expect(pageDiv.locator('canvas').first()).toBeVisible({ timeout: 60_000 });
      const marks = pageDiv.locator('[data-svg-annotation-layer="1"] [data-annotation-index]');
      const before = await marks.count();
      await pageDiv.click({ position: { x: 20, y: 20 } });
      await page.keyboard.press('Alt+Shift+L');
      const armed = (kind) => page.locator(`[data-measure-tool="${kind}"][aria-pressed="true"]`).filter({ visible: true });
      if (!on) {
        await page.waitForTimeout(500);
        await expect(armed('length')).toHaveCount(0);
        return;
      }
      await expect(armed(legacy ? 'menu' : 'length')).toBeVisible();
      const box = await pageDiv.boundingBox();
      await page.mouse.move(box.x + 100, box.y + 300);
      await page.mouse.down();
      await page.mouse.move(box.x + 300, box.y + 300, { steps: 8 });
      await page.mouse.up();
      await expect(marks).toHaveCount(before + 1);
      // Area by key. The old menu also lists the shortcuts.
      await page.keyboard.press('Escape');
      await page.keyboard.press('Alt+Shift+A');
      await expect(armed(legacy ? 'menu' : 'area')).toBeVisible();
      if (legacy) {
        await armed('menu').click();
        const menu = page.locator('[data-measure-menu]');
        await expect(menu.locator('[data-measure-tool="area"]')).toHaveClass(/btn-active/);
        await expect(menu.locator('[data-measure-tool="length"] [data-measure-key]')).toHaveText('Alt+Shift+L');
      }
    } finally {
      await sheet.remove();
    }
  });
}
