import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  resolveSafeLazyExport, safeArray, safeItemLinks, safeItemTags, safeKindInfo,
} from '../src/projectItems/itemDetailSafetyLogic.js';
import {
  ITEM_KINDS, allItemTags, describeEvent, duplicateFields, filterItems, formatDue,
  groupCounts, isDueSoon, isOverdue, itemsCsv, localDay, sortItems,
} from '../src/projectItems/projectItems.js';

test('resolveSafeLazyExport returns the named component when the chunk loads (#1871)', async () => {
  const FakePhotos = () => null;
  const res = await resolveSafeLazyExport(
    async () => ({ ItemPhotos: FakePhotos }),
    (m) => m?.ItemPhotos,
  );
  assert.equal(res.ok, true);
  assert.equal(res.component, FakePhotos);
});

test('resolveSafeLazyExport catches undefined module from vite:preloadError without throwing (#1871)', async () => {
  const res = await resolveSafeLazyExport(async () => undefined, (m) => m?.ItemPhotos);
  assert.equal(res.ok, false);
  assert.ok(res.error instanceof Error);
});

test('resolveSafeLazyExport catches missing named export or non-function export (#1871)', async () => {
  const missing = await resolveSafeLazyExport(async () => ({ default: () => null }), (m) => m?.ItemPhotos);
  assert.equal(missing.ok, false);
  const wrongType = await resolveSafeLazyExport(async () => ({ ItemPhotos: 'not-a-component' }), (m) => m?.ItemPhotos);
  assert.equal(wrongType.ok, false);
});

test('resolveSafeLazyExport catches rejected dynamic import (404 stale deploy chunk) (#1871)', async () => {
  const res = await resolveSafeLazyExport(
    async () => { throw new TypeError('Failed to fetch dynamically imported module'); },
    (m) => m?.ItemPhotos,
  );
  assert.equal(res.ok, false);
  assert.match(res.error.message, /Failed to fetch dynamically imported module/);
});

test('defensive normalization helpers handle null, non-array, and malformed entries (#1871)', () => {
  assert.deepEqual(safeArray(null), []);
  assert.deepEqual(safeArray({ a: 1 }), []);
  assert.deepEqual(safeArray([1, null, undefined, 2]), [1, 2]);

  assert.deepEqual(safeItemLinks(null), []);
  assert.deepEqual(safeItemLinks({ bad: true }), []);
  assert.deepEqual(
    safeItemLinks([null, {}, { document_id: '' }, { document_id: 'doc-1' }]),
    [{ document_id: 'doc-1' }],
  );

  assert.deepEqual(safeItemTags('not-an-array'), []);
  assert.deepEqual(safeItemTags([null, 42, '', '   ', 'Field']), ['Field']);

  assert.equal(safeKindInfo('unknown-tab', 'task', ITEM_KINDS).one, 'Task');
  assert.equal(safeKindInfo(undefined, undefined, ITEM_KINDS).one, 'Issue');
  assert.equal(safeKindInfo('issue', 'task', ITEM_KINDS).one, 'Issue');
});

test('date helpers never throw or emit NaN/undefined on malformed due_date values (#1871)', () => {
  assert.equal(localDay(new Date('invalid')), '');
  assert.equal(formatDue(null, '2026-11-29'), '');
  assert.equal(formatDue(12345, '2026-11-29'), '');
  assert.equal(formatDue('not-a-date', '2026-11-29'), '');
  assert.equal(formatDue('2026-99-45', '2026-11-29'), '');
  assert.equal(formatDue('2026-12-05T00:00:00Z', '2026-11-29'), 'Dec 5');
  assert.equal(isOverdue({ due_date: 12345, status: 'open' }, '2026-11-29'), false);
  assert.equal(isOverdue({ due_date: 'bad', status: 'open' }, '2026-11-29'), false);
  assert.equal(isDueSoon({ due_date: { bad: true }, status: 'open' }, '2026-11-29'), false);
  assert.equal(isOverdue({ due_date: '2026-11-20T00:00:00Z', status: 'open' }, '2026-11-29'), true);
  assert.equal(describeEvent({ action: 'due', to_value: '2026-12-05T00:00:00Z' }).includes('NaN'), false);
});

test('collection helpers tolerate null items and non-array tags/links without throwing (#1871)', () => {
  const messy = [
    null,
    undefined,
    { id: '1', kind: 'issue', number: 1, title: 'ISS-1', status: 'open', tags: { bad: true }, links: 'bad' },
    { id: '2', kind: 'issue', number: 2, title: 'ISS-2', status: 'draft', tags: [null, 123, 'HVAC'], links: [null, { document_id: 'd1' }] },
  ];
  assert.deepEqual(allItemTags(messy), ['HVAC']);
  assert.equal(filterItems(messy, { tags: new Set(['hvac']) }).length, 1);
  assert.equal(sortItems(messy, 'number', 'desc').length, 2);
  assert.deepEqual(groupCounts(messy), { unstarted: 1, started: 1, done: 0 });
  const csv = itemsCsv(messy, { docName: (id) => `doc-${id}` });
  assert.match(csv, /ISS-1/);
  assert.match(csv, /doc-d1/);
  const dup = duplicateFields(messy[2]);
  assert.deepEqual(dup.tags, []);
  assert.deepEqual(dup.links, []);
});

test('projectItemsData standalone loaders guard missing client and network exceptions (#1871)', () => {
  const dataSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/projectItems/projectItemsData.js'),
    'utf8',
  );
  assert.match(dataSrc, /export async function loadItemEvents[\s\S]*?if \(!client \|\| !itemId\) return \{ error: 'offline', events: \[\] \};[\s\S]*?catch \(err\) \{\s*return \{ error: err\?\.message \|\| 'load failed', events: \[\] \};/);
  assert.match(dataSrc, /export async function loadItemComments[\s\S]*?if \(!client \|\| !itemId\) return \{ error: 'offline', comments: \[\] \};[\s\S]*?catch \(err\) \{\s*return \{ error: err\?\.message \|\| 'load failed', comments: \[\] \};/);
  assert.match(dataSrc, /export async function addItemComment[\s\S]*?if \(!client \|\| !itemId\) return \{ error: 'offline' \};/);
  assert.match(dataSrc, /export async function deleteItemComment[\s\S]*?if \(!client \|\| !commentId\) return \{ error: 'offline' \};/);
  assert.match(dataSrc, /export async function loadLatestComments[\s\S]*?if \(!client \|\| !projectId\) return map;/);
});

test('ProjectItemsPanel guards ItemPhotosLazy and wraps ItemDetail in local error boundaries (#1871)', () => {
  const panelSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/projectItems/ProjectItemsPanel.jsx'),
    'utf8',
  );
  const boundarySrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/projectItems/ItemDetailBoundary.jsx'),
    'utf8',
  );
  assert.doesNotMatch(panelSrc, /const ItemPhotosLazy = lazy\(/);
  assert.match(panelSrc, /const ItemPhotosLazy = createSafeLazyExport\(/);
  assert.match(panelSrc, /<ItemSectionErrorBoundary label="Photos" testAttr="data-item-photos-fallback" resetKey=\{item\.id\}>/);
  // Both split pane and portal sheet branches wrap ItemDetail in ItemDetailErrorBoundary.
  const detailBoundaryMatches = panelSrc.match(/<ItemDetailErrorBoundary\b/g) || [];
  assert.equal(detailBoundaryMatches.length, 2);
  assert.match(boundarySrc, /class ItemDetailErrorBoundary/);
  assert.match(boundarySrc, /class ItemSectionErrorBoundary/);
  assert.match(boundarySrc, /recordReactCrash/);
  assert.match(boundarySrc, /getDerivedStateFromProps/);
});
