// Nightly 'suite-match' (owner 2026-11-29): opacity menus for the pen, the
// highlighter and shapes (Border opacity, Fill opacity), as Walkthru has them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  OPACITY_LABELS,
  OPACITY_PRESETS,
  highlighterInkOpacity,
  opacityMenuRows,
  opacityPillText,
  suiteOpacityPills,
} from '../src/utils/suiteOpacity.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const APP_SHELL = read('src/AppShell.jsx');
const MENU = read('src/components/OpacityMenu.jsx');
const MENU_CSS = read('src/components/OpacityMenu.css');
const SVG_LAYER = read('src/components/SVGAnnotationLayer.jsx');

test("the presets are Walkthru's: 100, 75, 50, 25 and 10%", () => {
  assert.deepEqual([...OPACITY_PRESETS], [100, 75, 50, 25, 10]);
  assert.deepEqual(OPACITY_LABELS, { opacity: 'Opacity', border: 'Border opacity', fill: 'Fill opacity' });
});

test('a preset value checks its own row and adds none', () => {
  const rows = opacityMenuRows(75);
  assert.deepEqual(rows.map((row) => row.label), ['100%', '75%', '50%', '25%', '10%']);
  assert.deepEqual(rows.filter((row) => row.active).map((row) => row.value), [75]);
  assert.equal(rows.some((row) => row.extra), false);
});

test("a slider value that is not a preset shows as an extra checked row at the top", () => {
  const rows = opacityMenuRows(63);
  assert.deepEqual(rows.map((row) => row.label), ['63%', '100%', '75%', '50%', '25%', '10%']);
  assert.equal(rows[0].active, true);
  assert.equal(rows[0].extra, true);
  assert.equal(rows.filter((row) => row.active).length, 1);
  // A fraction rounds to the percent the pill shows.
  assert.equal(opacityMenuRows(62.6)[0].label, '63%');
  assert.equal(opacityPillText(62.6), '63%');
  // A border switched off (0%) is a row of its own too.
  assert.equal(opacityMenuRows(0)[0].label, '0%');
});

test('picked marks that differ say "Mixed" and check no row', () => {
  assert.equal(opacityPillText(40, { mixed: true }), 'Mixed');
  const rows = opacityMenuRows(40, { mixed: true });
  assert.equal(rows.length, 5);
  assert.equal(rows.some((row) => row.active), false);
});

test('no value reads as 100%', () => {
  assert.equal(opacityPillText(undefined), '100%');
  assert.equal(opacityMenuRows(null)[0].active, true);
});

test("highlighter: with the flag off a new stroke's opacity is exactly today's", () => {
  for (const value of [undefined, null, 0, '', 'x', 5, 30, 50, 59, 60, 61, 75, 100, '45']) {
    assert.equal(highlighterInkOpacity(value, false), Math.min(Number(value) || 50, 60), `value ${value}`);
    assert.equal(highlighterInkOpacity(value), Math.min(Number(value) || 50, 60), `value ${value} (default off)`);
  }
});

test("highlighter: with the flag on the default still draws today's 50%, and the menu's value is what it draws", () => {
  // The highlighter's own default opacity (useDatabase DEFAULT_TOOL_PREFERENCES).
  const database = read('src/hooks/useDatabase.js');
  assert.match(database, /highlighter: \{ strokeColor: '#ffff00', strokeWidth: 20, strokeOpacity: 50 \}/);
  assert.equal(highlighterInkOpacity(50, true), highlighterInkOpacity(50, false));
  // Up to 60% nothing changes either way.
  for (const value of [10, 25, 50, 60]) assert.equal(highlighterInkOpacity(value, true), highlighterInkOpacity(value, false));
  // Past 60% the menu's value is drawn (the old cap made 100% draw 60%).
  assert.equal(highlighterInkOpacity(75, true), 75);
  assert.equal(highlighterInkOpacity(100, true), 100);
  // Unset or 0% still falls back to 50%, never an invisible stroke.
  assert.equal(highlighterInkOpacity(0, true), 50);
  assert.equal(highlighterInkOpacity(undefined, true), 50);
});

test('the layer draws the highlighter through that rule, so old strokes keep their saved colour', () => {
  assert.match(SVG_LAYER, /composeAnnotationColor\(strokeColor, highlighterInkOpacity\(strokeOpacity, isFeatureOn\('suite-match'\)\)\)/);
  // Only the colour of NEW ink comes from it; it is not read when a saved
  // mark is drawn (a saved stroke's colour is its own fill).
  const uses = SVG_LAYER.match(/highlighterInkOpacity\(/g) || [];
  assert.equal(uses.length, 1);
});

const api = (patch) => ({
  activeTool: 'pen',
  contextTool: 'pen',
  strokeColor: '#ff0000',
  strokeOpacity: 100,
  fillColor: '#ffffff',
  fillOpacity: 0,
  selectionCapabilities: null,
  selectionMixed: null,
  ...patch,
});

test('pen and highlighter get one Opacity pill writing the stroke opacity', () => {
  const [pen, extra] = suiteOpacityPills(api({ strokeOpacity: 63 }));
  assert.equal(extra, undefined);
  assert.deepEqual(pen, { slot: 'opacity', kind: 'opacity', channel: 'stroke', value: 63, mixed: false, color: '#ff0000' });
  const hl = suiteOpacityPills(api({ activeTool: 'highlighter', contextTool: 'highlighter', strokeColor: '#ffff00', strokeOpacity: 50 }));
  assert.deepEqual(hl.map((pill) => [pill.kind, pill.value, pill.color]), [['opacity', 50, '#ffff00']]);
});

test('the armed highlighter has no pill while it draws one fixed amber (quick colours off)', () => {
  assert.deepEqual(suiteOpacityPills(api({ activeTool: 'highlighter', contextTool: 'highlighter' }), { quickColours: false }), []);
  // A picked highlighter stroke (it reports the Pen's group) still restyles.
  assert.equal(suiteOpacityPills(api({ activeTool: 'select', contextTool: 'pen' }), { quickColours: false }).length, 1);
});

test('shapes get Border opacity, then Fill opacity only once they have a fill', () => {
  const noFill = suiteOpacityPills(api({ activeTool: 'rect', contextTool: 'rect', fillOpacity: 0 }));
  assert.deepEqual(noFill.map((pill) => pill.kind), ['border']);
  const filled = suiteOpacityPills(api({ activeTool: 'ellipse', contextTool: 'ellipse', fillColor: '#00ff00', fillOpacity: 40 }));
  assert.deepEqual(filled.map((pill) => [pill.slot, pill.kind, pill.channel, pill.value, pill.color]), [
    ['opacity', 'border', 'stroke', 100, '#ff0000'],
    ['fill-opacity', 'fill', 'fill', 40, '#00ff00'],
  ]);
  const transparent = suiteOpacityPills(api({ contextTool: 'polygon', fillColor: 'transparent', fillOpacity: 100 }));
  assert.deepEqual(transparent.map((pill) => pill.kind), ['border']);
  // Picked shapes whose fills differ (some have none) still offer Fill.
  const mixed = suiteOpacityPills(api({ contextTool: 'rect', fillOpacity: 0, selectionMixed: { fillOpacity: true } }));
  assert.deepEqual(mixed.map((pill) => [pill.kind, pill.mixed]), [['border', false], ['fill', true]]);
});

test('nothing else gets an opacity pill', () => {
  // Lines and arrows have their own pill (tests/suiteLineOpacity.test.mjs).
  for (const contextTool of ['polyline', 'text', 'callout', 'counter', 'tape', 'text-markup', 'note', 'select']) {
    assert.deepEqual(suiteOpacityPills(api({ contextTool })), [], contextTool);
  }
  assert.deepEqual(suiteOpacityPills(api({ activeTool: 'eraser', contextTool: 'eraser' })), []);
  assert.deepEqual(suiteOpacityPills(null), []);
  // A picked mark that has no paint to change.
  assert.deepEqual(suiteOpacityPills(api({ selectionCapabilities: { stroke: false, fill: false } })), []);
});

test('the pills sit right after the width pill, only with the flag', () => {
  const width = APP_SHELL.indexOf("label: bottomToolbarApi.contextTool === 'counter' || bottomToolbarApi.activeTool === 'eraser' ? 'Size' : 'Width',\n                })}");
  const pills = APP_SHELL.indexOf("{isFeatureOn('suite-match') && !textSettingsSwapped && (() => {");
  const start = APP_SHELL.indexOf("return toolbarSlot('start'");
  assert.ok(width > 0 && pills > width && pills < start, 'width, then opacity, then the counter start');
  assert.match(APP_SHELL, /suiteOpacityPills\(bottomToolbarApi, \{ quickColours: isFeatureOn\('tool-quick-colours'\) \}\)/);
  // The pill writes the very value the colour picker's slider writes.
  assert.match(APP_SHELL, /if \(pill\.channel === 'fill'\) bottomToolbarApi\?\.handleFillOpacityChange\?\.\(next\);\s*else bottomToolbarApi\?\.handleStrokeOpacityChange\?\.\(next\);/);
  // A setting of the row like any other: it collapses or moves into More.
  assert.match(APP_SHELL, /toolbarSlot\(pill\.slot, \(compact\) => \(\s*<OpacityMenu/);
});

test("the pill: the chrome pill, its own width, the shared tooltip, 'Opacity: 63%' as its name", () => {
  assert.match(MENU, /<AnnotationDropdown/);
  assert.match(MENU, /width="var\(--chrome-field-w-opacity\)"/);
  assert.match(MENU, /triggerProps=\{\{ 'aria-label': `\$\{label\}: \$\{text\}` \}\}/);
  assert.doesNotMatch(MENU, /\btitle=/);
  // Picking the value already set changes nothing (no undo step).
  assert.match(MENU, /if \(next !== current\) onChange\?\.\(next\);/);
  // The three marks: half-filled circle, hollow square, filled square.
  assert.match(MENU, /kind === 'opacity'[\s\S]*<circle[\s\S]*kind === 'border'[\s\S]*fill="none"[\s\S]*fill="currentColor"/);
});

test("the row's swatch: 14px of the colour over a checkerboard with an inner edge", () => {
  assert.match(MENU_CSS, /\.opacity-swatch \{[^}]*width: 14px;[^}]*height: 14px;/);
  assert.match(MENU_CSS, /linear-gradient\(45deg, #cfcfcf 25%, transparent 25%\)/);
  assert.match(MENU_CSS, /linear-gradient\(-45deg, #cfcfcf 25%, transparent 25%\)/);
  assert.match(MENU_CSS, /box-shadow: inset 0 0 0 1px var\(--border\)/);
});
