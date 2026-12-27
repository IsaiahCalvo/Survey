import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { plainRequestError } from '../src/utils/plainRequestError.js';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

test('parser and database text become "Try again." and our own words stay (#2545)', () => {
  for (const raw of [
    '{"not json', '<html><body>502</body></html>', '', null, undefined,
    'Unterminated string in JSON at position 10 (line 1 column 11)',
    'Unexpected end of JSON input',
    'duplicate key value violates unique constraint "projects_name_user_id_key"',
    'new row violates row-level security policy for table "project_items"',
    'column project_items.foo does not exist',
  ]) assert.equal(plainRequestError(raw), 'Try again.', String(raw));
  for (const ours of [
    'Only editors can change this.', 'Someone else just changed this.',
    'This photo is over the 25 MB limit.', 'The project no longer exists.',
  ]) assert.equal(plainRequestError(ours), ours);
  // The browser's own words for "no answer" say what to do instead (KAL-1003).
  assert.match(plainRequestError('Failed to fetch'), /Check your connection|You’re offline/);
});

test('no Issues, Tasks or Photos toast shows a raw error', () => {
  for (const file of ['../src/projectItems/ProjectItemsPanel.jsx', '../src/projectPhotos/ProjectPhotosPanel.jsx']) {
    const src = read(file);
    assert.doesNotMatch(src, /showToast\((?:`[^`]*\$\{(?:res\.)?error\}|res\.error,)/, file);
    assert.match(src, /plainRequestError\(res\.error\)/);
  }
});

test('a project name the database already holds says so, not "Check your connection"', () => {
  const src = read('../src/Dashboard.jsx');
  assert.match(src, /err\.originalError\?\.code === '23505'\) \{\s*setDashboardError\(PROJECT_NAME_TAKEN\);/);
});

test('a reason that starts with the file name is kept', () => {
  for (const ours of ['"notes.pdf" is not a photo.', '"IMG 1.jpg" could not be read on this device. Try a JPEG or PNG.']) {
    assert.equal(plainRequestError(ours), ours);
  }
  assert.equal(plainRequestError('"Internal"'), 'Try again.');
});
