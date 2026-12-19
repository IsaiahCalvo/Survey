// A job sent again from Plot updates what Survey already holds (Survey #2632,
// Plot #956): the sheet replaces its same-named file as a new version, and each
// device marker takes Plot's new Tag, spot, note and description unless the
// field changed that value in Survey.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildWalkMarkers } from '../src/suite/walkthruHandoff.js';
import { currentProjectFile } from '../src/suite/projectFileName.js';

const template = {
  id: 't1',
  entities: [{ id: 'e1', name: 'Existing', color: '#22c55e' }],
  modules: [{ id: 'm1', name: 'Security', categories: [{ id: 'c-cam', name: 'Camera', checklist: [] }] }],
};
const nodeTypes = [{ id: 'nt-cam', name: 'Camera' }];
const page = () => ({ width: 1224, height: 792, rotation: 0 });
const ids = () => { let n = 0; return () => `new-${++n}`; };
const jobNode = (over = {}) => ({
  id: 'native-1', suite_device_id: 'dev-1', node_type_id: 'nt-cam', page_index: 0,
  x_pct: 0.25, y_pct: 0.5, title: 'D-IC1', notes: 'Walk note.', origin_page_id: 'B02', ...over,
});
const send = (node, existing = {}) => buildWalkMarkers({
  nodes: [node], nodeTypes, template, moduleId: 'm1', categoryFor: { 'nt-cam': 'c-cam' },
  pageSize: page, existingMarkers: existing, newId: ids(),
});

test('a second send retags the same marker instead of adding one', () => {
  const first = send(jobNode()).markers;
  const again = send(jobNode({ title: 'D-IC1-B' }), first);
  assert.equal(again.updated, 1);
  assert.equal(again.added, 0);
  assert.equal(again.markers['new-1'].name, 'D-IC1-B');
});

test('a device moved in Plot moves in Survey while the marker sits where the job put it', () => {
  const first = send(jobNode()).markers;
  const was = first['new-1'].bounds;
  const again = send(jobNode({ x_pct: 0.75 }), first).markers['new-1'];
  assert.ok(again.bounds.x > was.x + 500, 'took Plot\'s new spot');
  assert.ok(Math.abs(again.suiteOrigin.center.x - (again.bounds.x + again.bounds.width / 2)) < 0.01, 'origin follows the new spot');
});

test('a marker moved in the field keeps its spot when Plot sends again', () => {
  const first = send(jobNode()).markers;
  const moved = { ...first['new-1'], bounds: { ...first['new-1'].bounds, x: first['new-1'].bounds.x + 40 } };
  const again = send(jobNode({ x_pct: 0.75 }), { 'new-1': moved }).markers['new-1'];
  assert.deepEqual(again.bounds, moved.bounds);
});

test('a note edited in Plot replaces the walk note Survey still shows (Plot #956)', () => {
  const first = send(jobNode()).markers;
  const again = send(jobNode({ notes: 'Walk note. Plot edit.' }), first).markers['new-1'];
  assert.equal(again.note.text, 'Walk note. Plot edit.');
  const third = send(jobNode({ notes: 'Third.' }), { 'new-1': again }).markers['new-1'];
  assert.equal(third.note.text, 'Third.');
});

test('a note changed in Survey stays when Plot sends a new one', () => {
  const first = send(jobNode()).markers;
  const fieldEdited = { ...first['new-1'], note: { text: 'Field: lens cracked.' } };
  const again = send(jobNode({ notes: 'Walk note. Plot edit.' }), { 'new-1': fieldEdited }).markers['new-1'];
  assert.equal(again.note.text, 'Field: lens cracked.');
});

test('a marker from before the note baseline keeps its note, as before', () => {
  const first = send(jobNode()).markers;
  const { note: _dropped, ...oldBaseline } = first['new-1'].suiteWalkBaseline;
  const legacy = { ...first['new-1'], suiteWalkBaseline: oldBaseline };
  const again = send(jobNode({ notes: 'Plot edit.' }), { 'new-1': legacy }).markers['new-1'];
  assert.equal(again.note.text, 'Walk note.');
});

test('a note cleared in Plot comes off the marker that still shows it (KAL-958)', () => {
  const first = send(jobNode()).markers;
  const { notes: _gone, ...noNote } = jobNode();
  const again = send(noNote, first).markers['new-1'];
  assert.equal(again.note.text, undefined);
  assert.equal(again.suiteWalkBaseline.note, '');
  // A new note from Plot after that arrives as usual.
  assert.equal(send(jobNode({ notes: 'Back again.' }), { 'new-1': again }).markers['new-1'].note.text, 'Back again.');
});

test('a note changed in Survey stays when Plot clears its own (KAL-958)', () => {
  const first = send(jobNode()).markers;
  const fieldEdited = { ...first['new-1'], note: { text: 'Field: lens cracked.' } };
  const { notes: _gone, ...noNote } = jobNode();
  assert.equal(send(noNote, { 'new-1': fieldEdited }).markers['new-1'].note.text, 'Field: lens cracked.');
});

test('a walk sent again with no note leaves the marker note alone (only job files clear it)', () => {
  const first = send(jobNode({ origin_page_id: null })).markers;
  const { notes: _gone, ...noNote } = jobNode({ origin_page_id: null });
  assert.equal(send(noNote, first).markers['new-1'].note.text, 'Walk note.');
});

test('a description changed in Plot reaches the marker unless Survey changed it', () => {
  const first = send(jobNode({ description: 'Old' })).markers;
  assert.equal(send(jobNode({ description: 'New' }), first).markers['new-1'].description, 'New');
  const edited = { ...first['new-1'], description: 'Field' };
  assert.equal(send(jobNode({ description: 'New' }), { 'new-1': edited }).markers['new-1'].description, 'Field');
});

test('currentProjectFile finds the current same-named file, and null on an error', async () => {
  const calls = [];
  const chain = (result) => {
    const q = {
      select: () => q, eq: (k, v) => { calls.push([k, v]); return q; }, is: (k, v) => { calls.push([k, v]); return q; },
      order: () => q, limit: () => Promise.resolve(result),
    };
    return { from: () => q };
  };
  const hit = await currentProjectFile('B02.pdf', { supabase: chain({ data: [{ id: 'd1', name: 'B02.pdf' }], error: null }), projectId: 'p1' });
  assert.deepEqual(hit, { id: 'd1', name: 'B02.pdf' });
  assert.deepEqual(calls, [['project_id', 'p1'], ['name', 'B02.pdf'], ['archived', false], ['superseded_by', null]]);
  assert.equal(await currentProjectFile('B02.pdf', { supabase: chain({ data: null, error: { message: 'x' } }), projectId: 'p1' }), null);
  assert.equal(await currentProjectFile('B02.pdf', { supabase: null, projectId: 'p1' }), null);
});

test('the job receive uploads a same-named sheet as that file\'s new version', () => {
  const src = readFileSync(new URL('../src/Dashboard.jsx', import.meta.url), 'utf8');
  assert.match(src, /const replaced = direct && project \? await currentProjectFile\(/);
  assert.match(src, /replaceDocId: replaced\?\.id \|\| null/);
  assert.match(src, /archiveDocId: replaceDocId \|\| undefined/);
  // Same bytes back as the very file being replaced never archive it.
  assert.match(src, /if \(!archiveDocId \|\| archiveDocId === replacementId\) return;/);
});

test('#2631: Plot\'s sheet set under the walk\'s name is not counted as the walk\'s pages', async () => {
  const { resolveWalkPageSummary } = await import('../src/suite/projectWalks.js');
  const walk = { id: 'w1', name: 'Chain-1214D Walk', counts: { floors: 1, nodes: 6 } };
  const sheets = ['A01 Cover Page', 'A02 Legend', 'B02 Chain-1214D Walk, page 1 — Level 1', 'B03 Chain-1214D Walk, page 2 — Level 2', 'N01 Camera Schedule']
    .flatMap((title) => [
      { id: title, name: `Chain-1214D Walk - ${title}.pdf`, page_count: 1 },
      { id: `${title} (2)`, name: `Chain-1214D Walk - ${title} (2).pdf`, page_count: 1 },
    ]);
  const viaPlot = resolveWalkPageSummary({ walk, documents: sheets });
  assert.equal(viaPlot.pages, null);
  assert.equal(viaPlot.label, '1 drawing');
  // The walk's own file still gives its page count beside Plot's sheets.
  const both = resolveWalkPageSummary({ walk, documents: [...sheets, { id: 'own', name: 'Chain-1214D Walk.pdf', page_count: 2 }] });
  assert.equal(both.label, '2 pages');
});
