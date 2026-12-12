// KAL-907: Survey's Home Documents screen must not move after its first
// paint. Survey is the suite's design standard, so the loaded look stays as it
// is: these guard the loading skeleton against drifting from the real screen,
// the list's columns against a first frame at width 0, and the preview box
// against changing shape when its picture arrives.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  MAX_THUMB_ASPECTS,
  THUMB_ASPECTS_KEY,
  readThumbAspect,
  rememberThumbAspect,
  resetThumbAspectsForTests,
  thumbAspectKey,
} from '../src/services/thumbnailAspects.js';
import { contentBoxWidth, homeLedgerColumns } from '../src/home/homeLibrary.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const LEDGER = read('../src/home/DocumentsLedger.jsx');
const LOADING = read('../src/home/HubLoading.jsx');
const HUB = read('../src/home/SurveyHub.jsx');
const THUMB = read('../src/home/PdfPageThumb.jsx');
const SKELETON = read('../src/components/Skeleton.jsx');
const SKELETON_CSS = read('../src/components/skeleton.css');
const HUB_CSS = read('../src/home/hub.css');
const REVIEW_CSS = read('../src/home/documentReview.css');

const squash = (text) => text.replace(/\s+/g, ' ').trim();
const rule = (css, selector) => {
  const at = css.indexOf(`${selector} {`);
  assert.notEqual(at, -1, `missing ${selector}`);
  return css.slice(at, css.indexOf('}', at) + 1);
};
// The grid-template-columns inside the block after `marker` (one @container
// block or the top level).
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const columnsAfter = (css, marker, selector) => {
  const pattern = marker
    ? new RegExp(`${escape(marker)}\\s*\\{\\s*${escape(selector)}`)
    : new RegExp(escape(selector));
  const found = pattern.exec(css);
  assert.ok(found, `missing ${selector} in ${marker || 'top level'}`);
  const match = /grid-template-columns:\s*([^;]+);/.exec(css.slice(found.index));
  return squash(match[1]);
};

const memoryStorage = () => {
  const data = new Map();
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    data,
  };
};

test('the list measures its width before the first paint', () => {
  assert.match(LEDGER, /useLayoutEffect\(\(\) => \{\s*const el = listScrollRef\.current;[\s\S]*?setListWidth\(Math\.round\(contentBoxWidth\(el\)\)\);[\s\S]*?new ResizeObserver/);
  assert.doesNotMatch(LEDGER, /useEffect\(\(\) => \{\s*const el = listScrollRef\.current;/);

  const el = {
    offsetWidth: 702,
    clientWidth: 701,
    getBoundingClientRect: () => ({ width: 701.6 }),
  };
  const saved = globalThis.getComputedStyle;
  globalThis.getComputedStyle = () => ({ borderLeftWidth: '0px', borderRightWidth: '1px', paddingLeft: '0px', paddingRight: '0px' });
  try {
    // Border off; no scrollbar (offsetWidth - clientWidth is the border).
    assert.equal(contentBoxWidth(el), 700.6);
    assert.equal(contentBoxWidth(null), 0);
  } finally {
    globalThis.getComputedStyle = saved;
  }
  // The measured width is what picks the columns: at 0 every column shows.
  assert.ok(homeLedgerColumns({ width: 0, opened: true, created: true }).keys.length
    > homeLedgerColumns({ width: 520, opened: true, created: true }).keys.length);
});

test('a page shape is remembered beside its picture and read back at once', () => {
  resetThumbAspectsForTests();
  const storage = memoryStorage();
  const doc = { id: 'd1', content_sha256: 'abc' };
  assert.equal(readThumbAspect(doc, storage), null);
  rememberThumbAspect(thumbAspectKey(doc), 1224 / 792, storage);
  assert.equal(readThumbAspect(doc, storage), 1224 / 792);

  // A new visit reads it from storage, before any IndexedDB answer.
  resetThumbAspectsForTests();
  assert.ok(Math.abs(readThumbAspect(doc, storage) - 1224 / 792) < 1e-3);
  assert.ok(JSON.parse(storage.data.get(THUMB_ASPECTS_KEY))['d1::abc']);

  // A re-upload (new stamp) starts again; a nonsense shape is ignored.
  assert.equal(readThumbAspect({ id: 'd1', content_sha256: 'new' }, storage), null);
  rememberThumbAspect('k', Number.NaN, storage);
  rememberThumbAspect('k', 0, storage);
  assert.equal(JSON.parse(storage.data.get(THUMB_ASPECTS_KEY)).k, undefined);

  // A file with no stable stamp is kept for this page only.
  const local = { id: 'local-1' };
  rememberThumbAspect(thumbAspectKey(local), 0.5, storage);
  assert.equal(readThumbAspect(local, storage), 0.5);
  assert.equal(JSON.parse(storage.data.get(THUMB_ASPECTS_KEY))['id:local-1'], undefined);

  // Bounded.
  for (let i = 0; i < MAX_THUMB_ASPECTS + 20; i += 1) rememberThumbAspect(`k${i}::s`, 1, storage);
  assert.ok(Object.keys(JSON.parse(storage.data.get(THUMB_ASPECTS_KEY))).length <= MAX_THUMB_ASPECTS);

  // Storage that throws still leaves memory working.
  resetThumbAspectsForTests();
  const broken = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); } };
  rememberThumbAspect('x::y', 0.7, broken);
  assert.equal(readThumbAspect({ id: 'x', content_sha256: 'y' }, broken), 0.7);
  resetThumbAspectsForTests();

  // A file with a stable stamp never borrows an older id-only shape (Bugbot, PR 2518).
  rememberThumbAspect('id:same', 2, storage);
  assert.equal(readThumbAspect({ id: 'same', content_sha256: 'fresh' }, storage), null);
  resetThumbAspectsForTests();
});

test('the preview box starts at the remembered page shape', () => {
  assert.match(THUMB, /const aspect = data\?\.aspect \|\| cachedAspect\(docId\) \|\| readThumbAspect\(doc\) \|\| DEFAULT_ASPECT;/);
  // Remembered from the device store's answer and from every new render.
  assert.match(THUMB, /if \(stored\) \{\s*\/\/[^\n]*\n\s*rememberThumbAspect\(persistKey, stored\.aspect\);/);
  assert.match(THUMB, /const result = await renderFirstPage\(arrayBuffer\);\s*rememberThumbAspect\(thumbAspectKey\(doc\), result\.aspect\);/);
});

test('the loading header holds the real buttons at their own widths', () => {
  // The loaded header's words, for the same props.
  assert.match(LEDGER, /<Icon name="plus" size=\{12\} \/>New \/ Import/);
  assert.match(LEDGER, /<Icon name="upload" size=\{12\} \/>Upload/);
  assert.match(LEDGER, /className="btn documents-desktop-new" data-sheet-register-export="desktop"/);
  assert.match(LOADING, /<Icon name="plus" size=\{12\} \/>New \/ Import/);
  assert.match(LOADING, /<Icon name="upload" size=\{12\} \/>Upload/);
  assert.match(LOADING, /<HeldButton className="btn documents-desktop-new">\s*<Icon name="download" size=\{12\} \/><span className="documents-desktop-label">Export list<\/span>/);
  assert.match(LOADING, /<HeldButton className="btn primary hub-loading-primary-action documents-desktop-upload">/);
  assert.match(LOADING, /style=\{\{ visibility: 'hidden' \}\}/);
  assert.doesNotMatch(LOADING, /width: 73\.2/);
  assert.match(LOADING, /exportList=\{registerOn\}/);
  assert.match(LOADING, /isFeatureOn\('sheet-register'\)/);
  assert.match(HUB, /const documentsPrimaryAction = onSuiteImport \? 'new-import' : onUpload \? 'upload' : null;/);
  assert.match(HUB, /<HubLoading \{\.\.\.common\} tab="documents" primaryAction=\{documentsPrimaryAction\} \/>/);
  // Desktop shows the Select toolbar in the loaded subtitle; the loading one
  // holds it too.
  assert.match(LOADING, /documents-mobile-select-sort-row documents-select-toolbar/);
});

test('the skeleton card splits and sizes like the loaded Documents card', () => {
  // Card: 2.2 : 1, the pane a third of 3.2 parts.
  assert.match(LEDGER, /gridTemplateColumns: showPreview \? 'minmax\(0, 2\.2fr\) minmax\(0, 1fr\)'/);
  assert.match(rule(SKELETON_CSS, '.sk-docs'), /grid-template-columns: minmax\(0, 2\.2fr\) minmax\(0, 1fr\)/);
  assert.match(HUB_CSS, /\.documents-desktop-card, \.archive-desktop-card\) > aside \{\s*min-width: calc\(100cqw \/ 3\.2\);/);
  assert.match(rule(SKELETON_CSS, '.sk-docs-aside'), /min-width: calc\(100cqw \/ 3\.2\)/);
  assert.doesNotMatch(SKELETON_CSS, /clamp\(200px, 31%, 398px\)/);

  // List columns, wide and at both narrow-pane drops.
  assert.match(HUB_CSS, /\.documents-ledger-scroll \{ container-type: inline-size; \}/);
  assert.match(rule(SKELETON_CSS, '.sk-docs-list'), /container-type: inline-size/);
  const real = '.survey-hub .documents-ledger-grid.is-preview';
  const sk = '.sk-docs-head, .sk-docs-row';
  assert.equal(columnsAfter(SKELETON_CSS, null, `${sk} {`), columnsAfter(HUB_CSS, null, `${real} {`));
  assert.equal(columnsAfter(SKELETON_CSS, '@container (max-width: 620px)', sk), columnsAfter(HUB_CSS, '@container (max-width: 620px)', real));
  assert.equal(columnsAfter(SKELETON_CSS, '@container (max-width: 480px)', sk), columnsAfter(HUB_CSS, '@container (max-width: 480px)', real));
  assert.match(SKELETON, /className="sk-col-project"/);
  assert.match(SKELETON, /className="sk-col-size"/);
  assert.match(SKELETON_CSS, /\.sk-docs-head, \.sk-docs-row \{[^}]*border-left: 2px solid transparent/);
  assert.match(LEDGER, /borderLeft: '2px solid transparent',\n\};/);

  // Header: 8 px above and below one 11/600 line, and a 1 px rule.
  assert.match(LEDGER, /fontSize: 11, letterSpacing: 0,\s*color: 'var\(--ink-200\)', fontWeight: 600,\s*padding: '8px 0'/);
  assert.match(rule(SKELETON_CSS, '.sk-docs-head'), /padding: 8px 0; font-size: 11px; font-weight: 600/);

  // Row: the two-line Last edited cell sets it.
  assert.match(LEDGER, /<div className="nums" style=\{\{ fontSize: 11, padding: '10px 0', lineHeight: 1\.35 \}\}>/);
  assert.match(LEDGER, /borderBottom: '1px solid var\(--border\)',/);
  // Thumbnail column: the 23 x 30 page.
  assert.match(LEDGER, /<div style=\{\{ width: 23, height: 30, flex: 'none' \}\}>/);
  assert.match(SKELETON, /<SkeletonBlock w=\{23\} h=\{30\} paper \/>/);

  // Preview: 18 px pane, 24 px close button row, 15/700 name 10 px under it,
  // 12 px details 4 px under that, the page 14 px lower, at most 360 px.
  assert.match(LEDGER, /<aside inert=\{!showPreview\} style=\{\{ padding: 18,/);
  assert.match(rule(HUB_CSS, '.hub-icon-btn'), /height: 24px/);
  assert.match(LEDGER, /marginTop: 10, fontSize: 15, fontWeight: 700/);
  assert.match(LEDGER, /className="meta" style=\{\{ marginTop: 4, fontSize: 12/);
  assert.match(LEDGER, /marginTop: 14, maxHeight: 360, flex: '0 1 auto', minHeight: 0/);
  const aside = SKELETON_CSS.slice(SKELETON_CSS.indexOf('.sk-docs-aside {'));
  assert.match(aside, /padding: 18px/);
  assert.match(aside, /\.sk-aside-head \{ flex: none; height: 24px;/);
  assert.match(aside, /\.sk-aside-title \{ flex: none; margin-top: 10px; font: 700 15px var\(--font-ui\); \}/);
  assert.match(aside, /\.sk-aside-meta \{ flex: none; margin-top: 4px; font-size: 12px; \}/);
  assert.match(aside, /\.sk-aside-preview \{ margin-top: 14px; max-height: 360px; flex: 0 1 auto; min-height: 0;/);
  // The picture is Letter, as PdfPageThumb's first box, not square.
  assert.match(THUMB, /const DEFAULT_ASPECT = 612 \/ 792;/);
  assert.match(aside, /\.sk-preview \{ width: 100%; aspect-ratio: 612 \/ 792; flex: 0 1 auto; min-height: 0; \}/);
  assert.match(THUMB, /\{ width: '100%', aspectRatio: String\(aspect\), flex: '0 1 auto', minHeight: 0, borderRadius: 2 \}/);
});

test('the skeleton holds the review and register chip rows that will show', () => {
  // Shown on load only under their flags, over the list header.
  assert.match(LEDGER, /\{reviewOn && mapped\.length > 0 && !viewIsEmpty && \(\s*<ReviewChips/);
  assert.match(LEDGER, /\{registerOn && mapped\.length > 0 && !viewIsEmpty && \(\s*<RegisterChips/);
  assert.match(LOADING, /const reviewChips = tab === 'documents' && isFeatureOn\('document-review'\);/);
  assert.match(LOADING, /const chipRows = \[reviewChips && 'review', registerOn && 'register'\]\.filter\(Boolean\);/);
  assert.match(SKELETON, /chipRowNames\(chipRows\)\.map/);
  // The grey pills wrap where the real chips do (Bugbot, PR 2518).
  assert.match(rule(REVIEW_CSS, '.doc-review-chips'), /flex-wrap: wrap/);
  assert.match(rule(SKELETON_CSS, '.sk-docs-chips'), /flex-wrap: wrap/);
  assert.match(SKELETON, /review: \[98, 85, 90, 146, 87, 44, 80, 73\]/);
  assert.match(SKELETON, /REGISTER_DISCIPLINE_CHIPS = \[/);
  assert.match(SKELETON, /'Architectural'/);
  assert.match(SKELETON, /REGISTER_OPEN_CHIPS = \['Open items', 'No open items'\]/);
  assert.match(SKELETON, /name === 'register'/);
  assert.match(rule(SKELETON_CSS, '.sk-docs-chip-hold'), /height: 24px/);
  assert.match(rule(SKELETON_CSS, '.sk-docs-chip-hold'), /padding: 0 10px/);
  assert.match(rule(SKELETON_CSS, '.sk-docs-chip-hold'), /font-size: 12px/);
  // Same height: 8 px above and below, 24 px chips.
  assert.match(rule(REVIEW_CSS, '.doc-review-chips'), /padding: 8px 10px/);
  assert.match(rule(REVIEW_CSS, '.doc-review-chip'), /height: 24px/);
  assert.match(rule(SKELETON_CSS, '.sk-docs-chips'), /padding: 8px 10px/);
  assert.match(SKELETON, /w=\{w\} h=\{24\}/);
});
