// iPhone photos (HEIC) in a browser that can't draw them (#2496): New / Import
// turns one into an upright one-page PDF, and the Image tool puts one on the
// page. Windows gives a .heic file no type, so neither does this spec.
import fs from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { E2E_ACCOUNTS } from './accounts.mjs';
import { RUN } from './accountFixtures.mjs';
import { adminClient, apiClientFor, expect, signIn, test } from './helpers.mjs';
import { seedSheet } from './seedSheet.mjs';

const heic = fs.readFileSync(new URL('../fixtures/iphone-turned.heic', import.meta.url));

test('New / Import: an iPhone photo becomes an upright one-page PDF', async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    localStorage.setItem('survey.flag.photo-upload', '1');
    localStorage.setItem('survey.flag.upload-check', '0');
    localStorage.setItem('survey.flag.upload-review', '0');
  });
  const admin = adminClient();
  const api = await apiClientFor(E2E_ACCOUNTS.owner);
  const { data: { user } } = await api.auth.getUser();
  const name = `IMG 2041 ${RUN}`;
  const rows = async () => (await admin.from('documents').select('id, file_path').eq('user_id', user.id).eq('name', `${name}.pdf`)).data || [];
  try {
    await signIn(page, E2E_ACCOUNTS.owner);
    await page.locator('input[type="file"]:not([multiple])').first().setInputFiles({ name: `${name}.HEIC`, mimeType: '', buffer: heic });
    await expect.poll(async () => (await rows()).length, { timeout: 60_000 }).toBe(1);
    await expect(page.locator('.survey-pdfjs-page-div[data-page-number="1"] canvas').first()).toBeVisible({ timeout: 60_000 });
    const [row] = await rows();
    let bytes = null;
    await expect.poll(async () => {
      const { data } = await admin.storage.from('documents').download(row.file_path);
      bytes = data ? new Uint8Array(await data.arrayBuffer()) : null;
      return Boolean(bytes);
    }, { timeout: 30_000 }).toBe(true);
    const { width, height } = (await PDFDocument.load(bytes)).getPage(0).getSize();
    expect([Math.round(width), Math.round(height)]).toEqual([528, 792]);
  } finally {
    const found = await rows();
    if (found.length) {
      await admin.storage.from('documents').remove(found.map((r) => r.file_path).filter(Boolean));
      await admin.from('documents').delete().in('id', found.map((r) => r.id));
    }
  }
});

test('Image: an iPhone photo lands on the page', async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => localStorage.setItem('survey.flag.insert-image', '1'));
  const sheet = await seedSheet('HEIC image');
  try {
    await signIn(page, E2E_ACCOUNTS.owner);
    await page.getByText(sheet.name, { exact: true }).filter({ visible: true }).first().click();
    await page.getByRole('button', { name: 'Open file' }).click();
    const surface = page.locator('.survey-pdfjs-page-div[data-page-number="1"]').filter({ visible: true }).first();
    await expect(surface.locator('canvas').first()).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(1200);
    const box = await surface.boundingBox();
    await page.getByRole('button', { name: 'Insert', exact: true }).click();
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Image', exact: true }).filter({ visible: true }).first().click();
    await page.getByRole('menuitem', { name: 'Upload image' }).click();
    await (await chooser).setFiles({ name: 'IMG_2041.HEIC', mimeType: '', buffer: heic });
    await page.waitForTimeout(1500);
    const x = box.x + box.width / 2;
    const y = box.y + Math.min(box.height, 700) / 2;
    await page.mouse.move(x - 40, y - 40);
    await page.mouse.move(x, y, { steps: 4 });
    await page.mouse.click(x, y);
    const image = surface.locator('[data-svg-annotation-layer="1"] [data-annotation-index] image');
    await expect(image).toHaveCount(1);
    const shape = await image.evaluate((el) => Number(el.getAttribute('height')) / Number(el.getAttribute('width')));
    expect(shape).toBeCloseTo(1.5, 1); // 160 x 240 px, upright
  } finally {
    await sheet.remove();
  }
});
