import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const chrome = (read('../src/mobile/MobilePdfViewerChrome.jsx') + read('../src/mobile/ToolDrawer.jsx'));
const controls = read('../src/mobile/MobileToolSheetControls.jsx');
const css = `${read('../src/mobile/mobilePdfViewer.css')}\n${read('../src/mobile/phoneDrawers.css')}`;
const overlay = read('../src/components/TextEditOverlay.jsx');

/*
 * Owner 2026-10-02, Test 19 (the pen's "..." -> settings sheet): "it doesn't look
 * like a designer built this ... have it be intentional". What the redesign
 * promised and must keep.
 */
test('the sheet is titled with the tool and says nothing it does not mean', () => {
  assert.doesNotMatch(chrome, /<span>Focused on/, 'no "Focused on Shape" line under the title');
  assert.match(chrome, /<header ref={headerRef} className="mobile-tool-sheet__header">\s*<strong>\{sheetTitle\}<\/strong>/);
  // A pen has one colour: no "Border" word unless the tool has two colours.
  assert.match(chrome, /const channelWord = hasFillSheet \? shapeSectionLabel\(shapeSection\) : '';/);
  // No raw hex line, no lone big swatch.
  assert.doesNotMatch(chrome, /large-swatch/);
});

test('the colour row is the shared presets that fit the gutter, the last one custom', () => {
  // CHANGED 2026-10-02 (owner, phone/desktop consistency): ONE preset list on
  // both platforms - the desktop picker's eight (which open with the three
  // quick colours), then the custom cell: nine circles.
  assert.match(chrome, /const MOBILE_ANNOTATION_COLORS = PRESET_COLORS;/);
  assert.match(chrome, /import \{ PRESET_COLORS \} from '\.\.\/components\/CompactColorPicker';/);
  assert.match(controls, /mobile-tool-sheet__custom/);
  assert.match(css, /\.mobile-tool-sheet__swatches \{[\s\S]{0,160}grid-auto-columns: minmax\(0, 1fr\)/);
  assert.match(css, /\.mobile-tool-sheet__swatch \{\s*width: 28px;\s*height: 28px;/);
});

test('no setting in the sheet opens a list outside it; width keeps its typed field', () => {
  assert.doesNotMatch(chrome, /<AnnotationSizeControl/);
  assert.match(chrome, /<SheetScaleSlider[\s\S]{0,200}ariaLabel=\{tool === 'counter' \? 'Counter size' : 'Line width'\}/);
  assert.match(controls, /if \(mixed && !event\.currentTarget\.value\.trim\(\)\) return;/);
  // Sliders keep the picker's drag contract: previews, then ONE commit.
  assert.match(controls, /onChange\(next, \{ phase: 'preview' \}\)/);
  assert.match(controls, /onChange\(next, \{ phase: 'commit' \}\)/);
});

// KAL-1064 (owner 2026-12-30: rows "too tall and thick"): 40px rows, and the
// finger target of a small control is the whole row.
test('every row is a slim finger row on one label column', () => {
  assert.match(css, /--tool-sheet-row-h: 40px;/);
  assert.match(css, /\.mobile-tool-sheet__row \{[\s\S]{0,80}min-height: var\(--tool-sheet-row-h\);[\s\S]{0,80}grid-template-columns: var\(--tool-sheet-label-w\)/);
  assert.match(css, /\.mobile-tool-sheet__seg > button::after \{[\s\S]{0,60}inset: -6px 0;/);
});

/*
 * Test 21: typing in a text box, the owner opened the colour sheet - every swatch
 * tap and every gradient / slider drag focused the text again, which raised the
 * keyboard over the sheet and moved the sheet under the finger.
 */
test('the phone colour and alignment sheets never refocus the text being edited', () => {
  assert.match(overlay, /if \(meta\?\.refocus === false\) return;\s*editableRef\.current\?\.focus\(\{ preventScroll: true \}\);/);
  assert.match(chrome, /editorApi\.setFontColor\?\.\([\s\S]{0,140}\{ \.\.\.meta, refocus: false \},/);
  assert.match(chrome, /editorApi\.setTextAlign\?\.\(next, \{ refocus: false \}\)/);
  assert.match(chrome, /editorApi\.setVerticalAlign\?\.\(next, \{ refocus: false \}\)/);
  // A live edit that carries on never yanks its sheets away (no slide).
  assert.match(chrome, /const editContinues = wasLiveTextEditingRef\.current && liveTextEditing;/);
});
