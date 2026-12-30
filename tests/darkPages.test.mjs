import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DARK_PAGES_ATTR, DARK_PAGES_KEY, applyDarkPages, loadDarkPages, setDarkPages } from '../src/utils/darkPages.js';

function memoryStorage() {
  const map = new Map();
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)) };
}
function fakeRoot() {
  const attrs = {};
  return { attrs, setAttribute: (k, v) => { attrs[k] = v; }, removeAttribute: (k) => { delete attrs[k]; } };
}

test('dark pages is saved per device and lives on <html>', () => {
  const storage = memoryStorage();
  const root = fakeRoot();
  assert.equal(loadDarkPages(storage), false);
  assert.equal(setDarkPages(true, { storage, root }), true);
  assert.equal(storage.getItem(DARK_PAGES_KEY), '1');
  assert.equal(root.attrs[DARK_PAGES_ATTR], 'on');
  assert.equal(loadDarkPages(storage), true);
  setDarkPages(false, { storage, root });
  assert.equal(root.attrs[DARK_PAGES_ATTR], undefined);
  assert.equal(loadDarkPages(storage), false);
});

test('broken storage never throws', () => {
  const broken = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); } };
  assert.equal(loadDarkPages(broken), false);
  assert.doesNotThrow(() => setDarkPages(true, { storage: broken, root: fakeRoot() }));
  assert.doesNotThrow(() => applyDarkPages(true, null));
});

test('only the page image is inverted, and never in print', () => {
  const css = readFileSync(new URL('../src/styles/darkPages.css', import.meta.url), 'utf8');
  assert.match(css, /html\[data-dark-pages="on"\] :is\(\.survey-pdfjs-page-canvas, \.survey-pdfjs-detail-tile\) \{\s*filter: invert/);
  assert.match(css, /@media print/);
  // A mark is never inverted: a black one alone is shown in soft white.
  const rules = css.replace(/\/\*[\s\S]*?\*\//g, '').split('}').filter((rule) => /data-svg-annotation-layer/.test(rule));
  assert.equal(rules.length, 3);
  for (const rule of rules) assert.doesNotMatch(rule, /filter/);
  assert.match(css, /@media screen \{[\s\S]*data-svg-annotation-layer/);
});

test('the switch sits on the desktop rail and in the phone zoom menu, behind the flag', () => {
  const toggle = readFileSync(new URL('../src/components/DarkPagesToggle.jsx', import.meta.url), 'utf8');
  assert.match(toggle, /isFeatureOn\('dark-pages'\)/);
  const shell = readFileSync(new URL('../src/AppShell.jsx', import.meta.url), 'utf8');
  assert.match(shell, /<DarkPagesToggle render=/);
  const phone = readFileSync(new URL('../src/mobile/MobilePdfViewerChrome.jsx', import.meta.url), 'utf8');
  assert.match(phone, /<span>Dark pages<\/span>/);
  assert.match(phone, /<DarkPagesToggle render=\{\(\) => null\} \/>/);
});

// A :has() rule whose last part is only [style] makes the browser work out
// every styled thing in the app again whenever a sheet comes into view.
test('no :has() rule ends in a bare [style] test', () => {
  const files = readdirSync(new URL('../src/', import.meta.url), { recursive: true }).filter((file) => file.endsWith('.css'));
  assert.ok(files.length > 20);
  for (const file of files) {
    const css = readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const [, selector] of css.matchAll(/([^{}]+)\{/g)) assert.doesNotMatch(selector, /:has\([^{]*\)[^,{]*[\s>+~][a-z]*\[style/, file);
  }
});

test('words in a box with no fill sit on the page, words on a fill do not', async () => {
  const source = readFileSync(new URL('../src/utils/svgAnnotationRenderers.jsx', import.meta.url), 'utf8');
  const body = source.match(/export const wordsOnPaper = ([\s\S]*?\n\));/)[1];
  const wordsOnPaper = new Function(`return ${body}`)();
  for (const fill of [null, '', 'none', 'transparent', 'rgba(255, 255, 255, 0)']) assert.equal(wordsOnPaper(fill), '');
  for (const fill of ['#fff', 'white', 'rgba(255, 255, 255, 0.4)']) assert.equal(wordsOnPaper(fill), undefined);
  assert.equal(source.match(/data-words-on-paper=\{wordsOnPaper\(/g).length, 2);
});
