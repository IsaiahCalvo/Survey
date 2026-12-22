// A document locked or moved to Archive while someone else has it open
// (deep test 2026-11-10, file-model/projects-answers.md Q8): that person is
// told at once, the tools stop, and no mark silently vanishes behind a
// "your changes are safe on this device" light.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import * as Y from 'yjs';
import { E2E_ACCOUNTS, E2E_PROJECT } from './accounts.mjs';
import { adminClient, expect, signIn, test } from './helpers.mjs';

const PAGE = '.survey-pdfjs-page-div[data-page-number="1"]';

async function seedDocument(label) {
  const admin = adminClient();
  const { data } = await admin.auth.admin.listUsers({ perPage: 1000 });
  const ownerId = data.users.find((u) => u.email === E2E_ACCOUNTS.owner.email).id;
  const bytes = fs.readFileSync(path.resolve('debug/fixtures/clickable-link-test.pdf'));
  const id = randomUUID();
  const filePath = `${ownerId}/${id}.pdf`;
  const up = await admin.storage.from('documents').upload(filePath, new Blob([bytes], { type: 'application/pdf' }), { contentType: 'application/pdf', upsert: true });
  if (up.error) throw up.error;
  const name = `E2E ${label} ${Date.now()}.pdf`;
  const doc = await admin.from('documents').insert({
    id, user_id: ownerId, project_id: E2E_PROJECT.id, name, file_path: filePath, file_size: bytes.length, page_count: 1,
  });
  if (doc.error) throw doc.error;
  const editorId = data.users.find((u) => u.email === E2E_ACCOUNTS.editor.email).id;
  const share = await admin.from('document_collaborators').insert({
    document_id: id, user_id: editorId, invited_by: ownerId, role: 'editor', email: E2E_ACCOUNTS.editor.email, status: 'active',
  });
  if (share.error) throw share.error;
  return {
    id,
    name,
    ownerId,
    async update(patch) {
      const { error } = await admin.from('documents').update(patch).eq('id', id);
      if (error) throw error;
    },
    async remove() {
      await admin.from('document_collaborators').delete().eq('document_id', id);
      await admin.from('documents').delete().eq('id', id);
      await admin.storage.from('documents').remove([filePath]);
    },
  };
}

async function openAsEditor(page, name) {
  await signIn(page, E2E_ACCOUNTS.editor);
  await page.getByText(name, { exact: true }).filter({ visible: true }).first().click();
  const openFile = page.getByRole('button', { name: 'Open file' });
  if (await openFile.isVisible().catch(() => false)) await openFile.click();
  await expect(page.locator(`${PAGE} canvas`).first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('button', { name: /^Up to date/ }).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
}

async function drawRect(page, fx, fy) {
  const box = await page.locator(PAGE).boundingBox();
  await page.keyboard.press('r');
  const x = box.x + box.width * fx;
  const y = box.y + box.height * fy;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y + 40, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.press('Escape');
}

test('a lock reaches the other person at once', async ({ page }) => {
  test.setTimeout(150_000);
  const doc = await seedDocument('lock live');
  try {
    await openAsEditor(page, doc.name);
    await doc.update({ locked_at: new Date().toISOString(), locked_by: doc.ownerId });
    const at = Date.now();
    await expect(page.getByText('Document locked.').filter({ visible: true }).first()).toBeVisible({ timeout: 5_000 });
    expect(Date.now() - at).toBeLessThan(5_000);
    await expect.poll(() => page.evaluate(() => document.body.getAttribute('data-readonly'))).toBe('true');
    // It names who locked it, not their raw user id.
    await expect(page.getByText(`by ${E2E_ACCOUNTS.owner.label}`).filter({ visible: true }).first()).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(doc.ownerId)).toHaveCount(0);
  } finally {
    await doc.remove();
  }
});

test('moved to Archive: the other person is told why, and the tools stop', async ({ page }) => {
  test.setTimeout(150_000);
  const doc = await seedDocument('archived live');
  try {
    await openAsEditor(page, doc.name);
    await doc.update({ user_archived_at: new Date().toISOString() });
    await page.waitForTimeout(1_000);
    // The server turns this mark down (the document is only the owner's now).
    await drawRect(page, 0.5, 0.6);
    await expect(page.getByText(/^This document was moved to Archive or deleted/).filter({ visible: true }).first()).toBeVisible({ timeout: 10_000 });
    await expect.poll(() => page.evaluate(() => document.body.getAttribute('data-readonly'))).toBe('true');
    // The sync light tells the truth: not "safe on this device".
    await expect(page.getByRole('button', { name: /^Not saved\./ }).filter({ visible: true }).first()).toBeVisible();
    const body = await page.evaluate(() => document.body.innerText);
    expect(body).not.toMatch(/safe on this device/i);

    // The owner restores it: the tools come back without closing the tab,
    // and the next mark saves.
    await doc.update({ user_archived_at: null });
    await expect.poll(() => page.evaluate(() => document.body.getAttribute('data-readonly')), { timeout: 10_000 }).toBeNull();
    await expect(page.getByText(/^This document was moved to Archive or deleted/).filter({ visible: true })).toHaveCount(0, { timeout: 5_000 });
    await drawRect(page, 0.3, 0.75);
    await expect(page.getByRole('button', { name: /^Up to date/ }).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
    const { count } = await adminClient().from('annotation_updates').select('*', { count: 'exact', head: true }).eq('document_id', doc.id);
    expect(count).toBeGreaterThan(0);
  } finally {
    await doc.remove();
  }
});

test('the owner\'s other window is told at once when the document goes to Archive, and freed by Undo', async ({ page }) => {
  test.setTimeout(150_000);
  const doc = await seedDocument('archived owner window');
  try {
    await signIn(page, E2E_ACCOUNTS.owner);
    await page.getByText(doc.name, { exact: true }).filter({ visible: true }).first().click();
    const openFile = page.getByRole('button', { name: 'Open file' });
    if (await openFile.isVisible().catch(() => false)) await openFile.click();
    await expect(page.locator(`${PAGE} canvas`).first()).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole('button', { name: /^Up to date/ }).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });

    await doc.update({ user_archived_at: new Date().toISOString() });
    await expect(page.getByText(/^This document was moved to Archive\. Restore it/).filter({ visible: true }).first()).toBeVisible({ timeout: 5_000 });
    await expect.poll(() => page.evaluate(() => document.body.getAttribute('data-readonly'))).toBe('true');

    // Undo (restore from Archive) frees the tools again.
    await doc.update({ user_archived_at: null });
    await expect.poll(() => page.evaluate(() => document.body.getAttribute('data-readonly')), { timeout: 10_000 }).toBeNull();
    await expect(page.getByText(/^This document was moved to Archive\. Restore it/).filter({ visible: true })).toHaveCount(0, { timeout: 5_000 });
  } finally {
    await doc.remove();
  }
});

// Round 5 #19 has two paths since the role is polled live (every 5 s):
// - the demotion reaches the screen first: View-only, and a draw is blocked
//   before it is sent;
// - the client still holds the old role when it writes: the server refuses
//   the write, and once the role is known there is no lasting error, even
//   after reload (#1704).
const updateCount = async (documentId) => {
  const { count, error } = await adminClient().from('annotation_updates').select('*', { count: 'exact', head: true }).eq('document_id', documentId);
  if (error) throw error;
  return count;
};

// The server's saved Yjs state for a document: its snapshot, then every WAL
// update in order (paged past PostgREST's 1,000-row cap), as one update (null
// when nothing is saved yet). Snapshot and WAL are two reads, so the snapshot
// is read again after the WAL: if a compaction moved it in between, the reads
// start over.
const savedDocState = async (documentId) => {
  const admin = adminClient();
  const bytesOf = (value) => new Uint8Array(Buffer.from(String(value || '').replace(/^\\x/, ''), 'hex'));
  const readSnapshot = async () => {
    const snap = await admin.from('annotation_snapshots').select('snapshot, encoding_version, at_seq, updated_at').eq('document_id', documentId).maybeSingle();
    if (snap.error) throw snap.error;
    return snap.data;
  };
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const snapshot = await readSnapshot();
    // Paged by seq (seq > the last one read), not by offset, so a pruned
    // prefix can't shift a row out of the window.
    const rows = [];
    let last = -1;
    for (;;) {
      const page = await admin.from('annotation_updates').select('seq, data').eq('document_id', documentId)
        .gt('seq', last).order('seq', { ascending: true }).limit(1000);
      if (page.error) throw page.error;
      rows.push(...(page.data || []));
      if (page.data?.length) last = page.data[page.data.length - 1].seq;
      if (!page.data || page.data.length < 1000) break;
    }
    const again = await readSnapshot();
    if ((snapshot?.at_seq ?? null) !== (again?.at_seq ?? null) || (snapshot?.updated_at ?? null) !== (again?.updated_at ?? null)) continue;
    // A row that landed after the short final page: read again.
    const tail = await admin.from('annotation_updates').select('seq').eq('document_id', documentId).gt('seq', last).limit(1);
    if (tail.error) throw tail.error;
    if (tail.data?.length) continue;
    const doc = new Y.Doc();
    if (snapshot) {
      const raw = bytesOf(snapshot.snapshot);
      Y.applyUpdate(doc, snapshot.encoding_version === 2 ? new Uint8Array(gunzipSync(raw)) : raw);
    }
    for (const row of rows) Y.applyUpdate(doc, bytesOf(row.data));
    if (doc.store.pendingStructs || doc.store.pendingDs) throw new Error('the saved snapshot and WAL do not replay on their own');
    return snapshot || rows.length ? Y.encodeStateAsUpdate(doc) : null;
  }
  throw new Error('the saved state kept changing while it was read');
};

test('made a Viewer while the document is open: View-only, and a draw adds nothing (round 5 #19)', async ({ page }) => {
  test.setTimeout(180_000);
  const doc = await seedDocument('made viewer live');
  const admin = adminClient();
  try {
    await openAsEditor(page, doc.name);
    const before = await updateCount(doc.id);
    const demote = await admin.from('document_collaborators').update({ role: 'viewer' }).eq('document_id', doc.id).eq('role', 'editor').select('id');
    if (demote.error) throw demote.error;
    await expect(page.getByText('View-only access').filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => page.evaluate(() => document.body.getAttribute('data-readonly'))).toBe('true');
    await drawRect(page, 0.5, 0.6);
    await page.waitForTimeout(3_000);
    expect(await updateCount(doc.id)).toBe(before);
    await expect(page.getByText(/You can no longer edit this document/).filter({ visible: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Not saved/ }).filter({ visible: true })).toHaveCount(0);
  } finally {
    await doc.remove();
  }
});

test('made a Viewer after a refused change: no lasting error, even after reload (round 5 #19)', async ({ page }) => {
  test.setTimeout(180_000);
  const doc = await seedDocument('made viewer');
  const admin = adminClient();
  const roleCheck = '**/rest/v1/rpc/get_my_document_role*';
  // The app's own snapshot save (store_annotation_snapshot) runs on its own
  // timer. If one lands after the demote it is refused first, sync stops,
  // and the rectangle is never sent as an append (#2293, 3 of 21 runs). So
  // snapshot saves are tracked from the start, and from just before the
  // demote until the refused append is proved, new ones are held back.
  const snapshotRoute = '**/rest/v1/rpc/store_annotation_snapshot*';
  const isSnapshot = (req) => new URL(req.url()).pathname === '/rest/v1/rpc/store_annotation_snapshot';
  const snapshotsOut = new Set();
  const snapshotsHeld = new Set();
  const onSnapshotSent = (req) => { if (isSnapshot(req)) snapshotsOut.add(req); };
  const onSnapshotDone = (req) => { snapshotsOut.delete(req); };
  let releaseSnapshots = () => {};
  page.on('request', onSnapshotSent);
  page.on('requestfinished', onSnapshotDone);
  page.on('requestfailed', onSnapshotDone);
  try {
    await openAsEditor(page, doc.name);
    const before = await updateCount(doc.id);
    // Hold the role check at Editor, so this client writes as an Editor and
    // the server is the one to refuse it.
    await page.route(roleCheck, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '"editor"' }));
    // Hold new snapshot saves, then wait until every one still out is a
    // held one (any sent before the hold has had its answer).
    const snapshotGate = new Promise((resolve) => { releaseSnapshots = resolve; });
    await page.route(snapshotRoute, async (route) => {
      snapshotsHeld.add(route.request());
      await snapshotGate;
      await route.fallback().catch(() => {});
    });
    await expect.poll(() => [...snapshotsOut].every((req) => snapshotsHeld.has(req)), { timeout: 30_000 }).toBe(true);
    const demote = await admin.from('document_collaborators').update({ role: 'viewer' }).eq('document_id', doc.id).eq('role', 'editor').select('id');
    if (demote.error) throw demote.error;
    // Ask for a role check now (the client re-checks on window focus) rather
    // than waiting on its 5 s timer, and wait for the document to report the
    // check THIS focus event started: YDocProvider mints a number for each
    // focus event (focusEventRoleToken, never reused, written back onto the
    // event as surveyRoleRefreshToken), hands it to the read as its token,
    // and documentRole.js reports it back
    // (DOCUMENT_ROLE_SETTLED_EVENT) after the answer is applied. If a newer
    // check overtook it, wait for that newer one too: the document acts on
    // the newest. Either way the role it now draws with must be Editor. The
    // listener goes in before the focus, inside the try, and comes off in
    // its finally.
    let settled;
    try {
      await page.evaluate((docId) => {
        const seen = [];
        const onSettled = (event) => { if (event.detail?.docId === docId) seen.push(event.detail); };
        window.__e2eRoleSettled = { seen, onSettled, token: null };
        window.addEventListener('survey:document-role-settled', onSettled);
        const focus = new Event('focus');
        window.dispatchEvent(focus);
        window.__e2eRoleSettled.token = focus.surveyRoleRefreshToken ?? null;
        if (window.__e2eRoleSettled.token == null) throw new Error('the focus event carried no role token');
      }, doc.id);
      settled = await page.waitForFunction(() => {
        const box = window.__e2eRoleSettled;
        const focusRead = box.seen.find((s) => s.reason === 'focus' && s.token === box.token);
        if (!focusRead) return null;
        const applied = focusRead.current ? focusRead : box.seen.find((s) => s.current && s.request > focusRead.request);
        return applied ? { focusRead, applied } : null;
      }, null, { timeout: 15_000, polling: 50 }).then((handle) => handle.jsonValue());
    } finally {
      await page.evaluate(() => {
        const box = window.__e2eRoleSettled;
        if (box) window.removeEventListener('survey:document-role-settled', box.onSettled);
      }).catch(() => {});
    }
    expect(settled.focusRead.answer).toBe('editor');
    expect(settled.applied.role).toBe('editor');

    // Draw at once (the list metadata write on its own timer is refused too
    // once the server has the Viewer, and that stops the sync). The proof the
    // server refused THIS rectangle: a 403 on a WAL append for this document,
    // sent by this page after the pointer went down, whose Yjs update (one
    // Yjs client only), applied to a scratch Y.Doc holding the server's saved
    // snapshot and WAL, adds a marks entry (MARKS_MAP in
    // annotationMarkStore.js) that is the rectangle drawn here: a drawn Rect
    // (not one read from the PDF) on page 1, at the spot and size of the drag
    // (its stroke saved inside the drag, to 2 pt), created strictly after the
    // page's own pointerdown. A queued or recovered write of any other mark
    // fails that, wherever it comes from.
    // Writer: the page listener sees this page's requests only, and the
    // browser context holds this one page for the whole draw (checked), so no
    // other tab sharing annoClientId can send one. p_client_id must be the
    // full writer id of the page's one live sync handle for this document
    // (annotationDocSync.js keeps its handles on
    // globalThis.__annotationDocSyncActiveStates__), the same before and
    // after the draw.
    // Out of scope here: an append lost in transit whose repair snapshot is
    // the refused write. This case pins the refused WAL append (#1704).
    // Every refused append is judged on its own, and every one that does not
    // prove it is named with its reason if nothing does.
    const serverState = await savedDocState(doc.id);
    const pageClientId = await page.evaluate(() => localStorage.getItem('annoClientId'));
    expect(pageClientId).toBeTruthy();
    const sentAfterPointerDown = new Set();
    const refusedAppends = [];
    // The page's one live sync handle for this document, read from the
    // handles annotationDocSync.js keeps on globalThis by document id.
    const handleWriters = () => page.evaluate((docId) => (
      [...(globalThis.__annotationDocSyncActiveStates__?.get(docId) || [])].map((state) => state.writerId)
    ), doc.id);
    const writersAtStart = await handleWriters();
    expect(writersAtStart, 'one live sync handle for the document').toHaveLength(1);
    const pageWriter = writersAtStart[0];
    expect(pageWriter.startsWith(`${pageClientId}:`)).toBe(true);
    const writerOk = (writer) => writer === pageWriter;
    const onRequest = (req) => sentAfterPointerDown.add(req);
    const onResponse = (res) => {
      if (res.status() !== 403 || !sentAfterPointerDown.has(res.request())) return;
      if (new URL(res.url()).pathname !== '/rest/v1/rpc/append_annotation_update') return;
      let body;
      try {
        body = JSON.parse(res.request().postData() || '');
      } catch (error) {
        refusedAppends.push({ why: `request body is not JSON (${error.message})` });
        return;
      }
      const writer = String(body?.p_client_id || '');
      if (body?.p_document_id !== doc.id) return;
      if (!writerOk(writer)) {
        refusedAppends.push({ why: `writer ${writer || '(none)'} is not this page` });
        return;
      }
      refusedAppends.push({ update: new Uint8Array(Buffer.from(String(body.p_data || '').replace(/^\\x/, ''), 'hex')) });
    };
    // The drag below, in PDF points. The fixture's page is 612 x 792.
    const PAGE_PT = { width: 612, height: 792 };
    let drawn = null;
    const isDrawnRect = (entry) => {
      const o = entry?.o || {};
      if (entry?.p !== 1 || String(o.type || '').toLowerCase() !== 'rect' || o.isPdfImported) return 'not a drawn Rect on page 1';
      // A drawn box saves its stroke inside the drag: left and top move in
      // by half the stroke, width and height shrink by the whole stroke.
      // Then 2 pt for rounding.
      const sw = Number(o.strokeWidth) || 0;
      const near = (a, b) => Number.isFinite(a) && Math.abs(a - b) <= 2;
      if (!near(o.left, drawn.left + sw / 2) || !near(o.top, drawn.top + sw / 2) || !near(o.width, drawn.width - sw) || !near(o.height, drawn.height - sw)) {
        return `a Rect at ${[o.left, o.top, o.width, o.height].map(Number).map((n) => n.toFixed(1)).join(', ')}, not the drag`;
      }
      const created = Date.parse(o.meta?.createdAt || '');
      if (!(created > drawn.at)) return `a Rect created before the pointer went down (${o.meta?.createdAt || 'no time'})`;
      return null;
    };
    const judge = ({ update, why }) => {
      if (!update) return { addsMark: false, why };
      try {
        const structs = Y.decodeUpdate(update).structs.filter((struct) => struct.constructor?.name !== 'Skip');
        const clients = new Set(structs.map((struct) => struct.id.client));
        if (clients.size !== 1) return { addsMark: false, why: `items from ${clients.size} Yjs clients` };
        const scratch = new Y.Doc();
        if (serverState) Y.applyUpdate(scratch, serverState);
        const marks = scratch.getMap('marks');
        const before = new Set(marks.keys());
        Y.applyUpdate(scratch, update);
        if (scratch.store.pendingStructs || scratch.store.pendingDs) return { addsMark: false, why: 'needs Yjs state the saved snapshot and WAL do not have' };
        const added = [...marks.keys()].filter((key) => !before.has(key));
        if (!added.length) return { addsMark: false, why: 'adds no mark' };
        const misses = [];
        for (const key of added) {
          const miss = isDrawnRect(marks.get(key)?.toJSON?.());
          if (!miss) return { addsMark: true, why: null };
          misses.push(`${key}: ${miss}`);
        }
        return { addsMark: false, why: `adds ${misses.join(', ')}` };
      } catch (error) {
        return { addsMark: false, why: `does not decode (${error.message})` };
      }
    };
    const extraPages = [];
    const onPage = (other) => extraPages.push(other);
    page.context().on('page', onPage);
    page.on('response', onResponse);
    try {
      expect(page.context().pages()).toEqual([page]);
      const box = await page.locator(PAGE).boundingBox();
      expect(Math.abs(box.width / box.height - PAGE_PT.width / PAGE_PT.height)).toBeLessThan(0.01);
      const ptPerPx = PAGE_PT.width / box.width;
      await page.keyboard.press('r');
      const x = box.x + box.width * 0.5;
      const y = box.y + box.height * 0.6;
      await page.mouse.move(x, y);
      // The page notes the time in its own pointerdown, before the app's
      // handlers run (capture on window), and lets the clock tick past it,
      // so anything the app makes for this draw is stamped strictly later.
      await page.evaluate(() => {
        window.__e2ePointerDownAt = null;
        window.addEventListener('pointerdown', () => {
          const at = Date.now();
          while (Date.now() <= at) { /* let the millisecond pass */ }
          window.__e2ePointerDownAt = at;
        }, { capture: true, once: true });
      });
      page.on('request', onRequest);
      await page.mouse.down();
      const downAt = await page.evaluate(() => window.__e2ePointerDownAt);
      expect(downAt, 'the page saw the pointer go down').toEqual(expect.any(Number));
      drawn = { left: PAGE_PT.width * 0.5, top: PAGE_PT.height * 0.6, width: 60 * ptPerPx, height: 40 * ptPerPx, at: downAt };
      await page.mouse.move(x + 60, y + 40, { steps: 6 });
      await page.mouse.up();
      await page.keyboard.press('Escape');
      let verdicts = [];
      await expect.poll(() => {
        verdicts = refusedAppends.map(judge);
        return verdicts.some((verdict) => verdict.addsMark);
      }, { timeout: 30_000 }).toBe(true).catch((error) => {
        const reasons = verdicts.map((verdict) => verdict.why).join('; ') || 'none sent';
        throw new Error(`no refused append from this page adds the drawn rectangle (${refusedAppends.length} refused: ${reasons})`, { cause: error });
      });
      expect(extraPages, 'no other tab opened while the rectangle was drawn').toEqual([]);
      expect(await handleWriters(), 'the same one sync handle after the draw').toEqual([pageWriter]);
    } finally {
      releaseSnapshots();
      await page.unroute(snapshotRoute).catch(() => {});
      page.off('request', onRequest);
      page.off('response', onResponse);
      page.context().off('page', onPage);
    }
    // Still Editor on this client (no View-only), and the refusal is said.
    await expect(page.getByText('View-only access').filter({ visible: true })).toHaveCount(0);
    await expect(page.getByText('You can no longer edit this document. Your last change was not saved.').filter({ visible: true }).first()).toBeVisible({ timeout: 15_000 });

    // The role check reports Viewer again: View-only, and no lasting error.
    await page.unroute(roleCheck);
    await expect(page.getByText('View-only access').filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('button', { name: /^Up to date/ }).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/You can no longer edit this document/).filter({ visible: true })).toHaveCount(0, { timeout: 10_000 });
    await expect(page.getByRole('button', { name: /^Not saved/ }).filter({ visible: true })).toHaveCount(0);
    expect(await updateCount(doc.id)).toBe(before);

    await page.reload();
    await expect(page.locator(`${PAGE} canvas`).first()).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText('View-only access').filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('button', { name: /^Up to date/ }).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(3_000);
    await expect(page.getByText(/You can no longer edit this document/).filter({ visible: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Not saved/ }).filter({ visible: true })).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => document.body.getAttribute('data-readonly'))).toBe('true');
    expect(await updateCount(doc.id)).toBe(before);
  } finally {
    releaseSnapshots();
    await page.unroute(snapshotRoute).catch(() => {});
    page.off('request', onSnapshotSent);
    page.off('requestfinished', onSnapshotDone);
    page.off('requestfailed', onSnapshotDone);
    await page.unroute(roleCheck).catch(() => {});
    await doc.remove();
  }
});
