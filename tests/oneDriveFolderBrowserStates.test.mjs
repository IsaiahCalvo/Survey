// Save to OneDrive's folder list: its fields and tabs wear the app's look, and
// a list that failed to load offers Try again and never says it is empty.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../src/components/OneDriveFolderBrowser.jsx', import.meta.url), 'utf8');

test('its fields are styled, not the browser\'s own', () => {
  assert.doesNotMatch(source, /hub-input/, 'no such class exists in the styles');
  assert.equal(source.match(/\.\.\.FIELD_STYLE/g)?.length, 2);
});

test('a failed list has Try again and is never called empty', () => {
  assert.match(source, /onClick=\{retry\}>Try again</);
  for (const list of ['folders', 'siteLibraries', 'libraryFolders']) {
    assert.match(source, new RegExp(`\\{${list}\\.length === 0 \\? !error && \\(`), list);
  }
});
