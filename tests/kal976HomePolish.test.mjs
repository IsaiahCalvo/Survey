/* KAL-976: finish pass over Survey outside the document viewer. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ledgerRowHeight, readCachedReviews, writeCachedReviews } from '../src/home/documentReview.js';
import { clearLibraryListCache } from '../src/hooks/libraryListCache.js';

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');

function memoryStorage() {
  const map = new Map();
  return {
    get length() { return map.size; },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

test('the marks line paints from the device copy, per person, and goes at sign-out', () => {
  const storage = memoryStorage();
  const reviews = new Map([['doc-1', { status: 'approved', ownerId: 'u2', ownerName: 'Sam', markupCount: 4 }]]);
  writeCachedReviews('u1', reviews, { storage });
  const back = readCachedReviews('u1', { storage }).get('doc-1');
  assert.equal(back.markupCount, 4);
  assert.equal(back.ownerName, 'Sam');
  assert.equal(readCachedReviews('u2', { storage }).size, 0);
  clearLibraryListCache({ storage });
  assert.equal(readCachedReviews('u1', { storage }).size, 0);
});

test('a row holds the height it will really have', () => {
  const base = { pad: 8, thumb: 44 };
  assert.equal(ledgerRowHeight(base), 44);
  const sheet = ledgerRowHeight({ ...base, sheetLine: true });
  assert.equal(sheet, 52);
  assert.equal(ledgerRowHeight({ ...base, sheetLine: true, review: { markupCount: null } }), sheet);
  assert.ok(ledgerRowHeight({ ...base, sheetLine: true, review: { markupCount: 3 } }) > sheet);
});

test('the Filter popover hangs from the body, so its ticks never use --gold', () => {
  // --gold is set on .survey-hub only; outside it the ticked box had no fill.
  const css = read('home/homeLibrary.css').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(css, /var\(--gold\b/);
});

test('focus moved by a tap or a click shows no tooltip', () => {
  assert.match(read('components/Tooltip.jsx'), /if \(isFocus && [^\n]*'data-focus-ring'\) === 'pointer'\) return;/);
});

test('an Archive that cannot load says so in plain words and tries again', () => {
  const screen = read('home/ArchiveScreen.jsx');
  assert.match(screen, /failureWords\('Couldn’t load your archive', error\)/);
  assert.doesNotMatch(screen, /error\?\.message/);
  const container = read('home/ArchiveScreenContainer.jsx');
  assert.match(container, /useAutoRetryLoad\(loadFailed, refresh\)/);
  // A failed re-read must not wipe the rows on screen.
  assert.doesNotMatch(container, /setItems\(loadError \? \[\]/);
});

test('project lists load as grey rows, not a line of words', () => {
  assert.match(read('projectItems/ProjectItemsPanel.jsx'), /<ListRowsSkeleton rows=\{4\} bare label=\{`Loading /);
  assert.match(read('projectItems/ProjectActivityPanel.jsx'), /<ListRowsSkeleton rows=\{4\} bare label="Loading activity…" \/>/);
});

test('every new-page dialog shares one choice button, with hover and press', () => {
  assert.match(read('home/ChoiceRow.jsx'), /paper-template-choice/);
  assert.match(read('home/PaperTemplatesDialog.jsx'), /<ChoiceRow /);
  assert.match(read('components/BlankPageDialog.jsx'), /<ChoiceRow /);
  const css = read('home/paperTemplates.css');
  assert.match(css, /\.paper-template-choice:not\(\.is-picked\):not\(:disabled\):hover \{ background: var\(--hover\)/);
  assert.match(css, /\.paper-template-choice:not\(\.is-picked\):not\(:disabled\):active \{ background: var\(--pressed\)/);
});
