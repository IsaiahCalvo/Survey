import { test, expect } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import JSZip from 'jszip';
import { readFile } from 'node:fs/promises';

async function fixture(name, width) {
  const pdf = await PDFDocument.create();
  pdf.addPage([width, 400]);
  return { name, mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) };
}
async function pick(page, files) {
  const picker = page.waitForEvent('filechooser');
  await page.locator('[data-dz] .btn').click();
  await (await picker).setFiles(files);
  await expect(page.locator('.tbar .primary')).toBeEnabled();
}
async function download(page) {
  const result = page.waitForEvent('download');
  await page.locator('.ract .primary').click();
  return readFile(await (await result).path());
}
for (const width of [390,1440]) test.describe('Free PDF tools at ' + width, () => {
  test.use({ viewport: { width, height: 844 }, hasTouch: width === 390 });
  test.beforeEach(async ({page,baseURL}) => {
    await page.route('**/*', r => new URL(r.request().url()).origin === new URL(baseURL).origin ? r.continue() : r.abort());
  });
  test('failed transfers leave the merged result ready to download', async ({page}) => {
    await page.goto('/tools/merge-pdf/');
    await pick(page, [await fixture('A.pdf',200),await fixture('B.pdf',300)]);
    await page.getByRole('button',{name:'Move B.pdf up'}).click();
    await expect(page.locator('.fname')).toHaveText(['B.pdf','A.pdf']);
    await page.locator('.tbar .primary').click();
    const next = page.locator('.rnext-btns button').first();
    await expect(next).toBeVisible();
    await page.evaluate(() => { indexedDB.open = () => { throw new Error('Storage disabled'); }; });
    for (const action of [next,page.locator('.rapp button')]) {
      await action.click();
      await expect(page.locator('.result [role=alert]')).toContainText(/download/i);
      const doc = await PDFDocument.load(await download(page));
      expect(doc.getPages().map(p => p.getWidth())).toEqual([300,200]);
    }
    await page.getByRole('button',{name:'Back',exact:true}).click();
    await expect(page.locator('[data-tool] [role=alert]')).toHaveCount(0);
    await page.locator('.tbar .primary').click();
    await expect(page.locator('.ract .primary')).toBeVisible();
    await expect(page.locator('.result [role=alert]')).toHaveCount(0);
    await page.evaluate(() => { delete indexedDB.open; });
    // Match the suite middleware's clean URL to Vite's directory route.
    await page.route('**/tools/compress-pdf?from=handoff', r => r.continue({
      url: r.request().url().replace('?from=', '/?from='),
    }));
    await next.click();
    await expect(page.locator('.fname')).toHaveText('merged.pdf');
    await expect(page.locator('.fsub')).toContainText('2 pages');
  });
  test('drop, batch ZIP and settings restored on next visit', async ({page}) => {
    await page.goto('/tools/rotate-pdf/');
    const files = [await fixture('A.pdf',200),await fixture('B.pdf',300)];
    await page.locator('[data-dz] button').waitFor();
    await page.evaluate(inputs => {
      const transfer = new DataTransfer();
      for (const {name,bytes} of inputs) transfer.items.add(new File([new Uint8Array(bytes)],name,{type:'application/pdf'}));
      document.querySelector('[data-dz]').dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:transfer}));
    }, files.map(f => ({name:f.name,bytes:[...f.buffer]})));
    await page.getByRole('radio',{name:'Upside down'}).click();
    await page.locator('.tbar .primary').click();
    await expect(page.locator('.result')).toContainText('2 files in one ZIP');
    const zip = await JSZip.loadAsync(await download(page));
    expect(Object.keys(zip.files)).toHaveLength(2);
    for (const file of Object.values(zip.files)) {
      const doc = await PDFDocument.load(await file.async('uint8array'));
      expect(doc.getPage(0).getRotation().angle).toBe(180);
    }
    await page.reload();
    await pick(page,files);
    await expect(page.getByRole('radio',{name:'Upside down'})).toHaveAttribute('aria-checked','true');
  });
});
