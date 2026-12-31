// The phone's middle drawer has five named tabs, the same in Survey and
// Walkthru (KAL-1064): Pages, Search, Bookmarks, Layers, Annotations. Comments
// is a list inside Annotations; saved marks sit under Saved in Stamp.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const src = read('src/PDFSidebar.jsx');
const css = read('src/mobile/mobilePdfViewer.css');

test('hub tabs show their word and carry it as their name', () => {
  assert.doesNotMatch(css, /\.mobile-pdf-hub-tab > span[^{]*\{ display: none/);
  assert.match(src, /mobile-pdf-hub-tab\$\{isActive[\s\S]{0,400}?aria-label=\{tab\.label\}/);
});

test('Comments is a list inside Annotations, and the dock names the tab', () => {
  assert.match(src, /const ANNOTATION_VIEWS = Object\.freeze\(\['markups', 'comments'\]\)/);
  assert.match(src, /annotationViews\.length \? \[\{ id: 'annotations', label: 'Annotations'/);
  assert.match(src, /mobileMode && annotationsTabOpen && annotationViews\.length > 1/);
  assert.match(read('src/mobile/MobilePdfViewerChrome.jsx'), /comments: 'Annotations', markups: 'Annotations'/);
});

test('saved marks leave the tabs only when the Stamp drawer holds them', () => {
  assert.match(src, /tab\.id !== 'library' \|\| !savedInStamp/);
  assert.match(src, /savedInStamp\] = useState\(\(\) => mobileMode && isFeatureOn\('stamp-tool'\)\)/);
});
