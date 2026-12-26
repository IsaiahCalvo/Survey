import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('ExportPdfDialog clarifies that comment threads export to a separate CSV, not into the PDF (#1726)', () => {
  const src = readFileSync(new URL('../src/components/ExportPdfDialog.jsx', import.meta.url), 'utf8');
  assert.match(src, /Save comments as a separate CSV/);
  assert.match(src, /Comment threads are not drawn on the PDF\./);
  assert.match(src, /data-export-comments-csv/);
});

test('The Done summary calls what waits devices, whatever it came from (#1735, KAL-1005)', () => {
  const src = readFileSync(new URL('../src/home/WalkthruHandoffDialog.jsx', import.meta.url), 'utf8');
  assert.match(src, /missing === 1 \? '1 device waits' : `\$\{missing\} devices wait`\} for a Category/);
  assert.doesNotMatch(src, /missingWord/);
});

test('ProjectItemsPanel opens a New task / New issue dialog before calling data.create (#1743)', () => {
  const src = readFileSync(new URL('../src/projectItems/ProjectItemsPanel.jsx', import.meta.url), 'utf8');
  assert.match(src, /const createItem = \(\) => \{[\s\S]{0,180}setCreateDraft\(\{ title: '' \}\);/);
  assert.match(src, /const submitCreateItem = async \(event\) => \{[\s\S]{0,320}await data\.create\(kind, \{ title \}\)/);
  assert.match(src, /data-testid': 'new-item-dialog'/);
  // #2572: the state alone let a triple click in one tick make three issues.
  assert.match(src, /if \(createBusy \|\| createInFlightRef\.current \|\| !createDraft\) return;/);
  assert.match(src, /createInFlightRef\.current = true;\s+setCreateBusy\(true\);\s+const res = await data\.create/);
});
