import { annotationTools } from '../src/suite/annotationTools.js';
// Pinned tools (beta 'pinned-tools'): the pin list, what a pin holds, the
// dock's placement maths and arming a pin against a fake viewer
// (src/pinnedTools/pinnedTools.js, src/pinnedTools/pinSession.js).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  PINNABLE_TOOLS, parsePresetBar, serializePresetBar, setPinKinds, matchPinKinds, chooseDockPlacement, createPinnedToolsStore, dropDurationMs, magnetPull, makePin, movePin,
  pinBadge, pinDescription, pinFaceColor, pinHasSettings, pinKindForTool, pinStyleCovers, pinStyleFor, pinStylesEqual, reorderIndexAt, reorderShift,
  PIN_DEFAULT_WIDTH, sanitizePinnedToolsState, slotsThatFit, visiblePinCount, COMPACT_DOCK_SLOTS, CARRIED_DOCK_SLOTS,
} from '../src/pinnedTools/pinnedTools.js';
import { armPin, endPinSession, pinEditFromViewer, sessionStatus, startingStyleFor } from '../src/pinnedTools/pinSession.js';
import { FEATURE_FLAGS, isFeatureOn } from '../src/featureFlags.js';

function memoryStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), map };
}

// A stand-in for PDFViewer's published API: one remembered setting per tool
// (and per Cloud key), one shared line style, one armed tool.
function fakeViewer(prefs = {}) {
  const viewer = {
    prefs: {
      pen: { strokeColor: '#ff0000', strokeWidth: 3, strokeOpacity: 100 },
      rect: { strokeColor: '#ff0000', strokeWidth: 2, strokeOpacity: 100, fillColor: '#ffffff', fillOpacity: 0 },
      cloud: { strokeColor: '#c42747', strokeWidth: 2.5, strokeOpacity: 100 },
      ...prefs,
    },
    lineBorderStyle: 'solid',
    activeTool: 'pan',
    owner: 'viewer-1',
  };
  viewer.api = () => ({
    __ownerToken: viewer.owner,
    activeTool: viewer.activeTool,
    lineBorderStyle: viewer.lineBorderStyle,
    setActiveTool: (tool) => { viewer.activeTool = tool; },
    setToolLineBorderStyle: (style) => { viewer.lineBorderStyle = style; },
    readToolStyle: (tool, lineStyle = viewer.lineBorderStyle) => {
      const key = lineStyle === 'cloud' && tool === 'rect' ? 'cloud' : tool;
      const own = viewer.prefs[tool] || {};
      const stroke = viewer.prefs[key] || {};
      return { ...own, ...stroke, fillColor: own.fillColor, fillOpacity: own.fillOpacity, lineStyle };
    },
    writeToolStyle: (tool, style) => {
      if (style.lineStyle) viewer.lineBorderStyle = style.lineStyle;
      const key = viewer.lineBorderStyle === 'cloud' && tool === 'rect' ? 'cloud' : tool;
      const pick = (fields) => Object.fromEntries(fields.filter((f) => style[f] !== undefined).map((f) => [f, style[f]]));
      viewer.prefs[key] = { ...viewer.prefs[key], ...pick(['strokeColor', 'strokeOpacity', 'strokeWidth']) };
      viewer.prefs[tool] = { ...viewer.prefs[tool], ...pick(['fillColor', 'fillOpacity']) };
    },
  });
  return viewer;
}

test('pinned tools: defaults to on and respects a cached rollout choice', () => {
  assert.equal(FEATURE_FLAGS['pinned-tools'].stage, 'rollout');
  assert.equal(isFeatureOn('pinned-tools', { storage: memoryStorage(), env: {} }), true);
  assert.equal(isFeatureOn('pinned-tools', { storage: memoryStorage({ 'survey.flags.server': JSON.stringify({ 'pinned-tools': true }) }), env: {} }), true);
  assert.equal(isFeatureOn('pinned-tools', { storage: memoryStorage({ 'survey.flags.server': JSON.stringify({ 'pinned-tools': false }) }), env: {} }), false);
  const migration = readFileSync(new URL('../supabase/migrations/20261207161000_pinned_tools_default_on.sql', import.meta.url), 'utf8');
  assert.match(migration, /set mode = 'on'\s+where key = 'pinned-tools'/);
});

test('pinned tools: a pin keeps only the settings its tool uses', () => {
  assert.deepEqual(pinStyleFor('pen', { strokeColor: '#00F', strokeWidth: 6, strokeOpacity: 80, fillColor: '#ff0000' }),
    { strokeColor: '#0000ff', strokeOpacity: 80, strokeWidth: 6 });
  assert.deepEqual(pinStyleFor('rect', { strokeColor: '#ff0000', strokeWidth: 2, fillColor: '#ffffff', fillOpacity: 0, lineStyle: 'dashed' }),
    { strokeColor: '#ff0000', strokeWidth: 2, fillColor: '#ffffff', fillOpacity: 0, lineStyle: 'dashed' });
  // A clouded rectangle is the Cloud pin; a plain Rectangle pin never clouds.
  assert.equal(pinStyleFor('rect', { lineStyle: 'cloud' }).lineStyle, 'solid');
  assert.equal(pinStyleFor('cloud', { lineStyle: 'solid' }).lineStyle, 'cloud');
  assert.equal(pinStyleFor('ellipse', { lineStyle: 'cloud' }).lineStyle, 'cloud');
  assert.equal(pinStyleFor('arrow', { lineStyle: 'cloud' }).lineStyle, 'solid');
  // The eraser keeps its size only; a text box keeps its border width and style.
  assert.deepEqual(pinStyleFor('eraser', { strokeWidth: 9, strokeColor: '#ff0000' }), { strokeWidth: 9 });
  assert.deepEqual(pinStyleFor('text', { strokeWidth: 9, strokeColor: '#000000', lineStyle: 'cloud' }),
    { strokeColor: '#000000', strokeWidth: 9, lineStyle: 'cloud' });
  assert.equal(pinKindForTool('rect', 'cloud').id, 'cloud');
  assert.equal(pinKindForTool('rect', 'dashed').id, 'rect');
  assert.equal(pinKindForTool('pan', 'solid'), null);
  assert.ok(PINNABLE_TOOLS.every((kind) => kind.id !== 'symbol'), 'the Symbols tool is gone for good');
});

test('pinned tools: the face shows colour and width like Drawboard', () => {
  const pen = makePin('pen', { strokeColor: '#0000ff', strokeWidth: 0.5 }, 'a');
  assert.equal(pinFaceColor(pen), '#0000ff');
  assert.equal(pinBadge(pen), '.5');
  assert.equal(pinDescription(pen), 'Pen, blue, .5 pt');
  const counter = makePin('counter', { strokeColor: '#000000', fillColor: '#ef4444', strokeWidth: 14 }, 'b');
  assert.equal(pinFaceColor(counter), '#ef4444');
  assert.equal(pinBadge(makePin('eraser', {}, 'c')), '');
  assert.equal(pinBadge(makePin('eraser', { strokeWidth: 20 }, 'c')), '20');
  assert.equal(pinDescription(makePin('line', { strokeColor: '#ff0000', strokeWidth: 2, lineStyle: 'dashed' }, 'd')), 'Line, red, 2 pt, dashed');
});

test('pinned tools: every pin follows one rule - the settings row\'s colour and size', () => {
  // What the settings row holds for a tool armed with its defaults (useDatabase
  // DEFAULT_TOOL_PREFERENCES; the eraser's Size box starts at 20).
  const row = {
    pen: { strokeColor: '#ff0000', strokeWidth: 3 },
    highlighter: { strokeColor: '#ffff00', strokeWidth: 20, strokeOpacity: 50 },
    eraser: { strokeWidth: 20 },
    rect: { strokeColor: '#ff0000', strokeWidth: 2 },
    ellipse: { strokeColor: '#ff0000', strokeWidth: 2 },
    polygon: { strokeColor: '#ff0000', strokeWidth: 2 },
    cloud: { strokeColor: '#c42747', strokeWidth: 2.5 },
    polyline: { strokeColor: '#ff0000', strokeWidth: 2 },
    line: { strokeColor: '#ff0000', strokeWidth: 2 },
    arrow: { strokeColor: '#ff0000', strokeWidth: 2 },
    counter: { strokeColor: '#ef4444', fillColor: '#ef4444', strokeWidth: 14 },
    text: { strokeColor: '#000000', strokeWidth: 1 },
    callout: { strokeColor: '#ff0000', strokeWidth: 2 },
  };
  assert.deepEqual(Object.keys(row).sort(), PINNABLE_TOOLS.map((kind) => kind.id).sort(), 'every pinnable tool is covered');
  for (const [kind, style] of Object.entries(row)) {
    const pin = makePin(kind, style, kind);
    assert.ok(pinBadge(pin), `${kind} shows its size`);
    assert.equal(pinBadge(pin), String(style.strokeWidth).replace(/^0(?=\.)/, ''));
    if (kind === 'eraser') assert.equal(pinFaceColor(pin), null, 'the eraser has no colour');
    else assert.equal(pinFaceColor(pin), kind === 'counter' ? style.fillColor : style.strokeColor, `${kind} shows its colour`);
  }
});

test('pinned tools: no limit on pins, saved per browser, bad saves are cleaned', () => {
  const storage = memoryStorage();
  const store = createPinnedToolsStore({ storage });
  for (let i = 0; i < 25; i += 1) store.addPin(makePin('pen', { strokeColor: '#ff0000', strokeWidth: i + 1 }));
  assert.equal(store.getState().pins.length, 25, 'Drawboard stops at 7; Survey has no limit');
  const again = createPinnedToolsStore({ storage });
  assert.equal(again.getState().pins.length, 25);
  const first = again.getState().pins[0].id;
  again.movePin(first, 3);
  assert.equal(again.getState().pins[3].id, first);
  again.removePin(first);
  assert.equal(again.getState().pins.length, 24);
  again.setPlacement('bottom');
  again.setPlacement('nowhere');
  assert.equal(again.getState().placement, 'bottom');
  const cleaned = sanitizePinnedToolsState({ placement: 'up', pins: [{ kind: 'symbol' }, { id: 'x', kind: 'pen' }, { id: 'x', kind: 'pen' }] });
  assert.equal(cleaned.placement, 'right');
  assert.deepEqual(cleaned.pins.map((pin) => pin.id), ['x']);
  const broken = createPinnedToolsStore({ storage: memoryStorage({ 'survey:pinned-tools.v1': '{nope' }) });
  assert.deepEqual(broken.getState().pins, []);
});

test('pinned tools: dock placement while dragging, glide time, reorder slot', () => {
  assert.equal(chooseDockPlacement({ left: 10, right: 50, bottom: 300 }, 1000, 800), 'left');
  assert.equal(chooseDockPlacement({ left: 900, right: 940, bottom: 300 }, 1000, 800), 'right');
  assert.equal(chooseDockPlacement({ left: 400, right: 600, bottom: 790 }, 1000, 800), 'bottom');
  // Just out of the bottom band: keeps bottom on the way out, not on the way in.
  const edge = 800 - 72 - 5;
  assert.equal(chooseDockPlacement({ left: 400, right: 600, bottom: edge }, 1000, 800, 'bottom'), 'bottom');
  assert.equal(chooseDockPlacement({ left: 400, right: 600, bottom: edge }, 1000, 800, null), 'left');
  const rect = (left, top) => ({ left, top, width: 40, height: 40 });
  assert.equal(dropDurationMs(rect(0, 0), rect(0, 0)), 240);
  assert.equal(dropDurationMs(rect(0, 0), rect(2000, 0)), 320);
  const slots = [{ top: 0, height: 28 }, { top: 30, height: 28 }, { top: 60, height: 28 }];
  assert.equal(reorderIndexAt({ x: 0, y: 5 }, slots, true), 0);
  assert.equal(reorderIndexAt({ x: 0, y: 50 }, slots, true), 2);
  assert.equal(reorderIndexAt({ x: 0, y: 99 }, slots, true), 3);
  assert.deepEqual(movePin(['a', 'b', 'c'], 0, 2), ['b', 'c', 'a']);
});

test('pinned tools: three pens, each with its own colour and width; the Pen tool keeps its own', () => {
  const viewer = fakeViewer();
  const blue = makePin('pen', { strokeColor: '#0000ff', strokeWidth: 6 }, 'blue');
  const black = makePin('pen', { strokeColor: '#000000', strokeWidth: 1 }, 'black');

  let session = armPin(viewer.api(), null, blue, 0);
  assert.equal(viewer.activeTool, 'pen');
  assert.equal(viewer.prefs.pen.strokeColor, '#0000ff');
  assert.equal(viewer.prefs.pen.strokeWidth, 6);
  assert.equal(sessionStatus(session, viewer.api(), 10), 'keep');

  // Switching pins of the same tool keeps the Pen tool's own settings saved.
  session = armPin(viewer.api(), session, black, 20);
  assert.equal(viewer.prefs.pen.strokeColor, '#000000');
  assert.equal(session.snapshots.plain.strokeColor, '#ff0000');

  // Editing the width in the settings row while the black pin is armed edits that pin.
  // The first look fills in the opacity the pin did not carry.
  assert.deepEqual(pinEditFromViewer(session, black, viewer.api(), 30), { strokeColor: '#000000', strokeOpacity: 100, strokeWidth: 1 });
  viewer.prefs.pen = { ...viewer.prefs.pen, strokeWidth: 2 };
  assert.deepEqual(pinEditFromViewer(session, black, viewer.api(), 40), { strokeColor: '#000000', strokeOpacity: 100, strokeWidth: 2 });

  // Arming another tool leaves the pin and gives Pen its own red 3 back.
  viewer.activeTool = 'select';
  assert.equal(sessionStatus(session, viewer.api(), 50), 'end');
  endPinSession(session);
  assert.deepEqual([viewer.prefs.pen.strokeColor, viewer.prefs.pen.strokeWidth], ['#ff0000', 3]);
});

test('pinned tools: a Cloud pin borrows the Cloud key and the shared line style', () => {
  const viewer = fakeViewer();
  viewer.lineBorderStyle = 'dashed';
  const cloud = makePin('cloud', { strokeColor: '#00ff00', strokeWidth: 4 }, 'cloud');
  const session = armPin(viewer.api(), null, cloud, 0);
  assert.equal(viewer.activeTool, 'rect');
  assert.equal(viewer.lineBorderStyle, 'cloud');
  assert.equal(viewer.prefs.cloud.strokeColor, '#00ff00');
  assert.equal(viewer.prefs.rect.strokeColor, '#ff0000', 'the plain rectangle is untouched');
  assert.equal(sessionStatus(session, viewer.api(), 2), 'keep');
  viewer.activeTool = 'pen';
  assert.equal(sessionStatus(session, viewer.api(), 5), 'end');
  endPinSession(session);
  assert.equal(viewer.prefs.cloud.strokeColor, '#c42747');
  assert.equal(viewer.lineBorderStyle, 'dashed');
});

test('pinned tools: a new pin starts from the tool\'s own settings, not an armed pin\'s', () => {
  const viewer = fakeViewer();
  const blue = makePin('pen', { strokeColor: '#0000ff', strokeWidth: 6 }, 'blue');
  const session = armPin(viewer.api(), null, blue, 0);
  assert.equal(startingStyleFor(viewer.api(), session, 'pen').strokeColor, '#ff0000');
  assert.equal(startingStyleFor(viewer.api(), session, 'rect').strokeWidth, 2);
  assert.equal(startingStyleFor(viewer.api(), null, 'cloud').strokeColor, '#c42747');
});

test('pinned tools: another document tab ends the pin and the first viewer gets its settings back', () => {
  const viewer = fakeViewer();
  const session = armPin(viewer.api(), null, makePin('pen', { strokeColor: '#0000ff', strokeWidth: 6 }, 'p'), 0);
  viewer.owner = 'viewer-2';
  assert.equal(sessionStatus(session, viewer.api(), 5), 'end');
  assert.equal(sessionStatus(session, null, 5), 'end');
});

// Item 1 of the 2026-10-26 note: "how it feels like the magnet works" in
// walkthu. The pull is walkthu's getMagnetizedTranslation.
test('pinned tools: the zone pulls the carried dock in, harder near the edge', () => {
  const W = 1000;
  const H = 800;
  const box = (left, top, w = 42, h = 200) => ({ left, right: left + w, top, bottom: top + h });
  const leftHome = { x: 31, y: 418, bottom: 518 };
  // With its edge at the middle of the page area there is no pull at all.
  const mid = magnetPull(box(500, 300), 'left', W, H, leftHome);
  assert.ok(Math.abs(mid.x) < 1e-9 && Math.abs(mid.y) < 1e-9);
  // Closer to the edge, a stronger share of the way home.
  const far = magnetPull(box(300, 300), 'left', W, H, leftHome);
  const near = magnetPull(box(60, 300), 'left', W, H, leftHome);
  const share = (pull, b) => pull.x / (leftHome.x - (b.left + b.right) / 2);
  assert.ok(share(far, box(300, 300)) > 0 && share(far, box(300, 300)) < share(near, box(60, 300)));
  assert.ok(share(near, box(60, 300)) <= 0.86 + 1e-9, 'never all the way: the grip stays near the pointer');
  // Right is the mirror image.
  const right = magnetPull(box(1000 - 60 - 42, 300), 'right', W, H, { x: 1000 - 31, y: 418, bottom: 518 });
  assert.ok(right.x > 0);
  // The bottom band pulls only down, at most 56% of the way.
  const home = { x: 500, y: 767, bottom: 788 };
  const low = magnetPull({ left: 400, right: 600, top: 740, bottom: 782 }, 'bottom', W, H, home);
  assert.equal(low.x, 0);
  assert.ok(low.y > 0 && low.y <= (788 - 782) * 0.56 + 1e-9);
  // Near the bottom band the side magnet lets go of the height.
  const sideLow = magnetPull(box(40, 560, 42, 200), 'left', W, H, leftHome);
  assert.ok(Math.abs(sideLow.y) < 1e-9 && Math.abs(sideLow.x) < 1e-9);
  assert.deepEqual(magnetPull(box(10, 10), null, W, H, leftHome), { x: 0, y: 0 });
});

test('pinned tools: the other pins slide aside to open the dragged pin\'s slot', () => {
  // [A, B, C, D]: A dragged to the third place -> [B, C, A, D].
  assert.deepEqual([0, 1, 2, 3].map((i) => reorderShift(i, 0, 2)), [0, -1, -1, 0]);
  // D dragged to the front -> [D, A, B, C].
  assert.deepEqual([0, 1, 2, 3].map((i) => reorderShift(i, 3, 0)), [1, 1, 1, 0]);
  // Dropped where it started: nothing moves.
  assert.deepEqual([0, 1, 2, 3].map((i) => reorderShift(i, 1, 1)), [0, 0, 0, 0]);
  assert.equal(reorderShift(2, -1, 0), 0);
});

test('pinned tools: the dock toggle draws Lucide\'s pin', () => {
  // The toggle draws the shared icon file's pin, which Walkthru draws too
  // (KAL-1023), not the push pin of "Pin to side panel".
  const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
  assert.match(read('../src/pinnedTools/pinnedToolsShared.jsx'), /<Icon name="pin" /);
  const source = /export const iconPin = .*/.exec(read('../src/utils/suiteIcons.js'))[0];
  assert.match(source, /M9 10\.76a2 2 0 0 1-1\.11 1\.79l-1\.78\.9A2 2 0 0 0 5 15\.24V16/);
  assert.doesNotMatch(source, /M9 4h6l-1 6 3 3H7l3-3-1-6Z/);
});

test('pinned tools: a big dock never scrolls pins out of sight - the rest wait behind "+N"', () => {
  // 32px pins, 2px apart: 484px of room holds 14 slots.
  assert.equal(slotsThatFit(484, 34, 2), 14);
  assert.equal(slotsThatFit(Infinity, 34, 2), Infinity);
  assert.equal(slotsThatFit(10, 34, 2), 1);
  // All fit: all shown. Too many: one fewer than the slots, "+N" takes the last.
  assert.equal(visiblePinCount(17, 17), 17);
  assert.equal(visiblePinCount(17, 14), 13);
  assert.equal(visiblePinCount(0, 14), 0);
  assert.equal(visiblePinCount(17, 1), 1);
  // The compact dock is 7 slots long and a carried dock 6, as Isaiah asked
  // for ("shows 5 different icons or 7").
  assert.equal(visiblePinCount(17, COMPACT_DOCK_SLOTS), 6);
  assert.equal(visiblePinCount(17, CARRIED_DOCK_SLOTS), 5);
  assert.equal(visiblePinCount(6, COMPACT_DOCK_SLOTS), 6);
});

test('pinned tools: the compact choice is saved with the dock', () => {
  const storage = memoryStorage();
  const store = createPinnedToolsStore({ storage });
  assert.equal(store.getState().compact, false);
  store.setCompact(true);
  assert.equal(createPinnedToolsStore({ storage }).getState().compact, true);
  assert.equal(sanitizePinnedToolsState({ compact: 'yes' }).compact, false);
});

// ---- Survey mode's own pins (owner 2026-11-09) ----
test('Survey mode keeps its own pins, started from the markup pins the first time', async () => {
  const { createPinnedToolsStore, makePin } = await import('../src/pinnedTools/pinnedTools.js');
  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  const store = createPinnedToolsStore({ storage, key: 'k' });
  store.addPin(makePin('pen', { color: '#ff0000', width: 2 }));
  store.addPin(makePin('rect', { color: '#0000ff', width: 3 }));
  assert.equal(store.getState().pinSet, 'markup');
  const markupIds = store.getState().pins.map((p) => p.id);

  store.setPinSet('survey');
  const survey = store.getState();
  assert.equal(survey.pinSet, 'survey');
  assert.deepEqual(survey.pins.map((p) => p.kind), ['pen', 'rect']);
  // New ids: arming a survey pin is not arming the markup one.
  survey.pins.forEach((p) => assert.ok(!markupIds.includes(p.id)));

  store.removePin(survey.pins[0].id);
  store.addPin(makePin('highlighter', { color: '#ffff00', width: 8 }));
  assert.deepEqual(store.getState().pins.map((p) => p.kind), ['rect', 'highlighter']);

  store.setPinSet('markup');
  assert.deepEqual(store.getState().pins.map((p) => p.kind), ['pen', 'rect']);
  store.setPlacement('left');

  // Saved: both sets and the shared dock settings survive a reload.
  const again = createPinnedToolsStore({ storage, key: 'k' });
  assert.deepEqual(again.getState().pins.map((p) => p.kind), ['pen', 'rect']);
  assert.equal(again.getState().placement, 'left');
  again.setPinSet('survey');
  assert.deepEqual(again.getState().pins.map((p) => p.kind), ['rect', 'highlighter']);
  assert.equal(again.getState().placement, 'left');
});

test('an old save with no survey set still loads; the state object is stable between changes', async () => {
  const { createPinnedToolsStore, sanitizePinnedToolsState } = await import('../src/pinnedTools/pinnedTools.js');
  assert.equal(sanitizePinnedToolsState({ pins: [] }).surveyPins, null);
  const storage = { getItem: () => JSON.stringify({ visible: true, placement: 'bottom', pins: [{ id: 'a', kind: 'pen', style: {} }] }), setItem: () => {} };
  const store = createPinnedToolsStore({ storage, key: 'k' });
  const first = store.getState();
  assert.equal(store.getState(), first);
  assert.equal(first.pins.length, 1);
  store.setPinSet('markup');
  assert.equal(store.getState(), first);
});

test('the Pin a tool search matches names, groups and everyday words', async () => {
  const { matchPinKinds, PINNABLE_TOOLS } = await import('../src/pinnedTools/pinnedTools.js');
  const ids = (q) => matchPinKinds(q).map((k) => k.id);
  assert.equal(matchPinKinds('').length, PINNABLE_TOOLS.length);
  assert.equal(matchPinKinds('   ').length, PINNABLE_TOOLS.length);
  assert.deepEqual(ids('circle'), ['ellipse']);
  assert.deepEqual(ids('SQUARE'), ['rect']);
  assert.ok(ids('note').includes('text') && ids('note').includes('callout'));
  assert.deepEqual(ids('revision cloud'), ['cloud']);
  assert.deepEqual(ids('draw'), ['pen', 'highlighter', 'eraser']);
  assert.deepEqual(ids('zzz'), []);
});

test('Pin a tool sorts its tools into the tool bar\'s groups, and a measure pin picks its kind up', async () => {
  const { matchPinKinds, pinGroupsOf, pinKind } = await import('../src/pinnedTools/pinnedTools.js');
  const { MORE_PIN_KINDS, setPinPageComments } = await import('../src/pinnedTools/morePinKinds.js');
  const { FEATURE_FLAGS } = await import('../src/featureFlags.js');
  const all = matchPinKinds('', { includeImage: true, more: () => true });
  assert.deepEqual(pinGroupsOf(all), ['Draw', 'Shapes', 'Text', 'Insert', 'Measure']);
  assert.equal(new Set(all.map((kind) => kind.id)).size, all.length);
  // A tool whose feature is off is not offered.
  assert.equal(matchPinKinds('angle', { more: (kind) => kind.flag !== 'measure-angle' }).some((kind) => kind.id === 'measure-angle'), false);
  for (const kind of MORE_PIN_KINDS) if (kind.flag) assert.ok(FEATURE_FLAGS[kind.flag], kind.flag);
  // The Note pin wears the tool it arms: Page comment where the document takes one.
  const note = () => [pinKind('note').label, pinKind('note').iconName];
  assert.deepEqual(note(), ['Note', 'stickyNote']);
  setPinPageComments(true);
  assert.deepEqual(note(), ['Page comment', 'pagePin']);
  assert.deepEqual(matchPinKinds('note', { more: () => true }).map((kind) => kind.id).includes('note'), true);
  setPinPageComments(false);
  const seen = [];
  const api = { activeTool: 'pan', measureMode: null, setActiveTool: (tool) => seen.push(tool), setMeasureMode: (mode) => seen.push(mode) };
  armPin(api, null, makePin('measure-area', {}));
  assert.deepEqual(seen, ['area', 'polygon']);
  assert.equal(pinKind('measure-area').isArmed(null, { measureMode: 'length' }), false);
  // The plain Line tool measures no more once its pin is pressed.
  seen.length = 0;
  armPin({ ...api, activeTool: 'line', measureMode: 'length' }, null, makePin('line', {}));
  assert.deepEqual(seen, [null]);
});

test('a pin saved with no width gets its tool\'s starting width, so its corner number shows', () => {
  const state = sanitizePinnedToolsState({
    pins: PINNABLE_TOOLS.map((kind) => ({ id: `old-${kind.id}`, kind: kind.id, style: {} })),
  });
  for (const pin of state.pins) {
    assert.equal(pin.style.strokeWidth, PIN_DEFAULT_WIDTH[pin.kind], pin.kind);
    assert.ok(pinBadge(pin), `${pin.kind} shows a number`);
  }
  // A saved width is kept.
  const kept = sanitizePinnedToolsState({ pins: [{ id: 'e', kind: 'eraser', style: { strokeWidth: 55 } }] });
  assert.equal(kept.pins[0].style.strokeWidth, 55);
});

test('pin starting widths match the viewer\'s tool defaults', () => {
  const src = readFileSync(new URL('../src/hooks/useDatabase.js', import.meta.url), 'utf8');
  const block = src.slice(src.indexOf('const DEFAULT_TOOL_PREFERENCES = {'));
  for (const kind of PINNABLE_TOOLS) {
    if (kind.id === 'eraser') continue; // the eraser's Size box (eraserSize) starts at 20
    const key = kind.lineStyle === 'cloud' ? 'cloud' : kind.tool;
    if (annotationTools[key]) {
      assert.equal(PIN_DEFAULT_WIDTH[kind.id], annotationTools[key].strokeWidth, kind.id);
      continue;
    }
    const m = new RegExp(`\\n  ${key}: \\{[^}]*strokeWidth: ([\\d.]+)`).exec(block);
    assert.ok(m, `default for ${key}`);
    assert.equal(PIN_DEFAULT_WIDTH[kind.id], Number(m[1]), kind.id);
  }
  const viewer = readFileSync(new URL('../src/PDFViewer.jsx', import.meta.url), 'utf8');
  assert.match(viewer, /const \[eraserSize, setEraserSize\] = useState\(20\)/);
});

// Walkthru mirrors this dock (scripts/sync-survey-viewer.mjs in its repo) and
// hands in its own tools: its own tool names, a line style per tool, a Node.
const HOST_TOOLS = [
  { id: 'node', tool: 'place-node', label: 'Node', iconName: 'node', group: 'Nodes', plain: true, words: 'device',
    cleanRef: (raw) => ({ categoryId: raw?.categoryId || null, name: raw?.name || 'Node' }),
    currentRef: (api) => api.nodeRef,
    describe: (pin) => pin.ref.name,
    color: (pin) => pin.ref.color || '#123456',
    onArm: (pin, api) => api.pickNode(pin.ref.categoryId) },
  { ...PINNABLE_TOOLS.find((kind) => kind.id === 'pen') },
  { ...PINNABLE_TOOLS.find((kind) => kind.id === 'rect'), tool: 'shape-rect' },
  { id: 'cloud', tool: 'shape-cloud', label: 'Cloud', iconName: 'shapeCloud', group: 'Shapes' },
];
const withHostTools = (run) => {
  setPinKinds(HOST_TOOLS, [{ id: 'stamp', tool: 'stamp', label: 'Stamp', iconName: 'stamp', group: 'Insert', plain: true }]);
  try { run(); } finally { setPinKinds(); }
};

test('another app can put its own tools in the dock', () => withHostTools(() => {
  assert.deepEqual(matchPinKinds('').map((kind) => kind.id), ['node', 'pen', 'rect', 'cloud']);
  assert.deepEqual(matchPinKinds('device').map((kind) => kind.id), ['node']);
  assert.equal(pinKindForTool('shape-cloud', 'cloud').id, 'cloud');
  assert.equal(pinKindForTool('shape-rect', 'dashed').id, 'rect');
  assert.equal(pinKindForTool('stamp'), null, 'a kept kind is not offered');

  const cloud = makePin('cloud', { strokeColor: '#ff0000', strokeWidth: 2.5, fillColor: '#ffffff', fillOpacity: 0, lineStyle: 'cloud' });
  assert.deepEqual(cloud.style, { strokeColor: '#ff0000', strokeWidth: 2.5, fillColor: '#ffffff', fillOpacity: 0 });

  const state = sanitizePinnedToolsState({ pins: [
    { id: 'a', kind: 'node', ref: { categoryId: 'cam', name: 'Camera' } }, { id: 'b', kind: 'stamp' }, { id: 'c', kind: 'counter' },
  ] });
  assert.deepEqual(state.pins.map((pin) => pin.kind), ['node', 'stamp'], 'saved pins of a kept kind stay; unknown ones go');
  assert.equal(pinDescription(state.pins[0]), 'Camera');
  assert.equal(pinFaceColor(state.pins[0]), '#123456');
}));

test('a plain pin arms its tool and tells the app what it names', () => withHostTools(() => {
  const picked = [];
  const viewer = fakeViewer();
  const api = { ...viewer.api(), pickNode: (id) => picked.push(id) };
  armPin(api, null, makePin('node', {}, 'n', { categoryId: 'cam', name: 'Camera' }));
  assert.deepEqual(picked, ['cam']);
  assert.equal(viewer.activeTool, 'place-node');
}));

test('with a line style per tool, leaving a pin gives the tool its own line back', () => withHostTools(() => {
  const styles = { 'shape-rect': { strokeColor: '#ff0000', strokeWidth: 2, lineStyle: 'dashed' } };
  const api = {
    __ownerToken: 'w', lineStylePerTool: true, activeTool: 'pan', lineBorderStyle: 'solid',
    setActiveTool: () => {}, setToolLineBorderStyle: () => assert.fail('there is no shared line style to put back'),
    readToolStyle: (tool) => styles[tool],
    writeToolStyle: (tool, style) => { styles[tool] = { ...styles[tool], ...style }; },
  };
  const dotted = makePin('rect', { strokeColor: '#0000ff', strokeWidth: 4, lineStyle: 'dotted' });
  const session = armPin(api, null, dotted);
  assert.equal(styles['shape-rect'].lineStyle, 'dotted');
  assert.equal(startingStyleFor(api, session, 'rect').lineStyle, 'dashed', 'a new pin starts from the tool, not the pin in use');
  endPinSession(session);
  assert.deepEqual(styles['shape-rect'], { strokeColor: '#ff0000', strokeWidth: 2, lineStyle: 'dashed' });
}));

test('a saved bar keeps what a plain pin names, on the device and in a file', () => withHostTools(() => {
  const store = createPinnedToolsStore({ storage: memoryStorage() });
  store.addPin(makePin('node', {}, 'n', { categoryId: 'cam', name: 'Camera' }));
  store.savePresetBar('Walk');
  store.removePin('n');
  store.applyPresetBar('Walk');
  assert.deepEqual(store.getState().pins.map((pin) => pin.ref), [{ categoryId: 'cam', name: 'Camera' }]);
  const file = serializePresetBar(store.getState().presetBars[0]);
  assert.deepEqual(parsePresetBar(file).pins[0].ref, { categoryId: 'cam', name: 'Camera' });
}));

test('the unpin cross covers the width figure and stays whole (KAL-1018)', () => {
  const css = readFileSync(new URL('../src/components/PinnedToolsDock.css', import.meta.url), 'utf8');
  const rule = css.match(/\n\.pinned-dock__remove \{([^}]*)\}/)[1];
  assert.match(rule, /z-index: 2;/);
  assert.match(rule, /top: 0;\s*right: 0;/);
  assert.match(css, /\.is-phone \.pinned-dock__remove \{ width: 18px; height: 18px; \}/);
});

test('Escape puts a carried pin, or the carried bar, back where it was', async () => {
  const { readFile } = await import('node:fs/promises');
  const dock = await readFile(new URL('../src/components/PinnedToolsDock.jsx', import.meta.url), 'utf8');
  assert.match(dock, /ev\.key !== 'Escape' \|\| !handlers\) return;[\s\S]{0,120}end\(null, true\);/);
  assert.match(dock, /ev\.key !== 'Escape' \|\| !drag\.activated\) return;[\s\S]{0,120}finish\(drag, false\);/);
});

test('Enter in Find a tool pins the tool with that name', () => {
  assert.equal(matchPinKinds('line')[0].id, 'line');
  assert.equal(matchPinKinds('Poly').map((kind) => kind.id).join(), 'polygon,polyline');
  assert.equal(matchPinKinds('circle')[0].id, 'ellipse');
});

// KAL-1066: a duplicated pin can be changed on its own, down to the pen's type
// and an arrow's heads.
test('pinned tools: a pin keeps the rest of its settings, cleaned', () => {
  const style = pinStyleFor('pen', { strokeColor: '#ff0000', strokeWidth: 3, more: { penType: 'pro', 'bad key': 1, deep: { a: { b: 1 } }, fn: () => {} } });
  assert.deepEqual(style.more, { penType: 'pro' });
  assert.deepEqual(pinStyleFor('eraser', { strokeWidth: 20, more: { mode: 'entire' } }), { strokeWidth: 20, more: { mode: 'entire' } });
  assert.deepEqual(
    pinStyleFor('text', { strokeColor: '#000000', strokeWidth: 1, more: { words: { fontSize: 24, bold: true } } }).more,
    { words: { bold: true, fontSize: 24 } },
  );
  assert.equal('more' in pinStyleFor('pen', { strokeWidth: 3, more: [] }), false);
  const saved = sanitizePinnedToolsState({ pins: [{ id: 'p', kind: 'pen', style: { ...style } }] });
  assert.deepEqual(saved.pins[0].style.more, { penType: 'pro' });
});

test('pinned tools: two pins that differ only in the rest of their settings are not the same', () => {
  const basic = { strokeColor: '#ff0000', strokeWidth: 3, more: { penType: 'basic' } };
  const pro = { ...basic, more: { penType: 'pro' } };
  assert.equal(pinStylesEqual(basic, { ...basic, more: { penType: 'basic' } }), true);
  assert.equal(pinStylesEqual(basic, pro), false);
  assert.equal(pinStyleCovers(pro, basic), false);
  assert.equal(pinStyleCovers(pro, { strokeColor: '#ff0000' }), true, 'an older pin asks for less');
});

test('pinned tools: Settings shows only on a pin that has some', () => {
  assert.equal(pinHasSettings(makePin('pen', { strokeColor: '#ff0000', strokeWidth: 3 })), true);
  assert.equal(pinHasSettings({ kind: 'image', style: {} }), false);
  assert.equal(pinHasSettings(null), false);
});

test('pinned tools: each pin puts its own pen type on, an older pin the tool\'s own, and the tool gets its own back', () => {
  let tool = { strokeColor: '#ff0000', strokeWidth: 3, strokeOpacity: 100, more: { penType: 'calligraphy' } };
  let active = 'pan';
  const api = () => ({
    __ownerToken: 'v', activeTool: active, lineBorderStyle: 'solid', setToolLineBorderStyle: () => {},
    setActiveTool: (next) => { active = next; },
    readToolStyle: () => tool,
    writeToolStyle: (_tool, style) => { tool = { ...tool, ...style }; },
  });
  const pro = makePin('pen', { strokeColor: '#0000ff', strokeWidth: 6, more: { penType: 'pro' } }, 'pro');
  const old = makePin('pen', { strokeColor: '#000000', strokeWidth: 1 }, 'old');
  let session = armPin(api(), null, pro, 0);
  assert.equal(tool.more.penType, 'pro');
  session = armPin(api(), session, old, 10);
  assert.equal(tool.more.penType, 'calligraphy', 'not the last pin\'s');
  endPinSession(session);
  assert.deepEqual([tool.strokeColor, tool.more.penType], ['#ff0000', 'calligraphy']);
});

test('pinned tools: a slid width, saved on release with its number already shown, reaches the pin', async () => {
  const { subscribeToolExtras, toolStyleSaved } = await import('../src/pinnedTools/toolExtras.js');
  const pin = makePin('pen', { strokeColor: '#0000ff', strokeWidth: 3 }, 'blue');
  let tool = { ...pin.style };
  const api = { __ownerToken: 'v', activeTool: 'pen', lineBorderStyle: 'solid', setActiveTool: () => {}, readToolStyle: () => tool, writeToolStyle: () => {} };
  const session = armPin(api, null, pin, 0);
  let saved = null;
  const stop = subscribeToolExtras(() => { saved = pinEditFromViewer(session, pin, api, 5000); });
  tool = { ...tool, strokeWidth: 11 };
  assert.equal(saved, null, 'nothing told the pin yet');
  toolStyleSaved();
  assert.equal(saved.strokeWidth, 11);
  saved = null;
  stop();
  toolStyleSaved();
  assert.equal(saved, null, 'a closed bar no longer listens');
  const viewer = readFileSync(new URL('../src/PDFViewer.jsx', import.meta.url), 'utf8');
  assert.match(viewer, /toolStyleSaved\(\); \}, \[toolPreferences, eraserSize\]\)/);
});
