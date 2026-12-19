import { expect, test } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';

async function openSheet(page) {
  await page.addInitScript(() => {
    localStorage.setItem('survey.flag.suite-match', '1');
    localStorage.setItem('survey.flag.tool-quick-colours', '1');
  });
  const pdf = await PDFDocument.create();
  pdf.addPage([612, 792]);
  const body = Buffer.from(await pdf.save());
  await page.route('**/debug-fixtures/opacity-slider.pdf', (route) => (
    route.fulfill({ contentType: 'application/pdf', body })
  ));
  await page.goto('/?testPdf=opacity-slider.pdf');
  const sheet = page.locator('.survey-pdfjs-page-div[data-page-number="1"]').first();
  await expect(sheet.locator('canvas').first()).toBeVisible({ timeout: 30_000 });
  return sheet;
}

const pill = (page, name) => page.getByRole('button', { name, exact: true });
const dialog = (page, name) => page.getByRole('dialog', { name, exact: true });
const marks = (sheet) => sheet.locator('[data-svg-annotation-layer="1"] [data-annotation-index]');

async function openSlider(page, trigger, name = 'Opacity') {
  await trigger.click({ timeout: 8_000 });
  await expect(dialog(page, name)).toBeVisible();
  const slider = dialog(page, name).getByRole('slider');
  await expect(slider).toBeFocused();
  return slider;
}

async function draw(page, box, y) {
  await page.mouse.move(box.x + 110, box.y + y);
  await page.mouse.down();
  await page.mouse.move(box.x + 170, box.y + y + 12, { steps: 5 });
  await page.mouse.move(box.x + 260, box.y + y, { steps: 5 });
  await page.mouse.up();
}

async function expectAlpha(mark, attribute, alpha) {
  await expect.poll(() => mark.evaluate((node, attr) => (
    [node, ...node.querySelectorAll(`[${attr}]`)].map((part) => part.getAttribute(attr))
  ), attribute)).toContainEqual(expect.stringMatching(new RegExp(`,\\s*${String(alpha).replace('.', '\\.')}\\)$`)));
}

async function pointAt(slider, percent) {
  const box = await slider.boundingBox();
  const min = Number(await slider.getAttribute('aria-valuemin'));
  return { x: box.x + box.width * ((percent - min) / (100 - min)), y: box.y + box.height / 2 };
}

test('armed pen takes a custom value and selected ink previews and undoes one drag', async ({ page }) => {
  const sheet = await openSheet(page);
  await page.keyboard.press('p');
  let slider = await openSlider(page, pill(page, 'Opacity: 100%'));
  await slider.press('Home');
  await expect(slider).toHaveAttribute('aria-valuenow', '0');
  for (let step = 0; step < 3; step++) await slider.press('Shift+ArrowRight');
  for (let step = 0; step < 7; step++) await slider.press('ArrowUp');
  await expect(slider).toHaveAttribute('aria-valuetext', '37%');
  await slider.press('Escape');
  await expect(pill(page, 'Opacity: 37%')).toBeFocused();
  slider = await openSlider(page, pill(page, 'Opacity: 37%'));
  await expect(slider).toHaveAttribute('aria-valuenow', '37');
  await slider.press('Escape');

  const box = await sheet.boundingBox();
  await draw(page, box, 240);
  const ink = marks(sheet).last();
  await expectAlpha(ink, 'fill', 0.37);
  await page.keyboard.press('v');
  await page.mouse.click(box.x + 170, box.y + 252);
  slider = await openSlider(page, pill(page, 'Opacity: 37%'));
  const start = await pointAt(slider, 20);
  const finish = await pointAt(slider, 65);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await expectAlpha(ink, 'fill', 0.2);
  await page.mouse.move(finish.x, finish.y + 45, { steps: 5 });
  await expectAlpha(ink, 'fill', 0.65);
  await page.mouse.up();
  await slider.press('Escape');
  await expect(pill(page, 'Opacity: 65%')).toBeFocused();
  await pill(page, 'Undo').click();
  await expectAlpha(ink, 'fill', 0.37);
});

test('Escape restores mixed ink after a live drag and key repeat commits once', async ({ page }) => {
  const sheet = await openSheet(page);
  await page.keyboard.press('p');
  const box = await sheet.boundingBox();
  await draw(page, box, 240);
  let slider = await openSlider(page, pill(page, 'Opacity: 100%'));
  await slider.press('Shift+ArrowLeft');
  await slider.press('Escape');
  await draw(page, box, 310);
  await page.keyboard.press('v');
  await expect(marks(sheet)).toHaveCount(2);
  await page.mouse.move(box.x + 90, box.y + 220);
  await page.mouse.down();
  await page.mouse.move(box.x + 285, box.y + 345, { steps: 8 });
  await page.mouse.up();

  const [first, second] = [marks(sheet).nth(0), marks(sheet).nth(1)];
  slider = await openSlider(page, pill(page, 'Opacity: Mixed'));
  const target = await pointAt(slider, 37);
  await page.mouse.move(target.x, target.y);
  await page.mouse.down();
  await expectAlpha(first, 'fill', 0.37);
  await expectAlpha(second, 'fill', 0.37);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(pill(page, 'Opacity: Mixed')).toBeFocused();
  await expectAlpha(second, 'fill', 0.9);

  slider = await openSlider(page, pill(page, 'Opacity: Mixed'));
  await page.keyboard.down('ArrowDown');
  await page.keyboard.down('ArrowDown');
  await page.keyboard.up('ArrowDown');
  const edited = Number(await slider.getAttribute('aria-valuenow')) / 100;
  await expectAlpha(first, 'fill', edited);
  await expectAlpha(second, 'fill', edited);
  await slider.press('Escape');
  await pill(page, 'Undo').click();
  await expectAlpha(second, 'fill', 0.9);
  await expect(marks(sheet)).toHaveCount(2);
});

test('shape fill previews down to 1% while its border stays intact', async ({ page }) => {
  const sheet = await openSheet(page);
  await page.keyboard.press('r');
  const customColor = pill(page, 'Border and fill colors');
  await customColor.click();
  await page.getByRole('tab', { name: 'Fill', exact: true }).click();
  const percent = page.getByRole('textbox', { name: 'Opacity percentage' });
  await percent.fill('37');
  await percent.press('Enter');
  await customColor.click();

  const box = await sheet.boundingBox();
  await page.mouse.move(box.x + 110, box.y + 240);
  await page.mouse.down();
  await page.mouse.move(box.x + 260, box.y + 300, { steps: 8 });
  await page.mouse.up();
  const shape = marks(sheet).last();
  await expectAlpha(shape, 'fill', 0.37);
  const slider = await openSlider(page, pill(page, 'Fill opacity: 37%'), 'Fill opacity');
  await expect(slider).toHaveAttribute('aria-valuemin', '1');
  await page.keyboard.down('Home');
  await expectAlpha(shape, 'fill', 0.01);
  await expect(pill(page, 'Border opacity: 100%')).toBeVisible();
  await page.keyboard.up('Home');
  await slider.press('End');
  await expectAlpha(shape, 'fill', 1);
  await slider.press('Escape');
  await expect(pill(page, 'Fill opacity: 100%')).toBeFocused();
});

test.describe('touch input', () => {
  test.use({ hasTouch: true });

  test('a touch on the track applies a rounded percent', async ({ page }) => {
    await openSheet(page);
    await page.keyboard.press('h');
    await pill(page, 'Opacity: 50%').tap();
    const slider = dialog(page, 'Opacity').getByRole('slider');
    await expect(slider).toBeVisible();
    const target = await pointAt(slider, 37);
    await page.touchscreen.tap(target.x, target.y);
    await expect(slider).toHaveAttribute('aria-valuenow', '37');
    await slider.press('Escape');
    await expect(pill(page, 'Opacity: 37%')).toBeFocused();
  });
});
