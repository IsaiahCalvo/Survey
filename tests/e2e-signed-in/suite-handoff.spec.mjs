import { randomUUID } from 'node:crypto';
import JSZip from 'jszip';
import { PDFDocument, rgb } from 'pdf-lib';
import { E2E_ACCOUNTS, E2E_PROJECT } from './accounts.mjs';
import { adminClient, expect, signIn, test } from './helpers.mjs';

const JPG = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAAA//EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAUAQEAAAAAAAAAAAAAAAAAAAAA/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AP//Z', 'base64');

async function plan(walls) {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([1224, 792]);
  for (const [x, y, width, height] of walls) page.drawRectangle({ x, y, width, height, borderWidth: 2, borderColor: rgb(0, 0, 0) });
  return pdf.save();
}

async function jobFile({ id, name, pages, devices, photo, app = 'plot' }) {
  const zip = new JSZip();
  zip.file('package.json', JSON.stringify({
    format: 'kalvoe.job', version: 1, sourceApp: app, exportedAt: new Date().toISOString(),
    job: { suiteJobId: id, name, source: { app, nativeId: id } },
    pages: pages.map(({ pageId, title, walk }) => ({ pageId, file: `pages/${pageId}.pdf`, pageIndex: 0, widthPt: 1224, heightPt: 792, floor: pageId.slice(-1), title, ...(walk ? { plan: { walk } } : {}), source: { app, nativeId: `${id}:${pageId}` } })),
    items: devices.map((device) => ({ suiteId: device.id, tag: device.tag, library: { categoryName: 'Door' }, pageId: device.pageId, position: { x: device.x, y: device.y }, floor: device.pageId.slice(-1), mediaIds: device.photo ? [photo] : [], source: { app, nativeId: device.id, version: 1 } })),
    annotations: [],
    media: devices.filter((device) => device.photo).map((device) => ({ mediaId: photo, kind: 'photo', file: `media/${photo}.jpg`, capturedAt: '2026-12-01T10:04:00.000Z', suiteId: device.id, source: { app, nativeId: photo } })),
  }));
  zip.file('library.json', JSON.stringify([{ entryId: 'plot-category:Door', kind: 'category', name: 'Door', scope: 'mine' }]));
  for (const page of pages) zip.file(`pages/${page.pageId}.pdf`, page.bytes);
  if (photo) zip.file(`media/${photo}.jpg`, JPG);
  return { name: `${name}.kvjob`, mimeType: 'application/zip', buffer: await zip.generateAsync({ type: 'nodebuffer' }) };
}

const toProject = async (page) => {
  await page.getByRole('button', { name: 'Projects', exact: true }).filter({ visible: true }).first().click();
  await page.getByText(E2E_PROJECT.name, { exact: true }).filter({ visible: true }).first().click();
};

async function addJob(page, file, said) {
  await toProject(page);
  await page.getByRole('button', { name: 'New / Import' }).filter({ visible: true }).last().click();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Choose a file', exact: true }).click()]);
  await chooser.setFiles(file);
  await expect(page.getByText(said).filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 });
}

// One device's line in the Survey panel, opened to its checklist.
const showDevice = async (page, tag) => {
  const show = page.getByRole('button', { name: 'Show Survey Markers in Door' });
  const row = page.locator('.survey-rail__marker-line').filter({ has: page.locator(`input[value="${tag}"]`) });
  if (!await row.isVisible().catch(() => false) && await show.isVisible().catch(() => false)) await show.click();
  await row.getByRole('button', { name: 'Expand marker details' }).click();
  return page.getByRole('group', { name: 'Cables Pulled' });
};
// A dot is drawn as a very short line, which a browser counts as having no height, so it is counted, not looked for as visible.
const devicesShown = (page) => page.locator('[data-viewer-tab]:not([data-tab-behind]) [data-overlay-page="1"] [data-survey-marker-id]');
const openDrawing = async (page, name) => {
  await page.getByText(name, { exact: true }).filter({ visible: true }).first().dblclick();
  await expect(page.locator('.survey-pdfjs-page-div[data-page-number="1"]:visible').first()).toBeVisible({ timeout: 60_000 });
};

test('one job, sent again by another person in the Project', async ({ browser }) => {
  test.setTimeout(240_000);
  const admin = adminClient();
  const id = randomUUID();
  const name = `Tower ${id.slice(0, 6)}`;
  const photo = randomUUID();
  const devices = [
    { id: randomUUID(), tag: 'D-1-01', pageId: 'P01', x: 0.3, y: 0.4, photo: true },
    { id: randomUUID(), tag: 'D-1-02', pageId: 'P01', x: 0.6, y: 0.4 },
    { id: randomUUID(), tag: 'D-2-01', pageId: 'P02', x: 0.5, y: 0.5 },
  ];
  const pages = [{ pageId: 'P01', title: 'First Floor', bytes: await plan([[100, 100, 800, 500]]) }, { pageId: 'P02', title: 'Second Floor', bytes: await plan([[100, 100, 900, 500]]) }];
  const rows = async () => (await admin.from('documents').select('id, name, user_id, superseded_by').like('name', `${name}%`)).data;
  const enter = async (who) => {
    const page = await (await browser.newContext()).newPage();
    // On for everyone on the live app; a fresh test database has it off.
    await page.addInitScript(() => localStorage.setItem('survey.flag.document-versions', '1'));
    await signIn(page, E2E_ACCOUNTS[who]);
    return page;
  };
  try {
    const [owner, editor] = await Promise.all([enter('owner'), enter('editor')]);
    await addJob(owner, await jobFile({ id, name, pages, devices, photo }), '3 devices added with the E2E Doors template.');
    // The devices show at once: a drawing just brought in opens with Survey on.
    await openDrawing(owner, `${name} - First Floor.pdf`);
    await expect(devicesShown(owner)).toHaveCount(2, { timeout: 30_000 });
    const answer = await showDevice(owner, 'D-1-01');
    const saved = async () => (await admin.from('annotation_updates').select('seq').in('document_id', (await rows()).map((row) => row.id))).data?.length ?? 0;
    const before = await saved();
    await answer.getByRole('button', { name: 'Y', exact: true }).click();
    await expect.poll(saved, { timeout: 30_000 }).toBeGreaterThan(before);

    const again = [{ ...devices[0], tag: 'D-1-01A' }, devices[1], devices[2], { id: randomUUID(), tag: 'D-1-03', pageId: 'P01', x: 0.4, y: 0.7 }];
    await addJob(editor, await jobFile({ id, name, pages: [{ ...pages[0], bytes: await plan([[100, 100, 800, 500], [300, 200, 100, 100]]) }, pages[1]], devices: again, photo }), '1 drawing updated');
    const now = await rows();
    expect(now).toHaveLength(3);
    expect(now.filter((row) => !row.superseded_by).map((row) => row.name).sort()).toEqual([`${name} - First Floor.pdf`, `${name} - Second Floor.pdf`]);
    await openDrawing(editor, `${name} - First Floor.pdf`);
    await expect(devicesShown(editor)).toHaveCount(3, { timeout: 30_000 });
    const kept = await showDevice(editor, 'D-1-01A');
    await expect(kept.getByRole('button', { name: 'Y', exact: true })).toHaveAttribute('aria-pressed', 'true');

    // The first person still has the old copy open: they are told, and one press takes them to the new one.
    const older = owner.getByRole('button', { name: 'Open current version' }).filter({ visible: true });
    await expect(older).toBeVisible({ timeout: 60_000 });
    await older.click();
    await expect(devicesShown(owner)).toHaveCount(3, { timeout: 30_000 });
  } finally {
    await admin.from('documents').delete().like('name', `${name}%`);
  }
});

// The walk's plan sits half as big inside Plot's title block. Where a comment was on the plan, it still is.
test('page comments follow the plan from the walk’s drawing to the Plot sheet', async ({ browser }) => {
  test.setTimeout(240_000);
  const admin = adminClient();
  const name = `Clinic ${randomUUID().slice(0, 6)}`;
  const [walkId, jobId] = [randomUUID(), randomUUID()];
  const devices = [{ id: randomUUID(), tag: 'D-1-01', pageId: 'P01', x: 0.3, y: 0.4 }, { id: randomUUID(), tag: 'D-1-02', pageId: 'P01', x: 0.6, y: 0.4 }];
  const box = { x: 0.1, y: 0.25, width: 0.5, height: 0.5 };
  const placed = devices.map((device) => ({ ...device, x: box.x + device.x * box.width, y: box.y + device.y * box.height }));
  const rows = async () => (await admin.from('documents').select('id, name, user_id, superseded_by').like('name', `${name}%`)).data;
  const comments = async (documentId) => (await admin.from('mark_comments').select('body, page_number, pin_x, pin_y, thread_id').eq('document_id', documentId).order('body')).data;
  try {
    const page = await (await browser.newContext()).newPage();
    await page.addInitScript(() => { localStorage.setItem('survey.flag.document-versions', '1'); localStorage.setItem('survey.flag.mark-comments', '1'); });
    await signIn(page, E2E_ACCOUNTS.owner);
    await addJob(page, await jobFile({ app: 'walkthru', id: walkId, name, devices, pages: [{ pageId: 'P01', title: 'First Floor', bytes: await plan([[100, 100, 800, 500]]) }] }), '2 devices added with the E2E Doors template.');
    const [walked] = await rows();
    const thread = { document_id: walked.id, page_number: 1, author_id: walked.user_id };
    const { data: [start], error } = await admin.from('mark_comments').insert({ ...thread, body: 'Door sticks', pin_kind: 'comment', pin_x: 400, pin_y: 200 }).select('id');
    expect(error).toBeNull();
    expect((await admin.from('mark_comments').insert({ ...thread, body: 'Seen it', thread_id: start.id })).error).toBeNull();

    const sheet = { pageId: 'P01', title: 'First Floor', walk: { page: 'walkthru:first', box, widthPt: 1224, heightPt: 792 }, bytes: await plan([[222, 248, 400, 250]]) };
    await addJob(page, await jobFile({ id: jobId, name, pages: [sheet], devices: placed }), '1 drawing updated');
    const now = await rows();
    const [current] = now.filter((row) => !row.superseded_by);
    expect(now.map((row) => row.superseded_by)).toContain(current.id);
    await expect.poll(async () => (await comments(current.id)).length, { timeout: 30_000 }).toBe(2);
    const [door, reply] = await comments(current.id);
    expect([door.body, door.page_number, Math.round(door.pin_x * 10) / 10, Math.round(door.pin_y * 10) / 10]).toEqual(['Door sticks', 1, 322.4, 298]);
    expect([reply.body, Boolean(reply.thread_id)]).toEqual(['Seen it', true]);
  } finally {
    await admin.from('documents').delete().like('name', `${name}%`);
  }
});
