import { test } from 'node:test';
import assert from 'node:assert/strict';

import { buildScopeImportPlans, scopeKeyFor } from '../buildScopeImportPlans.js';
import { generateRowIdToken } from '../rowIdToken.js';
import { computeRowFingerprints } from '../rowFingerprint.js';
import { buildMarkerIdentityRecord } from '../excelIdentityRecord.js';

const KEY_ID = 'k1';
const SECRET = 'dGVzdC1zZWNyZXQtZm9yLWltcG9ydC1wbGFucw==';
const DOC = 'doc-1:pdf-1';
const MODULE = 'mod-1';
const CATEGORY = 'cat-1';
const SCOPE = `${MODULE}:${CATEGORY}`;
const resolveSecret = (keyId) => (keyId === KEY_ID ? SECRET : null);

const templateToUse = {
  modules: [
    { id: MODULE, categories: [{ id: CATEGORY, checklist: [{ id: 'chk-1', text: 'Locked?' }] }] }
  ]
};

// header + the values a row carries (must fingerprint identically to export)
const headerRow = ['Row ID', 'Changed By', 'Changed Date', 'Item', 'Locked?', 'Entity', 'Notes'];
const rowValuesFor = ({ item, answer = 'Y', entity = 'North', notes = 'ok', changedBy = 'IC', changedDate = '6/8/2026' }) => ({
  changedBy, changedDate, item, entity, notes, answers: { 'chk-1': answer }
});
const excelRowFor = (token, { item, answer = 'Y', entity = 'North', notes = 'ok', changedBy = 'IC', changedDate = '6/8/2026' }) =>
  [token, changedBy, changedDate, item, answer, entity, notes];

async function markerWithRecord(markerId, vals) {
  const record = await buildMarkerIdentityRecord({ values: rowValuesFor(vals), exportId: 'exp-1' });
  return { moduleId: MODULE, categoryId: CATEGORY, name: vals.item, excelSync: record };
}

test('valid in-scope token on its exported marker → match (apply) at the right row index', async () => {
  const token = await generateRowIdToken({ keyId: KEY_ID, secret: SECRET, documentId: DOC, scopeId: SCOPE, markerId: 'm1' });
  const surveyMarkers = { m1: await markerWithRecord('m1', { item: 'Door 12' }) };
  const jsonData = [headerRow, excelRowFor(token, { item: 'Door 12 RENAMED' })]; // rename → still same marker

  const plans = await buildScopeImportPlans({
    worksheetDataList: [{ jsonData, headerRow, matchedCategory: { id: CATEGORY }, matchedModuleId: MODULE }],
    surveyMarkers, templateToUse, documentId: DOC, resolveSecret
  });

  const plan = plans.get(scopeKeyFor(MODULE, CATEGORY));
  assert.ok(plan, 'scope has a plan');
  const decision = plan.byRowIndex.get(1); // Excel data row 1 (jsonData[1])
  assert.equal(decision.decision, 'match');
  assert.equal(decision.action, 'apply');
  assert.equal(decision.markerId, 'm1');
  assert.deepEqual(plan.candidateDeletes, []);
});

test('blank Row ID with no leftover content match → new-row (create)', async () => {
  const surveyMarkers = {}; // nothing stored
  const jsonData = [headerRow, excelRowFor('', { item: 'Brand New' })];

  const plans = await buildScopeImportPlans({
    worksheetDataList: [{ jsonData, headerRow, matchedCategory: { id: CATEGORY }, matchedModuleId: MODULE }],
    surveyMarkers, templateToUse, documentId: DOC, resolveSecret
  });
  const decision = plans.get(scopeKeyFor(MODULE, CATEGORY)).byRowIndex.get(1);
  assert.equal(decision.decision, 'new-row');
  assert.equal(decision.action, 'create');
});

test('blank Row ID matching a stored fingerprint → missing-rowid (apply, recovered)', async () => {
  const surveyMarkers = { m1: await markerWithRecord('m1', { item: 'Door 12' }) };
  // same visible values, but the Row ID cell was cleared by the user
  const jsonData = [headerRow, excelRowFor('', { item: 'Door 12' })];

  const plans = await buildScopeImportPlans({
    worksheetDataList: [{ jsonData, headerRow, matchedCategory: { id: CATEGORY }, matchedModuleId: MODULE }],
    surveyMarkers, templateToUse, documentId: DOC, resolveSecret
  });
  const decision = plans.get(scopeKeyFor(MODULE, CATEGORY)).byRowIndex.get(1);
  assert.equal(decision.decision, 'missing-rowid');
  assert.equal(decision.action, 'apply');
  assert.equal(decision.markerId, 'm1');
});

test('garbage Row ID → malformed-rowid (review, never written)', async () => {
  const surveyMarkers = {};
  const jsonData = [headerRow, excelRowFor('not-a-real-token', { item: 'Weird' })];

  const plans = await buildScopeImportPlans({
    worksheetDataList: [{ jsonData, headerRow, matchedCategory: { id: CATEGORY }, matchedModuleId: MODULE }],
    surveyMarkers, templateToUse, documentId: DOC, resolveSecret
  });
  const decision = plans.get(scopeKeyFor(MODULE, CATEGORY)).byRowIndex.get(1);
  assert.equal(decision.decision, 'malformed-rowid');
  assert.equal(decision.action, 'review');
});

test('stored marker with no row → candidate-delete (review-only, never deleted here)', async () => {
  const token = await generateRowIdToken({ keyId: KEY_ID, secret: SECRET, documentId: DOC, scopeId: SCOPE, markerId: 'm1' });
  const surveyMarkers = {
    m1: await markerWithRecord('m1', { item: 'Door 12' }),
    m2: await markerWithRecord('m2', { item: 'Window 3' }) // exported, but absent from the sheet
  };
  const jsonData = [headerRow, excelRowFor(token, { item: 'Door 12' })];

  const plans = await buildScopeImportPlans({
    worksheetDataList: [{ jsonData, headerRow, matchedCategory: { id: CATEGORY }, matchedModuleId: MODULE }],
    surveyMarkers, templateToUse, documentId: DOC, resolveSecret
  });
  const plan = plans.get(scopeKeyFor(MODULE, CATEGORY));
  assert.deepEqual(plan.candidateDeletes, ['m2']);
});

test('repeated save of one new blank row dedupes: create then recover (no twin)', async () => {
  const ws = (markers) => buildScopeImportPlans({
    worksheetDataList: [{
      jsonData: [headerRow, excelRowFor('', { item: 'Brand New' })],
      headerRow, matchedCategory: { id: CATEGORY }, matchedModuleId: MODULE
    }],
    surveyMarkers: markers, templateToUse, documentId: DOC, resolveSecret
  });

  // Save 1: nothing stored → the blank row is genuinely new, and the decision carries
  // a ready-to-stamp import identity record.
  const plan1 = (await ws({})).get(scopeKeyFor(MODULE, CATEGORY)).byRowIndex.get(1);
  assert.equal(plan1.decision, 'new-row');
  assert.ok(plan1.identityRecord, 'create decision carries an identity record');
  assert.equal(plan1.identityRecord.origin, 'import');

  // The app would create a marker and stamp that record as its excelSync. Simulate it.
  const markers = { m1: { moduleId: MODULE, categoryId: CATEGORY, name: 'Brand New', excelSync: plan1.identityRecord } };

  // Save 2: the SAME blank row now recovers the remembered marker — missing-rowid,
  // apply to m1 — instead of creating a second item.
  const plan2 = (await ws(markers)).get(scopeKeyFor(MODULE, CATEGORY)).byRowIndex.get(1);
  assert.equal(plan2.decision, 'missing-rowid');
  assert.equal(plan2.action, 'apply');
  assert.equal(plan2.markerId, 'm1');
});

test('same field edited on both sides → apply downgraded to conflict review (Amendment #6)', async () => {
  const token = await generateRowIdToken({ keyId: KEY_ID, secret: SECRET, documentId: DOC, scopeId: SCOPE, markerId: 'm1' });
  // Last sync baseline: notes "ok".
  const surveyMarkers = { m1: await markerWithRecord('m1', { item: 'Door 12', notes: 'ok' }) };
  // Excel changed notes to "excel note".
  const jsonData = [headerRow, excelRowFor(token, { item: 'Door 12', notes: 'excel note' })];
  // The app changed the SAME notes field to something different.
  const appValuesByMarkerId = { m1: rowValuesFor({ item: 'Door 12', notes: 'app note' }) };

  const plans = await buildScopeImportPlans({
    worksheetDataList: [{ jsonData, headerRow, matchedCategory: { id: CATEGORY }, matchedModuleId: MODULE }],
    surveyMarkers, templateToUse, documentId: DOC, resolveSecret, appValuesByMarkerId
  });

  const decision = plans.get(scopeKeyFor(MODULE, CATEGORY)).byRowIndex.get(1);
  assert.equal(decision.action, 'review');
  assert.equal(decision.decision, 'conflict');
  assert.deepEqual(decision.conflictFields, ['notes']);
  assert.ok(decision.excelValues, 'incoming Excel values are stashed for "use Excel’s version"');
  assert.equal(decision.excelValues.notes, 'excel note');
});

test('Excel-only change with app unchanged → stays apply (no false conflict)', async () => {
  const token = await generateRowIdToken({ keyId: KEY_ID, secret: SECRET, documentId: DOC, scopeId: SCOPE, markerId: 'm1' });
  const surveyMarkers = { m1: await markerWithRecord('m1', { item: 'Door 12', notes: 'ok' }) };
  const jsonData = [headerRow, excelRowFor(token, { item: 'Door 12', notes: 'excel note' })];
  // App side is identical to the baseline → only Excel moved → no conflict.
  const appValuesByMarkerId = { m1: rowValuesFor({ item: 'Door 12', notes: 'ok' }) };

  const plans = await buildScopeImportPlans({
    worksheetDataList: [{ jsonData, headerRow, matchedCategory: { id: CATEGORY }, matchedModuleId: MODULE }],
    surveyMarkers, templateToUse, documentId: DOC, resolveSecret, appValuesByMarkerId
  });

  const decision = plans.get(scopeKeyFor(MODULE, CATEGORY)).byRowIndex.get(1);
  assert.equal(decision.action, 'apply');
  assert.equal(decision.decision, 'match');
});

test('without current app values, a match is never reclassified (back-compat)', async () => {
  const token = await generateRowIdToken({ keyId: KEY_ID, secret: SECRET, documentId: DOC, scopeId: SCOPE, markerId: 'm1' });
  const surveyMarkers = { m1: await markerWithRecord('m1', { item: 'Door 12', notes: 'ok' }) };
  const jsonData = [headerRow, excelRowFor(token, { item: 'Door 12', notes: 'excel note' })];

  const plans = await buildScopeImportPlans({
    worksheetDataList: [{ jsonData, headerRow, matchedCategory: { id: CATEGORY }, matchedModuleId: MODULE }],
    surveyMarkers, templateToUse, documentId: DOC, resolveSecret // no appValuesByMarkerId
  });

  const decision = plans.get(scopeKeyFor(MODULE, CATEGORY)).byRowIndex.get(1);
  assert.equal(decision.action, 'apply');
});

test('worksheet with no Row ID column is omitted (caller keeps legacy match)', async () => {
  const legacyHeader = ['Changed By', 'Changed Date', 'Item', 'Locked?', 'Entity', 'Notes'];
  const jsonData = [legacyHeader, ['IC', '6/8/2026', 'Door 12', 'Y', 'North', 'ok']];

  const plans = await buildScopeImportPlans({
    worksheetDataList: [{ jsonData, headerRow: legacyHeader, matchedCategory: { id: CATEGORY }, matchedModuleId: MODULE }],
    surveyMarkers: {}, templateToUse, documentId: DOC, resolveSecret
  });
  assert.equal(plans.has(scopeKeyFor(MODULE, CATEGORY)), false);
});

// ── 3-way merge whitelist (excelChangedFields) — Excel may write ONLY what Excel changed ──

test('Excel-only change → apply carries excelChangedFields with exactly that field', async () => {
  const token = await generateRowIdToken({ keyId: KEY_ID, secret: SECRET, documentId: DOC, scopeId: SCOPE, markerId: 'm1' });
  const surveyMarkers = { m1: await markerWithRecord('m1', { item: 'Door 12', notes: 'ok' }) };
  const jsonData = [headerRow, excelRowFor(token, { item: 'Door 12', notes: 'excel note' })];
  const appValuesByMarkerId = { m1: rowValuesFor({ item: 'Door 12', notes: 'ok' }) }; // app untouched

  const plans = await buildScopeImportPlans({
    worksheetDataList: [{ jsonData, headerRow, matchedCategory: { id: CATEGORY }, matchedModuleId: MODULE }],
    surveyMarkers, templateToUse, documentId: DOC, resolveSecret, appValuesByMarkerId
  });

  const decision = plans.get(scopeKeyFor(MODULE, CATEGORY)).byRowIndex.get(1);
  assert.equal(decision.action, 'apply');
  assert.deepEqual(decision.excelChangedFields, ['notes']);
});

test('app-only change → apply carries an EMPTY excelChangedFields (Excel writes nothing back)', async () => {
  const token = await generateRowIdToken({ keyId: KEY_ID, secret: SECRET, documentId: DOC, scopeId: SCOPE, markerId: 'm1' });
  // Baseline notes "ok"; Excel row still says "ok"; the APP changed notes to "app note".
  const surveyMarkers = { m1: await markerWithRecord('m1', { item: 'Door 12', notes: 'ok' }) };
  const jsonData = [headerRow, excelRowFor(token, { item: 'Door 12', notes: 'ok' })];
  const appValuesByMarkerId = { m1: rowValuesFor({ item: 'Door 12', notes: 'app note' }) };

  const plans = await buildScopeImportPlans({
    worksheetDataList: [{ jsonData, headerRow, matchedCategory: { id: CATEGORY }, matchedModuleId: MODULE }],
    surveyMarkers, templateToUse, documentId: DOC, resolveSecret, appValuesByMarkerId
  });

  const decision = plans.get(scopeKeyFor(MODULE, CATEGORY)).byRowIndex.get(1);
  assert.equal(decision.action, 'apply');
  assert.deepEqual(decision.excelChangedFields, [], 'no Excel-side change → nothing may be written');
});

test('both sides changed DIFFERENT fields → clean merge: whitelist holds only Excel\'s field', async () => {
  const token = await generateRowIdToken({ keyId: KEY_ID, secret: SECRET, documentId: DOC, scopeId: SCOPE, markerId: 'm1' });
  // Baseline: notes "ok", answer Y. Excel changed the ANSWER; the app changed the NOTES.
  const surveyMarkers = { m1: await markerWithRecord('m1', { item: 'Door 12', notes: 'ok', answer: 'Y' }) };
  const jsonData = [headerRow, excelRowFor(token, { item: 'Door 12', notes: 'ok', answer: 'N' })];
  const appValuesByMarkerId = { m1: rowValuesFor({ item: 'Door 12', notes: 'app note', answer: 'Y' }) };

  const plans = await buildScopeImportPlans({
    worksheetDataList: [{ jsonData, headerRow, matchedCategory: { id: CATEGORY }, matchedModuleId: MODULE }],
    surveyMarkers, templateToUse, documentId: DOC, resolveSecret, appValuesByMarkerId
  });

  const decision = plans.get(scopeKeyFor(MODULE, CATEGORY)).byRowIndex.get(1);
  assert.equal(decision.action, 'apply', 'disjoint fields merge cleanly, no review');
  assert.deepEqual(decision.excelChangedFields, ['answer:chk-1'], 'app\'s notes edit stays out of the whitelist');
});

test('no baseline / no app values → no whitelist attached (legacy Excel-wins behavior kept)', async () => {
  const token = await generateRowIdToken({ keyId: KEY_ID, secret: SECRET, documentId: DOC, scopeId: SCOPE, markerId: 'm1' });
  const surveyMarkers = { m1: await markerWithRecord('m1', { item: 'Door 12' }) };
  const jsonData = [headerRow, excelRowFor(token, { item: 'Door 12', notes: 'excel note' })];

  const plans = await buildScopeImportPlans({
    worksheetDataList: [{ jsonData, headerRow, matchedCategory: { id: CATEGORY }, matchedModuleId: MODULE }],
    surveyMarkers, templateToUse, documentId: DOC, resolveSecret // no appValuesByMarkerId
  });

  const decision = plans.get(scopeKeyFor(MODULE, CATEGORY)).byRowIndex.get(1);
  assert.equal(decision.action, 'apply');
  assert.equal(decision.excelChangedFields, undefined);
});

test('default logger swallows console.info failures', async () => {
  const prev = console.info;
  console.info = () => { throw new Error('log-boom'); };
  try {
    const token = await generateRowIdToken({ keyId: KEY_ID, secret: SECRET, documentId: DOC, scopeId: SCOPE, markerId: 'm-log' });
    const surveyMarkers = { 'm-log': await markerWithRecord('m-log', { item: 'Door Log' }) };
    const plans = await buildScopeImportPlans({
      worksheetDataList: [{
        jsonData: [headerRow, excelRowFor(token, { item: 'Door Log' })],
        headerRow,
        matchedCategory: { id: CATEGORY },
        matchedModuleId: MODULE,
      }],
      surveyMarkers,
      templateToUse,
      documentId: DOC,
      resolveSecret,
    });
    assert.ok(plans.size >= 1);
  } finally {
    console.info = prev;
  }
});

test('resolveUpdatedCategory falls back when template no longer has the category', async () => {
  const token = await generateRowIdToken({ keyId: KEY_ID, secret: SECRET, documentId: DOC, scopeId: SCOPE, markerId: 'm-gone' });
  const surveyMarkers = { 'm-gone': await markerWithRecord('m-gone', { item: 'Gone Cat' }) };
  const plans = await buildScopeImportPlans({
    worksheetDataList: [{
      jsonData: [headerRow, excelRowFor(token, { item: 'Gone Cat' })],
      headerRow,
      matchedCategory: { id: CATEGORY, checklist: [{ id: 'chk-1', text: 'Locked?' }] },
      matchedModuleId: MODULE,
    }],
    surveyMarkers,
    templateToUse: { modules: [{ id: MODULE, categories: [] }] },
    documentId: DOC,
    resolveSecret,
  });
  assert.ok(plans.size >= 1);
});

test('Notes, Entity and Item columns gone from the sheet → not read, never "cleared" (KAL-971)', async () => {
  const token = await generateRowIdToken({ keyId: KEY_ID, secret: SECRET, documentId: DOC, scopeId: SCOPE, markerId: 'm1' });
  const surveyMarkers = { m1: await markerWithRecord('m1', { item: 'Door 12', notes: 'Was locked' }) };
  const shortHeader = ['Row ID', 'Locked?'];
  const run = (appValues) => buildScopeImportPlans({
    worksheetDataList: [{ jsonData: [shortHeader, [token, 'N']], headerRow: shortHeader, matchedCategory: { id: CATEGORY }, matchedModuleId: MODULE }],
    surveyMarkers, templateToUse, documentId: DOC, resolveSecret, appValuesByMarkerId: appValues
  });

  const server = (await run(null)).get(scopeKeyFor(MODULE, CATEGORY)).byRowIndex.get(1);
  assert.deepEqual(server.changedFields, ['answer:chk-1']);

  // The app changed the note since the last sync: still no conflict with a missing column.
  const local = (await run({ m1: rowValuesFor({ item: 'Door 12', notes: 'Now open' }) }))
    .get(scopeKeyFor(MODULE, CATEGORY)).byRowIndex.get(1);
  assert.equal(local.action, 'apply');
  assert.deepEqual(local.excelChangedFields, ['answer:chk-1']);

  // The last-sync memory of the unread fields stays, so the column coming back is no change.
  const before = surveyMarkers.m1.excelSync.fieldFingerprints;
  const after = server.identityRecord.fieldFingerprints;
  for (const key of ['item', 'entity', 'notes', 'changedBy', 'changedDate']) assert.equal(after[key], before[key]);
  assert.notEqual(after.answers['chk-1'], before.answers['chk-1']);
});

test('a checklist column gone from the sheet → its answers are not read as cleared (KAL-971)', async () => {
  const token = await generateRowIdToken({ keyId: KEY_ID, secret: SECRET, documentId: DOC, scopeId: SCOPE, markerId: 'm1' });
  const surveyMarkers = { m1: await markerWithRecord('m1', { item: 'Door 12' }) };
  const shortHeader = headerRow.filter((h) => h !== 'Locked?');
  const plans = await buildScopeImportPlans({
    worksheetDataList: [{
      jsonData: [shortHeader, [token, 'IC', '6/8/2026', 'Door 12', 'North', 'Changed note']],
      headerRow: shortHeader, matchedCategory: { id: CATEGORY }, matchedModuleId: MODULE
    }],
    surveyMarkers, templateToUse, documentId: DOC, resolveSecret
  });
  const decision = plans.get(scopeKeyFor(MODULE, CATEGORY)).byRowIndex.get(1);
  assert.deepEqual(decision.changedFields, ['notes']);
});

test('a line that left the template does not make its old answer a change (KAL-971)', async () => {
  // "Create new template" / "Modify this template" after a header was renamed: the old
  // line is gone, the new one takes the column.
  const token = await generateRowIdToken({ keyId: KEY_ID, secret: SECRET, documentId: DOC, scopeId: SCOPE, markerId: 'm1' });
  const surveyMarkers = { m1: await markerWithRecord('m1', { item: 'Door 12' }) };
  const renamedHeader = headerRow.map((h) => (h === 'Locked?' ? 'Locked and tested?' : h));
  const plans = await buildScopeImportPlans({
    worksheetDataList: [{
      jsonData: [renamedHeader, excelRowFor(token, { item: 'Door 12', answer: 'N' })],
      headerRow: renamedHeader, matchedCategory: { id: CATEGORY }, matchedModuleId: MODULE
    }],
    surveyMarkers,
    templateToUse: { modules: [{ id: MODULE, categories: [{ id: CATEGORY, checklist: [{ id: 'chk-new', text: 'Locked and tested?' }] }] }] },
    documentId: DOC, resolveSecret
  });
  assert.deepEqual(plans.get(scopeKeyFor(MODULE, CATEGORY)).byRowIndex.get(1).changedFields, ['answer:chk-new']);
});
