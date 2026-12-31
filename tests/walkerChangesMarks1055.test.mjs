// KAL-1055: a walker moves, recolours or deletes a mark they drew and sends the walk again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { importJobMarkups } from '../src/suite/jobMarkupImport.js';
import { JOB_MARKUPS_META } from '../src/suite/jobReturn.js';
import { marksGone } from '../src/suite/walkSheets.js';
import { joinJobResults } from '../src/suite/jobPackage.js';
import { arrivalWords } from '../src/suite/suiteArrival.js';

const PAGE = { width: 1000, height: 500, rotation: 0 };
const box = (id, x, more = {}) => ({ id, pageId: 'p1', shape: 'rectangle', color: '#ff0000', style: { width: 2 }, points: [{ x, y: 0.1 }, { x: x + 0.1, y: 0.2 }], ...more });

function drawing() {
  let byPage = {}; const meta = {}; let made = 0;
  const handle = { getByPage: () => byPage, applyByPage: (next) => { byPage = { ...byPage, ...next }; }, getMeta: (key) => meta[key] || null, setMeta: (key, value) => { meta[key] = value; } };
  return {
    send: (marks, jobId = 'walk-1') => {
      const { marks: added, changed } = importJobMarkups({ handle, floor: { markups: marks.map((mark) => ({ pageNumber: 1, mark })) }, pageSize: () => PAGE, jobId, newId: () => `new-${made += 1}` });
      return [added, changed];
    },
    objects: () => byPage[1]?.objects || [],
    edit: (at, more) => { byPage = { 1: { objects: byPage[1].objects.map((one, n) => (n === at ? { ...one, ...more } : one)) } }; },
    meta,
  };
}

test('a mark the walker moved or recoloured changes here too, once, and keeps its layer and group', () => {
  const page = drawing();
  assert.deepEqual(page.send([box('a', 0.1), box('b', 0.4)]), [2, 0]);
  page.edit(0, { layerId: 'layer-2' });
  page.edit(0, { data: { ...page.objects()[0].data, groupId: 'g1' } });
  const [was, other] = page.objects();
  assert.deepEqual(page.send([box('a', 0.1), box('b', 0.4)]), [0, 0]);

  const news = [box('a', 0.6), box('b', 0.4, { color: '#0000ff' })];
  assert.deepEqual(page.send(news), [0, 2]);
  const [now, blue] = page.objects();
  assert.deepEqual([now.id, now.layerId, now.data.groupId], [was.id, 'layer-2', 'g1']);
  assert.equal(Math.round(now.left - was.left), 500);
  assert.deepEqual([blue.id, blue.left], [other.id, other.left]);
  assert.match(blue.stroke, /^rgba\(0, 0, 255/);
  assert.deepEqual(page.send(news), [0, 0]);
});

test('a mark the crew changed stays as they left it, and the walker\u2019s other marks still follow', () => {
  const page = drawing();
  page.send([box('a', 0.1), box('b', 0.4)]);
  page.edit(0, { left: 333 });
  assert.deepEqual(page.send([box('a', 0.6), box('b', 0.7)]), [0, 1]);
  assert.equal(page.objects()[0].left, 333);
  assert.deepEqual(page.send([box('a', 0.65), box('b', 0.7)]), [0, 0]);
  assert.equal(page.objects()[0].left, 333);
});

test('a mark deleted here stays out when the walker changes it', () => {
  const page = drawing();
  page.send([box('a', 0.1), box('b', 0.4)]);
  const [, kept] = page.objects();
  page.objects().splice(0, 1);
  assert.deepEqual(page.send([box('a', 0.6), box('b', 0.4)]), [0, 0]);
  assert.deepEqual(page.objects().map((one) => one.id), [kept.id]);
});

test('a mark from before Survey kept this stays the first time, and follows from then on', () => {
  const page = drawing();
  page.send([box('a', 0.1)]);
  page.meta[JOB_MARKUPS_META] = page.meta[JOB_MARKUPS_META].map(({ sent: _sent, ...entry }) => entry);
  const [{ left }] = page.objects();
  assert.deepEqual(page.send([box('a', 0.2)]), [0, 0]);
  assert.equal(page.objects()[0].left, left);
  assert.deepEqual(page.send([box('a', 0.3)]), [0, 1]);
});

test('marks the walker or the designer deleted are counted on the drawings that came, for a whole walk or job only', () => {
  const files = [{ id: 'f1', jobMarks: { 'walk-1': ['a', 'b'], 'job-1': ['x'] } }, { id: 'f2', jobMarks: { 'walk-1': ['c'] } }];
  const count = (more = {}) => marksGone({ walk: { walk: { id: 'walk-1' } }, files, touchedIds: new Set(['f1']), newIds: new Map(), result: { markIds: ['b'] }, ...more });
  assert.equal(count(), 1);
  assert.equal(count({ touchedIds: new Set(['f1', 'f2']) }), 2);
  assert.equal(count({ walk: { walk: { id: 'job-1' } } }), 1);
  assert.equal(count({ walk: { walk: { id: 'job-1' } }, result: { markIds: ['x'] } }), 0);
  assert.equal(count({ result: { markIds: ['b'], skippedFloors: ['Roof'] } }), 0);
});

test('the words after a send say both', () => {
  const words = (more) => arrivalWords({ documents: [], ...more }, { isWalk: true });
  assert.match(words({ marksChanged: 2 }).text, /2 annotations updated\./);
  assert.deepEqual([words({ goneMarks: 1 }).tone, /1 annotation is no longer in the walk and stays in Survey\./.test(words({ goneMarks: 1 }).text)], ['warn', true]);
  assert.match(words({ goneMarks: 3 }).text, /3 annotations are no longer in the walk and stay in Survey\./);
  assert.match(arrivalWords({ documents: [], goneMarks: 1 }, { isWalk: false }).text, /1 annotation is no longer in the job and stays in Survey\./);
});

test('several job files opened as one add up', () => {
  const joined = joinJobResults([{ documents: [], marksChanged: 1, goneMarks: 2 }, { documents: [], marksChanged: 2 }]);
  assert.deepEqual([joined.marksChanged, joined.goneMarks], [3, 2]);
});

test('a text box moved by one side and recoloured by the other keeps its size', () => {
  const words = (x, color = '#ff0000') => ({ id: 't', pageId: 'p1', shape: 'text', text: 'Confirm height', color, points: [{ x, y: 0.1 }], box: [{ x, y: 0.1 }, { x: x + 0.2, y: 0.1 }, { x: x + 0.2, y: 0.2 }, { x, y: 0.2 }], style: { fontSize: 12, padding: 2 } });
  const green = { fill: 'rgba(0, 128, 0, 1)', stroke: 'rgba(0, 128, 0, 1)' };
  const size = ({ left, top, width, height }) => [left, top, width, height].map((side) => Math.round(side * 100) / 100);

  const crewColours = drawing();
  crewColours.send([words(0.1)]);
  const [left, top, width, height] = size(crewColours.objects()[0]);
  crewColours.edit(0, green);
  assert.deepEqual(crewColours.send([words(0.3)]), [0, 1]);
  assert.deepEqual(size(crewColours.objects()[0]), [left + 200, top, width, height]);
  assert.match(crewColours.objects()[0].fill, /^rgba\(0, 128, 0/);

  const crewMoves = drawing();
  crewMoves.send([words(0.1)]);
  crewMoves.edit(0, { left: left + 50 });
  assert.deepEqual(crewMoves.send([words(0.1, '#0000ff')]), [0, 1]);
  assert.deepEqual(size(crewMoves.objects()[0]), [left + 50, top, width, height]);
  assert.match(crewMoves.objects()[0].fill, /^rgba\(0, 0, 255/);
});
