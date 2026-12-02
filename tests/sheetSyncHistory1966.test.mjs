// #1966: a change typed in the live Excel workbook reached the survey but left
// no History row. A round now writes one row per marker the sheet changed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildSheetEditHistoryRows, sheetChangedFields } from '../supabase/functions/_shared/sheetSync/historyRows.js';
import { describeHistoryRow } from '../src/utils/historyFeed.js';

const cam1 = { name: 'Camera 1', pageNumber: 2, note: { text: 'QA-A' }, changedBy: 'IC', changedDate: '2026-12-01' };
const cam2 = { name: 'Camera 2', pageNumber: 2, note: { text: 'QA-B' }, changedBy: 'IC', changedDate: '2026-12-01' };

test('a note typed in Excel gives one row naming the marker, from Excel', () => {
  const before = { c1: cam1, c2: cam2 };
  const after = { c1: { ...cam1, note: { text: 'QA-D' }, changedBy: 'GT (sheet)', changedDate: '2026-12-02' } };
  const rows = buildSheetEditHistoryRows({ documentId: 'doc-1', provider: 'msgraph', before, after, roundId: 'r1', at: '2026-12-02T13:35:00.000Z' });
  assert.equal(rows.length, 1);
  const [row] = rows;
  assert.equal(row.document_id, 'doc-1');
  assert.equal(row.user_id, null);
  assert.equal(row.event_type, 'survey_marker_updated');
  assert.equal(row.source, 'sheet-sync');
  assert.equal(row.annotation_id, 'c1');
  assert.equal(row.page_number, 2);
  assert.equal(row.client_event_id, 'sheet-sync:r1:c1');
  assert.equal(row.summary, 'GT edited Survey Marker "Camera 1" in Excel');
  assert.deepEqual(row.payload.fields, ['note']);
  assert.equal(row.payload.origin, 'excel-import');

  const line = describeHistoryRow(row, { currentUserId: 'someone-else' });
  assert.equal(line.actorName, 'GT');
  assert.equal(line.verb, 'edited');
  assert.equal(line.noun, 'Survey Marker “Camera 1”');
  assert.equal(line.suffix, 'in Excel');
});

test('a stamp filled by Survey itself is not an edit in the sheet', () => {
  const blank = { ...cam1, changedBy: '', changedDate: '' };
  const after = { c1: { ...blank, changedBy: 'IC', changedDate: '2026-12-02' } };
  assert.deepEqual(sheetChangedFields(blank, after.c1), []);
  assert.equal(buildSheetEditHistoryRows({ documentId: 'd', provider: 'msgraph', before: { c1: blank }, after, roundId: 'r' }).length, 0);
});

test('an unknown editor reads Someone; Google Sheets says so; a new row is "added"', () => {
  const after = {
    c1: { ...cam1, note: { text: 'x' }, changedBy: 'Sheet' },
    c9: { name: 'Camera 9', pageNumber: 1 },
  };
  const rows = buildSheetEditHistoryRows({ documentId: 'd', provider: 'google', before: { c1: cam1 }, after, roundId: 'r' });
  const byId = Object.fromEntries(rows.map((r) => [r.annotation_id, r]));
  assert.equal(byId.c1.summary, 'Someone edited Survey Marker "Camera 1" in Google Sheets');
  assert.equal(byId.c9.event_type, 'survey_marker_added');
  assert.equal(describeHistoryRow(byId.c9).verb, 'added');
  assert.equal(describeHistoryRow(byId.c9).suffix, 'in Google Sheets');
});

test('the round saves the rows after the survey write, and a failed insert never stops sync', () => {
  const src = readFileSync(new URL('../supabase/functions/_shared/sheetSync/service.js', import.meta.url), 'utf8');
  const save = src.slice(src.indexOf("rpc('append_annotation_update'"), src.indexOf('// What the app shows about a link.'));
  assert.match(save, /if \(link\) await recordSheetEdits\(ctx, documentId, link\.provider, fresh, merged\);/);
  const rec = src.slice(src.indexOf('async function recordSheetEdits'), src.indexOf('function markerStore('));
  assert.match(rec, /ctx\.service\.from\('document_history_events'\)\.insert\(rows\)/);
  assert.match(rec, /catch \(err\)/);
});
