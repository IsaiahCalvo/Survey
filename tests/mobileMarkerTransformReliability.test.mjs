import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { PRESS_HANDLE_SELECTOR } from '../src/utils/touchLongPress.js';

const viewerSource = fs.readFileSync(new URL('../src/PDFViewer.jsx', import.meta.url), 'utf8');
const containerSource = fs.readFileSync(
  new URL('../src/components/PdfjsViewerContainer.jsx', import.meta.url),
  'utf8',
);
const selectionSource = fs.readFileSync(
  new URL('../src/components/SVGSelectionOverlay.jsx', import.meta.url),
  'utf8',
);
const annotationLayerSource = fs.readFileSync(
  new URL('../src/components/SVGAnnotationLayer.jsx', import.meta.url),
  'utf8',
);
const textActionBarSource = fs.readFileSync(
  new URL('../src/components/TextSelectionActionBar.jsx', import.meta.url),
  'utf8',
);
const interactionSource = fs.readFileSync(
  new URL('../src/hooks/useSVGInteraction.js', import.meta.url),
  'utf8',
);
const lifecycleSource = fs.readFileSync(
  new URL('../agent-cli/mobile-annotations/lifecycle.mjs', import.meta.url),
  'utf8',
);
const surveyRegionSource = fs.readFileSync(
  new URL('../agent-cli/mobile-annotations/survey-region.mjs', import.meta.url),
  'utf8',
);

test('annotation watchdog does not remount a healthy SVG layer when all raw objects are filtered', () => {
  assert.match(
    viewerSource,
    /const svgRoot = wrapper\?\.querySelector\?[\s\S]{0,900}const mismatch = [^;]*!svgRoot/,
  );
  assert.doesNotMatch(viewerSource, /groupCount === 0/);
});

test('mobile long-press menu never arms from resize or rotation handles', () => {
  // Touch audit 2026-10-13: the long press runs on every touch screen and is
  // driven by utils/touchLongPress.js; the handle test is one helper used by
  // the finger and the pen paths alike.
  assert.match(
    containerSource,
    /const onHandle = \(target\) => Boolean\(target\?\.closest\?\.\(`\$\{PRESS_HANDLE_SELECTOR\}, \[data-poly-edge-hit\]`\)\);/,
  );
  // The grabbers' names live in one place since KAL-1018 (the Move handle was missing).
  for (const grabber of ['data-resize-handle', 'data-rotation-handle', 'data-handle-hit-pad', 'data-box-move-grip']) {
    assert.ok(PRESS_HANDLE_SELECTOR.includes(`[${grabber}]`), grabber);
  }
  assert.match(containerSource, /if \(onHandle\(event\.target\)\) \{ press\.cancel\(\); return; \}/);
  assert.match(containerSource, /if \(event\.button !== 0 \|\| onHandle\(event\.target\)\) \{ penId = null; press\.cancel\(\); return; \}/);
});

test('SVG transform chrome suppresses native touch callouts and context menus', () => {
  assert.match(selectionSource, /touchAction: 'none'/);
  assert.match(selectionSource, /WebkitTouchCallout: 'none'/);
  assert.match(selectionSource, /onContextMenu=\{\(event\) => \{[\s\S]{0,120}event\.preventDefault\(\)/);
});

test('text markup selection chrome exposes only left and right range handles', () => {
  assert.match(selectionSource, /horizontalResizeOnly/);
  assert.match(selectionSource, /data-text-range-handle/);
  assert.match(selectionSource, /\['ml', 'mr'\]/);
  assert.match(annotationLayerSource, /horizontalResizeOnly=\{selectionObj\?\.data\?\.type === 'text-markup'/);
  assert.match(interactionSource, /const handlePointerCancel = useCallback/);
  assert.equal(
    (interactionSource.match(/ds\.mode === 'text-markup-horizontal' && e\.pointerId !== ds\.pointerId/g) || []).length,
    2,
    'move and up must reject a second pointer',
  );
  assert.equal(
    (interactionSource.match(/activeTextRangeDrag\?\.mode === 'text-markup-horizontal'/g) || []).length,
    2,
    'root and handle pointerdown must not let a second touch steal the active endpoint',
  );
  assert.match(
    interactionSource,
    /ds\.pointerId != null && e\.pointerId != null && ds\.pointerId !== e\.pointerId/,
    'cancel must reject a second pointer',
  );
  assert.match(annotationLayerSource, /onPointerCancel=\{isInteractive[\s\S]{0,180}handlePointerCancel\(e\)/);
  assert.match(
    interactionSource,
    /getTextMarkupStackAtPoint\(annotations\?\.objects, svgPoint/,
    'stack cycling must use every text range under the pointer, even after one range changes',
  );
  assert.match(
    interactionSource,
    /delete committedTextMarkup\._textRangeDragHandle;[\s\S]{0,120}delete committedTextMarkup\._textRangeHandleCrossed;/,
    'drag-only handle state must never enter save, history, or export data',
  );
});

test('text action bar uses the Text row tool glyphs for every text markup action', () => {
  assert.match(textActionBarSource, /import Icon from '\.\.\/Icons'/);
  // Owner 2026-11-25: one icon per mark, the same in the Text row and here.
  for (const iconName of ['textHighlightTool', 'textUnderlineTool', 'textSquiggleTool', 'textStrikeTool', 'formatHyperlink', 'textRedactTool']) {
    assert.match(textActionBarSource, new RegExp(iconName));
  }
  assert.doesNotMatch(textActionBarSource, /text-markup-[a-z-]+\.svg/);
  assert.doesNotMatch(textActionBarSource, /WebkitMask|mask: `url/);
  assert.match(textActionBarSource, /function ToolIcon/);
  assert.match(textActionBarSource, /size = 18/);
  // 2026-09-07 polish pass (A5): Redact used to override to size 21 in a row of
  // 18s, which made it the widest glyph in the text-markup toolbar. The row now
  // renders at one size, so this asserts the override is gone rather than
  // requiring it. See tests/redactIconSource.test.mjs.
  assert.doesNotMatch(textActionBarSource, /<ToolIcon[^>]*\bsize=\{/);
});

test('mobile delete long-press targets exposed annotation body instead of transform handles', () => {
  assert.match(
    lifecycleSource,
    /async function mobileMenuPoint/,
  );
  assert.match(
    lifecycleSource,
    /elementFromPoint\(x, y\)[\s\S]{0,200}\[data-resize-handle\], \[data-rotation-handle\]/,
  );
  assert.match(
    lifecycleSource,
    /const deletePoint = await mobileMenuPoint\(target, toolId/,
  );
});

test('Survey Marker lifecycle waits for the visible Undo history commit under load', () => {
  assert.match(
    surveyRegionSource,
    /Persistence and the React history button are separate commit signals[\s\S]{0,600}!button\.disabled[\s\S]{0,300}Undo stayed disabled after Survey Marker move history commit/,
  );
});
