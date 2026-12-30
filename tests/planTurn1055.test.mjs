// KAL-1055: the designer turns the plan in Plot, by a quarter or to level it.
// The crew's marks and devices turn with it; the sheet itself doesn't turn.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JOB_MARKUPS_META } from '../src/suite/jobReturn.js';
import { jobToWalk } from '../src/suite/jobPackage.js';
import { movePlan } from '../src/suite/planMove.js';
import { markPrint, surveyMarkups } from '../src/suite/surveyMarkup.js';
import { PLOT_JOB_META } from '../src/suite/walkthruHandoff.js';
import { calloutToAnnotationObject, annotationObjectToCallout } from '../src/utils/calloutAnnotationBridge.js';

const PAGE = { width: 1000, height: 800, rotation: 0 };
// The plan's page is 600 by 400, its middle at 500, 400.
const plan = (turn, over = {}) => ({ box: { x: 0.2, y: 0.25, width: 0.6, height: 0.5, ...over }, widthPt: 600, heightPt: 400, ...(turn ? { turn } : {}) });
const about = (turn, k = 1) => ({ x, y }) => {
  const [cos, sin] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
  return { x: 500 + k * ((x - 500) * cos - (y - 400) * sin), y: 400 + k * ((x - 500) * sin + (y - 400) * cos) };
};
function file({ objects = [], markers = {}, meta = {}, was = plan(0) } = {}) {
  let byPage = { 1: { objects } };
  let held = markers;
  const kept = { [PLOT_JOB_META]: { jobId: 'job-1', pages: [{ pageNumber: 1, pageId: 'B02', page: PAGE, walk: was }] }, ...meta };
  const handle = {
    getByPage: () => byPage, applyByPage: (next) => { byPage = next; },
    getSurveyMarkers: () => held, applySurveyMarkers: (next) => { held = next; },
    getMeta: (key) => kept[key] ?? null, setMeta: (key, value) => { kept[key] = value; },
  };
  return { meta: kept, objects: () => byPage[1].objects, markers: () => held, move: (walk) => movePlan({ handle, plotPages: [{ pageNumber: 1, pageId: 'B02', walk }], pageSize: () => PAGE, jobId: 'job-1' }) };
}
const near = (a, b, words, by = 0.6) => assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < by, `${words}: ${JSON.stringify(a)} is not ${JSON.stringify(b)}`);
/** The corners or points of a mark as it goes to Plot, in points on the page. */
const points = (object) => surveyMarkups([object], { pageId: '', page: PAGE })[0].points.map(({ x, y }) => ({ x: x * PAGE.width, y: y * PAGE.height }));

const box = { id: 'r', type: 'Rect', tool: 'rect', left: 300, top: 250, width: 100, height: 60, scaleX: 1, scaleY: 1, strokeWidth: 0, stroke: '#ff0000', fill: 'transparent', data: { id: 'r', type: 'rect' } };
const line = { id: 'l', type: 'Line', tool: 'line', left: 600, top: 300, width: 80, height: 40, x1: -40, y1: -20, x2: 40, y2: 20, strokeWidth: 2, stroke: '#ff0000', data: { id: 'l', type: 'line' } };
const pen = { id: 'p', type: 'path', tool: 'pen', left: 0, top: 0, strokeWidth: 2, stroke: '#ff0000', path: [['M', 420, 320], ['L', 520, 360], ['L', 560, 330]], data: { id: 'p', type: 'pen' } };
const words = { id: 't', type: 'Textbox', text: 'Look here', left: 340, top: 420, width: 120, height: 40, fontSize: 16, scaleX: 1, scaleY: 1, data: { id: 't', type: 'text' } };
const callout = calloutToAnnotationObject({
  id: 'c', pageNumber: 1, text: 'Core here', arrowTip: { x: 0.4, y: 0.4 }, knee: { x: 0.5, y: 0.45 }, textBoxPosition: { x: 0.55, y: 0.5 }, textBoxWidth: 0.1, textBoxHeight: 0.05, style: { fontSize: 12 },
}, PAGE);

for (const [turn, k] of [[90, 1], [180, 1], [270, 0.8], [4, 1], [356, 1]]) {
  test(`every kind of mark turns ${turn} with the plan${k === 1 ? '' : ', made smaller too'}`, () => {
    const one = file({ objects: [box, line, pen, words, callout] });
    one.move(plan(turn, k === 1 ? {} : { x: 0.5 - 0.3 * k, y: 0.5 - 0.25 * k, width: 0.6 * k, height: 0.5 * k }));
    const to = about(turn, k);
    const by = Object.fromEntries(one.objects().map((object) => [object.data?.id || object.id, object]));
    const middle = (list) => ({ x: list.reduce((sum, p) => sum + p.x, 0) / list.length, y: list.reduce((sum, p) => sum + p.y, 0) / list.length });
    const corners = points(by.r).slice(0, 4);
    near(middle(corners), to({ x: 350, y: 280 }), 'the box');
    // Each corner of the box is on a corner of the turned one.
    for (const corner of [[300, 250], [400, 250], [400, 310], [300, 310]]) {
      const at = to({ x: corner[0], y: corner[1] });
      assert.ok(corners.some((p) => Math.hypot(p.x - at.x, p.y - at.y) < 0.6), `a corner of the box at ${JSON.stringify(at)}`);
    }
    const ends = points(by.l);
    near(ends[0], to({ x: 600, y: 300 }), 'the line starts'); near(ends.at(-1), to({ x: 680, y: 340 }), 'the line ends');
    const ink = points(by.p);
    near(ink[0], to({ x: 420, y: 320 }), 'the pen starts', 1.2); near(ink.at(-1), to({ x: 560, y: 330 }), 'the pen ends', 1.2);
    // Words ride round and stay level, as in Plot.
    assert.equal(by.t.angle || 0, 0);
    near({ x: by.t.left + (by.t.width * by.t.scaleX) / 2, y: by.t.top + (by.t.height * by.t.scaleY) / 2 }, to({ x: 400, y: 440 }), 'the words', 2);
    const after = annotationObjectToCallout(by.c, PAGE);
    near({ x: after.arrowTip.x * PAGE.width, y: after.arrowTip.y * PAGE.height }, to({ x: 400, y: 320 }), 'the callout points');
    assert.equal(after.text, 'Core here');
  });
}

test('a device turns about the middle of the plan and keeps its size, and so does the spot Plot gave it', () => {
  const marker = { id: 'm', name: 'C-1', pageNumber: 1, bounds: { x: 390, y: 290, width: 20, height: 20 }, suiteOrigin: { app: 'plot', center: { x: 400, y: 300 }, x: 0.4, y: 0.375, page: PAGE } };
  const one = file({ markers: { m: marker } });
  one.move(plan(90));
  const { bounds, suiteOrigin } = one.markers().m;
  near({ x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 }, about(90)({ x: 400, y: 300 }), 'the device');
  near(suiteOrigin.center, about(90)({ x: 400, y: 300 }), 'its spot');
  near({ x: suiteOrigin.x * 1000, y: suiteOrigin.y * 800 }, suiteOrigin.center, 'its spot on the page');
  assert.ok(Math.abs(bounds.width - 20) < 0.01 && Math.abs(bounds.height - 20) < 0.01);
});

test('only what changed since the last turn is turned, and a turn taken back puts all in place again', () => {
  const one = file({ objects: [box], was: plan(90) });
  one.move(plan(94));
  near(points(one.objects()[0])[0], about(4)({ x: 300, y: 250 }), 'four more');
  const back = file({ objects: [box], was: plan(90) });
  back.move(plan(90));
  assert.deepEqual(back.objects(), [box]);
});

test('a mark nobody touched still counts as untouched after the plan moved', () => {
  const entry = (object, print = markPrint(object, PAGE)) => ({ key: object.id, id: object.id, jobId: 'job-1', pageNumber: 1, page: PAGE, sourceId: object.id, print });
  const one = file({ objects: [box, line], meta: { [JOB_MARKUPS_META]: [entry(box), entry(line, 'as Plot sent it')] } });
  one.move(plan(4));
  const [same, changed] = one.meta[JOB_MARKUPS_META];
  assert.equal(same.print, markPrint(one.objects()[0], PAGE));
  assert.notEqual(same.print, markPrint(box, PAGE));
  // The crew changed this one: it stays theirs.
  assert.equal(changed.print, 'as Plot sent it');
});

test('the turn is read from the job', () => {
  const read = (walk) => jobToWalk({ format: 'kalvoe.job', version: 1, sourceApp: 'plot', job: { suiteJobId: 'job-1', name: 'School' }, items: [], annotations: [],
    pages: [{ pageId: 'B02', file: 'pages/B02.pdf', pageIndex: 0, plan: { box: {}, walk: { page: 'walkthru:a', ...walk } } }] }).floors[0].plotPages[0].walk;
  assert.deepEqual(read(plan(94)), plan(94));
  assert.deepEqual(read({ ...plan(0), turn: 0 }), plan(0));
  assert.deepEqual(read({ ...plan(0), turn: 'much' }), plan(0));
});
