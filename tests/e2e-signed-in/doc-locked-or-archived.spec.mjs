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
const MARKS = '[data-overlay-page="1"] [data-annotation-id]';

async function seedDocument(label) {
  const admin = adminClient();
  const { data } = await admin.auth.admin.listUsers({ perPage: 200 });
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
    const rows = [];
    for (let from = 0; ; from += 1000) {
      const page = await admin.from('annotation_updates').select('seq, data').eq('document_id', documentId)
        .order('seq', { ascending: true }).range(from, from + 999);
      if (page.error) throw page.error;
      rows.push(...(page.data || []));
      if (!page.data || page.data.length < 1000) break;
    }
    const again = await readSnapshot();
    if ((snapshot?.at_seq ?? null) !== (again?.at_seq ?? null) || (snapshot?.updated_at ?? null) !== (again?.updated_at ?? null)) continue;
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
  try {
    await openAsEditor(page, doc.name);
    const before = await updateCount(doc.id);
    // Hold the role check at Editor, so this client writes as an Editor and
    // the server is the one to refuse it.
    await page.route(roleCheck, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '"editor"' }));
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
    // server refused the MARK: a 403 on this document's WAL append or
    // snapshot, sent after the pointer went down, whose Yjs update, applied
    // to a scratch Y.Doc holding the server's saved state for this document,
    // adds the new mark to the marks map (the root map each mark is kept in by
    // its id, MARKS_MAP in annotationMarkStore.js; so a deletion, a field-only
    // change or the same key in another map does not count). The mark's id is
    // taken from the draw itself: an observer records every new mark page 1
    // shows once the pointer is down, even one rolled back at once.
    const serverState = await savedDocState(doc.id);
    const marksBefore = await page.locator(MARKS).evaluateAll((els) => els.map((el) => el.getAttribute('data-annotation-id')));
    const sentAfterPointerDown = new Set();
    const refusedUpdates = [];
    const onRequest = (req) => sentAfterPointerDown.add(req);
    const onResponse = (res) => {
      if (res.status() !== 403 || !sentAfterPointerDown.has(res.request())) return;
      const path = new URL(res.url()).pathname;
      try {
        const body = JSON.parse(res.request().postData() || '{}');
        if (body.p_document_id !== doc.id) return;
        const hex = (value) => Buffer.from(String(value || '').replace(/^\\x/, ''), 'hex');
        if (path === '/rest/v1/rpc/append_annotation_update') refusedUpdates.push(new Uint8Array(hex(body.p_data)));
        else if (path === '/rest/v1/rpc/store_annotation_snapshot') {
          const bytes = hex(body.p_snapshot);
          refusedUpdates.push(new Uint8Array(body.p_encoding_version === 2 ? gunzipSync(bytes) : bytes));
        }
      } catch { /* not an annotation write body */ }
    };
    // Applied on top of the saved state, the update leaves this mark in the
    // marks map, where the saved state alone did not have it.
    // An update that needs state the scratch doc lacks is not judged: it
    // stops the test with that reason instead of reading as "no mark".
    const addsMark = (update, markIds) => {
      const scratch = new Y.Doc();
      if (serverState) Y.applyUpdate(scratch, serverState);
      const marks = scratch.getMap('marks');
      const had = new Set(markIds.filter((id) => marks.has(id)));
      Y.applyUpdate(scratch, update);
      if (scratch.store.pendingStructs || scratch.store.pendingDs) {
        throw new Error('a refused update needs Yjs state the saved snapshot and WAL do not have');
      }
      return markIds.some((id) => !had.has(id) && marks.has(id));
    };
    page.on('response', onResponse);
    try {
      await page.evaluate(({ before }) => {
        // Records ids only once the pointer is down on the page, and reads
        // each added node at the moment it was added: the parent it went into
        // (record.target) says it is page 1's overlay, so a mark added and
        // taken away again before this callback runs is still counted.
        const known = new Set(before);
        const seen = [];
        let armed = false;
        const onDown = () => { armed = true; };
        window.addEventListener('pointerdown', onDown, { capture: true });
        const onPage = (node) => Boolean(node?.closest?.('[data-overlay-page="1"]'));
        const note = (el, parent) => {
          if (!armed || !(el instanceof Element)) return;
          const found = [];
          if (el.hasAttribute('data-annotation-id') && (onPage(el) || onPage(parent))) found.push(el);
          if (onPage(el) || onPage(parent)) found.push(...el.querySelectorAll('[data-annotation-id]'));
          for (const mark of found) {
            const id = mark.getAttribute('data-annotation-id');
            if (id && !known.has(id)) { known.add(id); seen.push(id); }
          }
        };
        const observer = new MutationObserver((records) => {
          for (const record of records) {
            if (record.type === 'attributes') note(record.target, record.target.parentElement);
            else record.addedNodes.forEach((node) => note(node, record.target));
          }
        });
        observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-annotation-id'] });
        window.__e2eNewMarks = { seen, observer, stop: () => { observer.disconnect(); window.removeEventListener('pointerdown', onDown, { capture: true }); } };
      }, { before: marksBefore });
      const box = await page.locator(PAGE).boundingBox();
      await page.keyboard.press('r');
      const x = box.x + box.width * 0.5;
      const y = box.y + box.height * 0.6;
      await page.mouse.move(x, y);
      page.on('request', onRequest);
      await page.mouse.down();
      await page.mouse.move(x + 60, y + 40, { steps: 6 });
      await page.mouse.up();
      await page.keyboard.press('Escape');
      let markIds = [];
      await expect.poll(async () => {
        markIds = await page.evaluate(() => [...(window.__e2eNewMarks?.seen || [])]);
        return markIds.length;
      }, { timeout: 10_000 }).toBeGreaterThan(0);
      await expect.poll(() => refusedUpdates.some((update) => addsMark(update, markIds)), { timeout: 30_000 }).toBe(true);
    } finally {
      page.off('request', onRequest);
      page.off('response', onResponse);
      await page.evaluate(() => { window.__e2eNewMarks?.stop(); }).catch(() => {});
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
    await page.unroute(roleCheck).catch(() => {});
    await doc.remove();
  }
});
