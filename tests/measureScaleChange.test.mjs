// KAL-975: a page scale change keeps the real height of walls and volumes, a
// typed height reads as people write it, and one Undo puts every page back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  measureDepthText, applyMeasureEdit, applyPageScale, carryMeasureDepth, rememberMeasureDepth, convertMeasureDepth, formatMeasureWallArea, metaScaleForPage, nextMeasureScaleMeta,
  normalizeMeasureScaleMeta, parseMeasureDepth, scaleFromPreset,
} from '../src/utils/measure/measureScale.js';
import { lengthHint } from '../src/utils/measure/realLength.js';
import { readDefaultMeasureScale, saveDefaultMeasureScale } from '../src/utils/measure/measureFormat.js';
import { MEASURE_SCALE_HISTORY_TYPE, applyMeasureScaleAction, measureScaleActionOf } from '../src/utils/measure/measureScaleHistory.js';
import { applyAnnotationHistoryAction, invertAnnotationHistoryAction } from '../src/utils/annotationLocalHistory.js';
import { summarizeHistoryActionForLog } from '../src/viewerShared.js';
import { classifyHistoryRow } from '../src/utils/historyFeed.js';

const feet = { ptPerUnit: 18, unit: 'ft', label: 'ft' };
const metres = { ptPerUnit: 18 / 0.3048, unit: 'm', label: 'm' }; // the same drawing, in metres
const wall = (measure) => ({ type: 'polygon', data: { id: 'w', measure: { kind: 'wallArea', ...measure } } });

test('feet to metres keeps the wall the same size, and back again reads the same height', () => {
  const page = { objects: [wall({ depth: 8, scale: feet })] };
  const inMetres = applyPageScale(page, metres);
  const m = inMetres.objects[0].data.measure;
  assert.equal(m.depth, 2.4384);
  const sqft = Number.parseFloat(formatMeasureWallArea(1800, 8, feet));
  const sqm = Number.parseFloat(formatMeasureWallArea(1800, m.depth, metres));
  assert.ok(Math.abs(sqm - sqft * 0.09290304) < 0.01, `${sqft} sq ft is ${sqm} m2`);
  assert.equal(applyPageScale(inMetres, feet).objects[0].data.measure.depth, 8);
});

test('a mark with no scale stamped reads in the page scale it had', () => {
  const page = { objects: [wall({ depth: 8 })] };
  assert.equal(applyPageScale(page, metres, [], { fromScale: feet }).objects[0].data.measure.depth, 2.4384);
  // No scale at all: its label read inches.
  assert.equal(applyPageScale({ objects: [wall({ depth: 24 })] }, feet).objects[0].data.measure.depth, 2);
});

test('a measurement given its own scale keeps its height too', () => {
  const own = applyMeasureEdit(wall({ depth: 8, scale: feet }), { ownScale: metres, pageScale: feet });
  assert.equal(own.data.measure.depth, 2.4384);
  const back = applyMeasureEdit(own, { ownScale: null, pageScale: feet });
  assert.equal(back.data.measure.depth, 8);
  assert.equal(convertMeasureDepth(12, scaleFromPreset('1:50'), scaleFromPreset('1:100')), 12, 'same unit: untouched');
});

test('a height reads 8,5 as 8.5, never 85', () => {
  assert.equal(parseMeasureDepth('8,5', feet), 8.5);
  assert.equal(parseMeasureDepth('2,5', metres), 2.5);
  assert.equal(parseMeasureDepth(`8' 6"`, feet), 8.5);
  assert.equal(parseMeasureDepth('24', null), 24);
  assert.equal(parseMeasureDepth('tall', feet), null);
  assert.match(readFileSync(new URL('../src/components/MeasureDepthDialog.jsx', import.meta.url), 'utf8'), /type="text"/);
});

test('a length that cannot be read says so; an empty or good one says nothing', () => {
  for (const ok of ['', '  ', '5', '2,5', '1,000', '5 ft', "8'6", '8-6', '10 m', '30in', '1/2']) assert.equal(lengthHint(ok, 'ft'), null, ok);
  assert.match(lengthHint('abc', 'ft'), /^Type a length like/);
  assert.match(lengthHint('0', 'm'), /2\.5 m/);
});

test('one step holds every page: Undo and Redo put the saved scales back', () => {
  const before = normalizeMeasureScaleMeta({ pages: { 2: feet } });
  const after = nextMeasureScaleMeta(before, 1, metres, { allPages: true });
  const step = {
    type: 'fabric:document-batch',
    actions: [{ type: MEASURE_SCALE_HISTORY_TYPE, pageNumber: 1, allPages: true, before, after, from: null, to: metres }],
  };
  assert.deepEqual(applyAnnotationHistoryAction({ 1: { objects: [] } }, step), { 1: { objects: [] } }, 'the marks are not its business');
  const undo = measureScaleActionOf(invertAnnotationHistoryAction(step));
  const undone = applyMeasureScaleAction(after, undo);
  assert.equal(metaScaleForPage(undone, 1), null);
  assert.equal(metaScaleForPage(undone, 2)?.unit, 'ft');
  assert.equal(metaScaleForPage(undone, 7), null);
  const redone = applyMeasureScaleAction(undone, measureScaleActionOf(invertAnnotationHistoryAction(invertAnnotationHistoryAction(step))));
  assert.equal(metaScaleForPage(redone, 7)?.unit, 'm');
});

test('undoing one page leaves a scale set on another page since', () => {
  const before = normalizeMeasureScaleMeta(null);
  const after = nextMeasureScaleMeta(before, 1, feet);
  const since = nextMeasureScaleMeta(after, 3, metres);
  const undo = invertAnnotationHistoryAction({ type: MEASURE_SCALE_HISTORY_TYPE, pageNumber: 1, allPages: false, before, after });
  const undone = applyMeasureScaleAction(since, undo);
  assert.equal(metaScaleForPage(undone, 1), null);
  assert.equal(metaScaleForPage(undone, 3)?.unit, 'm');
});

test('the default for new drawings can be cleared again', () => {
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  saveDefaultMeasureScale(feet, storage);
  saveDefaultMeasureScale(null, storage);
  assert.equal(readDefaultMeasureScale(storage), null);
});

test('History says what changed', () => {
  const step = { type: 'fabric:document-batch', actions: [{ type: MEASURE_SCALE_HISTORY_TYPE, pageNumber: 4, allPages: false }] };
  const payload = summarizeHistoryActionForLog(step);
  assert.equal(payload.pageNumber, 4);
  const line = classifyHistoryRow({ event_type: 'local_annotation_history_added', payload });
  assert.equal(`${line.verb} ${line.noun}`, 'changed the page scale');
  const undo = classifyHistoryRow({ event_type: 'local_annotation_undo_applied', payload });
  assert.equal(`${undo.verb} ${undo.noun}`, 'undid changing the page scale');
});

test('the height the tools use next: a typed one keeps its size, the start value stays 1', () => {
  const kept = new Map();
  const storage = { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value) };
  assert.equal(carryMeasureDepth(1, null, feet, storage), 1, 'not 0.083333333');
  rememberMeasureDepth(96, storage);
  assert.equal(carryMeasureDepth(96, null, feet, storage), 8);
  assert.equal(measureDepthText(0.083333333), '0.0833333');
  assert.equal(measureDepthText(2.43840001), '2.4384');
});
