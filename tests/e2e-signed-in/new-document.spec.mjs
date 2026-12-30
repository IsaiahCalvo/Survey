// New blank document from Home (beta flag 'new-document', Drawboard PDF Pro
// trial audit 2026-11-09: Home could only upload). New / Import makes one in
// one press, in the size and turn picked above it; More asks for a name and
// pages too (KAL-1067). The made PDF is saved like an upload and opens.
import crypto from 'node:crypto';
import { E2E_ACCOUNTS } from './accounts.mjs';
import { adminClient, expect, signIn, test } from './helpers.mjs';
import { homeNewButton, openHomeNew } from './homeNewImport.mjs';

async function removeByName(name) {
  const admin = adminClient();
  const { data } = await admin.from('documents').select('id, file_path').ilike('name', `${name}%`);
  for (const row of data || []) {
    await admin.from('documents').delete().eq('id', row.id);
    if (row.file_path) await admin.storage.from('documents').remove([row.file_path]);
  }
  return (data || []).length;
}

for (const layout of ['desktop', 'phone']) {
  test.describe(layout, () => {
    if (layout === 'phone') test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

    test('New makes a blank document and opens it', async ({ page }) => {
      test.setTimeout(150_000);
      await page.addInitScript(() => {
        localStorage.setItem('survey.flag.new-document', '1');
        localStorage.setItem('survey.flag.home-templates', '1');
      });
      const name = `E2E blank ${layout} ${crypto.randomUUID().slice(0, 6)}`;
      try {
        await signIn(page, E2E_ACCOUNTS.owner);
        const press = (locator) => (layout === 'phone' ? locator.tap() : locator.click());
        const sheet = await openHomeNew(page, { press });
        await expect(sheet.getByRole('button', { name: 'Choose a file', exact: true })).toBeVisible();
        // The size and the turn are picked in the window, and More starts on them.
        if (layout === 'phone') {
          await sheet.getByLabel('Page size').selectOption('tabloid');
        } else {
          await sheet.getByRole('button', { name: 'Page size' }).click();
          await page.getByRole('option', { name: /Tabloid/ }).or(page.getByRole('menuitemradio', { name: /Tabloid/ })).first().click();
        }
        await press(sheet.getByRole('button', { name: 'Landscape' }));
        await page.screenshot({ path: test.info().outputPath(`new-import-${layout}.png`) });
        await press(sheet.getByRole('button', { name: 'More papers', exact: true }));
        const dialog = page.locator('[data-paper-templates-dialog]');
        await expect(dialog).toBeVisible();
        const box = await dialog.boundingBox();
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize().width + 1);
        await expect(dialog.getByRole('radio', { name: 'Landscape' })).toHaveAttribute('aria-checked', 'true');
        await press(dialog.locator('[data-paper-template="grid"]'));
        await dialog.getByLabel('Name').fill(name);
        await dialog.getByLabel('Pages').fill('3');
        await page.screenshot({ path: test.info().outputPath(`new-document-${layout}.png`) });
        await press(dialog.getByRole('button', { name: 'Create' }));
        await expect(dialog).toHaveCount(0, { timeout: 60_000 });
        // It opens: three landscape pages.
        const pages = page.locator('.survey-pdfjs-page-div[data-page-number]');
        await expect(pages).toHaveCount(3, { timeout: 60_000 });
        const first = await pages.first().boundingBox();
        expect(first.width).toBeGreaterThan(first.height);
        // And it is saved under its name.
        await expect.poll(async () => {
          const { data } = await adminClient().from('documents').select('name, page_count').ilike('name', `${name}%`);
          return data?.length || 0;
        }, { timeout: 30_000 }).toBe(1);
      } finally {
        await removeByName(name);
      }
    });
  });
}

test('one press on a paper makes it and opens it', async ({ page }) => {
  test.setTimeout(120_000);
  const started = new Date(Date.now() - 1000).toISOString();
  const made = () => adminClient().from('documents').select('id, name, file_path').ilike('name', 'Dot paper%').gte('created_at', started);
  await page.addInitScript(() => localStorage.setItem('survey.flag.new-document', '1'));
  try {
    await signIn(page, E2E_ACCOUNTS.owner);
    await (await openHomeNew(page)).getByRole('button', { name: 'Dot paper', exact: true }).click();
    await expect(page.locator('.survey-pdfjs-page-div[data-page-number]')).toHaveCount(1, { timeout: 60_000 });
    await expect.poll(async () => (await made()).data?.length, { timeout: 30_000 }).toBe(1);
  } finally {
    for (const row of (await made()).data || []) {
      await adminClient().from('documents').delete().eq('id', row.id);
      if (row.file_path) await adminClient().storage.from('documents').remove([row.file_path]);
    }
  }
});

test('flag off: New / Import makes no papers', async ({ page }) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => localStorage.setItem('survey.flag.new-document', '0'));
  await signIn(page, E2E_ACCOUNTS.owner);
  await expect(homeNewButton(page)).toHaveCount(1, { timeout: 60_000 });
  const sheet = await openHomeNew(page);
  await expect(sheet.getByRole('button', { name: 'Choose a file', exact: true })).toBeVisible();
  await expect(sheet.locator('[data-new-paper]')).toHaveCount(0);
});
