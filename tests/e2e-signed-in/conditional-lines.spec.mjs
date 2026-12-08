// Nightly beta 'conditional-lines', kept hidden (owner 2026-10-27: "wire it
// in, hide it"): a checklist line shows only once another line has a
// certain answer, e.g. Address only when Protocol is OSDP.
import zlib from 'node:zlib';
import * as Y from 'yjs';
import { bytesToPgHex } from '../../supabase/functions/_shared/pgBytea.js';
import { E2E_ACCOUNTS, E2E_SURVEY } from './accounts.mjs';
import { adminClient, apiClientFor, expect, signIn, test } from './helpers.mjs';

const [CABLE, FRAME, DOOR] = E2E_SURVEY.checklist;
let original = null;

// Taking the version this spec writes also stores it on the drawing, as the
// template version the drawing keeps (PDFViewer.jsx, surveyTemplateBinding).
// Left there, the specs after this one open an old version and Yes on an
// agent offer says "Survey template updated" (#2293). So the drawing's own
// binding is read first and put back exactly as it was, or removed if it had
// none.
const BINDING = `surveyTemplateBinding:${E2E_SURVEY.templateId}`;
const META_MAP = 'annoMeta'; // annotationDocStore.js
let prior = null;
const hexBytes = (hex) => Buffer.from(String(hex).replace(/^\\x/, ''), 'hex');

// The whole stored doc: the snapshot, then every update after it, a page at
// a time (the API caps one read at 1,000 rows; annotationDocSync.js pages the
// same way). A failed read throws, so it never looks like "key absent".
const UPDATE_PAGE_ROWS = 500;
async function storedDoc() {
  const admin = adminClient();
  const doc = new Y.Doc();
  const { data: snap, error: snapError } = await admin.from('annotation_snapshots').select('snapshot, at_seq, encoding_version').eq('document_id', E2E_SURVEY.documentId).maybeSingle();
  if (snapError) throw snapError;
  let cursor = 0;
  if (snap?.snapshot) {
    let bytes = hexBytes(snap.snapshot);
    if (Number(snap.encoding_version) === 2) bytes = zlib.gunzipSync(bytes);
    Y.applyUpdate(doc, bytes);
    cursor = Number(snap.at_seq) || 0;
  }
  for (;;) {
    const { data: rows, error } = await admin.from('annotation_updates').select('seq, data').eq('document_id', E2E_SURVEY.documentId).gt('seq', cursor).order('seq').limit(UPDATE_PAGE_ROWS);
    if (error) throw error;
    for (const row of rows || []) Y.applyUpdate(doc, hexBytes(row.data));
    if (!rows || rows.length < UPDATE_PAGE_ROWS) break;
    cursor = Number(rows[rows.length - 1].seq);
  }
  return doc;
}

async function restoreBinding() {
  const doc = await storedDoc();
  const meta = doc.getMap(META_MAP);
  const same = prior.had
    ? JSON.stringify(meta.get(BINDING)) === JSON.stringify(prior.value)
    : !meta.has(BINDING);
  if (same) return;
  const before = Y.encodeStateVector(doc);
  doc.transact(() => { if (prior.had) meta.set(BINDING, prior.value); else meta.delete(BINDING); });
  const owner = await apiClientFor(E2E_ACCOUNTS.owner);
  const { error } = await owner.rpc('append_annotation_update', {
    p_document_id: E2E_SURVEY.documentId,
    p_client_id: `e2e-conditional-lines-${Date.now()}`,
    p_client_seq: 1,
    p_data: bytesToPgHex(Y.encodeStateAsUpdate(doc, before)),
  });
  if (error) throw error;
  const after = (await storedDoc()).getMap(META_MAP);
  expect(after.has(BINDING)).toBe(prior.had);
  if (prior.had) expect(after.get(BINDING)).toEqual(prior.value);
}

// Text lines, so the spec can blank its answers again (a pick-one answer
// cannot be cleared, and the specs after this one need D-1-17 blank).
async function writeTemplate(lines) {
  const config = structuredClone(original);
  config.modules[0].categories[0].checklist = lines;
  const { error } = await adminClient().from('templates').update({ config }).eq('id', E2E_SURVEY.templateId);
  if (error) throw error;
}

test.beforeAll(async () => {
  const { data, error } = await adminClient().from('templates').select('config').eq('id', E2E_SURVEY.templateId).single();
  if (error) throw error;
  original = data.config;
  const meta = (await storedDoc()).getMap(META_MAP);
  prior = { had: meta.has(BINDING), value: structuredClone(meta.get(BINDING) ?? null) };
});

// Both clean-up steps run even if the first fails, and either failure fails
// the run, so a half-restored seed is never left behind silently.
test.afterAll(async () => {
  const failures = [];
  if (original) {
    try {
      const { error } = await adminClient().from('templates').update({ config: original }).eq('id', E2E_SURVEY.templateId);
      if (error) throw error;
    } catch (err) { failures.push(err); }
  }
  if (prior) {
    try { await restoreBinding(); } catch (err) { failures.push(err); }
  }
  if (failures.length === 1) throw failures[0];
  if (failures.length > 1) throw new AggregateError(failures, 'conditional-lines clean-up failed twice');
});

async function openSurveyItem(page) {
  await page.getByText(E2E_SURVEY.documentName, { exact: true }).first().click();
  await page.getByRole('button', { name: 'Open file' }).click();
  await page.locator('.survey-pdfjs-page-div[data-page-number="1"]:visible').first().waitFor({ timeout: 60_000 });
  const category = page.getByRole('button', { name: `Show Survey Markers in ${E2E_SURVEY.categoryName}` });
  const latest = page.getByRole('button', { name: 'Use latest version' });
  if (!(await category.isVisible().catch(() => false))) {
    await page.getByRole('button', { name: 'Survey', exact: true }).click();
    const chooser = page.getByText('Choose a survey template', { exact: true });
    await expect(chooser.or(category).or(latest).first()).toBeVisible({ timeout: 30_000 });
    // With no memory on this device, Survey opens the drawing's own template;
    // a newer version of it is asked about first, over the picker.
    await page.getByRole('button', { name: 'Use latest version' }).click({ timeout: 2_000 }).catch(() => {});
    if (await chooser.isVisible()) await page.getByText(E2E_SURVEY.templateName, { exact: true }).last().click();
  }
  // Take the template version this spec just wrote.
  const takeLatest = async () => { if (await latest.waitFor({ timeout: 6_000 }).then(() => true, () => false)) await latest.click(); };
  await takeLatest();
  if (!(await category.isVisible().catch(() => false))) {
    await page.getByRole('button', { name: /^Survey template: .*Switch template$/ }).filter({ visible: true }).first().click();
    await page.getByRole('menuitem', { name: E2E_SURVEY.templateName }).or(page.getByRole('menuitemradio', { name: E2E_SURVEY.templateName })).or(page.getByRole('option', { name: E2E_SURVEY.templateName })).first().click();
    await takeLatest();
  }
  await expect(category).toBeVisible();
  const expand = page.getByRole('button', { name: 'Expand marker details' }).first();
  if (!(await expand.isVisible().catch(() => false))) await category.click();
  await expand.click();
}

const box = (page, line) => page.getByRole('textbox', { name: `${line} answer` });
async function answer(page, line, value) {
  await box(page, line).fill(value);
  await box(page, line).press('Enter');
  await expect(box(page, line)).toHaveValue(value);
}

const CONDITIONAL = [
  { id: CABLE.id, text: CABLE.text, kind: 'text' },
  { id: FRAME.id, text: FRAME.text, kind: 'text', showIf: { itemId: CABLE.id, value: 'OSDP' } },
  { id: DOOR.id, text: DOOR.text, kind: 'text' },
];

test('flag on: the line shows once the line above has its answer, and hides again', async ({ page }) => {
  await writeTemplate(CONDITIONAL);
  await page.addInitScript(() => {
    localStorage.setItem('survey.flag.custom-answers', '1');
    localStorage.setItem('survey.flag.conditional-lines', '1');
  });
  await signIn(page, E2E_ACCOUNTS.owner);
  await openSurveyItem(page);

  await expect(box(page, CABLE.text)).toBeVisible();
  await expect(box(page, FRAME.text)).toHaveCount(0);
  await expect(page.getByText('0/2', { exact: true }).first()).toBeVisible();

  await answer(page, CABLE.text, 'Wiegand');
  await expect(box(page, FRAME.text)).toHaveCount(0);
  await answer(page, CABLE.text, 'OSDP');
  await expect(box(page, FRAME.text)).toBeVisible();
  await expect(page.getByText('1/3', { exact: true }).first()).toBeVisible();
  await page.screenshot({ path: 'test-results/conditional-lines-shown.png' });

  // Blank again: the line hides, and D-1-17 ends blank for the specs after.
  await answer(page, CABLE.text, '');
  await expect(box(page, FRAME.text)).toHaveCount(0);
  await expect(page.getByText('0/2', { exact: true }).first()).toBeVisible();
  await page.waitForTimeout(1500);
});

test('flag off (the default, Nightly too): every line shows, the condition is ignored', async ({ page }) => {
  await writeTemplate(CONDITIONAL);
  await page.addInitScript(() => localStorage.setItem('survey.flag.custom-answers', '1'));
  await signIn(page, E2E_ACCOUNTS.owner);
  await openSurveyItem(page);
  await expect(box(page, FRAME.text)).toBeVisible();
  await expect(page.getByText('0/3', { exact: true }).first()).toBeVisible();
});

test('flag on: the template editor sets and clears a line\'s condition', async ({ page }) => {
  await writeTemplate([
    { id: CABLE.id, text: CABLE.text },
    { id: FRAME.id, text: FRAME.text, kind: 'text' },
    { id: DOOR.id, text: DOOR.text, kind: 'text' },
  ]);
  await page.addInitScript(() => {
    localStorage.setItem('survey.flag.custom-answers', '1');
    localStorage.setItem('survey.flag.conditional-lines', '1');
  });
  await signIn(page, E2E_ACCOUNTS.owner);
  await page.getByRole('tab', { name: /Templates/ }).or(page.getByRole('button', { name: /^Templates$/ })).filter({ visible: true }).first().click();
  await page.getByText(E2E_SURVEY.templateName, { exact: true }).filter({ visible: true }).first().click();
  const category = page.getByRole('button', { name: `Expand ${E2E_SURVEY.categoryName}`, exact: true }).filter({ visible: true }).first();
  const when = page.getByRole('button', { name: `When "${FRAME.text}" shows`, exact: true }).filter({ visible: true }).first();
  if (!(await when.isVisible().catch(() => false))) await category.click();
  await expect(when).toBeVisible({ timeout: 30_000 });
  // The first line has nothing above it to wait on.
  await when.click();
  await page.getByRole('listbox', { name: `When "${FRAME.text}" shows` }).getByRole('option', { name: `When "${CABLE.text}" is N/A` }).click();
  await page.screenshot({ path: 'test-results/conditional-lines-editor.png' });
  await page.getByRole('button', { name: 'Save', exact: true }).filter({ visible: true }).first().click();
  const stored = async () => {
    const { data } = await adminClient().from('templates').select('config').eq('id', E2E_SURVEY.templateId).single();
    return data.config.modules[0].categories[0].checklist[1].showIf ?? null;
  };
  await expect.poll(stored, { timeout: 20_000 }).toEqual({ itemId: CABLE.id, value: 'N/A' });

  await when.click();
  await page.getByRole('listbox', { name: `When "${FRAME.text}" shows` }).getByRole('option', { name: 'Always shown' }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).filter({ visible: true }).first().click();
  await expect.poll(stored, { timeout: 20_000 }).toBe(null);
});
