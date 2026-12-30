// KAL-907 round 4 (Dec 16): the count row (N files, Filter, Select) on one
// centred line, the Filter button and popover (sections, explainers, Clear,
// active count, saved Columns), the review / register chips moved into it,
// Created / Last edited / Last opened everywhere, and bulk Download.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DEFAULT_HOME_COLUMNS, EDITED_RANGES, HOME_COLUMNS_KEY, HOME_COLUMN_OPTIONS, HOME_FILTER_TEXT, HOME_SORTS, NO_PROJECT,
  defaultHomeColumns, editedSince, homeColumnKeys, homeFilterActiveCount, homeLedgerColumns, passesEditedRange,
  passesLabelFilter, passesProjectFilter, projectFilterKey, readHomeColumns, toggleHomeColumn, toggleInList, writeHomeColumns,
} from '../src/home/homeLibrary.js';
import { bulkDownloadPlan, bulkZipName } from '../src/home/homeBulkDownload.js';
import { documentMoreItems } from '../src/home/documentSelectionShare.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const LEDGER = read('../src/home/DocumentsLedger.jsx');
const BITS = read('../src/home/HomeLibraryBits.jsx');
const LIB_CSS = read('../src/home/homeLibrary.css');
const HUB_CSS = read('../src/home/hub.css');
const LOADING = read('../src/home/HubLoading.jsx');
const ARCHIVE = read('../src/home/ArchiveScreen.jsx');
const SKELETON = read('../src/components/Skeleton.jsx');

const rule = (css, selector) => {
  const at = css.indexOf(`${selector} {`);
  assert.ok(at >= 0, `missing ${selector}`);
  return css.slice(at, css.indexOf('}', at));
};
const store = () => {
  const map = new Map();
  return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)) };
};

test('count row: N files, then Filter, then Select, in that order on one line', () => {
  const row = LEDGER.slice(LEDGER.indexOf('className="documents-mobile-summary home-count-row"'));
  const count = row.indexOf('className="documents-file-count"');
  const filter = row.indexOf('{filterButton}');
  const select = row.indexOf('action="select"');
  assert.ok(count > 0 && filter > count && select > filter, 'count, Filter, Select');
  assert.match(LEDGER, /<b>\{docs\.length\}<\/b> \{docs\.length === 1 \? 'file' : 'files'\}/);
  assert.match(ARCHIVE, /className="archive-mobile-summary home-count-row"/);
  assert.match(LOADING, /className="documents-mobile-summary home-count-row"/);
});

test('count row: every box is 24 px and centred on the count line (no pull-back)', () => {
  const block = HUB_CSS.slice(HUB_CSS.indexOf('KAL-907 ROUND 4 (Dec 16): THE COUNT ROW'));
  assert.match(rule(block, '  .survey-hub .header .home-count-row'), /display: inline-flex !important;\s*align-items: center;\s*gap: 10px;\s*height: 24px;/);
  assert.match(block, /:is\(\.documents-file-count, \.archive-mobile-count\) \{\s*display: inline-block;\s*height: 24px;\s*line-height: 24px;/);
  assert.match(block, /\.mobile-header-select-button \{\s*width: 24px;\s*height: 24px;\s*min-width: 24px;\s*min-height: 24px;\s*margin: 0;\s*top: 0;/);
  // The old hack that set the Select box 4 px down is gone.
  assert.doesNotMatch(HUB_CSS, /margin-block: -10px -8px;\s*top: 4px;/);
  // The Filter button is the same 24 px box.
  const btn = rule(LIB_CSS, '.survey-hub .home-filter .home-filter-btn.home-filter-btn');
  assert.match(btn, /min-width: 24px; height: 24px;/);
  assert.match(btn, /align-items: center; justify-content: center;/);
  // Round 5 (audit S4): Select's ink, --text-2.
  assert.match(btn, /color: var\(--text-2\)/);
});

test('Filter button: 16 px glyph (Select\'s size since round 5), --text-1 and a 14 px pill when a filter is on', () => {
  assert.match(BITS, /<Icon name="filter" size=\{16\} color="currentColor" \/>/);
  assert.match(BITS, /aria-haspopup="dialog"/);
  assert.match(BITS, /data-home-filter-count="">\{activeCount\}/);
  assert.match(rule(LIB_CSS, '.survey-hub .home-filter .home-filter-btn.home-filter-btn.is-on'), /color: var\(--text-1\)/);
  assert.match(LIB_CSS, /\.home-filter \.home-filter-btn\.home-filter-btn > svg \{ flex: none; width: 16px; height: 16px; \}/);
  // Select's hover and press (states.css section 5).
  assert.match(BITS, /className=\{`section-icon-btn home-filter-btn\$\{on \? ' is-on' : ''\}`\}/);
  const pill = rule(LIB_CSS, '.survey-hub .home-filter-btn__count');
  assert.match(pill, /min-width: 14px; height: 14px;/);
  assert.match(pill, /border-radius: 999px/);
});

test('Filter popover: 300 px, Survey popover look, a dialog named "Filter documents"', () => {
  const pop = rule(LIB_CSS, '.home-filter-popover');
  assert.match(pop, /width: 300px/);
  assert.match(pop, /padding: 12px/);
  assert.match(pop, /background: var\(--surface-2\); border: 1px solid var\(--border\); border-radius: 8px;/);
  assert.match(pop, /box-shadow: var\(--shadow-popover\)/);
  assert.match(BITS, /role="dialog"\s*aria-label=\{label\}/);
  assert.match(BITS, /label = 'Filter documents'/);
  // Escape and a press outside close it.
  assert.match(BITS, /<DismissBarrier insideRefs=\{\[popRef, buttonRef\]\} onDismiss=/);
  assert.match(BITS, /if \(event\.key === 'Escape'\)/);
  // Headings 11/600, explainers 11 px --text-3.
  assert.match(rule(LIB_CSS, '.home-filter__heading'), /font: 600 11px/);
  assert.match(rule(LIB_CSS, '.home-filter__hint'), /font: 400 11px\/1\.35 var\(--font-ui\); color: var\(--text-3\)/);
});

test('Filter popover sections, in order, with their explainers and Clear filters', () => {
  const order = ['id="show" title="Show"', 'id="project" title="Project"', 'id="labels" title="Labels"', 'id="edited" title="Edited"', 'extra.map', 'id="columns" title="Columns"', 'Clear filters'];
  let at = 0;
  for (const mark of order) {
    const next = BITS.indexOf(mark, at);
    assert.ok(next > at, `${mark} after the one before`);
    at = next;
  }
  assert.equal(HOME_FILTER_TEXT.review, 'Where each drawing is in review.');
  assert.equal(HOME_FILTER_TEXT.register, 'Discipline and open items read from the sheet number and title block.');
  for (const key of ['show', 'project', 'labels', 'edited', 'columns']) assert.ok(HOME_FILTER_TEXT[key].length > 10, key);
  assert.match(BITS, /disabled=\{!on\} data-home-filter-clear=""/);
  assert.deepEqual(EDITED_RANGES.map(([, label]) => label), ['Any time', 'Today', 'Last 7 days', 'Last 30 days']);
});

test('the review and register chips moved into the popover; the list has none over it', () => {
  assert.match(LEDGER, /reviewChipsOn && \{\s*id: 'review', title: 'Review status', hint: HOME_FILTER_TEXT\.review,\s*node: <ReviewChips/);
  assert.match(LEDGER, /registerChipsOn && \{\s*id: 'register', title: 'Sheet details', hint: HOME_FILTER_TEXT\.register,\s*node: <RegisterChips/);
  assert.match(LEDGER, /const reviewChipsOn = filterChipsOn && reviewOn && mapped\.length > 0;/);
  assert.match(LEDGER, /const registerChipsOn = filterChipsOn && registerOn && mapped\.length > 0;/);
  const desktopList = LEDGER.slice(LEDGER.indexOf('ref={listScrollRef}'), LEDGER.indexOf('documents-mobile-list slim-scroll'));
  assert.doesNotMatch(desktopList, /<ReviewChips|<RegisterChips/);
  // The phone has no popover: its list keeps the rows.
  const phoneList = LEDGER.slice(LEDGER.indexOf('documents-mobile-list slim-scroll'));
  assert.match(phoneList, /<ReviewChips [^>]*phone \/>/);
  assert.match(HUB_CSS, /\.survey-hub \.home-count-row > \.home-filter \{ display: none !important; \}/);
});

test('active count: each kind of filter counts once; columns never count', () => {
  assert.equal(homeFilterActiveCount({}), 0);
  assert.equal(homeFilterActiveCount({ view: 'shared-by-me' }), 1);
  assert.equal(homeFilterActiveCount({ view: 'all', projects: ['a', 'b'], labels: ['x'], edited: '7d' }), 3);
  assert.equal(homeFilterActiveCount({ review: true, register: true }), 2);
  assert.match(LEDGER, /const filterActiveCount = homeFilterActiveCount\(\{/);
  // Clear filters puts every filter back, not the columns.
  const clear = LEDGER.slice(LEDGER.indexOf('const clearFilters = () => {'), LEDGER.indexOf('};', LEDGER.indexOf('const clearFilters = () => {')));
  for (const call of ["setHomeView('all')", 'setTagFilters([])', 'setProjectFilter([])', "setEditedFilter('any')", 'setReviewFilter(EMPTY_REVIEW_FILTER)', 'setRegisterFilter(EMPTY_REGISTER_FILTER)']) {
    assert.ok(clear.includes(call), call);
  }
  assert.ok(!clear.includes('setShownColumns'));
});

test('filters: project (with Not in a project), labels any-of, edited ranges', () => {
  assert.equal(projectFilterKey(null), NO_PROJECT);
  assert.equal(projectFilterKey('p1'), 'p1');
  assert.ok(passesProjectFilter('p1', []));
  assert.ok(passesProjectFilter(null, [NO_PROJECT]));
  assert.ok(!passesProjectFilter('p2', ['p1']));
  assert.ok(passesLabelFilter(['Electrical'], ['electrical', 'Plumbing']));
  assert.ok(!passesLabelFilter(['HVAC'], ['Plumbing']));
  assert.ok(passesLabelFilter([], []));
  const now = new Date(2026, 11, 16, 15, 0, 0).getTime();
  assert.equal(editedSince('any', now), 0);
  assert.equal(editedSince('today', now), new Date(2026, 11, 16).getTime());
  assert.ok(passesEditedRange(now - 6 * 86400000, '7d', now));
  assert.ok(!passesEditedRange(now - 8 * 86400000, '7d', now));
  assert.ok(!passesEditedRange(0, '30d', now));
  assert.deepEqual(toggleInList(['A'], 'a', { caseless: true }), []);
  assert.deepEqual(toggleInList(['A'], 'B'), ['A', 'B']);
});

test('Columns: kalvoe.home.columns, the shared default set, Created off, File always on', () => {
  assert.equal(HOME_COLUMNS_KEY, 'kalvoe.home.columns');
  assert.deepEqual([...DEFAULT_HOME_COLUMNS], ['file', 'project', 'opened', 'edited', 'size', 'labels']);
  assert.ok(!DEFAULT_HOME_COLUMNS.includes('created'));
  assert.deepEqual(HOME_COLUMN_OPTIONS.map((o) => o.label), ['File', 'Sheet', 'Status', 'Project', 'Created', 'Last opened', 'Last edited', 'Size', 'Labels']);
  const hints = Object.fromEntries(HOME_COLUMN_OPTIONS.filter((o) => o.hint).map((o) => [o.key, o.hint]));
  assert.deepEqual(hints, {
    sheet: 'The sheet number from the title block',
    status: 'Review status',
    created: 'When the file was added',
    opened: 'When you last opened it',
  });
  const s = store();
  assert.deepEqual(readHomeColumns(s), defaultHomeColumns());
  let keys = toggleHomeColumn(readHomeColumns(s), 'created');
  assert.ok(keys.includes('created'));
  keys = toggleHomeColumn(keys, 'size');
  assert.ok(!keys.includes('size'));
  assert.deepEqual(toggleHomeColumn(keys, 'file'), keys, 'File never goes');
  writeHomeColumns(s, keys);
  assert.deepEqual(JSON.parse(s.map.get('kalvoe.home.columns')), keys);
  assert.deepEqual(readHomeColumns(s), keys);
  s.setItem('kalvoe.home.columns', '["project","bogus"]');
  assert.deepEqual(readHomeColumns(s), ['file', 'project']);
  s.setItem('kalvoe.home.columns', 'not json');
  assert.deepEqual(readHomeColumns(s), defaultHomeColumns());
  // The popover's keys pick the ledger's columns; narrow lists still drop.
  const show = homeColumnKeys(['file', 'project', 'created', 'edited', 'labels']);
  assert.deepEqual([...show].sort(), ['created', 'edited', 'project', 'tags']);
  assert.deepEqual(homeLedgerColumns({ width: 1600, opened: true, created: true, tags: true, show }).keys, ['project', 'created', 'edited', 'tags']);
  const defaults = homeColumnKeys(defaultHomeColumns());
  assert.deepEqual(homeLedgerColumns({ width: 1600, opened: true, created: true, tags: true, show: defaults }).keys, ['project', 'opened', 'edited', 'size', 'tags']);
  assert.ok(homeLedgerColumns({ width: 520, opened: true, created: true, tags: true, show: defaults }).keys.length < 5);
  assert.match(LEDGER, /show: homeColumnKeys\(shownColumns\)/);
  assert.match(LEDGER, /writeHomeColumns\(globalThis\.localStorage, next\)/);
});

test('Created, Last edited and Last opened: columns, sorts and preview facts', () => {
  for (const key of ['created', 'edited', 'opened']) assert.ok(HOME_SORTS.some(([k]) => k === key), key);
  assert.match(LEDGER, /const HOME_HEAD_LABEL = \{ project: 'Project', opened: 'Last opened', created: 'Created', edited: 'Last edited', size: 'Size', tags: 'Labels' \};/);
  const pane = LEDGER.slice(LEDGER.indexOf('{/* Last edited + Uploaded dates. */}'));
  const order = ['>Last edited<', "columnsOn ? 'Created' : 'Uploaded'", '>Last opened<', '>Labels<'];
  let at = 0;
  for (const mark of order) { const next = pane.indexOf(mark, at); assert.ok(next >= at, mark); at = next; }
});

test('Download: row menu, preview footer and every bulk menu (a zip for two or more)', () => {
  assert.match(LEDGER, /label: 'Export PDF',\s*onClick: \(\) => \{ requestHomeDownload\(doc\.raw\.id\); onOpenDocument\(doc\.raw\); \}/);
  assert.match(LEDGER, /className="btn documents-preview-share" data-home-download=""/);
  assert.match(LEDGER, /data-home-bulk-download=""/);
  assert.match(LEDGER, /download: canDownloadSelection \? \(\) => downloadDocuments\(selectedRaw\) : null/);
  assert.match(LEDGER, /\.\.\.\(canDownloadSelection \? \[\{ label: 'Export PDFs', reason: cloudBlock, onClick: \(\) => downloadDocuments\(selectedRaw\) \}\] : \[\]\)/);
  const items = documentMoreItems({ docs: [{ id: 'a' }, { id: 'b' }], registerItems: [], download: () => {} });
  assert.equal(items[0].label, 'Export PDFs');
  assert.deepEqual(documentMoreItems({ docs: [{ id: 'a' }], registerItems: [] }), []);
  assert.equal(bulkZipName(3), 'Documents (3 files).zip');
  assert.equal(bulkZipName(1), 'Documents (1 file).zip');
  const plan = bulkDownloadPlan([
    { id: '1', name: 'A-101 Plan.pdf', file_path: 'u/1.pdf' },
    { id: '2', name: 'A-101 Plan.pdf', file_path: 'u/2.pdf' },
    { id: '3', name: 'Local.pdf', device_file: true },
  ]);
  assert.deepEqual(plan.files.map((f) => f.path), ['A-101 Plan.pdf', 'A-101 Plan (2).pdf']);
  assert.deepEqual(plan.skipped, ['Local.pdf']);
});

test('loading: the Filter button, the saved columns and the list size hold their place', () => {
  const sub = LOADING.slice(LOADING.indexOf('const LoadingSubtitle'));
  const count = sub.indexOf('documents-file-count');
  const filter = sub.indexOf('className="home-filter-btn');
  const select = sub.indexOf('mobile-header-select-button');
  assert.ok(count > 0 && filter > count && select > filter);
  assert.match(LOADING, /show: homeColumnKeys\(readHomeColumns\(globalThis\.localStorage\)\)/);
  assert.match(LOADING, /density: columnsOn \? readListView\(globalThis\.localStorage\)\.density : 'medium'/);
  assert.match(SKELETON, /homeLedgerColumns\(\{ width, opened: homeColumns\.opened, created: homeColumns\.created, tags: homeColumns\.tags, thumb: row\.thumb, show: homeColumns\.show \|\| null \}\)/);
  assert.match(SKELETON, /className="sk-home-tiles"/);
});
