import { useSurveyReleaseDefaults, expectSurveyGold } from './surveyReleaseLook.mjs';
import { test, expect } from '@playwright/test';

test('marker Undo restores only its own delete, including batches and delayed clicks', async ({ page, context }) => {
  await useSurveyReleaseDefaults(page);
  await context.addInitScript(() => {
    localStorage.setItem('mobileWorkflowTemplates', JSON.stringify([{
      id: 'work', name: 'Work Survey',
      entities: [{ id: 'existing', name: 'Existing', color: '#2563eb' }],
      modules: [
        { id: 'module', name: 'Existing', categories: [{ id: 'walls', name: 'Walls', checklist: [] }] },
        { id: 'proposed', name: 'Proposed', categories: [{ id: 'doors', name: 'Doors', checklist: [] }] },
      ],
    }]));
    window.markerUndoActions = [];
    window.addEventListener('app-toast', ({ detail }) => {
      if (detail.action?.id?.startsWith('marker:')) window.markerUndoActions.push(detail.action.onClick);
    });
  });
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('/?testPdf=clickable-link-test.pdf&surveyTemplateWorkflowE2E=1');
  await expectSurveyGold(page);
  await page.getByRole('toolbar', { name: 'Survey panel', exact: true }).getByRole('button', { name: 'Survey', exact: true }).click();
  await page.getByRole('button', { name: /Work Survey.*2 modules/ }).click();
  const layer = page.locator('[data-svg-annotation-layer]').first();
  const draw = async y => {
    const box = await layer.boundingBox();
    await page.mouse.move(box.x + 90, box.y + y);
    await page.mouse.down();
    await page.mouse.move(box.x + 180, box.y + y + 60, { steps: 8 });
    await page.mouse.up();
  };
  await draw(100);
  const modal = page.getByRole('dialog', { name: 'New Survey Marker' });
  await modal.getByRole('option', { name: /Walls/ }).click();
  await expect(modal).toBeHidden();
  await page.locator('.survey-subrow').getByRole('button', { name: 'Walls', exact: true }).click();
  await draw(240);
  await expect(modal).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(modal).toBeHidden();

  const rail = page.locator('.survey-rail');
  const rows = rail.locator('.survey-rail__marker-line');
  const ids = () => rail.locator('[id^="highlight-item-"]').evaluateAll(nodes => nodes.map(node => node.id));
  const undo = page.locator('.app-toast[data-state="open"] .app-toast__action');
  const act = async name => {
    await rows.first().click({ button: 'right' });
    await page.getByRole('menuitem', { name, exact: true }).click();
  };
  await expect(rows).toHaveCount(2);
  const before = await ids();
  await act('Delete');
  await expect(rows).toHaveCount(1);
  await expect(undo).toHaveCount(1);
  await act('Delete');
  await expect(rows).toHaveCount(0);
  await expect(undo).toHaveCount(1);
  await page.evaluate(() => window.markerUndoActions[0]());
  await expect(rows).toHaveCount(0);
  await undo.click();
  await expect.poll(ids).toEqual([before[1]]);
  await page.keyboard.press('Control+z');
  await expect.poll(ids).toEqual(before);

  await page.getByRole('button', { name: 'Select Survey Markers in Walls' }).click();
  const actions = rail.locator('.survey-marker-category-select-actions');
  await actions.getByRole('button', { name: 'Select all' }).click();
  await actions.getByRole('button', { name: 'Delete' }).click();
  await expect(rows).toHaveCount(0);
  await undo.click();
  await expect.poll(ids).toEqual(before);

  await act('Delete');
  await expect(undo).toHaveCount(1);
  await act('Duplicate');
  await expect(undo).toHaveCount(0);
  await expect(rows).toHaveCount(2);
  const afterDuplicate = await ids();
  await page.evaluate(() => window.markerUndoActions.at(-1)());
  await expect.poll(ids).toEqual(afterDuplicate);
});
