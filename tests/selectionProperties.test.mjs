// Nightly 'properties-panel' (Drawboard PDF's Expand menu, checked live 2026-11-10).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import {
  recolourObject,
  recolourableColoursOf,
  colourKey,
  canTypeSize,
  canTypeTurn,
  formatPt,
  headerCountText,
  kindLabel,
  kindOfObject,
  leaveBoxOnPressOutside,
  parseTyped,
  planTypedMove,
  shiftRead,
  readTransform,
  resizeObjectTo,
  unionPageBox,
  wrapDegrees,
} from '../src/utils/selectionProperties.js';
import { FEATURE_FLAGS } from '../src/featureFlags.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const rect = (extra = {}) => ({ type: 'rect', left: 10, top: 20, width: 100, height: 50, scaleX: 1, scaleY: 1, angle: 0, strokeWidth: 0, ...extra });

test('numbers read with up to 2 decimals and turns wrap into 0 to 359.99', () => {
  assert.equal(formatPt(300.714), '300.71');
  assert.equal(formatPt(72), '72');
  assert.equal(formatPt(-0.001), '0');
  assert.equal(formatPt('x'), '');
  assert.equal(wrapDegrees(400), 40);
  assert.equal(wrapDegrees(-30), 330);
  assert.equal(wrapDegrees(360), 0, 'a typed 360 reads 0, not 360');
  assert.equal(wrapDegrees(359.999), 0);
  assert.equal(wrapDegrees('nope'), null);
});

test('only plain numbers count as typed', () => {
  assert.equal(parseTyped(' 12.5 '), 12.5);
  assert.equal(parseTyped('-3'), -3);
  assert.equal(parseTyped('.5'), 0.5);
  assert.equal(parseTyped(''), null);
  assert.equal(parseTyped('12px'), null);
  assert.equal(parseTyped('1e3'), null);
});

test('the header counts the pick and names its kind', () => {
  assert.equal(headerCountText(1), '1 annotation selected');
  assert.equal(headerCountText(3), '3 annotations selected');
  assert.equal(kindOfObject(rect()), 'rect');
  assert.equal(kindOfObject({ type: 'path', data: { tape: true } }), 'tape');
  assert.equal(kindOfObject({ type: 'path', tool: 'highlighter' }), 'highlighter');
  assert.equal(kindOfObject({ type: 'line', data: { arrowheadStyle: 'open' } }), 'arrow');
  assert.equal(kindOfObject({ type: 'line', data: { arrowheadStyle: 'none' } }), 'line');
  assert.equal(kindOfObject({ type: 'rect', data: { type: 'counter' } }), 'counter');
  assert.equal(kindOfObject(null, 'callout'), 'callout');
  assert.equal(kindLabel(['rect']), 'Rectangle');
  assert.equal(kindLabel(['rect', 'rect']), 'Rectangle');
  assert.equal(kindLabel(['rect', 'arrow']), 'Mixed subjects');
  assert.equal(kindLabel([]), '');
});

test('the group box wraps every page box', () => {
  assert.equal(unionPageBox([]), null);
  assert.deepEqual(
    unionPageBox([{ left: 0, top: 10, width: 5, height: 5 }, { left: 20, top: 0, width: 10, height: 4 }, null]),
    { left: 0, top: 0, width: 30, height: 15 },
  );
});

test('W and H type only on box marks; R types on all but counters, text markup and tape', () => {
  assert.equal(canTypeSize(rect()), true);
  assert.equal(canTypeSize({ type: 'line' }), false);
  assert.equal(canTypeSize(rect({ data: { type: 'counter' } })), false);
  assert.equal(canTypeTurn({ type: 'line' }), true);
  assert.equal(canTypeTurn({ type: 'path', data: { tape: true } }), false);
  assert.equal(canTypeTurn(rect({ data: { type: 'text-markup' } })), false);
});

test('one upright rectangle reads its own box; two read the group box with a shared or mixed turn', () => {
  const one = readTransform([rect()]);
  assert.equal(one.single, true);
  assert.equal(one.sizable, true);
  assert.equal(Math.round(one.x), 10);
  assert.equal(Math.round(one.y), 20);
  assert.equal(Math.round(one.w), 100);
  assert.equal(Math.round(one.h), 50);
  assert.equal(one.r, 0);

  const turned = readTransform([rect({ angle: -30 })]);
  assert.equal(turned.r, 330);

  const two = readTransform([rect(), rect({ left: 200, top: 100 })]);
  assert.equal(two.single, false);
  assert.equal(two.sizable, false);
  assert.equal(two.turnable, false);
  assert.equal(Math.round(two.w), 290);
  assert.equal(two.r, 0);
  assert.equal(two.rMixed, false);
  const mixed = readTransform([rect(), rect({ left: 200, angle: 10 })]);
  assert.equal(mixed.r, null);
  assert.equal(mixed.rMixed, true);
  assert.equal(readTransform([]), null);
});

test('a drawn shape reads the size it was drawn at, border counted, and takes a typed one the same way', () => {
  const drawn = rect({ left: 101, top: 51, width: 118, height: 78, stroke: '#f00', strokeWidth: 2, data: { strokeRenderContract: 'drawn-centered-stroke' } });
  const read = readTransform([drawn]);
  assert.deepEqual([read.x, read.y, read.w, read.h].map(Math.round), [100, 50, 120, 80]);
  assert.equal(formatPt(readTransform([resizeObjectTo(drawn, 'w', 200)]).w), '200');
  assert.equal(resizeObjectTo(drawn, 'w', 120), null, 'the size it already has is no change');
});

test('a typed X or Y is a move by the gap; the same value is no change', () => {
  const read1 = { x: 10, y: 20 };
  assert.deepEqual(planTypedMove(read1, 'x', 40), { dx: 30, dy: 0 });
  assert.deepEqual(planTypedMove(read1, 'y', 5), { dx: 0, dy: -15 });
  assert.equal(planTypedMove(read1, 'x', 10), null);
  assert.equal(planTypedMove(read1, 'w', 10), null);
});

test('a typed W or H scales a box mark and reflows a text box; it stops at 1', () => {
  const wider = resizeObjectTo(rect(), 'w', 200);
  assert.equal(wider.scaleX, 2);
  assert.equal(wider.scaleY, 1);
  assert.equal(wider.left, 10, 'the top-left holds');
  const tiny = resizeObjectTo(rect(), 'h', -5);
  assert.equal(tiny.scaleY, 1 / 50);
  assert.equal(resizeObjectTo(rect(), 'w', 100), null, 'same size is no change');
  assert.equal(resizeObjectTo({ type: 'line' }, 'w', 50), null);
  const text = resizeObjectTo({ type: 'textbox', left: 0, top: 0, width: 80, height: 20, scaleX: 1.5, scaleY: 1 }, 'w', 160);
  assert.equal(text.width, 160);
  assert.equal(text.scaleX, 1);
});

test('a turned mark keeps its X and Y when its W or H is typed', () => {
  const turned = rect({ angle: 30 });
  const before = readTransform([turned]);
  for (const [field, value] of [['w', 150], ['h', 20]]) {
    const after = readTransform([resizeObjectTo(turned, field, value)]);
    assert.ok(Math.abs(after.x - before.x) < 1e-6, `${field}: X holds`);
    assert.ok(Math.abs(after.y - before.y) < 1e-6, `${field}: Y holds`);
    assert.equal(formatPt(after[field]), String(value));
  }
});

test('a press outside the panel leaves its box first, so typed words go to the mark they were typed for', () => {
  const { document } = new JSDOM('<div class="panel"><input id="box"><button id="in"></button></div><div id="page"></div>').window;
  const box = document.getElementById('box');
  const press = (id) => leaveBoxOnPressOutside({ target: document.getElementById(id) }, '.panel');
  box.focus();
  press('in');
  assert.equal(document.activeElement, box, 'a press in the panel keeps the box');
  press('page');
  assert.notEqual(document.activeElement, box);
});

test('a beta flag with its migration, wired into the quick bar, the app shell and the layer', () => {
  assert.equal(FEATURE_FLAGS['properties-panel']?.stage, 'rollout');
  assert.match(read('supabase/migrations/20261110145000_properties_panel_flag.sql'), /\('properties-panel', 'off'/);
  assert.match(read('src/components/SelectionQuickBar.jsx'), /data-selection-quick-expand/);
  assert.match(read('src/AppShell.jsx'), /<SelectionPropertiesPanel/);
  assert.match(read('src/components/SVGAnnotationLayer.jsx'), /TRANSFORM_SELECTION_EVENT/);
});

test('arrow steps and the blur after them measure from moves already sent', () => {
  const read = { x: 10, y: 20, w: 5, h: 5 };
  const sent = { dx: 0, dy: 0 };
  const step = (field, value) => {
    const move = planTypedMove(shiftRead(read, sent), field, value);
    if (move) { sent.dx += move.dx; sent.dy += move.dy; }
    return move;
  };
  assert.deepEqual(step('x', 11), { dx: 1, dy: 0 }); // ArrowUp
  assert.deepEqual(step('x', 12), { dx: 1, dy: 0 }); // held: one more step, not two
  assert.equal(step('x', 12), null); // the blur commits the same value
  assert.deepEqual(step('y', 19), { dx: 0, dy: -1 });
  assert.equal(shiftRead(read, { dx: 0, dy: 0 }), read);
  const panel = readFileSync(new URL('../src/components/SelectionPropertiesPanel.jsx', import.meta.url), 'utf8');
  assert.match(panel, /planTypedMove\(shiftRead\(transform, sent\), field, value\)/);
  assert.match(panel, /if \(sentMoveRef\.current\.read !== transform\) sentMoveRef\.current = \{ read: transform, dx: 0, dy: 0 \};/);
});

test('Selected colors: a swatch recolours every use of that colour in the pick, locked marks kept', async () => {
  const { recolourObject, recolourableColoursOf } = await import('../src/utils/selectionProperties.js');
  const red = { type: 'rect', stroke: '#E11D2E', fill: '#e11d2e' };
  assert.deepEqual(recolourObject(red, '#e11d2e', '#0066D4'), { type: 'rect', stroke: '#0066D4', fill: '#0066D4' }, 'stroke and fill alike, any case');
  assert.deepEqual(recolourObject({ stroke: '#E11D2E', fill: '#FFF9C4' }, '#E11D2E', '#000000'), { stroke: '#000000', fill: '#FFF9C4' });
  assert.equal(recolourObject({ stroke: '#0066D4' }, '#E11D2E', '#000000'), null, 'a mark without the colour is left alone');
  assert.equal(recolourObject(red, '#E11D2E', '#e11d2e'), null, 'the same colour is no change');
  assert.equal(recolourObject(red, '', '#000000'), null);

  // Regression #1694: sticky notes only expose and recolour their visible fill (never unused stroke),
  // strikeouts / text-markups recolour both fill and stroke, and raster images (signatures / snapshots)
  // expose no editable colours.
  const note = { type: 'rect', fill: '#FFD43B', stroke: 'rgba(0, 0, 0, 0.4)', data: { type: 'note', surveyNote: true } };
  assert.deepEqual(recolourableColoursOf(note), ['#FFD43B']);
  assert.deepEqual(recolourObject(note, 'rgba(0, 0, 0, 0.4)', '#DC2626'), null, 'unused note stroke is ignored');
  assert.equal(recolourObject(note, '#FFD43B', '#DC2626').fill, '#DC2626');
  const strike = { type: 'path', fill: '#ef4444', stroke: '#ef4444', data: { type: 'text-markup', markupType: 'strikeout' } };
  assert.deepEqual(recolourableColoursOf(strike), ['#ef4444']);
  assert.deepEqual(recolourObject(strike, '#ef4444', '#2563EB'), {
    ...strike,
    fill: '#2563EB',
    stroke: '#2563EB',
  });
  const sig = { type: 'image', src: 'data:image/png;base64,AA==', stroke: '#111111', data: { insertedImage: true } };
  assert.deepEqual(recolourableColoursOf(sig), []);
  assert.equal(recolourObject(sig, '#111111', '#DC2626'), null);

  const layer = read('src/components/SVGAnnotationLayer.jsx');
  assert.match(layer, /if \(detail\.op === 'recolour'\) \{/);
  assert.match(layer, /if \(!object \|\| object\.locked \|\| isUserLocked\(object\) \|\| \(!canMoveAnnotation\(object\) && object\.data\?\.type !== 'text-markup'\)\) continue;\s*const next = recolourObject\(object, detail\.from, detail\.to\);/);
  assert.match(layer, /action: 'recolour'/);
  const panel = read('src/components/SelectionPropertiesPanel.jsx');
  assert.match(panel, /op: 'recolour', from, to/);
  assert.match(panel, /data-props-recolour=\{recolourFrom\}/);
});

test('Text section: Color, Opacity and Size go through the text bar\'s own setters', () => {
  const panel = read('src/components/SelectionPropertiesPanel.jsx');
  assert.match(panel, /TEXT_SIZE_TICKS = \[10, 12, 16, 20, 42, 64\]/);
  assert.match(panel, /<Section title="Text" id="text">/);
  assert.match(panel, /textFormat\.api\.setFontColor\?\.\(composeTextColor\(hex, textParts\.opacity\)\)/);
  assert.match(panel, /phase: 'preview'[\s\S]*phase: 'commit'/);
  assert.match(panel, /textFormat\.api\.setFontSize\?\.\(v\)/);
  assert.match(read('src/AppShell.jsx'), /textFormat=\{textFormatSource\}/);
});

test('Pin to side panel: pinned implies open, is remembered, and docks into AppShell\'s host', async () => {
  const store = await import('../src/utils/propertiesPanelStore.js');
  store.setPropertiesPanelOpen(false);
  store.setPropertiesPanelPinned(true);
  assert.equal(store.isPropertiesPanelPinned(), true);
  assert.equal(store.isPropertiesPanelOpen(), true);
  store.setPropertiesPanelPinned(false);
  assert.equal(store.isPropertiesPanelPinned(), false);
  assert.equal(store.isPropertiesPanelOpen(), true);
  const panel = read('src/components/SelectionPropertiesPanel.jsx');
  // Docked it goes into the dock host, floating into the body (one presence
  // each, so the one leaving can play its exit while the other arrives).
  assert.match(panel, /<MotionPresence open=\{Boolean\(aside && docked\)\}[\s\S]*?dockEl,/);
  assert.match(panel, /<MotionPresence open=\{Boolean\(aside && !docked\)\}[\s\S]*?document\.body,/);
  assert.match(read('src/components/PropertiesPanelDockHost.jsx'), /export default function PropertiesPanelDockHost/);
  assert.match(panel, /'Select'/);
  assert.match(read('src/AppShell.jsx'), /<PropertiesPanelDockHost enabled=\{Boolean\(isViewerVisible && !isMobileViewer\)\} \/>/);
});

test('Fill colour row: none, then white and the presets, on the fill side of the paint', async () => {
  const { FILL_QUICK_COLOURS, QUICK_COLOURS } = await import('../src/utils/quickStylePresets.js');
  assert.deepEqual(FILL_QUICK_COLOURS, ['#FFFFFF', ...QUICK_COLOURS]);
  const panel = read('src/components/SelectionPropertiesPanel.jsx');
  assert.match(panel, /data-props-fill-none/);
  assert.match(panel, /onClick=\{clearFill\}/);
  assert.doesNotMatch(panel, /paint\.fill\.apply\(paint\.fill\.color, 0\)/, 'No fill must not rewrite the colour');
  assert.match(panel, /api\?\.handleFillOpacityChange\?\.\(0\)/);
  assert.match(panel, /useLayoutEffect\(\(\) => \{\n    if \(!active \|\| docked\)/);
  assert.match(panel, /paint\.fill\.apply\(hex, paint\.fill\.opacity > 0 \? paint\.fill\.opacity : 1\)/);
  assert.match(read('src/AppShell.jsx'), /fill: isShape \? channel\(true\) : null,/);
});

test('#1695: sticky notes read as Note rather than Rectangle in the Properties header and Subject box', async () => {
  const { stickyNoteItem } = await import('../src/utils/stickyNote.js');
  const { kindOfObject, kindLabel } = await import('../src/utils/selectionProperties.js');
  const noteObj = stickyNoteItem({ text: 'Zorvel test note one' }).payload.items[0].object;
  assert.equal(kindOfObject(noteObj), 'note');
  assert.equal(kindLabel([kindOfObject(noteObj)]), 'Note');
});

test('KAL-975: one swatch per colour, a line has no fill colour, a callout stands at 0', () => {
  assert.equal(colourKey('#FF0000'), colourKey('rgba(255, 0, 0, 1)'));
  assert.equal(colourKey('#f00'), colourKey('rgb(255,0,0)'));
  assert.notEqual(colourKey('#ff0000'), colourKey('rgba(255, 0, 0, 0.5)'));
  assert.deepEqual(recolourableColoursOf({ type: 'line', stroke: '#ff0000', fill: 'rgb(0,0,0)' }), ['#ff0000']);
  assert.equal(recolourObject({ type: 'rect', stroke: 'rgba(255, 0, 0, 1)' }, '#ff0000', '#0000ff').stroke, '#0000ff');
  const callout = readTransform([], [{ left: 1, top: 2, width: 30, height: 40 }]);
  assert.equal(callout.r, 0);
  assert.equal(callout.rMixed, false);
});

// A typed X or Y is held on the page like a drag, and a box shows what the
// mark took, not what was typed (W -5 used to stay in the box).
test('typed X / Y stay on the page and the box reads back', async () => {
  const { readFileSync } = await import('node:fs');
  const hook = readFileSync(new URL('../src/hooks/useSVGInteraction.js', import.meta.url), 'utf8');
  const arrange = hook.slice(hook.indexOf('const onArrange'), hook.indexOf('ARRANGE_SELECTION_EVENT, onArrange'));
  assert.match(arrange, /detail\.op === 'move'[\s\S]{0,120}clampMoveDelta\(boxes/);
  const { clampMoveDelta } = await import('../src/utils/moveCommit.js');
  const step = clampMoveDelta([{ left: 100, top: 250, width: 120, height: 80 }], 99899, -300, 612, 792);
  assert.deepEqual([step.dx, step.dy], [392, -250]);
  const panel = readFileSync(new URL('../src/components/SelectionPropertiesPanel.jsx', import.meta.url), 'utf8');
  assert.match(panel, /onCommit\(typed\);\s*readBack\(\);/);
});
