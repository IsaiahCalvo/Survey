// Nightly 'tool-style-preview' (Drawboard PDF Pro push 2026-11-12, the pen
// panel's live preview): the desktop colour popover draws what the tool will.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { previewPaint, toolStylePreview } from '../src/utils/toolStylePreview.js';

test('a shape shows its fill, border, width and line style', () => {
  const p = toolStylePreview({ activeTool: 'rect', strokeColor: '#ff0000', strokeOpacity: 100, fillColor: '#00ff00', fillOpacity: 50, strokeWidthInputValue: 3, lineBorderStyle: 'dashed' });
  assert.deepEqual(p, { kind: 'shape', shape: 'rect', stroke: '#ff0000', strokeOpacity: 1, width: 3, fill: '#00ff00', fillOpacity: 0.5, lineStyle: 'dashed', bump: 2 });
  // Cloud only where the tool takes it.
  assert.equal(toolStylePreview({ activeTool: 'ellipse', lineBorderStyle: 'cloud', supportsCloudStyle: true }).lineStyle, 'cloud');
  assert.equal(toolStylePreview({ activeTool: 'ellipse', lineBorderStyle: 'cloud', supportsCloudStyle: false }).lineStyle, 'solid');
});

test('strokes, lines, arrows and counters', () => {
  assert.equal(toolStylePreview({ activeTool: 'pen', lineBorderStyle: 'dashed' }).lineStyle, 'solid');
  assert.equal(toolStylePreview({ activeTool: 'pen' }).kind, 'stroke');
  assert.equal(toolStylePreview({ activeTool: 'polyline' }).kind, 'polyline');
  const arrow = toolStylePreview({ activeTool: 'arrow', arrowheadStyle: 'openArrow', lineBorderStyle: 'dotted' });
  assert.equal(arrow.kind, 'line');
  assert.deepEqual(arrow.ends, { start: 'none', end: 'openArrow' });
  assert.equal(arrow.lineStyle, 'dotted');
  assert.deepEqual(toolStylePreview({ activeTool: 'line' }).ends, { start: 'none', end: 'none' });
  assert.equal(toolStylePreview({ activeTool: 'highlighter' }).kind, 'highlight');
  // With its own Start and End heads the preview draws those, not the callout's.
  const ends = { start: 'openCircle', end: 'vShape' };
  assert.deepEqual(toolStylePreview({ activeTool: 'arrow', arrowheadStyle: 'solidTriangle' }, ends).ends, ends);
  assert.equal('ends' in toolStylePreview({ activeTool: 'pen' }, ends), false);
  assert.equal(toolStylePreview({ activeTool: 'counter', strokeWidthInputValue: 20 }).kind, 'counter');
  // A picked mark's own tool wins over the armed one.
  assert.equal(toolStylePreview({ activeTool: 'select', contextTool: 'ellipse' }).shape, 'ellipse');
});

test('no preview for text, eraser or nothing', () => {
  for (const tool of ['text', 'callout', 'eraser', 'select', 'pan', 'text-select']) {
    assert.equal(toolStylePreview({ activeTool: tool }), null, tool);
  }
  assert.equal(toolStylePreview(null), null);
});

test('previewPaint reads hex, short hex and rgb', () => {
  assert.deepEqual(previewPaint('#abc', 100, '#000000'), { hex: '#aabbcc', opacity: 1 });
  assert.deepEqual(previewPaint('rgb(1, 2, 3)', 25, '#000000'), { hex: '#010203', opacity: 0.25 });
  assert.deepEqual(previewPaint('nope', undefined, '#ff0000'), { hex: '#ff0000', opacity: 1 });
});

test('AppShell draws it above the picker behind the flag', () => {
  const src = readFileSync(new URL('../src/AppShell.jsx', import.meta.url), 'utf8');
  assert.match(src, /const \[toolStylePreviewOn\] = useState\(\(\) => isFeatureOn\('tool-style-preview'\)\);/);
  assert.match(src, /\{toolStylePreviewOn && !isTextMarkupPalette && \(\(\) => \{\n\s+const preview = toolStylePreview\(bottomToolbarApi, lineEndingsInBar/);
  const mig = readFileSync(new URL('../supabase/migrations/20261112096000_tool_style_preview_flag.sql', import.meta.url), 'utf8');
  assert.match(mig, /'tool-style-preview', 'off'/);
});
