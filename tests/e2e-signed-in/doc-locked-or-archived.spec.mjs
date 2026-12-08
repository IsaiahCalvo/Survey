// A document locked or moved to Archive while someone else has it open
// (deep test 2026-11-10, file-model/projects-answers.md Q8): that person is
// told at once, the tools stop, and no mark silently vanishes behind a
// "your changes are safe on this device" light.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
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
  try {
    await openAsEditor(page, doc.name);
    const before = await updateCount(doc.id);
    // Hold the role check at Editor, so this client writes as an Editor and
    // the server is the one to refuse it.
    const roleCheck = '**/rest/v1/rpc/get_my_document_role*';
    await page.route(roleCheck, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '"editor"' }));
    // The client's role check for this document that the focus event below
    // starts, answered Editor: a reply the client gets while the server
    // already has it as a Viewer. In one step the page's fetch starts marking
    // role checks and the focus event asks for one, so a check already in
    // flight (sent before the demotion) carries no mark and never counts.
    // Armed before the demotion so no reply is missed.
    const MARK = 'x-e2e-role-check';
    const editorReply = page.waitForResponse((res) => {
      if (new URL(res.url()).pathname !== '/rest/v1/rpc/get_my_document_role') return false;
      if (res.request().headers()[MARK] !== 'after-demotion') return false;
      try { return JSON.parse(res.request().postData() || '{}').doc_id === doc.id; } catch { return false; }
    }, { timeout: 15_000 });
    const demote = await admin.from('document_collaborators').update({ role: 'viewer' }).eq('document_id', doc.id).eq('role', 'editor').select('id');
    if (demote.error) throw demote.error;
    // Ask for that role check now (the client re-checks on window focus)
    // rather than waiting on its 5 s timer.
    await page.evaluate((mark) => {
      const plain = window.fetch;
      window.__e2ePlainFetch = plain;
      window.fetch = (input, init = {}) => {
        const url = typeof input === 'string' ? input : (input?.url || String(input));
        if (!url.includes('/rest/v1/rpc/get_my_document_role')) return plain(input, init);
        const headers = new Headers(init.headers || (input instanceof Request ? input.headers : undefined));
        headers.set(mark, 'after-demotion');
        return plain(input, { ...init, headers });
      };
      window.dispatchEvent(new Event('focus'));
    }, MARK);
    // The proof the server refused the mark: a 403 on the mark's own write
    // (its annotation update or the snapshot that carries it) for this
    // document. The mark count RPC writes list metadata on its own timer, so
    // its 403 proves nothing about the mark and is not counted.
    const refused = page.waitForResponse((res) => {
      if (res.status() !== 403) return false;
      const path = new URL(res.url()).pathname;
      if (path !== '/rest/v1/rpc/append_annotation_update' && path !== '/rest/v1/rpc/store_annotation_snapshot') return false;
      try { return JSON.parse(res.request().postData() || '{}').p_document_id === doc.id; } catch { return false; }
    }, { timeout: 30_000 });
    // Draw only once that Editor reply has fully arrived, so the client draws,
    // and says the refusal, as an Editor.
    const reply = await editorReply;
    // Later role checks go out plain again.
    await page.evaluate(() => { if (window.__e2ePlainFetch) window.fetch = window.__e2ePlainFetch; });
    await reply.finished();
    expect(await reply.json()).toBe('editor');
    await drawRect(page, 0.5, 0.6);
    await refused;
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
    await doc.remove();
  }
});
