// The Share menu lists every export Survey has, with Survey mode off too, and
// each one makes a file that opens (owner 2026-12-30: the Excel export was not
// in Share). The drives and Print need more than a download, so they are not here.
import { readFile } from 'node:fs/promises';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import { E2E_ACCOUNTS, E2E_SURVEY } from './accounts.mjs';
import { writeKeptVersion } from './keptTemplateVersion.mjs';
import { seedSheet } from './seedSheet.mjs';
import { adminClient, expect, signIn, test } from './helpers.mjs';
import { bindUsedTemplate, templateFromStoredRow } from '../../src/utils/surveyTemplateBinding.js';

const ROWS = [
  'Invite people or copy link…', 'Send to Walkthru', 'Send to Plot',
  'Export PDF…', 'Print…', 'Export PowerPoint (.pptx)', 'Export Excel (.xlsx)', 'Export survey report…',
  'Export annotations (XFDF)', 'Export review package (ZIP)', 'PDF tools…',
  'Save to OneDrive…', 'Save to Google Drive…', 'Sync Excel or Google Sheets…',
  'Save a copy of this document',
];

async function open(page, name, { phone = false } = {}) {
  await page.getByText(name, { exact: true }).filter({ visible: true }).first().click();
  const openFile = page.getByRole('button', { name: 'Open file' });
  if (await openFile.waitFor({ timeout: phone ? 3_000 : 20_000 }).then(() => true, () => false)) await openFile.click();
  await expect(page.locator('.survey-pdfjs-page-div[data-page-number="1"] canvas').filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 });
}
// A spec before this one can leave the drawing on an older template version, and
// Excel then asks which one to use. Start as the seed does.
test.beforeAll(() => writeKeptVersion({ had: false }));
test.beforeEach(({ page }) => page.addInitScript(() => localStorage.setItem('survey.flag.viewer-share', '1')));

const openShare = (page) => page.getByRole('button', { name: 'Share or export', exact: true }).filter({ visible: true }).click();
const row = (page, name) => page.getByRole('menuitem', { name, exact: true });

async function saved(page, press) {
  const download = page.waitForEvent('download', { timeout: 60_000 });
  await press();
  const file = await download;
  return { name: file.suggestedFilename(), bytes: await readFile(await file.path()) };
}
async function choose(page, name) {
  await openShare(page);
  await row(page, name).click();
}

test('with Survey off, every row is there and every file opens', async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, E2E_ACCOUNTS.owner);
  await open(page, E2E_SURVEY.documentName);
  await expect(page.getByRole('button', { name: 'Export data' }).filter({ visible: true })).toHaveCount(0);
  await openShare(page);
  await expect(row(page, 'Export survey report…')).toBeVisible({ timeout: 30_000 });
  expect((await page.getByRole('menuitem').filter({ visible: true }).allInnerTexts()).map((text) => text.trim())).toEqual(ROWS);
  await expect(row(page, 'Export Excel (.xlsx)')).not.toHaveAttribute('aria-disabled', 'true');
  await page.screenshot({ path: test.info().outputPath('share-menu.png') });
  await page.keyboard.press('Escape');

  const excel = await saved(page, () => choose(page, 'Export Excel (.xlsx)'));
  expect(excel.name).toMatch(/_export\.xlsx$/);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(excel.bytes);
  const cells = [];
  book.eachSheet((sheet) => sheet.eachRow((line) => line.eachCell((cell) => cells.push(cell.text))));
  expect(cells).toContain('D-1-17');
  await expect(page.getByRole('button', { name: 'Export data' }).filter({ visible: true })).toHaveCount(0);

  for (const [label, ending, inside] of [
    ['PowerPoint (.pptx)', '.pptx', 'ppt/presentation.xml'],
    ['Excel with chart (.xlsx)', '.xlsx', 'xl/charts/chart1.xml'],
    ['PDF (.pdf)', '.pdf', null],
    ['CSV table (.csv)', '.csv', null],
  ]) {
    await choose(page, 'Export survey report…');
    const dialog = page.getByRole('dialog', { name: 'Export survey report' });
    const report = await saved(page, () => dialog.getByRole('button', { name: label }).click());
    expect(report.name).toBe(`${E2E_SURVEY.templateName} report${ending}`);
    if (inside) expect((await JSZip.loadAsync(report.bytes)).file(inside)).not.toBeNull();
    else if (ending === '.pdf') expect((await PDFDocument.load(report.bytes)).getPageCount()).toBeGreaterThan(0);
    else expect(report.bytes.toString('utf8')).toContain('D-1-17');
    await expect(dialog).toBeHidden();
  }

  const xfdf = await saved(page, () => choose(page, 'Export annotations (XFDF)'));
  expect(xfdf.bytes.toString('utf8')).toContain('<xfdf');
  const review = await saved(page, () => choose(page, 'Export review package (ZIP)'));
  expect(Object.keys((await JSZip.loadAsync(review.bytes)).files).length).toBeGreaterThan(1);
  const copy = await saved(page, () => choose(page, 'Save a copy of this document'));
  expect(copy.name).toMatch(/\.kvjob$/);
  expect((await JSZip.loadAsync(copy.bytes)).file('package.json')).not.toBeNull();
  await expect(page.getByText(`Saved ${copy.name}`)).toBeVisible();

  for (const [name, ending] of [['Export PDF…', '.pdf'], ['Export PowerPoint (.pptx)', '.pptx']]) {
    await choose(page, name);
    const dialog = page.getByRole('dialog').filter({ visible: true }).first();
    const file = await saved(page, () => dialog.getByRole('button', { name: /^Export/ }).last().click());
    expect(file.name.endsWith(ending)).toBe(true);
    if (ending === '.pdf') expect((await PDFDocument.load(file.bytes)).getPageCount()).toBeGreaterThan(0);
    else expect((await JSZip.loadAsync(file.bytes)).file('ppt/slides/slide1.xml')).not.toBeNull();
    await expect(dialog).toBeHidden();
  }

  // The live sheet row turns Survey on, to look, with its panel open.
  await choose(page, 'Sync Excel or Google Sheets…');
  await expect(page.locator('.sheet-sync-panel')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('button', { name: 'Export data' }).filter({ visible: true })).toBeVisible();
});

// Keep previous version used to ask again on every export, so the file never came (KAL-1074).
test('on an older template version Excel asks once, then exports', async ({ page }) => {
  test.setTimeout(150_000);
  const { data: stored, error } = await adminClient().from('templates').select('id, config').eq('id', E2E_SURVEY.templateId).single();
  if (error) throw error;
  const older = { ...templateFromStoredRow({ id: E2E_SURVEY.templateId }, stored), name: `${E2E_SURVEY.templateName} before` };
  await writeKeptVersion({ had: true, value: bindUsedTemplate(older) });
  try {
    await signIn(page, E2E_ACCOUNTS.owner);
    await open(page, E2E_SURVEY.documentName);
    await choose(page, 'Export Excel (.xlsx)');
    const ask = page.getByRole('dialog', { name: 'Survey template updated' });
    const first = await saved(page, () => ask.getByRole('button', { name: 'Keep previous version' }).click());
    expect(first.bytes.subarray(0, 2).toString()).toBe('PK');
    // Survey was off and stays off.
    await expect(page.getByRole('button', { name: 'Export data' }).filter({ visible: true })).toHaveCount(0);
    const again = await saved(page, () => choose(page, 'Export Excel (.xlsx)'));
    expect(again.bytes.subarray(0, 2).toString()).toBe('PK');
    await expect(ask).toHaveCount(0);
  } finally {
    await writeKeptVersion({ had: false });
  }
});

test('with no survey item, Excel is dimmed and says why', async ({ page }) => {
  test.setTimeout(120_000);
  const sheet = await seedSheet('Share excel off');
  try {
    await signIn(page, E2E_ACCOUNTS.owner);
    await open(page, sheet.name);
    await openShare(page);
    await expect(row(page, 'Export Excel (.xlsx)')).toHaveAttribute('aria-disabled', 'true');
    await expect(row(page, 'Export survey report…')).toHaveCount(0);
    await expect(row(page, 'Sync Excel or Google Sheets…')).toHaveCount(0);
    await row(page, 'Export Excel (.xlsx)').click({ force: true });
    await expect(page.locator('body')).toContainText('Add a survey item to export');
    await expect(row(page, 'Export PDF…')).toBeVisible();
  } finally {
    await sheet.remove();
  }
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('the same rows, and Excel makes its file', async ({ page }) => {
    test.setTimeout(150_000);
    await signIn(page, E2E_ACCOUNTS.owner);
    await open(page, E2E_SURVEY.documentName, { phone: true });
    await openShare(page);
    await expect(row(page, 'Export survey report…')).toBeVisible({ timeout: 30_000 });
    // The drawer's tiles show short words; each button carries the row's whole name.
    const names = await page.getByRole('menuitem').filter({ visible: true })
      .evaluateAll((buttons) => buttons.map((button) => (button.getAttribute('aria-label') || button.textContent).trim()));
    expect(names).toEqual(ROWS);
    const excel = await saved(page, () => row(page, 'Export Excel (.xlsx)').click());
    expect(excel.bytes.subarray(0, 2).toString()).toBe('PK');
    await choose(page, 'Sync Excel or Google Sheets…');
    await expect(page.locator('.sheet-sync-panel')).toBeVisible({ timeout: 20_000 });
  });
});
