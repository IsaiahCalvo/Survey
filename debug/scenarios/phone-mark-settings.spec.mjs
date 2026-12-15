import { expect, test } from '@playwright/test';
import { expectSurveyGold, useSurveyReleaseDefaults } from './surveyReleaseLook.mjs';

test.use({ isMobile: true, hasTouch: true });
for (const [width, height] of [[320, 568], [390, 844], [740, 360]]) {
  test(`line styles and curves stay selectable on a ${width}×${height} phone`, async ({ page }) => {
    await page.setViewportSize({width, height});
    await useSurveyReleaseDefaults(page);
    await page.addInitScript(() => {
      localStorage.setItem('survey.flag.line-dashes', '1');
      localStorage.setItem('survey.flag.spline-polyline', '1');
    });
    for (const tool of ['cloud', 'polyline']) {
      await page.goto('/?mobileTextFormattingHarness=' + tool);
      await expectSurveyGold(page);
      await page.getByRole('button', { name: /More .* settings/ }).tap({ timeout: 4000 });
      const group = page.getByRole('radiogroup', { name: 'Stroke style' });
      const styles = [['Dash-dot', 'dashDot'], ['Dotted', 'dotted'], ['Long dash', 'longDash'],
        ['Solid', 'solid'], ['Dashed', 'dashed']];
      if (tool === 'cloud') styles.push(['Cloud', 'cloud']);
      for (const [name, value] of styles) {
        const choice = group.getByRole('radio', { name, exact: true });
        await choice.tap({ timeout: 3000 });
        await expect(choice).toBeChecked();
        await expect.poll(() => page.getByTestId('formatting-state')
          .evaluate(el => JSON.parse(el.textContent).borderStyle)).toBe(value);
        const rect = await choice.boundingBox();
        expect(rect.x).toBeGreaterThanOrEqual(0);
        expect(rect.x + rect.width).toBeLessThanOrEqual(width + 0.1);
        // Verify both ends of the transparent 44px hit target. The painted
        // segment is 28px and should stay compact.
        await expect.poll(() => choice.evaluate(button => {
          const r = button.getBoundingClientRect();
          return [-21, 21].every(offset => button.contains(document.elementFromPoint(
            r.left + r.width / 2, r.top + r.height / 2 + offset,
          )));
        })).toBe(true);
      }
      if (tool === 'polyline') {
        for (const name of ['Curved through corners', 'Straight sides']) {
          const option = page.getByRole('radio', {name, exact: true});
          await option.tap({ timeout: 3000 });
          await expect(option).toBeChecked();
        }
      }
    }
  });
}
