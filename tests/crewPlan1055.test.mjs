// A crew's own new version of a drawing stays on top when a walk or Plot job comes again with the plan it had before (KAL-1055).
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { lastSent, openJobSheets } from '../src/suite/jobSheets.js';
import { openWalkSheets } from '../src/suite/walkSheets.js';

/** One page for each word: a different word draws a different line. */
const pdf = async (...words) => {
  const doc = await PDFDocument.create();
  for (const word of words) doc.addPage([300, 200]).drawLine({ start: { x: 0, y: 0 }, end: { x: word.length * 10, y: word.charCodeAt(0) } });
  return new Blob([await doc.save()], { type: 'application/pdf' });
};
const stored = { sent: await pdf('plan', 'roof'), crew: await pdf('crew one', 'crew two'), short: await pdf('crew one'), one: await pdf('plan'), crewOne: await pdf('crew one') };
const readFile = async (path) => stored[path] || null;
const marker = (id, pageNumber = 1) => ({ id, suiteId: id, pageNumber, suiteOrigin: { app: 'walkthru' }, suiteWalkBaseline: {} });
const file = (more = {}) => ({
  id: 'v2', name: 'School.pdf', file_path: 'crew', markers: { a: marker('a'), b: marker('b', 2) }, plotJob: null, markupJobs: [],
  planFrom: 'v1', earlierIds: ['v1'], earlierPaths: { v1: 'sent' }, ...more,
});
const node = (id, page) => ({ id, suite_device_id: id, page_index: page, x_norm: 0.5, y_norm: 0.5 });
const land = async (files, blob, nodes = [node('a', 0), node('b', 1)], floor = {}) => (await openWalkSheets({ files, readFile })({
  floor: { id: 'f1', name: 'School', markups: [], ...floor }, name: 'School.pdf', blob, nodes, pageLocations: [],
})).map(({ document, same, keepPlan }) => [document?.id || null, Boolean(same), Boolean(keepPlan)]);

test('a walk with no new plan leaves the crew\u2019s version on top, and one with a new plan goes over it', async () => {
  assert.deepEqual(await land([file()], stored.sent), [['v2', true, true]]);
  assert.deepEqual(await land([file()], await pdf('new', 'roof')), [['v2', false, false]]);
  // The walker took the crew's plan: that is the last one sent from now on.
  assert.deepEqual(await land([file()], stored.crew), [['v2', true, false]]);
});

test('a device the walker moved to the other page is no new plan', async () => {
  const parts = await land([file()], stored.sent, [node('a', 1), node('b', 1)]);
  assert.deepEqual(parts, [['v2', true, true]]);
  assert.deepEqual(await land([file()], await pdf('plan', 'new roof'), [node('a', 1), node('b', 1)]), [['v2', false, false]]);
});

test('as before: a drawing with no note of the last send, one whose older version is gone, and a crew\u2019s version with fewer pages', async () => {
  assert.deepEqual(await land([file({ planFrom: null })], stored.sent), [['v2', false, false]]);
  assert.deepEqual(await land([file({ earlierPaths: {} })], stored.sent), [['v2', false, false]]);
  assert.deepEqual(await land([file({ file_path: 'short' })], stored.sent), [['v2', false, false]]);
});

test('a drawing that started in Survey was never sent there: the version its page names is the one that went out', async () => {
  const mine = file({ planFrom: null });
  assert.equal(await lastSent(mine, { cameFrom: { app: 'survey', nativeId: 'v1:1' } }, readFile), stored.sent);
  assert.equal(await lastSent(mine, { startedAs: 'v1:2' }, readFile), stored.sent);
  assert.equal(await lastSent(mine, { cameFrom: { app: 'plot', nativeId: 'v1:1' } }, readFile), null);
  assert.equal(await lastSent(file({ planFrom: 'v2' }), {}, readFile), null);
});

test('a Plot sheet that did not change leaves the crew\u2019s version on top too', async () => {
  const floor = { name: 'Plan', nodes: [node('a', 0)], markups: [] };
  const name = 'School - B02 Plan.pdf';
  const here = file({ name, file_path: 'crewOne', earlierPaths: { v1: 'one' }, markers: { a: marker('a') } });
  const place = await openJobSheets({ supabase: null, projectId: null, jobId: 'job-1', jobName: 'School', files: [here], sure: true, readMarks: async () => here, readFile, sheets: [{ name, floor }] });
  const { document, same } = await place(floor, stored.one);
  assert.deepEqual([document.id, same, document.keepPlan], ['v2', true, true]);
  const changed = await place(floor, await pdf('new'));
  assert.deepEqual([changed.document.id, changed.same, changed.document.keepPlan], ['v2', false, undefined]);
});

test('a Sheet that only got another number leaves the crew\u2019s version on top, under the new name', async () => {
  const floor = { name: 'Plan', nodes: [node('a', 0)], markups: [], drawn: '9.abc' };
  const was = 'School - B02 Plan.pdf';
  const name = 'School - B03 Plan.pdf';
  const answer = async (more, sent) => {
    const page = { ...floor, ...sent };
    const here = file({ name: was, filedAs: was, plotJob: { jobId: 'job-1' }, file_path: 'crewOne', earlierPaths: { v1: 'one' }, markers: { a: marker('a') }, planDrawn: '9.abc', ...more });
    const place = await openJobSheets({ supabase: null, projectId: null, jobId: 'job-1', jobName: 'School', files: [here], sure: true, readMarks: async () => here, readFile, sheets: [{ name, floor: page }] });
    const { document, same, rename } = await place(page, await pdf('new number'));
    return [document.id, document.name, same, Boolean(document.keepPlan), Boolean(rename)];
  };
  assert.deepEqual(await answer(), ['v2', name, true, true, true]);
  // The crew named it: their name stays.
  assert.deepEqual(await answer({ name: 'Roof.pdf' }), ['v2', 'Roof.pdf', true, true, false]);
  // Something drawn on the plan changed, or nobody knows: the Sheet goes on top.
  assert.deepEqual(await answer({}, { drawn: '9.abd' }), ['v2', was, false, false, false]);
  assert.deepEqual(await answer({ planDrawn: null }), ['v2', was, false, false, false]);
  assert.deepEqual(await answer({}, { drawn: undefined }), ['v2', was, false, false, false]);
  // No plan of the crew's own on top.
  assert.deepEqual(await answer({ planFrom: 'v2' }), ['v2', was, false, false, false]);
  assert.deepEqual(await answer({ file_path: 'one' }), ['v2', was, false, false, false]);
});
