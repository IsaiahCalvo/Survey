// KAL-997: with no connection a person can still make a project with PDFs in
// it, mark one up, rename a project and save a template. All of it is there
// after the app is closed and opened again, and it reaches the server once,
// by itself, when the connection is back.
import fs from 'node:fs';
import { E2E_ACCOUNTS } from './accounts.mjs';
import { adminClient, expect, signIn, test } from './helpers.mjs';

const SERVER = new URL(process.env.E2E_SUPABASE_URL || 'http://127.0.0.1:54421');
const PAGE = '.survey-pdfjs-page-div[data-page-number="1"]';
const PDF = fs.readFileSync('debug/fixtures/clickable-link-test.pdf');
const pdf = (tag) => ({ name: `${tag}.pdf`, mimeType: 'application/pdf', buffer: Buffer.concat([PDF, Buffer.from(`\n%${tag}\n`)]) });

test.beforeEach(async ({ context }) => {
  await context.addInitScript(() => {
    try { localStorage.setItem('survey.flag.offline-docs', '1'); } catch { /* */ }
    Object.defineProperty(Navigator.prototype, 'onLine', { configurable: true, get: () => localStorage.getItem('e2e.offline') !== '1' });
  });
});

// The desktop and phone apps carry their own files, so only the server goes.
// `silent`: the device still says it is online (a Wi-Fi with no internet).
async function cut(page, { silent = false } = {}) {
  const match = (url) => url.host === SERVER.host;
  const block = (route) => route.abort('internetdisconnected');
  await page.context().route(match, block);
  if (!silent) await page.evaluate(() => { localStorage.setItem('e2e.offline', '1'); window.dispatchEvent(new Event('offline')); });
  return async () => {
    await page.context().unroute(match, block);
    await page.evaluate(() => { localStorage.removeItem('e2e.offline'); window.dispatchEvent(new Event('online')); });
  };
}

const visible = (page, role, name) => page.getByRole(role, { name }).filter({ visible: true }).first();

async function drawLine(page) {
  const box = await page.locator(PAGE).boundingBox();
  await page.keyboard.press('l');
  await page.mouse.move(box.x + box.width * 0.1, box.y + box.height * 0.8);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.8, { steps: 10 });
  await page.mouse.up();
  await page.keyboard.press('Escape');
}
const lines = (page) => page.locator('[data-overlay-page="1"] [data-annotation-id] line');

async function goTo(page, tab) { await visible(page, 'button', new RegExp(`^${tab}( \\d+)?$`)).click(); }

for (const silent of [false, true]) {
  test(`a project, its marks and a template made with no connection are sent once${silent ? ' (Wi-Fi with no internet)' : ''}`, async ({ page }) => {
    test.setTimeout(240_000);
    const admin = adminClient();
    const { data: users } = await admin.auth.admin.listUsers({ perPage: 1000 });
    const uid = users.users.find((u) => u.email === E2E_ACCOUNTS.pro.email).id;
    const tag = `Off${Date.now()}`;
    const older = await admin.from('projects').insert({ user_id: uid, name: `${tag} old` }).select().single();
    if (older.error) throw older.error;
    const cleanUp = async () => {
      const { data: projects } = await admin.from('projects').select('id').eq('user_id', uid).like('name', `${tag}%`);
      const ids = projects.map(({ id }) => id);
      const { data: docs } = await admin.from('documents').select('id, file_path').in('project_id', ids);
      if (docs.length) await admin.storage.from('documents').remove(docs.map((d) => d.file_path));
      await admin.from('documents').delete().in('project_id', ids);
      await admin.from('projects').delete().in('id', ids);
      await admin.from('templates').delete().eq('user_id', uid).like('name', `${tag}%`);
    };
    try {
      await signIn(page, E2E_ACCOUNTS.pro);
      await goTo(page, 'Templates');
      await goTo(page, 'Projects');
      await expect(page.getByText(`${tag} old`).filter({ visible: true }).first()).toBeVisible();
      await page.waitForTimeout(1500);
      const back = await cut(page, { silent });

      // A new project with two PDFs.
      await visible(page, 'button', /New project/).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByLabel('Project name').fill(`${tag} new`);
      await dialog.locator('input[type="file"]').setInputFiles([pdf(`${tag}-A`), pdf(`${tag}-B`)]);
      await expect(dialog.getByText(`${tag}-B.pdf`)).toBeVisible();
      await dialog.getByRole('button', { name: /^Create/ }).click();
      await expect(page.getByText(/saved on this device/).first()).toBeVisible({ timeout: 40_000 });
      await expect(dialog).toBeHidden();
      await expect(page.getByText(`${tag}-A.pdf`).filter({ visible: true }).first()).toBeVisible();

      // Closed and opened again: still there. Mark one up.
      await page.reload({ waitUntil: 'domcontentloaded' });
      await goTo(page, 'Projects');
      await page.getByText(`${tag} new`).filter({ visible: true }).first().click();
      await page.getByText(`${tag}-A.pdf`).filter({ visible: true }).first().dblclick();
      const open = page.getByRole('button', { name: 'Open file' });
      if (await open.isVisible({ timeout: 2000 }).catch(() => false)) await open.click();
      await expect(page.locator(`${PAGE} canvas`).first()).toBeVisible({ timeout: 60_000 });
      await page.waitForTimeout(1500);
      await drawLine(page);
      await expect(lines(page).first()).toBeAttached();
      await page.waitForTimeout(1500);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(lines(page).first()).toBeAttached({ timeout: 60_000 });
      await visible(page, 'button', /^Home/).or(visible(page, 'tab', /^Home/)).first().click();

      // A new template.
      await goTo(page, 'Templates');
      await visible(page, 'button', /New template/).click();
      await expect(page.locator('input[data-template-title]').filter({ visible: true })).toBeFocused();
      await page.keyboard.type(`${tag} walk`);
      await page.keyboard.press('Enter');
      await visible(page, 'button', 'Add module').click();
      await page.keyboard.type('Fire alarm');
      await page.keyboard.press('Enter');
      await page.getByRole('button', { name: 'Save', exact: true }).filter({ visible: true }).first().click();
      await expect(page.getByRole('button', { name: 'Save', exact: true }).filter({ visible: true })).toHaveCount(0, { timeout: 40_000 });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await goTo(page, 'Templates');
      await expect(page.getByText(`${tag} walk`).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });

      const count = async (table, column) => (await admin.from(table).select('id').like(column, `${tag}%`)).data.length;
      expect([await count('projects', 'name'), await count('documents', 'name'), await count('templates', 'name')]).toEqual([1, 0, 0]);

      // Back: everything goes up by itself, once.
      await back();
      await expect.poll(async () => [await count('projects', 'name'), await count('documents', 'name'), await count('templates', 'name')],
        { timeout: 60_000 }).toEqual([2, 2, 1]);
      const { data: docs } = await admin.from('documents').select('id, name, file_path, project_id, content_sha256').like('name', `${tag}-A%`);
      expect((await admin.storage.from('documents').download(docs[0].file_path)).data.size).toBe(pdf(`${tag}-A`).buffer.length);
      await expect.poll(async () => (await admin.from('annotation_updates').select('*', { count: 'exact', head: true }).eq('document_id', docs[0].id)).count,
        { timeout: 60_000 }).toBeGreaterThan(0);
      expect((await admin.from('templates').select('config').like('name', `${tag}%`).single()).data.config.modules.map((m) => m.name)).toEqual(['Fire alarm']);
      expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('survey.offlineLibrary.')
        && /[0-9a-f]{8}-/.test(localStorage.getItem(k) || '')))).toEqual([]);
      await page.waitForTimeout(3000);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await goTo(page, 'Templates');
      await expect(page.getByText(`${tag} walk`).filter({ visible: true })).toHaveCount(1, { timeout: 30_000 });
      await page.waitForTimeout(3000);
      expect([await count('projects', 'name'), await count('documents', 'name'), await count('templates', 'name')]).toEqual([2, 2, 1]);
    } finally {
      await cleanUp();
    }
  });
}

test('a rename and a new project whose answers were lost on the way are not doubled or dropped', async ({ page }) => {
  test.setTimeout(180_000);
  const admin = adminClient();
  const { data: users } = await admin.auth.admin.listUsers({ perPage: 1000 });
  const uid = users.users.find((u) => u.email === E2E_ACCOUNTS.pro.email).id;
  const tag = `Lost${Date.now()}`;
  const older = await admin.from('projects').insert({ user_id: uid, name: `${tag} old` }).select().single();
  if (older.error) throw older.error;
  try {
    await signIn(page, E2E_ACCOUNTS.pro);
    await goTo(page, 'Projects');
    await expect(page.getByText(`${tag} old`).filter({ visible: true }).first()).toBeVisible();
    const back = await cut(page);

    await page.getByText(`${tag} old`).filter({ visible: true }).first().click({ button: 'right' });
    await page.getByRole('menuitem', { name: /^Rename/ }).click();
    const field = page.getByRole('dialog').getByRole('textbox');
    await field.fill(`${tag} renamed`);
    await field.press('Enter');
    await expect(page.getByText(`${tag} renamed`).filter({ visible: true }).first()).toBeVisible();

    await visible(page, 'button', /New project/).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Project name').fill(`${tag} new`);
    await dialog.getByRole('button', { name: /^Create/ }).click();
    await expect(page.getByText(/saved on this device/).first()).toBeVisible();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await goTo(page, 'Projects');
    await expect(page.getByText(`${tag} renamed`).filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText(`${tag} new`).filter({ visible: true }).first()).toBeVisible();

    // The first answers never arrive, though the server did the work.
    let lost = 0;
    const lose = async (route) => {
      if (route.request().method() === 'GET' || lost >= 2) return route.fallback();
      lost += 1;
      await route.fetch();
      return route.abort('connectionreset');
    };
    await page.context().route((url) => url.host === SERVER.host && url.pathname === '/rest/v1/projects', lose);
    await back();
    const names = async () => (await admin.from('projects').select('name').like('name', `${tag}%`).order('name')).data.map((r) => r.name);
    await expect.poll(names, { timeout: 60_000 }).toEqual([`${tag} new`, `${tag} renamed`]);
    await expect.poll(() => page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('survey.offlineLibrary.')
      && /[0-9a-f]{8}-/.test(localStorage.getItem(k) || ''))), { timeout: 90_000 }).toBe(false);
    expect(lost).toBeGreaterThan(0);
    expect(await names()).toEqual([`${tag} new`, `${tag} renamed`]);
    await expect(page.getByText(`${tag} new`).filter({ visible: true })).toHaveCount(1);
  } finally {
    await admin.from('projects').delete().eq('user_id', uid).like('name', `${tag}%`);
  }
});
