// #1893: a category added to a template just made with "Save as new template"
// saves to the cloud under the template's database id, not its local tpl- id.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createTemplateCloudIdTracker, isUuid } from '../src/utils/cloudTemplateId.js';

const UUID = '3f897a3b-9905-495f-9b13-520b78142928';

test('a local tpl- id is never sent as the database id', async () => {
  const tracker = createTemplateCloudIdTracker();
  assert.equal(isUuid('tpl-1764612345678'), false);
  assert.equal(await tracker.resolve({ id: 'tpl-1764612345678' }), null);
});

test('a save made while the create is in flight waits for its database id', async () => {
  const tracker = createTemplateCloudIdTracker();
  let finish;
  tracker.track('tpl-1', new Promise((resolve) => { finish = resolve; }));
  const resolving = tracker.resolve({ id: 'tpl-1' });
  finish({ id: UUID, name: 'New' });
  assert.equal(await resolving, UUID);
});

test('a template linked to its row, or already a database row, uses that id', async () => {
  const tracker = createTemplateCloudIdTracker();
  assert.equal(await tracker.resolve({ id: 'tpl-2', supabaseId: UUID }), UUID);
  assert.equal(await tracker.resolve({ id: UUID }), UUID);
});

test('a failed create leaves no id to save to, instead of a refused uuid', async () => {
  const tracker = createTemplateCloudIdTracker();
  tracker.track('tpl-3', Promise.reject(new Error('offline')));
  assert.equal(await tracker.resolve({ id: 'tpl-3' }), null);
});

test('the viewer saves template changes through the tracker', () => {
  const src = fs.readFileSync(new URL('../src/PDFViewer.jsx', import.meta.url), 'utf8');
  assert.equal(src.match(/const supabaseTemplateId = await cloudTemplateIdsRef\.current\.resolve\(selectedTemplate\);/g)?.length, 3);
  assert.match(src, /cloudTemplateIdsRef\.current\.track\(newTemplateId, createRequest\);/);
  assert.match(src, /\{ \.\.\.prev, supabaseId: created\.id \}/);
});
