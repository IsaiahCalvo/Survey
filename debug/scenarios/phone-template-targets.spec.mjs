import { expect, test } from '@playwright/test';
import { expectSurveyGold, useSurveyReleaseDefaults } from './surveyReleaseLook.mjs';

test.use({ hasTouch: true, isMobile: true });

for (const width of [320, 390]) {
  test(`template grips, disclosures and checklist fields have distinct touch targets at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await useSurveyReleaseDefaults(page);
    await page.addInitScript(() => localStorage.setItem('mobileWorkflowTemplates', JSON.stringify([{
      id: 't1', name: 'School survey', entities: [], modules: [{
        id: 'm1', name: 'Survey', categories: [{
          id: 'c1', name: 'Cameras', checklist: [
            { id: 'i1', text: 'Cable pulled?' }, { id: 'i2', text: 'Mounted?' },
          ],
        }],
      }],
    }])));
    await page.goto('/?hubPreview=1&workflowE2E=1&tab=templates&mobileNav=tabs&nativeShell=expo');
    await expectSurveyGold(page);
    await page.locator('.templates-mobile-row:visible').filter({ hasText: 'School survey' }).tap();
    const detail = page.locator('.templates-mobile-detail:visible');
    const category = detail.locator('.templates-mobile-category-row');
    await category.getByRole('button', { name: 'Expand Cameras' }).tap();
    const field = detail.getByRole('textbox', { name: 'Checklist item in Cameras: Cable pulled?' });
    await expect(field).toBeInViewport({ ratio: 1 });
    await expect(category.getByRole('button', { name: 'Collapse Cameras' })).toBeVisible();
    const layout = await category.evaluate(async row => {
      await Promise.allSettled(row.closest(".templates-mobile-category-card").getAnimations({ subtree: true }).map(a => a.finished));
      const rect = selector => row.querySelector(selector).getBoundingClientRect();
      const toggle = rect('.templates-mobile-category-toggle');
      return {
        stationary: getComputedStyle(row.querySelector('.templates-mobile-category-toggle')).transform === 'none',
        arrowTurned: new DOMMatrixReadOnly(getComputedStyle(row.querySelector('.templates-mobile-category-toggle > svg')).transform).b === 1,
        clearOfGrip: toggle.left >= rect('[data-drag-rearrange-handle]').right,
        clearOfName: toggle.right <= rect('[data-category-name-id]').left,
      };
    });
    expect.soft(layout).toEqual({ stationary: true, arrowTurned: true, clearOfGrip: true, clearOfName: true });
    const line = detail.locator('.templates-mobile-item-row').first();
    const bounds = await line.boundingBox();
    expect(bounds.height).toBe(44);
    expect((await field.boundingBox()).height).toBe(bounds.height);
    await line.tap({ position: { x: 100, y: 8 } });
    await expect(field).toBeFocused();
    await field.fill('Cable tested?');
    await field.press('Enter');
    await expect(detail.locator('[data-checklist-item-id="i1"]')).toHaveValue('Cable tested?');
    await expect(detail.locator('[data-checklist-item-id="i2"]')).toHaveValue('Mounted?');
  });
}

test('a category search cannot hide entities or the new entity in its separate sheet', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await useSurveyReleaseDefaults(page);
  await page.addInitScript(() => localStorage.setItem('mobileWorkflowTemplates', JSON.stringify([{
    id: 't1', name: 'School survey', entities: ['Existing', 'Planned', 'Complete', 'New', 'Review', 'Flagged'].map((name, i) => ({ id: 'e' + i, name, color: '#00aa88' })),
    modules: [{ id: 'm1', name: 'Survey', categories: [{ id: 'c1', name: 'Cameras', checklist: [] }] }],
  }])));
  await page.goto('/?hubPreview=1&workflowE2E=1&tab=templates&mobileNav=tabs&nativeShell=expo');
  await expectSurveyGold(page);
  await page.locator('.templates-mobile-row:visible').filter({ hasText: 'School survey' }).tap();
  const search = page.getByPlaceholder('Search template...', { exact: true });
  await search.fill('Cameras');
  await search.blur();
  await page.getByRole('button', { name: 'Entities', exact: true }).tap();
  const sheet = page.getByRole('dialog', { name: 'Entities' });
  await expect(sheet.locator('[data-entity-name-id][value="Existing"]')).toBeVisible();
  const filter = sheet.getByRole('textbox', { name: 'Search entities' });
  await filter.fill('Planned');
  await expect(sheet.locator('[data-entity-name-id][value="Existing"]')).toHaveCount(0);
  await expect(sheet.locator('[data-entity-name-id][value="Planned"]')).toBeVisible();
  await sheet.getByRole('button', { name: 'Add entity' }).tap();
  await expect(filter).toHaveValue('');
  await expect(sheet.locator('[data-entity-name-id][value="Entity 1"]')).toBeVisible();
  await sheet.getByRole('button', { name: 'Close', exact: true }).tap();
  await expect(search).toHaveValue('Cameras');
});

test('creating a template opens the editor and the first category seeds its own module', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await useSurveyReleaseDefaults(page);
  await page.addInitScript(() => localStorage.setItem('mobileWorkflowTemplates', '[]'));
  await page.goto('/?hubPreview=1&workflowE2E=1&tab=templates&mobileNav=tabs&nativeShell=expo');
  await expectSurveyGold(page);
  await page.locator('.templates-mobile-create-button').tap();
  const detail = page.locator('.templates-mobile-detail:visible');
  await expect(detail.getByText('No categories yet. Tap + to add one.')).toBeVisible();
  await detail.getByRole('button', { name: 'Add category', exact: true }).tap();
  await expect(detail.locator('[data-mobile-category-id]')).toHaveValue('Category 1');
  await expect(detail.locator('[data-module-tab-id]')).toHaveCount(1);
  await expect(detail.getByText('No categories yet. Tap + to add one.')).toHaveCount(0);
});
