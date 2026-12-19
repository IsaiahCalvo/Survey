// Synthetic local drawing. Verify stored answers, the reopened form and the
// actual workbook cells independently, including the phone's touch controls.
import { test, expect } from '@playwright/test';
import ExcelJS from 'exceljs';
import { stat } from 'node:fs/promises';

const pdf = 'clickable-link-test.pdf';
const longOption = 'Missing mounting kit';
const checklist = [
  { id: 'power', text: 'Powered' },
  { id: 'model', text: 'Model', kind: 'text', showIf: { itemId: 'power', value: 'Y' } },
  { id: 'height', text: 'Height', kind: 'number', unit: 'ft' },
  { id: 'score', text: 'Condition', kind: 'score' },
  { id: 'count', text: 'Fixtures', kind: 'count' },
  { id: 'date', text: 'Installed', kind: 'date' },
  { id: 'many', text: 'Defects', kind: 'many', options: [{ value: longOption, tone: 'bad' }, { value: 'Paint', tone: 'neutral' }] },
];
const template = {
  id: 'floor', name: 'Floor survey',
  modules: [{ id: 'field', name: 'Field', categories: [
    { id: 'doors', name: 'Doors', color: '#aa00ff', checklist },
    { id: 'walls', name: 'Walls', checklist: [] },
  ] }],
};
const marker = {
  id: 'surveyMarker-test', pageNumber: 1, bounds: { x: 90, y: 120, width: 44, height: 46 },
  moduleId: 'field', categoryId: 'doors', name: 'D-123', checklistResponses: {},
};

for (const phone of [false, true]) test.describe(phone ? 'Phone' : 'Web', () => {
  if (phone) test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('checklist answers survive reopening and match the exported spreadsheet', async ({ page }) => {
    await page.route(/^https?:\/\/(?!localhost[:/]|127\.0\.0\.1[:/])/, route => route.abort());
    const { size } = await stat(new URL('../fixtures/' + pdf, import.meta.url));
    const key = `surveyMarkers_${pdf}-${size}`;
    await page.addInitScript(({ key, template, marker }) => {
      localStorage.setItem('survey.flag.conditional-lines', '1');
      localStorage.setItem('mobileWorkflowTemplates', JSON.stringify([template]));
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ [marker.id]: marker }));
    }, { key, template, marker });
    const button = name => page.getByRole('button', { name, exact: true });
    const press = el => phone ? el.tap() : el.click();
    const input = name => page.getByRole('textbox', { name: name + ' answer', exact: true });
    const yes = page.getByRole('group', { name: 'Powered' }).getByRole('button', { name: phone ? 'Powered Y' : 'Y', exact: true });
    const open = async () => {
      await page.goto(`${phone ? '/mobile' : '/'}?testPdf=${pdf}&surveyTemplateWorkflowE2E=1`);
      await page.locator('.survey-pdfjs-page-div[data-page-number="1"]').waitFor({ state: 'visible', timeout: 60_000 });
      await press(button(phone ? 'Open survey' : 'Survey'));
      const row = page.locator('.survey-rail__template-row, .mobile-survey-template-row').filter({ hasText: 'Floor survey', visible: true }).first();
      const doors = page.locator('.survey-marker-category-row').getByText('Doors', { exact: true }).first();
      await expect(row.or(doors).first()).toBeVisible();
      if (await row.isVisible()) await press(row);
      await expect(doors).toBeVisible();
      const expand = button(phone ? 'Open D-123' : 'Expand marker details');
      if (!(await expand.isVisible()) && !(await yes.isVisible())) await press(phone ? doors : button('Show Survey Markers in Doors'));
      if (!(await yes.isVisible())) await press(expand);
      await expect(yes).toBeVisible();
    };
    await open();
    await expect(input('Model')).toBeHidden();
    await press(yes);
    await expect(input('Model')).toBeVisible();
    for (const [name, value] of [['Model', 'A-199'], ['Height', '8.5']]) {
      const field = input(name);
      await press(field);
      await field.fill(value);
      await field.press('Enter');
      await expect(field).toHaveValue(value);
    }
    await press(button('Condition 4'));
    await press(button('Condition 4'));
    await expect(button('Condition 4')).toHaveAttribute('aria-pressed', 'false');
    await button('Condition 5').press('Enter');
    await press(button('Fixtures one more'));
    await press(button('Fixtures one more'));
    await press(button('Fixtures one less'));
    await expect(input('Fixtures')).toHaveValue('1');
    await page.getByLabel('Installed date').fill('2026-12-01');
    const option = button('Defects ' + longOption);
    await press(option);
    await press(button('Defects Paint'));
    expect(await option.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    const read = () => page.evaluate(key => Object.values(JSON.parse(localStorage.getItem(key)))[0].checklistResponses, key);
    await expect.poll(read).toMatchObject({
      power: { selection: 'Y' }, model: { selection: 'A-199' }, height: { selection: '8.5' },
      score: { selection: '5' }, count: { selection: '1' }, date: { selection: '2026-12-01' },
      many: { selection: longOption + ', Paint' },
    });
    page.on('dialog', dialog => dialog.accept());
    await open();
    await expect(input('Model')).toHaveValue('A-199');
    await expect(input('Height')).toHaveValue('8.5');
    await expect(input('Fixtures')).toHaveValue('1');
    await expect(button('Condition 5')).toHaveAttribute('aria-pressed', 'true');
    await expect(option).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByLabel('Installed date')).toHaveValue('2026-12-01');

    const [download] = await Promise.all([page.waitForEvent('download'), press(button('Export data'))]);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(Buffer.concat(await (await download.createReadStream()).toArray()));
    const sheet = workbook.worksheets.find(s => !s.name.startsWith('_') && s.rowCount > 1);
    expect(sheet.getRow(1).values.slice(5, 12)).toEqual(checklist.map(item => item.text));
    expect(sheet.getRow(2).values.slice(4, 12)).toEqual([
      'D-123', 'Y', 'A-199', 8.5, 5, 1, new Date('2026-12-01T00:00:00Z'), longOption + ', Paint',
    ]);
  });
});
