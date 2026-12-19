import { test, expect } from '@playwright/test';

const FIXTURE = '/?testPdf=clickable-link-test.pdf&surveyTransitionE2E=1';

for (const chip of [true, false]) test('KAL-436: preserve PDF and isolate Survey annotations with ' + (chip ? 'Survey chip' : 'legacy bar'), async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, route => route.abort());
  await page.addInitScript(enabled => {
    localStorage.clear();
    localStorage.setItem('survey.flag.survey-mode-tools', enabled ? '1' : '0');
  }, chip);
  await page.goto(FIXTURE);
  await expect(page.getByRole('button', { name: 'Draw', exact: true })).toBeVisible({
    timeout: 60_000,
  });
  const pdfPage = page.locator('.survey-pdfjs-page-div[data-page-number="1"]');
  await expect(pdfPage).toBeVisible({ timeout: 30_000 });
  const annotationLayer = page.locator('[data-svg-annotation-layer="1"]');
  await expect(annotationLayer).toBeVisible();

  await page.getByRole('button', { name: 'Draw', exact: true }).click();
  await page.getByRole('button', { name: 'Pen', exact: true }).click();
  const annotationBox = await annotationLayer.boundingBox();
  expect(annotationBox).not.toBeNull();
  await page.mouse.move(annotationBox.x + 260, annotationBox.y + 220);
  await page.mouse.down();
  await page.mouse.move(annotationBox.x + 340, annotationBox.y + 250, { steps: 8 });
  await page.mouse.up();
  await expect(annotationLayer.locator('[data-anno-id]')).not.toHaveCount(0);

  const before = await page.evaluate(() => {
    const mountedPage = document.querySelector('.survey-pdfjs-page-div[data-page-number="1"]');
    mountedPage.dataset.kal436Identity = 'same-mounted-pdf';
    return {
      fileName: document.querySelector('[data-svg-annotation-layer="1"]')?.closest('[data-overlay-page]') != null,
      annotationIds: [...document.querySelectorAll('[data-svg-annotation-layer="1"] [data-anno-id]')]
        .map((node) => node.getAttribute('data-anno-id'))
        .filter(Boolean)
        .sort(),
    };
  });
  expect(before.annotationIds.length).toBeGreaterThan(0);

  const surveyTab = page.getByRole('toolbar', { name: 'Survey panel', exact: true }).getByRole('button', { name: 'Survey', exact: true });
  await surveyTab.click();
  await expect(page.getByRole('heading', { name: 'Choose a survey template' })).toBeVisible();
  await page.getByRole('button', { name: /KAL-436 Preservation Template/ }).click();
  await expect(page.getByRole('tab', { name: 'Existing Survey Data' })).toHaveAttribute('aria-selected', 'true');
  const walls = page.locator('.survey-subrow').getByRole('button', { name: 'Walls', exact: true });
  await expect(walls).toBeVisible();
  if (await walls.getAttribute('aria-pressed') !== 'true') await walls.click();

  // Owner 2026-10-07 (Drawboard rail + Survey chip): no "Expand / Close Survey
  // panel" chevrons and no "Exit Survey" any more. The Survey tab opens and
  // closes the panel; "Exit" (Exit Survey mode) at the end of the survey bar
  // leaves Survey (the floating Survey chip is gone, survey bar round).
  await expect(page.getByRole('button', { name: 'Exit Survey mode' })).toBeVisible();
  await expect(pdfPage).toHaveAttribute('data-kal436-identity', 'same-mounted-pdf');

  const after = await page.evaluate(() => ({
    pageIdentity: document.querySelector(
      '.survey-pdfjs-page-div[data-page-number="1"]',
    )?.dataset.kal436Identity,
    annotationIds: [...document.querySelectorAll('[data-svg-annotation-layer="1"] [data-anno-id]')]
      .map((node) => node.getAttribute('data-anno-id'))
      .filter(Boolean)
      .sort(),
  }));

  expect(after.pageIdentity).toBe('same-mounted-pdf');
  expect(after.annotationIds).toEqual([]);

  const existingSurveyMarkerIds = new Set(
    await page.locator('[data-survey-marker-id]').evaluateAll(
      (nodes) => nodes.map((node) => node.getAttribute('data-survey-marker-id')),
    ),
  );
  const surveyBox = await annotationLayer.boundingBox();
  await page.mouse.move(surveyBox.x + 360, surveyBox.y + 260);
  await page.mouse.down();
  await page.mouse.move(surveyBox.x + 480, surveyBox.y + 340, { steps: 10 });
  await page.mouse.up();
  const tag = page.getByRole('textbox', { name: 'Survey Marker tag' });
  await tag.fill('Survey visibility audit');
  await tag.press('Enter');
  await expect(tag).toBeHidden();
  const surveyMarkerId = await page.locator('[data-survey-marker-id]').evaluateAll(
    (nodes, existingIds) => nodes
      .map((node) => node.getAttribute('data-survey-marker-id'))
      .find((id) => id && !existingIds.includes(id)),
    [...existingSurveyMarkerIds],
  );
  expect(surveyMarkerId).toBeTruthy();
  const surveyMarker = page.locator(`[data-survey-marker-id="${surveyMarkerId}"]`);
  await expect(surveyMarker).toHaveCount(1);

  await page.getByRole('tab', {name:'Other Survey Data'}).click();
  await expect(surveyMarker).toHaveCount(0);
  await page.getByRole('tab', {name:'Existing Survey Data'}).click();
  await expect(surveyMarker).toHaveCount(1);

  if ((await surveyTab.getAttribute('aria-expanded')) !== 'true') await surveyTab.click();
  await expect(page.getByRole('tab', { name: 'Existing Survey Data' })).toHaveAttribute('aria-selected', 'true');
  await expect(walls).toBeVisible();

  await page.getByRole('button', { name: 'Exit Survey mode' }).click();
  await expect(surveyTab).toBeVisible();

  const restored = await page.evaluate(() => ({
    pageIdentity: document.querySelector(
      '.survey-pdfjs-page-div[data-page-number="1"]',
    )?.dataset.kal436Identity,
    annotationIds: [...document.querySelectorAll('[data-svg-annotation-layer="1"] [data-anno-id]')]
      .map((node) => node.getAttribute('data-anno-id'))
      .filter(Boolean)
      .sort(),
  }));
  expect(restored.pageIdentity).toBe('same-mounted-pdf');
  expect(restored.annotationIds).toEqual(before.annotationIds);
  await expect(surveyMarker).toHaveCount(0);
});

for (const enabled of [true, false]) test('a rollout change to ' + enabled + ' while the viewer loads keeps one working Survey exit', async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, route => route.abort());
  await page.addInitScript(on => localStorage.setItem('survey.flag.survey-mode-tools', on ? '0' : '1'), enabled);
  // Flags can refresh between mounting AppShell and its lazy viewer.
  await page.route(/\/src\/PDFViewer\.jsx(?:\?|$)/, async route => {
    await page.evaluate(on => localStorage.setItem('survey.flag.survey-mode-tools', on ? '1' : '0'), enabled);
    await route.continue();
  });
  await page.goto(FIXTURE);
  await expect(page.locator('[data-svg-annotation-layer="1"]')).toBeVisible();
  const panel = page.getByRole('toolbar', {name:'Survey panel', exact:true});
  await panel.getByRole('button', {name:'Survey', exact:true}).click();
  await page.getByRole('button', {name:/KAL-436 Preservation Template/}).click();
  await expect(page.getByRole('tab', {name:'Existing Survey Data'})).toBeVisible();
  const leave = page.getByRole('button', {name:'Exit Survey mode', exact:true});
  await expect(leave).toHaveCount(1);
  await leave.click();
  await expect(leave).toHaveCount(0);
  await expect(page.locator('[data-svg-annotation-layer="1"]')).toBeVisible();
});
