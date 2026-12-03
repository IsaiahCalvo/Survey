// A reconnect must preserve sheet identity in every window, including a cold open.
import { createHash, randomUUID } from 'node:crypto';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { E2E_ACCOUNTS } from './accounts.mjs';
import { must } from './accountFixtures.mjs';
import { adminClient, apiClientFor, expect, signIn, test } from './helpers.mjs';

const SIZES = [[792, 612], [612, 792], [400, 400], [360, 720]];

async function seedSheet() {
  const admin = adminClient();
  const owner = await apiClientFor(E2E_ACCOUNTS.owner);
  const { data: { user } } = await owner.auth.getUser();
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  SIZES.forEach(([width, height], index) => {
    pdf.addPage([width, height]).drawText(`Sheet ${index + 1}`, { x: 40, y: height - 50, size: 20, font });
  });
  const bytes = Buffer.from(await pdf.save());
  const id = randomUUID();
  const name = `Offline sheet marks ${id.slice(0, 8)}.pdf`;
  const path = `${user.id}/${id}.pdf`;
  const files = admin.storage.from('documents');
  await must('upload', files.upload(path, new Blob([bytes], { type: 'application/pdf' }), { contentType: 'application/pdf' }));
  await must('row', admin.from('documents').insert({
    id, name, user_id: user.id, file_path: path, file_size: bytes.length, page_count: SIZES.length,
    content_sha256: createHash('sha256').update(bytes).digest('hex'),
  }));
  return {
    name,
    remove: async () => {
      await admin.from('documents').delete().eq('id', id);
      await files.remove([path]);
    },
  };
}

const pageDiv = (page, number) => page.locator(`.survey-pdfjs-page-div[data-page-number="${number}"]:visible`).first();

async function showPage(page, number) {
  const sheet = pageDiv(page, number);
  await expect(async () => {
    await sheet.scrollIntoViewIfNeeded({ timeout: 2000 });
    await expect(sheet.locator('canvas').first()).toBeInViewport({ timeout: 2000 });
  }).toPass({ timeout: 30_000 });
  return sheet;
}

async function openSheet(browser, name) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.route(
    (url) => !['data:', 'blob:'].includes(url.protocol) && !['127.0.0.1', 'localhost'].includes(url.hostname),
    (route) => route.abort('blockedbyclient'),
  );
  await context.addInitScript(() => {
    for (const flag of ['offline-docs', 'page-records', 'page-op-sync', 'page-menu-extras']) {
      localStorage.setItem(`survey.flag.${flag}`, '1');
    }
  });
  const page = await context.newPage();
  try {
    await signIn(page, E2E_ACCOUNTS.owner);
    await page.getByText(name, { exact: true }).filter({ visible: true }).first().click();
    await page.getByRole('button', { name: 'Open file', exact: true }).click();
    await showPage(page, 1);
    return { page, context };
  } catch (error) {
    await context.close();
    throw error;
  }
}

async function pageEdit(page, number, action, parent = null) {
  await page.keyboard.press('v');
  const sheet = await showPage(page, number);
  const box = await sheet.boundingBox();
  await page.mouse.click(box.x + box.width * 0.75, box.y + box.height * 0.35, { button: 'right' });
  if (parent) await page.getByRole('menuitem', { name: parent, exact: true }).click();
  await page.getByRole('menuitem', { name: action, exact: true }).click();
}

const idsOf = (page, number) => page.locator(`[data-overlay-page="${number}"] [data-annotation-id]`)
  .evaluateAll((nodes) => [...new Set(nodes.map((node) => node.getAttribute('data-annotation-id')))]
    .filter((id) => id && !id.startsWith('creation-preview')));

async function drawMark(page, number) {
  const sheet = await showPage(page, number);
  const before = new Set(await idsOf(page, number));
  await page.keyboard.press('r');
  const box = await sheet.boundingBox();
  const x = box.x + box.width * 0.3;
  const y = box.y + box.height * 0.35;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y + 40, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await idsOf(page, number)).filter((id) => !before.has(id)).length).toBe(1);
  return (await idsOf(page, number)).find((id) => !before.has(id));
}

async function pageRatio(sheet) {
  const { width, height } = await sheet.boundingBox();
  return Math.round((width / height) * 100);
}

function sourceRatio(source) {
  const [width, height] = SIZES[source - 1];
  return Math.round((width / height) * 100);
}

async function expectMarkOnSheet(page, number, source, id) {
  const sheet = await showPage(page, number);
  await expect.poll(() => pageRatio(sheet)).toBe(sourceRatio(source));
  await expect.poll(() => idsOf(page, number), { timeout: 45_000 }).toContain(id);
}

test('reorder, insert and delete while offline preserve each mark on its original sheet after reconnect', async ({ browser }) => {
  test.setTimeout(210_000);
  const fixture = await seedSheet();
  const windows = [];
  try {
    const a = await openSheet(browser, fixture.name);
    windows.push(a);
    const b = await openSheet(browser, fixture.name);
    windows.push(b);
    const known = await drawMark(a.page, 1);
    await expectMarkOnSheet(b.page, 1, 1, known);
    await b.context.setOffline(true);
    const two = await drawMark(b.page, 2);
    const three = await drawMark(b.page, 3);
    const four = await drawMark(b.page, 4);

    await pageEdit(a.page, 4, 'Move up', 'Copy or move page'); // 1 2 4 3
    await pageEdit(a.page, 3, 'Move up', 'Copy or move page'); // 1 4 2 3
    await pageEdit(a.page, 1, 'Blank page below', 'Insert page'); // 1 blank 4 2 3
    await pageEdit(a.page, 5, 'Delete page'); // 1 blank 4 2
    await pageEdit(a.page, 4, 'Delete page'); // 1 blank 4
    await expect.poll(() => a.page.locator('.survey-pdfjs-page-div:visible').count()).toBe(3);

    await b.context.setOffline(false);
    for (const { page } of [a, b]) {
      await expect.poll(() => page.locator('.survey-pdfjs-page-div:visible').count(), { timeout: 45_000 }).toBe(5);
      await expectMarkOnSheet(page, 1, 1, known);
      await expectMarkOnSheet(page, 3, 4, four);
    }
    const c = await openSheet(browser, fixture.name);
    windows.push(c);

    // Page shapes distinguish the source sheets even when the text layer
    // unmounts. Each mark must occur on exactly one sheet in all windows.
    for (const { page } of [a, b, c]) {
      const result = [];
      for (let number = 1; number <= 5; number += 1) {
        const sheet = await showPage(page, number);
        result.push({ ratio: await pageRatio(sheet), ids: await idsOf(page, number) });
      }
      expect(result[0]).toEqual({ ratio: sourceRatio(1), ids: [known] });
      expect(result[1]).toEqual({ ratio: sourceRatio(1), ids: [] }); // blank sized like sheet 1
      expect(result[2]).toEqual({ ratio: sourceRatio(4), ids: [four] });
      expect(result.slice(3).sort((left, right) => left.ratio - right.ratio)).toEqual([
        { ratio: sourceRatio(2), ids: [two] },
        { ratio: sourceRatio(3), ids: [three] },
      ]);
    }
  } finally {
    await Promise.all(windows.map(({ context }) => context.close()));
    await fixture.remove();
  }
});
