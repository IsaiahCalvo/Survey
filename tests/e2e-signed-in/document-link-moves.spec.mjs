// KAL-1055: a link to a drawing (a mail, a printed page, Walkthru's and Plot's
// lists) keeps the id it was made with. It opens the version in use, follows
// the drawing to another project, and says so when it is in Archive or gone.
import { randomUUID } from 'node:crypto';
import { PDFDocument } from 'pdf-lib';
import { E2E_ACCOUNTS, E2E_PROJECT } from './accounts.mjs';
import { must } from './accountFixtures.mjs';
import { adminClient, apiClientFor, expect, signIn, test } from './helpers.mjs';

const PAGE = '[data-viewer-tab]:not([data-tab-behind]) .survey-pdfjs-page-div[data-page-number="1"]';
const front = (page, name) => page.locator('[aria-current="page"]').filter({ hasText: name });
const toast = (page, words) => page.getByText(words);

test('a link finds a drawing that got a new version, moved, went to Archive or is gone', async ({ page }) => {
  test.setTimeout(180_000);
  const admin = adminClient();
  const owner = await apiClientFor(E2E_ACCOUNTS.owner);
  const editor = await apiClientFor(E2E_ACCOUNTS.editor);
  const ownerId = (await owner.auth.getUser()).data.user.id;
  const editorId = (await editor.auth.getUser()).data.user.id;
  const made = [];
  const drawing = async (label, projectId = E2E_PROJECT.id) => {
    const id = randomUUID();
    const pdf = await PDFDocument.create();
    pdf.addPage([612, 792]);
    const bytes = await pdf.save();
    const path = `${ownerId}/${id}.pdf`;
    await must('upload', admin.storage.from('documents').upload(path, new Blob([bytes], { type: 'application/pdf' }), { contentType: 'application/pdf' }));
    const name = `${label} ${id.slice(0, 6)}`;
    await must('row', admin.from('documents').insert({ id, user_id: ownerId, project_id: projectId, name, file_path: path, file_size: bytes.length, page_count: 1 }));
    made.push(id);
    return { id, name };
  };
  const opens = async (address, name) => {
    await page.goto(address);
    await expect(front(page, name)).toBeVisible({ timeout: 30_000 });
    await expect(page.locator(PAGE)).toBeVisible();
    expect(new URL(page.url()).search).toBe('');
  };

  try {
    const first = await drawing('Level 1 old');
    const second = await drawing('Level 1 new');
    await must('new version', admin.from('documents').update({ superseded_by: second.id }).eq('id', first.id));
    const moved = await drawing('Moved plan', null);
    const shelved = await drawing('Shelved plan');
    await must('share', admin.from('document_collaborators').insert({ document_id: shelved.id, user_id: editorId, invited_by: ownerId, role: 'editor', email: E2E_ACCOUNTS.editor.email, status: 'active' }));
    await must('archive', owner.rpc('archive_document', { p_document_id: shelved.id }));

    await signIn(page, E2E_ACCOUNTS.owner);
    await opens(`/?docId=${first.id}`, second.name);
    await opens(`/?project=${E2E_PROJECT.id}&doc=${first.id}`, second.name);
    await opens(`/?project=${E2E_PROJECT.id}&doc=${moved.id}`, moved.name);
    await opens(`/?project=${randomUUID()}&doc=${moved.id}`, moved.name);

    await page.goto(`/?docId=${randomUUID()}`);
    await expect(toast(page, /This document can’t be opened/)).toBeVisible({ timeout: 15_000 });

    await page.goto(`/?project=${E2E_PROJECT.id}&doc=${shelved.id}`);
    await expect(toast(page, `“${shelved.name}” is in Archive.`)).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Restore and open' }).click();
    await expect(front(page, shelved.name)).toBeVisible({ timeout: 30_000 });
    await expect(page.locator(PAGE)).toBeVisible();
    const { data } = await admin.from('documents').select('user_archived_at').eq('id', shelved.id).single();
    expect(data.user_archived_at).toBeNull();
  } finally {
    await admin.from('documents').delete().in('id', made);
  }
});
