import { expect, test } from '@playwright/test';
import { expectSurveyGold, useSurveyReleaseDefaults } from './surveyReleaseLook.mjs';

for (const [width, height] of [[390, 844], [820, 1180], [1440, 900]]) {
  test.describe(`Survey release look at ${width}px`, () => {
    test.use({ viewport: { width, height }, hasTouch: width < 1000, isMobile: width < 1000 });
    test('Home and the viewer use the same suite accent', async ({ page }) => {
      await useSurveyReleaseDefaults(page);
      for (const [url, selector] of [['hubPreview=1', '.survey-hub'], ['testPdf=order-pages.pdf', '[data-svg-annotation-layer="1"]']]) {
        await page.goto('/?' + url);
        await expect(page.locator(selector).first()).toBeVisible();
        await expectSurveyGold(page);
      }
    });
  });
}
