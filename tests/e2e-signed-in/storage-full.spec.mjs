// KAL-1028 (GitHub #2801): the browser gives a site about 10 MB of
// localStorage. Survey's display copies of cloud documents' marks filled it,
// and a new upload, a mark on a device file and offline work then failed to
// save there. A full store now clears the oldest display copies and nothing
// else. These walks start each step from a store that is really full.
import fs from 'node:fs';
import { E2E_ACCOUNTS } from './accounts.mjs';
import { adminClient, expect, signIn, test } from './helpers.mjs';
import { chooseFileFromHome } from './homeNewImport.mjs';

const SERVER = new URL(process.env.E2E_SUPABASE_URL || 'http://127.0.0.1:54421');
const PAGE = '.survey-pdfjs-page-div[data-page-number="1"]';
const PDF = fs.readFileSync('debug/fixtures/clickable-link-test.pdf');
const pdf = (name) => ({ name, mimeType: 'application/pdf', buffer: Buffer.concat([PDF, Buffer.from(`\n%${name}\n`)]) });

// Work of other documents that only this browser holds.
const UNSENT = {
  'annotationsByPage_Unsent.pdf-1': JSON.stringify({ 1: { objects: [{ id: 'unsent-mark', type: 'Line' }] } }),
  'surveyMarkers_Unsent.pdf-1': JSON.stringify({ m1: { id: 'm1', note: { text: 'not sent yet' } } }),
  // Drawn before that document's own store opened: older than every other copy.
  'cloudRenderAnnotationsByPage_Early.pdf-1': JSON.stringify({ version: 2, savedAt: '2025-01-01T00:00:00.000Z', documentId: 'e2e00000-0000-4000-8000-00000000ea71', cutoverTs: null, pages: { 1: 'g1' } }),
  'cloudRenderAnnotationsByPage_Early.pdf-1#1': 'g1 9.a.b\n{"objects":[{"id":"early-mark"}]}',
};

/** Fills localStorage to the last few characters with old display copies. */
const fillStore = (page) => page.evaluate((unsent) => {
  for (const [key, value] of Object.entries(unsent)) if (localStorage.getItem(key) == null) localStorage.setItem(key, value);
  const prefix = 'cloudRenderAnnotationsByPage_Old ';
  let n = Object.keys(localStorage).filter((key) => key.startsWith(prefix)).length;
  for (const size of [200_000, 20_000, 1_000, 40]) {
    for (;;) {
      const savedAt = new Date(Date.UTC(2026, 0, 1) + n * 60_000).toISOString();
      try {
        localStorage.setItem(`${prefix}${String(n).padStart(5, '0')}.pdf-1`, `{"version":2,"savedAt":"${savedAt}","settled":true,"pages":{}}${' '.repeat(size)}`);
        n += 1;
      } catch { break; }
    }
  }
  const used = Object.entries(localStorage).reduce((sum, [key, value]) => sum + key.length + value.length, 0);
  return { used, copies: n };
}, UNSENT);
// Keys that hold something: a cleared copy leaves a note of itself behind.
const stored = (page, prefix) => page.evaluate((start) => Object.keys(localStorage)
  .filter((key) => key.startsWith(start) && !localStorage.getItem(key).includes('"cleared":true')), prefix);
const expectUnsentKept = async (page) => {
  expect(await page.evaluate((keys) => Object.fromEntries(keys.map((key) => [key, localStorage.getItem(key)])), Object.keys(UNSENT))).toEqual(UNSENT);
};
function watchFull(page) {
  const seen = [];
  page.on('console', (message) => { if (/quota/i.test(message.text())) seen.push(message.text()); });
  page.on('pageerror', (error) => { if (/quota/i.test(String(error))) seen.push(String(error)); });
  return seen;
}

const visible = (page, role, name) => page.getByRole(role, { name }).filter({ visible: true }).first();
const pageLines = (page) => page.evaluate((selector) => {
  const shown = [...document.querySelectorAll(selector)].filter((el) => el.checkVisibility?.() !== false && el.getClientRects().length);
  const layers = shown.flatMap((el) => [...(el.parentElement?.querySelectorAll('[data-overlay-page="1"] [data-annotation-id] line') || [])]);
  const lines = layers.length ? layers : [...document.querySelectorAll('[data-overlay-page="1"] [data-annotation-id] line')];
  return [...new Set(lines.filter((l) => l.getClientRects().length)
    .map((l) => ['x1', 'y1', 'x2', 'y2'].map((k) => Number(l.getAttribute(k)).toFixed(1)).join(',')))];
}, PAGE);
async function drawLine(page, row) {
  const box = await page.locator(PAGE).filter({ visible: true }).first().boundingBox();
  const from = { x: box.x + box.width * 0.1, y: box.y + box.height * (0.7 + row * 0.07) };
  await page.keyboard.press('l');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + box.width * 0.35, from.y, { steps: 10 });
  await page.mouse.up();
  await page.keyboard.press('Escape');
}
const pageShown = (page) => expect(page.locator(`${PAGE} canvas`).filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 });

test('signed in: uploads, several open documents and offline marks all save on a full store', async ({ page }) => {
  test.setTimeout(300_000);
  const admin = adminClient();
  const { data: users } = await admin.auth.admin.listUsers({ perPage: 1000 });
  const uid = users.users.find((u) => u.email === E2E_ACCOUNTS.pro.email).id;
  const tag = `Full${Date.now()}`;
  const files = [pdf(`${tag}-A.pdf`), pdf(`${tag}-B.pdf`)];
  const pdfId = (file) => `${file.name}-${file.buffer.length}`;
  const saves = async (name) => {
    const { data } = await admin.from('documents').select('id').eq('name', name);
    const { count } = await admin.from('annotation_updates').select('*', { count: 'exact', head: true }).eq('document_id', data[0].id);
    return count || 0;
  };
  const openFile = async (name) => {
    await page.getByText(name).filter({ visible: true }).first().dblclick();
    const open = page.getByRole('button', { name: 'Open file' });
    if (await open.isVisible({ timeout: 2000 }).catch(() => false)) await open.click();
    await pageShown(page);
    await page.waitForTimeout(1500);
  };
  try {
    await signIn(page, E2E_ACCOUNTS.pro);
    const full = watchFull(page);
    const filled = await fillStore(page);
    expect(filled.used).toBeGreaterThan(5_200_000);

    // A new project with two PDFs, the first opened and marked.
    await visible(page, 'button', /^Projects( \d+)?$/).click();
    await visible(page, 'button', /New project/).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Project name').fill(tag);
    await dialog.locator('input[type="file"]').setInputFiles(files);
    await expect(dialog.getByText(files[1].name)).toBeVisible();
    await dialog.getByRole('button', { name: /^Create/ }).click();
    await expect(dialog).toBeHidden({ timeout: 60_000 });
    await expect(page.getByText(files[0].name).filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 });
    await fillStore(page);
    await openFile(files[0].name);
    await drawLine(page, 0);
    await expect.poll(() => pageLines(page)).toHaveLength(1);
    await expect.poll(() => stored(page, `pdfData_${pdfId(files[0])}`)).toHaveLength(1);
    await expect.poll(() => saves(files[0].name), { timeout: 30_000 }).toBeGreaterThan(0);
    // Its own display copy goes in too, at the cost of the oldest.
    await expect.poll(() => stored(page, `cloudRenderAnnotationsByPage_${pdfId(files[0])}#`), { timeout: 20_000 }).not.toHaveLength(0);
    const old = await stored(page, 'cloudRenderAnnotationsByPage_Old ');
    expect(old).not.toContain('cloudRenderAnnotationsByPage_Old 00000.pdf-1');
    expect(old.length, 'recent copies stay').toBeGreaterThan(5);
    await expectUnsentKept(page);

    // Full again, then a reload: the mark is there.
    await fillStore(page);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await pageShown(page);
    await expect.poll(() => pageLines(page), { timeout: 60_000 }).toHaveLength(1);

    // The second document beside it.
    await fillStore(page);
    await visible(page, 'button', /^Home/).or(visible(page, 'tab', /^Home/)).first().click();
    await openFile(files[1].name);
    await drawLine(page, 1);
    await expect.poll(() => pageLines(page)).toHaveLength(1);
    await expect.poll(() => saves(files[1].name), { timeout: 30_000 }).toBeGreaterThan(0);
    await page.waitForTimeout(3000);

    // No connection: a mark not sent yet, then other work takes all the room
    // there is. The copies of sent marks go; the one with the unsent mark stays.
    const before = await saves(files[1].name);
    const match = (url) => url.host === SERVER.host;
    const block = (route) => route.abort('internetdisconnected');
    await page.context().route(match, block);
    await drawLine(page, 2);
    await expect.poll(() => pageLines(page)).toHaveLength(2);
    await page.waitForTimeout(3000);
    await fillStore(page);
    const size = await page.evaluate(() => {
      for (let n = 5_240_000; n > 0; n -= 1000) {
        try { localStorage.setItem('e2e.other-work', 'w'.repeat(n)); break; } catch { /* a little less */ }
      }
      for (const size of [1000, 100, 1]) {
        for (let i = 0; ; i += 1) { try { localStorage.setItem(`e2e.other-work ${size} ${i}`, 'w'.repeat(size)); } catch { break; } }
      }
      return localStorage.getItem('e2e.other-work').length;
    });
    expect(size, 'the other work was kept').toBeGreaterThan(4_900_000);
    expect(await stored(page, `cloudRenderAnnotationsByPage_${pdfId(files[0])}`)).toEqual([]);
    expect(await stored(page, 'cloudRenderAnnotationsByPage_Old ')).toEqual([]);
    expect((await stored(page, `cloudRenderAnnotationsByPage_${pdfId(files[1])}`)).length).toBeGreaterThan(0);
    await expectUnsentKept(page);
    // Even with that copy gone too, the document's own store has the mark.
    await page.evaluate((copy) => {
      for (const key of Object.keys(localStorage)) if (key.startsWith('e2e.other-work') || key.startsWith(copy)) localStorage.removeItem(key);
    }, `cloudRenderAnnotationsByPage_${pdfId(files[1])}`);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(3000);
    expect(await saves(files[1].name), 'still not sent').toBe(before);
    await page.context().unroute(match, block);
    await page.reload({ waitUntil: 'domcontentloaded' });
    // Its tab comes back; a tab that failed offline is opened from the Project.
    const canvas = page.locator(`${PAGE} canvas`).filter({ visible: true }).first();
    if (!await canvas.waitFor({ timeout: 20_000 }).then(() => true, () => false)) {
      await visible(page, 'button', /^Home/).or(visible(page, 'tab', /^Home/)).first().click();
      if (!await page.getByText(files[1].name).filter({ visible: true }).first().isVisible()) {
        await visible(page, 'button', /^Projects( \d+)?$/).click();
        await page.getByText(tag, { exact: true }).filter({ visible: true }).first().click();
      }
      await openFile(files[1].name);
    }
    await expect.poll(() => pageLines(page), { timeout: 60_000 }).toHaveLength(2);
    await expect.poll(() => saves(files[1].name), { timeout: 60_000 }).toBeGreaterThan(before);
    await expectUnsentKept(page);
    expect(full, 'no write was refused for room').toEqual([]);
  } finally {
    const { data: projects } = await admin.from('projects').select('id').eq('user_id', uid).like('name', `${tag}%`);
    const ids = projects.map(({ id }) => id);
    const { data: docs } = await admin.from('documents').select('id, file_path').in('project_id', ids);
    if (docs.length) await admin.storage.from('documents').remove(docs.map((d) => d.file_path));
    await admin.from('documents').delete().in('project_id', ids);
    await admin.from('projects').delete().in('id', ids);
  }
});

test('signed out: a device file and its marks save on a full store', async ({ page }) => {
  test.setTimeout(180_000);
  await page.addInitScript(() => { try { localStorage.setItem('survey.flag.device-files', '1'); } catch { /* set already */ } });
  const file = pdf(`E2E full device ${Date.now()}.pdf`);
  const full = watchFull(page);
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.getByText('Continue without an account').click({ timeout: 60_000 });
  await fillStore(page);
  await chooseFileFromHome(page, file);
  await pageShown(page);
  await page.waitForTimeout(1000);
  await fillStore(page);
  await drawLine(page, 0);
  await expect.poll(() => pageLines(page)).toHaveLength(1);
  // Its display copy says the device's own store has the mark, so it can be
  // cleared for room in its turn.
  await expect.poll(() => page.evaluate((key) => localStorage.getItem(key) || '', `cloudRenderAnnotationsByPage_${file.name}-${file.buffer.length}`), { timeout: 20_000 }).toContain('"settled":true');
  await fillStore(page);
  await page.reload({ waitUntil: 'domcontentloaded' });
  const row = page.getByText(file.name, { exact: true }).filter({ visible: true }).first();
  if (!await page.locator(`${PAGE} canvas`).first().isVisible({ timeout: 5000 }).catch(() => false)) {
    await row.click({ timeout: 60_000 });
    const open = page.getByRole('button', { name: 'Open file' });
    if (await open.isVisible({ timeout: 2000 }).catch(() => false)) await open.click();
  }
  await pageShown(page);
  await expect.poll(() => pageLines(page), { timeout: 20_000 }).toHaveLength(1);
  await expectUnsentKept(page);
  expect(full, 'no write was refused for room').toEqual([]);
});
