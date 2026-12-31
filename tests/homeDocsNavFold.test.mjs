// KAL-907 round 3 (Dec 16): the rail's Documents fold and the narrow-window
// preview rule. All files, Shared by me, Shared with me and the Labels group
// fold under the Documents row (folded by default, remembered per device,
// opened by itself when a shared view or a label is picked), and the preview
// pane hides when the card is too narrow for the list beside it. Survey is the
// standard Walkthru and Plot copy, so the numbers here are the suite's.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  DOCS_NAV_OPEN_KEY,
  LEDGER_LIST_MIN,
  PREVIEW_HIDE_BELOW,
  PREVIEW_PANE_MIN,
  docsNavCountPlacement,
  docsNavHasActive,
  nextDocsNavOpen,
  previewPaneFits,
  readDocsNavOpen,
  writeDocsNavOpen,
} from '../src/home/homeLibrary.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const SHELL = read('../src/home/HubShell.jsx');
const LEDGER = read('../src/home/DocumentsLedger.jsx');
const LOADING = read('../src/home/HubLoading.jsx');
const BITS = read('../src/home/HomeLibraryBits.jsx');
const HUB_CSS = read('../src/home/hub.css');
const LIB_CSS = read('../src/home/homeLibrary.css');
const SKELETON_CSS = read('../src/components/skeleton.css');

const memoryStorage = () => {
  const data = new Map();
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    data,
  };
};

test('the fold is shut by default, and for a storage that throws', () => {
  assert.equal(DOCS_NAV_OPEN_KEY, 'kalvoe.home.docsNavOpen');
  assert.equal(readDocsNavOpen(memoryStorage()), false);
  assert.equal(readDocsNavOpen(undefined), false);
  assert.equal(readDocsNavOpen({ getItem: () => { throw new Error('private mode'); } }), false);
  // HubShell starts from the remembered value.
  assert.match(SHELL, /useState\(\(\) => readDocsNavOpen\(globalThis\.localStorage\)\)/);
});

test('the chevron\'s choice is remembered per device as "1" / "0"', () => {
  const storage = memoryStorage();
  writeDocsNavOpen(storage, true);
  assert.equal(storage.data.get(DOCS_NAV_OPEN_KEY), '1');
  assert.equal(readDocsNavOpen(storage), true);
  writeDocsNavOpen(storage, false);
  assert.equal(storage.data.get(DOCS_NAV_OPEN_KEY), '0');
  assert.equal(readDocsNavOpen(storage), false);
  assert.doesNotThrow(() => writeDocsNavOpen({ setItem: () => { throw new Error('full'); } }, true));
  // Only the toggle writes; opening by itself is not remembered.
  const writes = SHELL.match(/writeDocsNavOpen\(/g) || [];
  assert.equal(writes.length, 1);
  assert.match(SHELL, /const toggle = \(\) => \{\s*const next = !open;\s*setOpen\(next\);\s*writeDocsNavOpen\(globalThis\.localStorage, next\);/);
});

test('a picked shared view or label opens the fold by itself', () => {
  assert.equal(docsNavHasActive({ view: 'all', tag: null }), false);
  assert.equal(docsNavHasActive({ view: 'shared-by-me', tag: null }), true);
  assert.equal(docsNavHasActive({ view: 'shared-with-me' }), true);
  assert.equal(docsNavHasActive({ view: 'all', tag: 'Electrical' }), true);

  // Becoming active opens it, from shut.
  assert.equal(nextDocsNavOpen({ open: false, wasActive: false, active: true }), true);
  // Already active: the person's own fold stands (they may shut it again).
  assert.equal(nextDocsNavOpen({ open: false, wasActive: true, active: true }), false);
  // Nothing picked any more: it stays as it was, open or shut.
  assert.equal(nextDocsNavOpen({ open: true, wasActive: true, active: false }), true);
  assert.equal(nextDocsNavOpen({ open: false, wasActive: false, active: false }), false);

  assert.match(LEDGER, /documentsNavActive=\{Boolean\(documentsNav\) && docsNavHasActive\(\{ view: homeView, tag: tagFilters\[0\] \|\| null \}\)\}/);
  assert.match(SHELL, /useDocsNavOpen\(documentsNavActive\)/);
});

test('the All files count sits on Documents while shut, on All files only while open', () => {
  assert.equal(docsNavCountPlacement(false), 'documents');
  assert.equal(docsNavCountPlacement(true), 'all-files');
  assert.match(LEDGER, /documentsCount=\{documentsNav \? viewCounts\.all : undefined\}/);
  assert.match(SHELL, /const countHere = docsNavCountPlacement\(docsNavOpen\) === 'documents' && documentsCount !== undefined;/);
  // A count still loading is a grey digit, never a 0 (#2399).
  assert.match(SHELL, /value == null\s*\? <span className="nav-count is-pending" aria-hidden="true" data-count-pending="" \/>/);
  // The rows under it keep their counts (All files included).
  assert.match(BITS, /<ViewCount className="home-nav-item__count" value=\{counts\[key\]\} \/>/);
  // Projects and Templates carry no count: only the Documents row gets one.
  assert.match(SHELL, /key === 'documents' && documentsNav\s*\? documentsRow\(key, icon, label, disabled\)/);
  assert.equal((SHELL.match(/<NavCount /g) || []).length, 1);
});

test('the chevron is a labelled button that says what it controls', () => {
  assert.match(SHELL, /className="nav-fold-toggle"/);
  assert.match(SHELL, /aria-expanded=\{docsNavOpen\}/);
  assert.match(SHELL, /aria-controls=\{docsNavId\}/);
  assert.match(SHELL, /aria-label=\{docsNavOpen \? 'Hide document filters' : 'Show document filters'\}/);
  assert.match(SHELL, /<Icon name=\{docsNavOpen \? 'chevronDown' : 'chevronRight'\} size=\{12\}/);
  // The controlled element is always on the page, open or shut, and folds
  // with the shared Expander (--motion-collapse).
  assert.match(SHELL, /<div key="documents-nav" id=\{docsNavId\} className="nav-docs-fold" data-docs-nav-fold="">\s*<Expander open=\{docsNavOpen\}>\{documentsNav\}<\/Expander>/);
  // A sibling of the Documents button, never inside it.
  assert.match(SHELL, /\{navBtn\(key, icon, label, disabled, countHere \? <NavCount value=\{documentsCount\} \/> : null\)\}\s*<button\s+type="button"\s+className="nav-fold-toggle"/);
});

test('the rows below sit where they would with no fold, open or shut', () => {
  // Flex, not a grid: a grid row does not take in the fold's -2px, so the gap
  // under Documents was twice the others (KAL-1053).
  assert.match(HUB_CSS, /\.survey-hub \.nav \{ margin-top: 18px; display: flex; flex-direction: column; gap: 2px; \}/);
  assert.match(HUB_CSS, /\.survey-hub \.nav > \* \{ flex: none; min-width: 0; \}/);
  assert.match(HUB_CSS, /\.survey-hub \.nav-docs-fold \{ min-width: 0; margin-top: -2px; \}/);
  assert.match(HUB_CSS, /\.survey-hub \.nav-docs-fold \.home-nav-section \{ padding-top: 2px; \}/);
  // The chevron's 24px button lies over the row's 30px right padding.
  assert.match(HUB_CSS, /\.survey-hub \.nav \.nav-docs-row > button:first-child \{ padding-right: 30px; \}/);
  assert.match(HUB_CSS, /\.nav-fold-toggle \{\s*[^}]*position: absolute; top: 0; bottom: 0; right: 3px; width: 24px; height: 24px; margin: auto 0;/);
  // One highlight at a time still holds with the new structure.
  assert.match(LIB_CSS, /\.nav-docs-row:has\(\+ \.nav-docs-fold \.home-nav-item\.active\) > button\.active \{ background: transparent; font-weight: 600; \}/);
  assert.doesNotMatch(LIB_CSS, /button\.active:has\(\+ \* \.home-nav-item\.active\)/);
});

test('the loading frame draws the same fold, so the rail does not jump', () => {
  // KAL-907 round 5: Projects and Templates take the hub's fold (undefined =
  // "draw the hub's copy"), so the rail is the same on every page.
  assert.match(LOADING, /const documentsNav = tab === 'documents' \? loadingDocumentsNav\(user, view, pickView\) : undefined;/);
  assert.match(LOADING, /documentsNav=\{documentsNav\}\s*documentsCount=\{documentsNav \? null : undefined\}/);
  // Same flags as DocumentsLedger: shared views, or labels the person can load.
  assert.match(LOADING, /isFeatureOn\('home-shared-views'\)/);
  assert.match(LOADING, /isFeatureOn\('home-tags'\) && homeExtrasAvailable\(user\?\.id \|\| null\)/);
  assert.match(LEDGER, /const documentsNav = \(sharedViewsOn \|\| tagsReady\) \?/);
  // Labels still loading: grey rows, never "No labels yet".
  assert.match(LOADING, /tags=\{tagsReady \? \[\] : null\}\s*tagsKnown=\{false\}/);
});

test('the preview pane hides when the card cannot hold it beside the list', () => {
  assert.equal(PREVIEW_PANE_MIN, 190);
  assert.equal(LEDGER_LIST_MIN, 32 + 54 + 160 + 36 + 2);
  // The pane is a third of 3.2 parts of the card.
  assert.equal(PREVIEW_HIDE_BELOW, Math.ceil(Math.max(PREVIEW_PANE_MIN * 3.2, (LEDGER_LIST_MIN * 3.2) / 2.2)));
  assert.equal(PREVIEW_HIDE_BELOW, 608);
  assert.ok((PREVIEW_HIDE_BELOW / 3.2) >= PREVIEW_PANE_MIN);
  assert.ok((PREVIEW_HIDE_BELOW * 2.2) / 3.2 >= LEDGER_LIST_MIN);

  // A 500px desktop window: 168px rail, 8px each side, 1px card border.
  const cardAt = (windowWidth) => windowWidth - 168 - 16 - 2;
  assert.equal(previewPaneFits(cardAt(500)), false);
  assert.equal(previewPaneFits(cardAt(744)), false);
  assert.equal(previewPaneFits(cardAt(820)), true);
  assert.equal(previewPaneFits(cardAt(1440)), true);
  assert.equal(previewPaneFits(0), true);

  // The CSS says the same: the body is the card plus its 1px borders.
  const body = PREVIEW_HIDE_BELOW + 2;
  assert.match(HUB_CSS, /@media screen and \(min-device-width: 600px\) and \(min-device-height: 600px\), screen and \(not \(pointer: coarse\)\) and \(not \(hover: none\)\) and \(not \(\(any-pointer: coarse\) and [^{]*\)\)\) \{\s*\.survey-hub \.documents-ledger-body \{ container: docs-body \/ inline-size; \}/);
  const hide = new RegExp(`@container docs-body \\(width < ${body}px\\) \\{\\s*\\.survey-hub \\.documents-desktop-card \\{ grid-template-columns: minmax\\(0, 1fr\\) minmax\\(0, 0fr\\) !important; \\}\\s*\\.survey-hub \\.documents-desktop-card > aside \\{ display: none !important; \\}`);
  assert.match(HUB_CSS, hide);
  // The loading card hides its pane at the same width.
  assert.match(SKELETON_CSS, /\.sk-hub \{ container: sk-hub \/ inline-size; \}/);
  assert.match(SKELETON_CSS, new RegExp(`@container sk-hub \\(width < ${body}px\\) \\{\\s*\\.sk-docs \\{ grid-template-columns: minmax\\(0, 1fr\\); \\}\\s*\\.sk-docs-aside \\{ display: none; \\}`));
  // The phone layout has no pane and keeps its own rules.
  assert.doesNotMatch(HUB_CSS, /@media screen and \(max-device-width: 599px\) and \(pointer: coarse\), screen and \(max-device-height: 599px\) and \(pointer: coarse\)[^{]* \{\s*\.survey-hub \.documents-ledger-body \{ container/);
});
