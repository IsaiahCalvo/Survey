import { test, expect } from '@playwright/test';
import { expectSurveyGold, useSurveyReleaseDefaults } from './surveyReleaseLook.mjs';

test.use({ hasTouch: true, isMobile: true });

for (const [width, height] of [[320, 568], [390, 844], [740, 360]]) {
  test(`text alignment stays reachable on a ${width}×${height} phone`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await useSurveyReleaseDefaults(page);
    await page.goto('/?mobileTextFormattingHarness=1');
    await expectSurveyGold(page);
    const open = page.getByRole('button', { name: 'Text alignment', exact: true });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await open.tap();
    for (const [axis, key, values] of [
      ['horizontal', 'textAlign', ['right', 'center', 'left']],
      ['vertical', 'verticalAlign', ['bottom', 'middle', 'top']],
    ]) {
      for (const value of values) {
        const label = value === 'middle' ? 'Center' : value[0].toUpperCase() + value.slice(1);
        const button = page.getByRole('button', { name: `${label} ${axis} alignment`, exact: true });
        await button.tap({ timeout: 4000 });
        await expect(button).toHaveAttribute('aria-pressed', 'true');
        await expect.poll(() => page.getByTestId('formatting-state')
          .evaluate((node, field) => JSON.parse(node.textContent)[field], key)).toBe(value);
      }
    }
    await page.getByRole('button', { name: 'Close text formatting', exact: true }).tap({ position: { x: 5, y: 5 } });
    await expect(page.getByRole('button', { name: 'Top vertical alignment' })).toBeHidden();
  });
}
