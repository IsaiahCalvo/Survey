// Project Issues, Tasks and Photos with nothing in them (KAL-652, batch 18).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const items = readFileSync(new URL('../src/projectItems/ProjectItemsPanel.jsx', import.meta.url), 'utf8');
const photos = readFileSync(new URL('../src/projectPhotos/ProjectPhotosPanel.jsx', import.meta.url), 'utf8');

test('Issues and Tasks: nothing yet hides the controls with nothing to act on', () => {
  assert.match(items, /const nothingYet = !data\.loading && listItems\.length === 0 && !archived;/);
  assert.match(items, /canEdit && !nothingOpen && \(\s*<button type="button" className="btn primary hub-new-btn"/, 'one coral New, in the empty state');
  assert.match(items, /\{!nothingOpen && <div className="hub-search item-search">/);
  assert.match(items, /\{!nothingOpen && <div className="project-items__chips" data-item-chips>/);
});

test('Issues and Tasks: all archived hides the same controls, unless a filter is on (batch 25)', () => {
  assert.match(items, /const nothingOpen = nothingYet \|\| \(!data\.loading && !archived && !filtersOn && listItems\.length === archivedCount\);/);
  assert.match(items, /canEdit && !nothingOpen && <SectionIconButton/);
  assert.match(items, /archived \$\{archivedCount === 1 \? k\.one\.toLowerCase\(\) : k\.many\.toLowerCase\(\)\}\. New ones show here\./);
});

test('Issues and Tasks: no match and no archived get the empty state with a way back', () => {
  assert.ok(!items.includes('match these filters.`}</div>'), 'the bare grey line is gone');
  assert.match(items, /match your search`\}\s*description=\{searchedFor\(q\)\}\s*secondaryLabel="Clear search"/);
  assert.match(items, /secondaryLabel="Clear filters"\s*onSecondary=\{clearFilters\}/);
  assert.match(items, /line=\{`No archived \$\{k\.many\.toLowerCase\(\)\}`\}/);
});

test('Photos: no second Add photo over the empty state; the file input stays', () => {
  assert.match(photos, /\{\(!empty \|\| uploading > 0\) && \(\s*<div className="project-photos__bar">/);
  const inputAt = photos.indexOf('data-photo-input');
  assert.ok(inputAt > 0 && inputAt < photos.indexOf('<div className="project-photos__bar">'), 'the input sits outside the bar');
  assert.match(photos, /line="No photos match these filters" secondaryLabel="Clear filters"/);
});

test('Clear search works on the first press, while the search field is still in use', () => {
  const shell = readFileSync(new URL('../src/home/HubShell.jsx', import.meta.url), 'utf8');
  const clear = readFileSync(new URL('../src/components/ClearSearch.jsx', import.meta.url), 'utf8');
  assert.match(shell, /passthroughSelector=\{searchBoxPasses\(dismissActionSelector\)\}/);
  assert.match(clear, /data-clear-search=""/);
});

test('the photo bar stands while the photos load, over grey tiles of the real size, with no "0 of 0"', () => {
  assert.match(photos, /const empty = !data\.loading && !data\.photos\.length;/);
  assert.match(photos, /\{data\.loading \? '' : filterIsEmpty\(filter\) \?/);
  // "3 photos" when nothing is filtered, "2 of 3" when a filter leaves some out.
  assert.match(photos, /: `\$\{shown\.length\} of \$\{data\.photos\.length - hidden\.size\}`/);
  assert.match(photos, /<Skeleton label="Loading photos…" className="photo-grid"[\s\S]{0,160}aspectRatio: '4 \/ 3'/);
});
