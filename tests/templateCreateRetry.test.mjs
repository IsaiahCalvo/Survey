// #1926: after "Save as new template" is refused, later edits to that
// template make the create again (with the edits), and a second refusal shows
// the warning, instead of the edits looking saved and then vanishing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createTemplateCloudIdTracker } from '../src/utils/cloudTemplateId.js';

const UUID = '3f897a3b-9905-495f-9b13-520b78142928';

test('a refused create is known as refused, so its edits can make it again', async () => {
  const tracker = createTemplateCloudIdTracker();
  tracker.track('tpl-1', Promise.reject(new Error('offline')));
  assert.equal(await tracker.createFailed({ id: 'tpl-1' }), true);
});

test('a create that only returned nothing (signed out, no cloud) is not a refusal', async () => {
  const tracker = createTemplateCloudIdTracker();
  tracker.track('tpl-2', Promise.resolve(undefined));
  assert.equal(await tracker.createFailed({ id: 'tpl-2' }), false);
});

test('a template with a database id, or never sent, is not a refused create', async () => {
  const tracker = createTemplateCloudIdTracker();
  assert.equal(await tracker.createFailed({ id: 'tpl-3', supabaseId: UUID }), false);
  assert.equal(await tracker.createFailed({ id: UUID }), false);
  assert.equal(await tracker.createFailed({ id: 'tpl-never-sent' }), false);
});

test('making the create again links the template, and later saves use the new id', async () => {
  const tracker = createTemplateCloudIdTracker();
  tracker.track('tpl-4', Promise.reject(new Error('refused')));
  assert.equal(await tracker.createFailed({ id: 'tpl-4' }), true);
  assert.equal(await tracker.track('tpl-4', Promise.resolve({ id: UUID })), UUID);
  assert.equal(await tracker.createFailed({ id: 'tpl-4' }), false);
  assert.equal(await tracker.resolve({ id: 'tpl-4' }), UUID);
});

test('a second refusal still counts as refused', async () => {
  const tracker = createTemplateCloudIdTracker();
  tracker.track('tpl-5', Promise.reject(new Error('refused')));
  await tracker.track('tpl-5', Promise.reject(new Error('refused again')));
  assert.equal(await tracker.createFailed({ id: 'tpl-5' }), true);
});

test('every template edit save makes a refused create again, and Save as new warns when refused', () => {
  const src = fs.readFileSync(new URL('../src/PDFViewer.jsx', import.meta.url), 'utf8');
  assert.equal(src.match(/if \(updateSupabaseTemplate && !supabaseTemplateId\) \{\s*await retryRefusedTemplateCreate\(selectedTemplate, updatedTemplate, 'Warning: [^']+'\);/g)?.length, 3);
  assert.match(src, /const retryRefusedTemplateCreate = useCallback\(async \(baseTemplate, nextTemplate, warning\) => \{/);
  assert.match(src, /config: sanitizeTemplateConfig\(nextTemplate\),/);
  assert.match(src, /\} else if \(await cloudTemplateIdsRef\.current\.createFailed\(newTemplate\)\) \{\s*showToast\('Warning: Template was created locally but failed to save to cloud\./);
});
