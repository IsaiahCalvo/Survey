import { test, expect } from '@playwright/test';
import { expectSurveyGold, useSurveyReleaseDefaults } from './surveyReleaseLook.mjs';

test.use({ hasTouch: true, isMobile: true, viewport: { width: 375, height: 700 } });
test('cloud bump size accepts a replacement as a single edit and cancels blank input', async ({ page }) => {
  await useSurveyReleaseDefaults(page);
  await page.goto('/?mobileTextFormattingHarness=cloud');
  await expectSurveyGold(page);
  await page.getByRole('button', { name: /More .* settings/ }).tap({ timeout: 4000 });
  const field = page.getByRole('textbox', { name: 'Cloud bump size' });
  const state = () => page.getByTestId('formatting-state').evaluate(node => JSON.parse(node.textContent));
  await field.tap({ timeout: 4000 });
  await field.fill('');
  await expect(field).toHaveValue('');
  await field.pressSequentially('14');
  expect(await state()).toMatchObject({ cloudIntensity: 2, bumpWrites: 0 });
  await field.press('Enter');
  await expect.poll(state).toMatchObject({ cloudIntensity: 14, bumpWrites: 1 });
  for (const [text, key] of [['', 'Enter'], ['3', 'Escape']]) {
    await field.fill(text);
    await field.press(key);
    await expect(field).toHaveValue('14');
    expect(await state()).toMatchObject({ cloudIntensity: 14, bumpWrites: 1 });
  }
  await field.fill('99');
  await field.blur();
  await expect(field).toHaveValue('20');
  expect(await state()).toMatchObject({ cloudIntensity: 20, bumpWrites: 2 });
});

test.describe('desktop cloud border', () => {
  test.use({ hasTouch: false, isMobile: false, viewport: { width: 1440, height: 900 } });
  test('desktop keeps the previous border when a replacement is abandoned', async ({ page }) => {
    await useSurveyReleaseDefaults(page);
    await page.goto('/?testPdf=clickable-link-test.pdf');
    await expectSurveyGold(page);
    for (const name of ['Shapes', 'Cloud']) {
      await page.getByRole('button', { name, exact: true }).click({ timeout: 8000 });
    }
    const field = page.getByRole('textbox', { name: 'Cloud bump size' });
    await expect(field).toBeVisible();
    await field.fill('');
    await expect(field).toHaveValue('');
    await field.pressSequentially('16');
    await field.press('Enter');
    await expect(field).toHaveValue('16');
    await field.fill('7');
    await field.press('Escape');
    await expect(field).toHaveValue('16');
    await field.fill('0');
    await field.blur();
    await expect(field).toHaveValue('1');
  });
});
