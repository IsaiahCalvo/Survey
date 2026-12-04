import { test, expect } from '@playwright/test';
import { loadEnv } from 'vite';

const env = loadEnv('development', process.cwd(), 'VITE_');
const api = new URL(env.VITE_SUPABASE_URL);
const account = { id: '57f5aeb1-a87d-4158-b2d1-e63ded6dbd9e', email: 'offline@example.test' };
const drawing = { id: 'drawing', name: 'E2E Sample Drawing', user_id: account.id };

for (const expired of [true, false]) {
  test(`mobile cold launch keeps the document visible with an ${expired ? 'expired' : 'active'} saved token`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.route(`${api.origin}/**`, (request) => request.abort('connectionrefused'));
    await page.addInitScript(({ key, account, drawing, expired }) => {
      if (sessionStorage.getItem('offline-test-seeded')) return;
      sessionStorage.setItem('offline-test-seeded', '1');
      const expires_at = Math.floor(Date.now() / 1000) + (expired ? -3600 : 3600);
      localStorage.setItem(key, JSON.stringify({
        user: account,
        access_token: 'synthetic-access-token',
        refresh_token: 'synthetic-refresh-token',
        expires_at,
      }));
      localStorage.setItem(`survey.libraryList.v1:${account.id}:documents:all`,
        JSON.stringify({ userId: account.id, rows: [drawing] }));
    }, { key: `sb-${api.hostname.split('.')[0]}-auth-token`, account, drawing, expired });

    const failedRequest = page.waitForEvent('requestfailed', (request) => (
      request.url().startsWith(`${api.origin}/${expired ? 'auth/v1/token' : 'rest/v1/documents'}`)
    ));
    await page.goto('/?mobileNav=tabs', { waitUntil: 'domcontentloaded' });
    const title = page.locator('.mobile-doc-card').filter({ hasText: drawing.name });
    await expect(title).toBeVisible();
    await failedRequest;
    await expect(title).toBeVisible();
    await page.reload();
    await expect(title).toBeVisible();
  });
}

test('mobile PDF header buttons fit without overlapping at 320px and 390px', async ({ page }) => {
  await page.route(`${api.origin}/**`, (request) => request.abort('connectionrefused'));
  await page.setViewportSize({ width: 320, height: 812 });
  await page.goto('/?testPdf=order-pages.pdf&mobileNav=tabs');
  const header = page.locator('.mobile-pdf-header');
  await expect(header).toBeVisible();

  const controls = header.locator(':is(.mobile-pdf-header__icon, .mobile-pdf-header__page-nav, .mobile-pdf-header__page-frac, .mobile-pdf-header__page-chevron):visible');
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 812 });
    const boxes = await controls.evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().toJSON()));
    expect(boxes.length).toBeGreaterThanOrEqual(7);
    for (const [index, box] of boxes.entries()) {
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(width);
      for (const other of boxes.slice(index + 1)) {
        expect(box.right <= other.left || other.right <= box.left || box.bottom <= other.top || other.bottom <= box.top).toBe(true);
      }
    }
  }
});

test('mobile cold launch lists a kept PDF even when no library list was saved', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route(`${api.origin}/**`, (request) => request.abort('connectionrefused'));
  await page.route('**/__offline-test-seed', (request) => request.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><title>Seed device storage</title>',
  }));
  await page.goto('/__offline-test-seed');
  await page.evaluate(async ({ key, account, drawing }) => {
    const { offlineDocuments } = await import('/src/services/offlineDocuments.js');
    localStorage.setItem('survey.flag.offline-docs', '1');
    localStorage.setItem(key, JSON.stringify({
      user: account,
      access_token: 'synthetic-access-token',
      refresh_token: 'synthetic-refresh-token',
      expires_at: 10,
    }));
    const saved = await offlineDocuments().pin({
      actorId: account.id,
      row: { ...drawing, file_path: `${account.id}/drawing.pdf` },
      bytes: new Blob(['test fixture'], { type: 'application/pdf' }),
    });
    if (!saved) throw new Error('Could not seed the kept document');
  }, { key: `sb-${api.hostname.split('.')[0]}-auth-token`, account, drawing });
  await page.goto('/?mobileNav=tabs');
  await expect(page.locator('.mobile-doc-card').filter({ hasText: drawing.name })).toBeVisible();
});
