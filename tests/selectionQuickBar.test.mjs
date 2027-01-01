// Drawboard canvas audit, chunk 4 — the floating quick bar over a selection.
//
// 1. Placement: above the selection and centred on it, below when there is no
//    room above, held 10px inside the viewer, hidden when scrolled away.
// 2. What it shows: per kind, "only what applies to all" for a mixed pick,
//    entity swatches for Survey Markers, nothing to restyle on a locked pick,
//    nothing at all on a read-only document.
// 3. Its actions are the existing ones (the Delete / Cmd+D keys, the
//    right-click menu), and it is mounted for the desktop layout only.
import { dockedBarPosition } from '../src/utils/selectionBarDock.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  QUICK_BAR_MARGIN,
  QUICK_BAR_WIDTHS,
  computeSelectionQuickBarPosition,
  fitSelectionQuickBar,
  leastOverPanel,
  overTheRails,
  isQuickBarWidth,
  planSelectionQuickBar,
  selectionCommandKey,
  selectionFrameRect,
  selectionItemSelector,
  selectionKeepOut,
  rotationPillRect,
} from '../src/utils/selectionQuickBar.js';
import { QUICK_MENU_GAP } from '../src/utils/textSelectionQuickMenu.js';

const VIEWER = { left: 48, top: 105, right: 1392, bottom: 900 };
const BAR = { barWidth: 195, barHeight: 36 };

test('placement: above the selection, centred on it', () => {
  const sel = { left: 528, top: 587, right: 749, bottom: 747 };
  const p = computeSelectionQuickBarPosition({ selectionRect: sel, bounds: VIEWER, ...BAR });
  assert.equal(p.side, 'above');
  assert.equal(p.top, sel.top - QUICK_MENU_GAP - BAR.barHeight);
  assert.ok(Math.abs((p.left + BAR.barWidth / 2) - (sel.left + sel.right) / 2) <= 1);
});

test('placement: flips below when there is no room above', () => {
  const sel = { left: 528, top: VIEWER.top + 20, right: 749, bottom: VIEWER.top + 180 };
  const p = computeSelectionQuickBarPosition({ selectionRect: sel, bounds: VIEWER, ...BAR });
  assert.equal(p.side, 'below');
  assert.equal(p.top, sel.bottom + QUICK_MENU_GAP);
});

test('placement: held inside the viewer at the side edges', () => {
  const left = computeSelectionQuickBarPosition({ selectionRect: { left: 0, top: 400, right: 80, bottom: 500 }, bounds: VIEWER, ...BAR });
  assert.equal(left.left, VIEWER.left + QUICK_BAR_MARGIN);
  const right = computeSelectionQuickBarPosition({ selectionRect: { left: 1360, top: 400, right: 1500, bottom: 500 }, bounds: VIEWER, ...BAR });
  assert.equal(right.left, VIEWER.right - QUICK_BAR_MARGIN - BAR.barWidth);
});

test('placement: a selection taller than the view puts the bar beside it', () => {
  const p = computeSelectionQuickBarPosition({ selectionRect: { left: 300, top: 0, right: 900, bottom: 2000 }, bounds: VIEWER, ...BAR });
  assert.equal(p.side, 'right');
  assert.ok(p.top >= VIEWER.top + QUICK_BAR_MARGIN && p.top + BAR.barHeight <= VIEWER.bottom - QUICK_BAR_MARGIN);
});

test('placement: hidden when the selection is out of view', () => {
  assert.equal(computeSelectionQuickBarPosition({ selectionRect: { left: 300, top: 950, right: 500, bottom: 1100 }, bounds: VIEWER, ...BAR }), null);
  assert.equal(computeSelectionQuickBarPosition({ selectionRect: null, bounds: VIEWER, ...BAR }), null);
});

// Owner 2026-10-22: the bar sat on the counter pin's turn grabber and on the
// degree box beside a shape's rotate grabber.
const hits = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
const barRect = (p) => ({ left: p.left, top: p.top, right: p.left + BAR.barWidth, bottom: p.top + BAR.barHeight });

test('keep-out: an upright shape (grabber on top) puts the bar below, clear of the grabber and its degree box', () => {
  const sel = { left: 528, top: 560, right: 749, bottom: 747 };
  const grabber = { left: 630, top: 560, right: 646, bottom: 576 };
  const { keepOut, preferBelow } = selectionKeepOut({ handles: [{ rect: grabber, centre: { x: 638, y: 660 }, pill: true }] });
  assert.equal(preferBelow, true);
  const pill = rotationPillRect(grabber, { x: 638, y: 660 });
  assert.ok(pill.bottom <= grabber.top, 'the degree box opens above the grabber');
  const p = computeSelectionQuickBarPosition({ selectionRect: sel, keepOut, preferBelow, bounds: VIEWER, ...BAR });
  assert.equal(p.side, 'below');
  assert.equal(p.top, sel.bottom + QUICK_MENU_GAP);
  for (const r of [grabber, pill]) assert.ok(!hits(barRect(p), r));
});

test('keep-out: upside down (grabber underneath) puts the bar above', () => {
  const sel = { left: 528, top: 400, right: 749, bottom: 600 };
  const grabber = { left: 630, top: 584, right: 646, bottom: 600 };
  const { keepOut, preferBelow } = selectionKeepOut({ handles: [{ rect: grabber, centre: { x: 638, y: 490 }, pill: true }] });
  assert.equal(preferBelow, false);
  const p = computeSelectionQuickBarPosition({ selectionRect: sel, keepOut, preferBelow, bounds: VIEWER, ...BAR });
  assert.equal(p.side, 'above');
  assert.equal(p.top, sel.top - QUICK_MENU_GAP - BAR.barHeight);
});

test('keep-out: a counter pin\'s grabber outside the frame is cleared too', () => {
  // Pin bubble 620-650; its tail points up, the grabber floats above it.
  const sel = { left: 620, top: 500, right: 650, bottom: 530 };
  const grabber = { left: 627, top: 455, right: 643, bottom: 471 };
  const { keepOut, preferBelow } = selectionKeepOut({ handles: [{ rect: grabber, centre: { x: 635, y: 515 } }] });
  assert.equal(keepOut.length, 1, 'no degree box for a pin');
  const p = computeSelectionQuickBarPosition({ selectionRect: sel, keepOut, preferBelow, bounds: VIEWER, ...BAR });
  assert.equal(p.side, 'below');
  assert.ok(!hits(barRect(p), grabber));
  // Tail sideways: above, and above the grabber's reach as well.
  const side = { left: 680, top: 507, right: 696, bottom: 523 };
  const s2 = selectionKeepOut({ handles: [{ rect: side, centre: { x: 635, y: 515 } }] });
  assert.equal(s2.preferBelow, false);
  const p2 = computeSelectionQuickBarPosition({ selectionRect: sel, keepOut: s2.keepOut, preferBelow: s2.preferBelow, bounds: VIEWER, ...BAR });
  assert.equal(p2.side, 'above');
  assert.ok(!hits(barRect(p2), side));
});

test('keep-out: no room below either way, the bar goes above everything it must keep clear of', () => {
  const sel = { left: 528, top: 700, right: 749, bottom: 880 };
  const grabber = { left: 630, top: 700, right: 646, bottom: 716 };
  const { keepOut, preferBelow } = selectionKeepOut({ handles: [{ rect: grabber, centre: { x: 638, y: 790 }, pill: true }] });
  const p = computeSelectionQuickBarPosition({ selectionRect: sel, keepOut, preferBelow, bounds: VIEWER, ...BAR });
  assert.equal(p.side, 'above');
  for (const r of keepOut) assert.ok(!hits(barRect(p), r));
});

test('keep-out: a tall selection and all its grabbers stay clear', () => {
  const sel = { left: 300, top: 0, right: 900, bottom: 2000 };
  const grabber = { left: 590, top: 860, right: 610, bottom: 880 };
  const p = computeSelectionQuickBarPosition({ selectionRect: sel, keepOut: [grabber], bounds: VIEWER, ...BAR });
  assert.ok(!hits(barRect(p), sel));
  assert.ok(!hits(barRect(p), grabber));
});

test('placement: a pick that fills the view holds the bar inside, near its top, off its grabbers', () => {
  const fills = computeSelectionQuickBarPosition({ selectionRect: VIEWER, bounds: VIEWER, ...BAR });
  assert.deepEqual(fills, { left: Math.round((VIEWER.left + VIEWER.right - BAR.barWidth) / 2), top: VIEWER.top + 2 * QUICK_MENU_GAP, side: 'below' });
  // Zoomed in, with every edge out of sight.
  const huge = { left: -4000, top: -4000, right: 6000, bottom: 6000 };
  const zoomed = computeSelectionQuickBarPosition({ selectionRect: huge, bounds: VIEWER, ...BAR });
  assert.equal(zoomed.top, VIEWER.top + QUICK_BAR_MARGIN);
  // A grabber where the bar would lie: the foot of the view instead.
  const grabber = { left: 700, top: 110, right: 740, bottom: 150 };
  const foot = computeSelectionQuickBarPosition({ selectionRect: huge, keepOut: [grabber], bounds: VIEWER, ...BAR });
  assert.deepEqual([foot.top, foot.side], [VIEWER.bottom - QUICK_BAR_MARGIN - BAR.barHeight, 'above']);
});

test('placement: a docked bar stays docked over a pick that fills the view', () => {
  const dock = dockedBarPosition(VIEWER, BAR.barWidth, BAR.barHeight);
  assert.equal(computeSelectionQuickBarPosition({ selectionRect: { left: -4000, top: -4000, right: 6000, bottom: 6000 }, dock, bounds: VIEWER, ...BAR }), dock);
});

test('placement: a low window with no room over or under the mark still has the bar, off the mark and its grabber', () => {
  const low = { left: 48, top: 102, right: 616, bottom: 320 };
  const selectionRect = { left: 260, top: 155, right: 341, bottom: 215 };
  const grabber = { left: 292, top: 235, right: 308, bottom: 251 };
  const degrees = { left: 270, top: 256, right: 330, bottom: 284 };
  const spot = computeSelectionQuickBarPosition({ selectionRect, keepOut: [grabber, degrees], bounds: low, barWidth: 430, barHeight: 36 });
  const bar = { left: spot.left, top: spot.top, right: spot.left + 430, bottom: spot.top + 36 };
  assert.equal(spot.top, low.top + QUICK_BAR_MARGIN);
  for (const r of [selectionRect, grabber, degrees]) assert.ok(!hits(bar, r));
  // A tall, thin mark: the bar covers one end of it, never its grabber.
  const tall = { left: 300, top: 104, right: 330, bottom: 318 };
  const turn = { left: 307, top: 296, right: 323, bottom: 312 };
  const over = computeSelectionQuickBarPosition({ selectionRect: tall, keepOut: [turn], bounds: low, barWidth: 430, barHeight: 36 });
  assert.equal(over.top, low.top + QUICK_BAR_MARGIN);
});

test('placement: hides if the bar itself cannot fit', () => {
  assert.equal(computeSelectionQuickBarPosition({ selectionRect: VIEWER, bounds: VIEWER, barWidth: 2000, barHeight: 36 }), null);
});

test('placement: a docked bar yields when the selected mark reaches the dock', () => {
  const selectionRect = { left: 500, top: 810, right: 800, bottom: 899 };
  const dock = { left: 550, top: 835, side: 'docked' };
  const spot = computeSelectionQuickBarPosition({ selectionRect, bounds: VIEWER, dock, ...BAR });
  assert.equal(spot.side, 'above');
  assert.ok(!hits(barRect(spot), selectionRect));
});

test('placement: a docked bar stays docked when the mark is far from the dock', () => {
  // dockedBarPosition puts it DOCKED_BAR_GAP (8 px) off the bottom, inside the
  // floating margin; it must still win (Dock bar to bottom, e2e toolbar-settings).
  const dock = dockedBarPosition(VIEWER, BAR.barWidth, BAR.barHeight);
  const spot = computeSelectionQuickBarPosition({ selectionRect: { left: 500, top: 200, right: 580, bottom: 240 }, bounds: VIEWER, dock, ...BAR });
  assert.deepEqual(spot, dock);
});

test('frame: the union of the page overlays', () => {
  assert.deepEqual(
    selectionFrameRect([{ left: 10, top: 20, right: 30, bottom: 40 }, { left: 25, top: 5, width: 50, height: 10 }]),
    { left: 10, top: 5, right: 75, bottom: 40 },
  );
  assert.equal(selectionFrameRect([]), null);
});

const api = (contextTool, extra = {}) => ({
  contextTool,
  activeTool: 'select',
  handleFillColorChange: () => {},
  handleStrokeWidthInputChange: () => {},
  setLineBorderStyle: () => {},
  ...extra,
});
const items = (...kinds) => kinds.map((typeKey, i) => ({ id: `m${i}`, typeKey, pageNumber: 1 }));

test('plan: a rectangle gets the combined swatch, Line (width + style) and every action', () => {
  assert.deepEqual(planSelectionQuickBar({ items: items('rect'), api: api('rect') }), {
    colour: 'swatch', width: true, style: true, duplicate: true, remove: true, more: true,
  });
});

test('plan: an ink stroke gets the quick colour dots and width only', () => {
  const plan = planSelectionQuickBar({ items: items('pen'), api: api('pen') });
  assert.equal(plan.colour, 'dots');
  assert.equal(plan.width, true);
  assert.equal(plan.style, false);
});

test('plan: a stroke with no rebuildable width shows no width', () => {
  const plan = planSelectionQuickBar({ items: items('pen'), api: api('pen', { selectionCapabilities: { width: false } }) });
  assert.equal(plan.width, false);
});

test('plan: several marks show only what applies to all of them', () => {
  const plan = planSelectionQuickBar({ items: items('rect', 'pen'), api: api('rect') });
  assert.equal(plan.colour, 'swatch');
  assert.equal(plan.width, true);
  assert.equal(plan.style, false, 'ink has no line style');
  const counter = planSelectionQuickBar({ items: items('rect', 'counter'), api: api('rect') });
  assert.equal(counter.width, false, 'a counter has no line width');
});

test('plan: Survey Markers show entity swatches, or no colour without entities', () => {
  assert.equal(planSelectionQuickBar({ items: items('surveyMarker'), api: api('select'), entityCount: 2 }).colour, 'entity');
  assert.equal(planSelectionQuickBar({ items: items('surveyMarker', 'surveyMarker'), api: api('select'), entityCount: 2 }).colour, 'entity');
  assert.equal(planSelectionQuickBar({ items: items('surveyMarker'), api: api('select'), entityCount: 0 }).colour, null);
});

test('plan: a marker picked with a mark: Duplicate / Delete / More only', () => {
  assert.deepEqual(planSelectionQuickBar({ items: items('surveyMarker', 'rect'), api: api('rect'), entityCount: 2 }), {
    colour: null, width: false, style: false, duplicate: true, remove: true, more: true,
  });
});

test('plan: a locked pick cannot be restyled or deleted', () => {
  assert.deepEqual(planSelectionQuickBar({ items: items('rect'), api: api('rect'), locked: true }), {
    colour: null, width: false, style: false, duplicate: true, remove: false, more: true,
  });
});

test('plan: nothing on a read-only document or with nothing picked', () => {
  assert.equal(planSelectionQuickBar({ items: items('rect'), api: api('rect'), readOnly: true }), null);
  assert.equal(planSelectionQuickBar({ items: [], api: api('rect') }), null);
});

test('More targets the picked element a right-click would land on', () => {
  assert.equal(selectionItemSelector({ id: 'a1', typeKey: 'rect' }), '[data-annotation-id="a1"]');
  assert.equal(selectionItemSelector({ id: 'c"1', typeKey: 'callout' }), '[data-callout-id="c\\"1"]');
  assert.equal(selectionItemSelector({ id: 'sm', typeKey: 'surveyMarker' }), '[data-survey-marker-id="sm"]');
  assert.equal(selectionItemSelector(null), null);
});

test('Delete and Duplicate are the page layer\'s own keys', () => {
  assert.equal(selectionCommandKey('delete').key, 'Delete');
  assert.deepEqual(
    [selectionCommandKey('duplicate').key, selectionCommandKey('duplicate').ctrlKey, selectionCommandKey('duplicate').metaKey],
    ['d', true, false],
  );
  assert.deepEqual(
    [selectionCommandKey('duplicate', { mac: true }).ctrlKey, selectionCommandKey('duplicate', { mac: true }).metaKey],
    [false, true],
  );
  assert.equal(selectionCommandKey('nope'), null);
  // The layer still listens for exactly those keys.
  const layer = readFileSync(new URL('../src/components/SVGAnnotationLayer.jsx', import.meta.url), 'utf8');
  assert.match(layer, /e\.key !== 'Delete' && e\.key !== 'Backspace'/);
  assert.match(layer, /if \(key === 'd'\)/);
});

test('width presets', () => {
  assert.deepEqual([...QUICK_BAR_WIDTHS], [1, 2, 3, 4, 6, 8]);
  assert.equal(isQuickBarWidth('2', 2), true);
  assert.equal(isQuickBarWidth(2.5, 2), false);
  assert.equal(isQuickBarWidth('', 2), false);
});

test('mounted on desktop and phone (phone: Duplicate / Delete only), with the tool bar\'s own colour controls', () => {
  const shell = readFileSync(new URL('../src/AppShell.jsx', import.meta.url), 'utf8');
  // Owner 2026-10-28: phones get a visible Delete for a picked mark too.
  assert.match(shell, /<SelectionQuickBar[\s\S]*?enabled=\{Boolean\(isViewerVisible && bottomToolbarApi\)\}\s+phone=\{Boolean\(isMobileViewer\)\}/);
  assert.match(shell, /onOpenColourPicker=\{toggleAnnotationColourPicker\}/);
  // The picker opens under the bar's control like under the tool bar's.
  assert.match(shell, /closest\?\.\('#chrome-top-host, #chrome-sub-toolbar-host, \[data-selection-quick-bar\]'\)/);
});

test('the bar never reaches into the annotation layer\'s zoom handling', () => {
  const bar = readFileSync(new URL('../src/components/SelectionQuickBar.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(bar, /zoomGeneration|setZoomGeneration|beginPdfjsScaleConfirmPending/);
  assert.match(bar, /getBoundingClientRect/);
  const css = readFileSync(new URL('../src/components/SelectionQuickBar.css', import.meta.url), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(css, /gold|--accent|#d8a84e/i, 'no gold in the bar');
  assert.doesNotMatch(css, /transition:\s*opacity/, 'shows and hides at once');
});

test('with several document tabs open, the bar reads the tab on screen, not the first mounted one', () => {
  // AppShell keeps every opened tab's viewer mounted (display: none when not
  // in front); a document-wide querySelector found the hidden first tab's page
  // layer and the bar never showed on any other tab (batch-6 verify).
  const bar = readFileSync(new URL('../src/components/SelectionQuickBar.jsx', import.meta.url), 'utf8');
  assert.match(bar, /const shownElement = \(selector\) =>[\s\S]{0,200}getClientRects\(\)\.length > 0/);
  assert.match(bar, /const pageLayer = \(pageNumber\) => shownElement\(/);
  assert.doesNotMatch(bar, /document\.querySelector\(/, 'every lookup goes through shownElement');
});

test('phones: the bar steps aside while a bottom sheet is open', () => {
  // The bar floated over the pages / comments / survey sheet and covered its
  // rows (phone check 2026-11-09). It hides while a sheet is open, as the
  // pinned tools dock does, and the mark stays picked.
  const css = readFileSync(new URL('../src/components/SelectionQuickBar.css', import.meta.url), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(css, /html:has\(\.mobile-pdf-sheet:not\(\.is-collapsed\)\) \.selection-quick-bar \{\s*visibility: hidden;\s*pointer-events: none;\s*\}/);
});

// KAL-651 (Nightly 'mark-bar-by-kind'): the bar's front part goes by the kind
// of mark, as Drawboard's does (recorded on Windows 2026-11-16).
import { FEATURE_FLAGS } from '../src/featureFlags.js';
import { QUICK_BAR_FONT_SIZES, stepFontSize } from '../src/utils/selectionQuickBar.js';

const KIND_API = {
  selectedColorTarget: 'stroke',
  handleStrokeWidthInputChange() {},
  setLineBorderStyle() {},
  handleFillOpacityChange() {},
  selectedLineEnds: '1|none|openArrow',
};
const TEXT_FORMAT = { state: { fontSize: 14 }, api: { setFontSize() {}, toggleBold() {}, setTextAlign() {} } };
const kindPlan = (kinds, extra = {}) => planSelectionQuickBar({
  items: kinds.map((typeKey, i) => ({ id: String(i), typeKey })),
  api: KIND_API,
  byKind: true,
  textFormat: TEXT_FORMAT,
  ...extra,
});

test('by kind: pen ink gets neither fill, ends nor text', () => {
  const plan = kindPlan(['pen']);
  assert.equal(plan.width, true);
  assert.equal(plan.style, false);
  assert.equal(plan.fill, undefined);
  assert.equal(plan.ends, undefined);
  assert.equal(plan.text, undefined);
});

test('by kind: lines get start and end, shapes get fill, text gets both fill and text', () => {
  for (const kind of ['line', 'arrow', 'polyline']) {
    const plan = kindPlan([kind]);
    assert.equal(plan.ends, true, kind);
    assert.equal(plan.fill, undefined, kind);
    assert.equal(plan.text, undefined, kind);
  }
  for (const kind of ['rect', 'ellipse', 'polygon', 'cloud']) {
    const plan = kindPlan([kind]);
    assert.equal(plan.fill, true, kind);
    assert.equal(plan.ends, undefined, kind);
    assert.equal(plan.text, undefined, kind);
  }
  for (const kind of ['text', 'callout']) {
    const plan = kindPlan([kind]);
    assert.equal(plan.fill, true, kind);
    assert.equal(plan.text, true, kind);
  }
});

test('by kind: a mixed pick shows a part only when every mark takes it', () => {
  assert.equal(kindPlan(['rect', 'line']).fill, undefined);
  assert.equal(kindPlan(['rect', 'line']).ends, undefined);
  assert.equal(kindPlan(['rect', 'text']).fill, true);
  assert.equal(kindPlan(['rect', 'text']).text, undefined);
});

test('by kind: off, locked, or without the writes, the plan is as before', () => {
  const off = planSelectionQuickBar({ items: [{ id: '1', typeKey: 'rect' }], api: KIND_API, textFormat: TEXT_FORMAT });
  assert.equal(off.fill, undefined);
  assert.equal(kindPlan(['rect'], { locked: true }).fill, undefined);
  assert.equal(kindPlan(['text'], { textFormat: null }).text, undefined);
  assert.equal(kindPlan(['line'], { api: { ...KIND_API, selectedLineEnds: null } }).ends, undefined);
  assert.equal(kindPlan(['rect'], { api: { ...KIND_API, selectionCapabilities: { fill: false } } }).fill, undefined);
});

test('by kind: the size stepper walks the list and stops at its ends', () => {
  assert.equal(stepFontSize(14, 1), 16);
  assert.equal(stepFontSize(14, -1), 12);
  assert.equal(stepFontSize(13, 1), 14);
  assert.equal(stepFontSize(13, -1), 12);
  assert.equal(stepFontSize(72, 1), 72);
  assert.equal(stepFontSize(6, -1), 6);
  assert.equal(QUICK_BAR_FONT_SIZES.includes(12), true);
});

test('by kind: one Text alignment button sets left / right and up / down together (KAL-1024)', () => {
  const bar = readFileSync(new URL('../src/components/SelectionQuickBar.jsx', import.meta.url), 'utf8');
  assert.match(bar, /kindButton\('align', textAlignButtonLabel\(/);
  assert.match(bar, /textFormat\.api\.setAlign\(align\); setKindOpen\(null\);/);
  assert.doesNotMatch(bar, /nextTextAlign|setTextAlign/);
});

test('by kind: a beta flag with its database row, and the bar reads it', () => {
  assert.equal(FEATURE_FLAGS['mark-bar-by-kind']?.stage, 'rollout');
  assert.match(readFileSync(new URL('../supabase/migrations/20261117030000_mark_bar_by_kind_flag.sql', import.meta.url), 'utf8'), /\('mark-bar-by-kind', 'off'/);
  const bar = readFileSync(new URL('../src/components/SelectionQuickBar.jsx', import.meta.url), 'utf8');
  assert.match(bar, /isFeatureOn\('mark-bar-by-kind'\)/);
  assert.match(readFileSync(new URL('../src/AppShell.jsx', import.meta.url), 'utf8'), /documentId=\{leftRailApi\?\.documentId \|\| null\}\s+textFormat=\{textFormatSource\}/);
});

// KAL-675: opacity in the Line pop-up and the image keep-proportions lock.
import { QUICK_BAR_OPACITIES } from '../src/utils/selectionQuickBar.js';
import { applyKeepShape, keepsProportions as keepsShape } from '../src/utils/snapGuides.js';

test('by kind: marks with a line get opacity in the Line pop-up', () => {
  const api = { ...KIND_API, handleStrokeOpacityChange() {} };
  for (const kind of ['pen', 'highlighter', 'rect', 'line', 'arrow', 'text', 'callout']) {
    assert.equal(kindPlan([kind], { api }).opacity, true, kind);
  }
  assert.equal(kindPlan(['rect', 'line'], { api }).opacity, true);
  assert.equal(kindPlan(['image'], { api }).opacity, undefined);
  assert.equal(kindPlan(['rect'], { api, locked: true }).opacity, undefined);
  assert.equal(kindPlan(['rect']).opacity, undefined, 'no write, no opacity');
  assert.equal(kindPlan(['rect'], { api: { ...api, selectionCapabilities: { stroke: false } } }).opacity, undefined);
  assert.equal(planSelectionQuickBar({ items: [{ id: '1', typeKey: 'rect' }], api }).opacity, undefined, 'flag off');
  assert.deepEqual([...QUICK_BAR_OPACITIES], [25, 50, 75, 100]);
});

test('by kind: one picked image gets the keep-proportions lock', () => {
  const api = { ...KIND_API, setSelectedImageKeepShape() {}, selectedImageShape: { id: '0', keep: true } };
  assert.equal(kindPlan(['image'], { api }).imageLock, true);
  assert.equal(kindPlan(['image', 'image'], { api }).imageLock, undefined, 'one image only');
  assert.equal(kindPlan(['image'], { api, locked: true }).imageLock, undefined);
  assert.equal(kindPlan(['image'], { api: { ...api, selectedImageShape: { id: '9', keep: true } } }).imageLock, undefined, 'published pick must match');
  assert.equal(kindPlan(['rect'], { api }).imageLock, undefined);
  assert.equal(planSelectionQuickBar({ items: [{ id: '0', typeKey: 'image' }], api }).imageLock, undefined, 'flag off');
});

test('keep-proportions lock: off lets an image stretch, on keeps its shape', () => {
  const image = { type: 'image', data: { src: 'x' } };
  assert.equal(keepsShape(image), true);
  const free = applyKeepShape(image, false);
  assert.equal(free.data.freeShape, true);
  assert.equal(free.data.src, 'x');
  assert.equal(keepsShape(free), false);
  const back = applyKeepShape(free, true);
  assert.equal('freeShape' in back.data, false);
  assert.equal(keepsShape(back), true);
  const rect = { type: 'rect', data: {} };
  assert.equal(applyKeepShape(rect, false), rect);
});

test('by kind: text gets its font name and text colour (KAL-715, Drawboard text bar)', async () => {
  const { QUICK_BAR_FONT_FAMILIES } = await import('../src/utils/selectionQuickBar.js');
  // Single names only: a fallback stack makes Fabric's text cursor drift.
  assert.ok(QUICK_BAR_FONT_FAMILIES.length >= 4);
  for (const family of QUICK_BAR_FONT_FAMILIES) assert.doesNotMatch(family, /,/);
  const bar = readFileSync(new URL('../src/components/SelectionQuickBar.jsx', import.meta.url), 'utf8');
  assert.match(bar, /const canFont = plan\?\.text && typeof textFormat\?\.api\?\.setFontFamily === 'function';/);
  assert.match(bar, /const canTextColour = plan\?\.text && typeof textFormat\?\.api\?\.setFontColor === 'function';/);
  // The colour keeps the words' own opacity; the font list closes on a pick.
  assert.match(bar, /textFormat\.api\.setFontColor\(composeTextColor\(hex, textColour\.opacity\)\)/);
  assert.match(bar, /onClick=\{\(\) => \{ textFormat\.api\.setFontFamily\(family\); setKindOpen\(null\); \}\}/);
});

// KAL-975: a picked hyperlink had no bar on a phone, because 360 px of buttons
// had 334 px of page area and a bar that does not fit has no spot at all.
test('a bar too wide for the page area gives parts up until it fits', () => {
  const makeBar = (hasMore) => {
    const attrs = {};
    const off = { duplicate: 42, count: 41, delete: 42, words: 60 };
    return {
      attrs,
      setAttribute: (k, v) => { attrs[k] = v; },
      removeAttribute: (k) => { delete attrs[k]; },
      querySelector: (sel) => (sel === '[data-selection-quick-more]' && hasMore ? {} : null),
      get offsetWidth() {
        return 360 - (attrs['data-tight'] || '').split(' ').reduce((sum, step) => sum + (off[step] || 0), 0);
      },
    };
  };
  const bar = makeBar(true);
  assert.equal(fitSelectionQuickBar(bar, 334), 1);
  assert.equal(bar.attrs['data-tight'], 'duplicate');
  fitSelectionQuickBar(bar, 200);
  assert.equal(bar.attrs['data-tight'], 'duplicate count delete words');
  fitSelectionQuickBar(bar, 500);
  assert.equal(bar.attrs['data-tight'], undefined, 'room again: everything is back');
  const noMore = makeBar(false);
  fitSelectionQuickBar(noMore, 200);
  assert.equal(noMore.attrs['data-tight'], 'count words', 'without More, Duplicate and Delete stay');
});

test('who made the mark goes before any button when the bar is too wide', () => {
  const attrs = {};
  const bar = {
    setAttribute: (k, v) => { attrs[k] = v; },
    removeAttribute: (k) => { delete attrs[k]; },
    querySelector: () => ({}),
    get offsetWidth() { return (attrs['data-tight'] || '').includes('author') ? 311 : 448; },
  };
  assert.equal(fitSelectionQuickBar(bar, 384), 1);
  assert.equal(attrs['data-tight'], 'author');
});

test('the bar never lies over the pinned tools: it slides beside them, or takes another side', () => {
  const pins = { left: 1340, top: 350, right: 1378, bottom: 456 };
  const over = (p) => p.left < pins.right && p.left + BAR.barWidth > pins.left && p.top < pins.bottom && p.top + BAR.barHeight > pins.top;
  const sel = { left: 1290, top: 420, right: 1330, bottom: 440 };
  const plain = computeSelectionQuickBarPosition({ selectionRect: sel, bounds: VIEWER, ...BAR });
  assert.equal(over(plain), true, 'without them it stands there');
  const beside = computeSelectionQuickBarPosition({ selectionRect: sel, avoid: [pins], bounds: VIEWER, ...BAR });
  assert.equal(over(beside), false);
  assert.equal(beside.top, plain.top, 'the same height, only further left');
  // Pins on the left send it right; far from any pin nothing changes.
  const leftPins = { left: 60, top: 350, right: 98, bottom: 456 };
  const nearLeft = computeSelectionQuickBarPosition({ selectionRect: { left: 104, top: 420, right: 140, bottom: 440 }, avoid: [leftPins], bounds: VIEWER, ...BAR });
  assert.ok(nearLeft.left >= leftPins.right);
  const far = { selectionRect: { left: 600, top: 600, right: 700, bottom: 650 }, bounds: VIEWER, ...BAR };
  assert.deepEqual(computeSelectionQuickBarPosition({ ...far, avoid: [pins] }), computeSelectionQuickBarPosition(far));
  // Nowhere else to go: over them, and still shown.
  assert.ok(computeSelectionQuickBarPosition({ ...far, avoid: [{ left: 0, top: 0, right: 2000, bottom: 2000 }] }));
});

test('a bar too wide for the room beside a panel keeps to the free side, so it covers the least of it', () => {
  const area = { left: 48, top: 100, right: 872, bottom: 700 };
  assert.deepEqual(leastOverPanel(area, { ...area, left: 368 }, 615), { ...area, left: 257 });
  assert.deepEqual(leastOverPanel(area, { ...area, right: 552 }, 615), { ...area, right: 663 });
  // A panel on each side, or no room to choose from: the whole area.
  assert.equal(leastOverPanel(area, { ...area, left: 368, right: 552 }, 615), area);
  assert.equal(leastOverPanel(area, { ...area, left: 368 }, 900), area);
});

test('a third of an iPad: a bar wider than the page area lies over the rails, not away', () => {
  const area = { left: 48, top: 180, right: 327, bottom: 1050 };
  // Room enough: the page area stays as it is.
  assert.equal(overTheRails(area, 279, 375), area);
  const wide = overTheRails(area, 313, 375);
  assert.deepEqual(wide, { ...area, left: 0, right: 375 });
  const pick = { selectionRect: { left: 150, top: 420, right: 244, bottom: 480 }, barWidth: 293, barHeight: 48 };
  assert.equal(computeSelectionQuickBarPosition({ ...pick, bounds: area }), null);
  const spot = computeSelectionQuickBarPosition({ ...pick, bounds: wide });
  assert.ok(spot.left >= 10 && spot.left + 293 <= 365);
});
