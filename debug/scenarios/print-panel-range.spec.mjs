import { test, expect } from '@playwright/test';
import { expectSurveyGold, useSurveyReleaseDefaults } from './surveyReleaseLook.mjs';

// The release shortcut uses native printing. Mount the optional panel
// separately, with a local job collector and no printer connection.
test('print ranges never silently join pasted page numbers', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await useSurveyReleaseDefaults(page);
  await page.goto('/?hubPreview=1&workflowE2E=1&signedIn=1');
  await expectSurveyGold(page);
  await page.evaluate(async () => {
    const [{ default: Panel }, { default: { createElement } }, { default: { createRoot } }] = await Promise.all([
      import('/src/components/PrintPanel.jsx'), import('/@id/react'), import('/@id/react-dom/client'),
    ]);
    const pages = Array.from({ length: 24 }, (_, i) => ({ index: i + 1, width: 8.5, height: 11 }));
    window.jobs = [];
    createRoot(document.body.appendChild(document.createElement('div'))).render(createElement(Panel, {
      pages, open: true, onPrint: job => window.jobs.push(job),
    }));
  });
  const range = page.getByRole('textbox', {name: 'Pages to print'});
  const print = page.locator('.pp-btn-print');
  await range.fill('1–3');
  await expect(print).toHaveText('Print 3 pages');
  await range.fill('1x3');
  await range.blur();
  await expect(print).toBeDisabled();
  await expect(range).toHaveAttribute('aria-invalid', 'true');
  await range.fill('1;3');
  await page.getByRole('tablist', {name: 'Customization scope'}).getByRole('tab').nth(1).click();
  const custom = page.getByRole('textbox', {name: 'Pages to customize'});
  await custom.fill('1 3');
  await expect(print).toBeDisabled();
  await custom.fill('3');
  await page.getByRole('button', { name: 'More copies' }).click();
  await page.getByRole('button', { name: 'Rotate clockwise', exact: true }).click();
  await print.click();
  expect(await page.evaluate(() => window.jobs)).toMatchObject([{
    includedPages: [1, 3], job: { copies: 2 }, scopes: { all: 'select', selectRange: '3' },
  }]);
});
