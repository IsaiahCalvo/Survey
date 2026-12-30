import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

// KAL-1018: a rename that could not be saved kept neither the window nor the
// name that was typed.
test('Rename stays open with the typed name when it could not be saved', () => {
  const bulk = read('src/home/BulkModals.jsx');
  const rename = bulk.slice(bulk.indexOf('export function RenameModal'));
  assert.match(rename, /if \(saved === false\) return;\s*\}\s*\}\s*onClose\?\.\(\);/);
  assert.match(rename, /if \(open && openedWith === null\)/, 'the lists change the name while it saves');
  assert.match(rename, /busy=\{saving\}/);
});

test('every place that renames hands the answer back to the window', () => {
  const tree = read('src/home/ProjectsFolderTree.jsx');
  assert.match(tree, /if \(target\.kind === 'project'\) return renameProject\(/);
  assert.match(tree, /return file \? onRenameDocument\?\.\(file, next\) : undefined;/);
  const shell = read('src/AppShell.jsx');
  assert.match(shell, /return dashboardRef\.current\?\.renameDocument\?\.\(/);
});
