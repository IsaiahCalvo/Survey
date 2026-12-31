// Nightly 'suite-match' (owner 2026-11-29): lines and arrows get the pen's
// Opacity pill, as in Walkthru. It writes the stroke opacity (the same value
// the colour picker's slider writes), a new line or arrow is drawn at it, a
// picked one is restyled through the same handler, and the screen and the
// exported PDF show it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PDFDocument, PDFName } from 'pdf-lib';
import { isPlainLineMark, suiteLinePick, suiteOpacityPills } from '../src/utils/suiteOpacity.js';
import { buildLineCommitJSON } from '../src/utils/annotationCreationCommit.js';
import { applyRestyleChange, readRestyleStyle } from '../src/utils/selectionRestyle.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const VIEWER = read('src/PDFViewer.jsx');

const api = (patch) => ({
  activeTool: 'line',
  contextTool: 'line',
  strokeColor: '#ff0000',
  strokeOpacity: 100,
  fillColor: '#ffffff',
  fillOpacity: 0,
  selectionCapabilities: null,
  selectionMixed: null,
  suiteLinePick: null,
  measureMode: null,
  ...patch,
});

const line = (patch = {}) => buildLineCommitJSON({
  tool: 'line', id: 'l1', start: { x: 50, y: 50 }, end: { x: 250, y: 150 },
  strokeColor: '#ff0000', strokeOpacity: 100, strokeWidth: 4, ...patch,
});
const arrow = (patch = {}) => line({ tool: 'arrow', id: 'a1', arrowheadStyle: 'solidTriangle', ...patch });

test('the armed Line, Arrow and Polyline get one Opacity pill writing the stroke opacity', () => {
  for (const tool of ['line', 'arrow', 'polyline']) {
    const pills = suiteOpacityPills(api({ activeTool: tool, contextTool: tool, strokeOpacity: 63 }));
    assert.deepEqual(pills, [{ slot: 'opacity', kind: 'opacity', channel: 'stroke', value: 63, mixed: false, color: '#ff0000' }], tool);
  }
});

test('a Measure armed on the Line tool has no Opacity pill', () => {
  assert.deepEqual(suiteOpacityPills(api({ measureMode: 'length' })), []);
});

test('a picked line, arrow or polyline gets the pill; a picked measurement does not', () => {
  assert.equal(suiteOpacityPills(api({ activeTool: 'select', suiteLinePick: true, strokeOpacity: 50 }))[0].value, 50);
  assert.deepEqual(suiteOpacityPills(api({ activeTool: 'select', suiteLinePick: false })), []);
  // A group's mixed opacities read "Mixed".
  const [group] = suiteOpacityPills(api({
    activeTool: 'select', suiteLinePick: true,
    selectionCapabilities: { stroke: true, fill: false }, selectionMixed: { strokeOpacity: true },
  }));
  assert.equal(group.mixed, true);
  assert.deepEqual(suiteOpacityPills(api({ activeTool: 'select', suiteLinePick: true, selectionCapabilities: { stroke: false } })), []);
});

test('isPlainLineMark: lines, arrows and polylines, not measurements or other marks', () => {
  assert.equal(isPlainLineMark(line()), true);
  assert.equal(isPlainLineMark(arrow()), true);
  assert.equal(isPlainLineMark({ type: 'group', objects: [{ type: 'line' }, { type: 'path' }] }), true, 'an older arrow group');
  assert.equal(isPlainLineMark({ type: 'polyline', points: [] }), true);
  assert.equal(isPlainLineMark({ type: 'polyline', points: [], data: { measure: { kind: 'length' } } }), false);
  assert.equal(isPlainLineMark({ ...line(), data: { id: 'l1', measure: { kind: 'length' } } }), false);
  assert.equal(isPlainLineMark({ type: 'rect' }), false);
  assert.equal(isPlainLineMark(null), false);
});

test('suiteLinePick: null with nothing picked, else whether every pick is a line, arrow or polyline', () => {
  assert.equal(suiteLinePick({ picking: false, marks: [line()] }), null);
  assert.equal(suiteLinePick({ picking: true, marks: null }), null);
  assert.equal(suiteLinePick({ picking: true, marks: [line()] }), true);
  assert.equal(suiteLinePick({ picking: true, marks: [line(), arrow()] }), true);
  assert.equal(suiteLinePick({ picking: true, marks: [line(), { type: 'polyline' }] }), true);
  assert.equal(suiteLinePick({ picking: true, marks: [line(), { type: 'rect' }] }), false);
  assert.equal(suiteLinePick({ picking: true, marks: [line()], callouts: 1 }), false);
});

test('the viewer publishes suiteLinePick only with the flag', () => {
  assert.match(VIEWER, /suiteLinePick: suiteMatchOn\s*\? suiteLinePick\(\{\s*picking: pickBarTool === 'select',/);
  assert.match(VIEWER, /import \{ suiteLinePick \} from '\.\/utils\/suiteOpacity\.js';/);
});

test('a new line or arrow is drawn at the opacity the pill set', () => {
  assert.equal(line({ strokeOpacity: 50 }).stroke, 'rgba(255, 0, 0, 0.5)');
  assert.equal(arrow({ strokeOpacity: 25 }).stroke, 'rgba(255, 0, 0, 0.25)');
});

test('a picked line or arrow shows its opacity and the pill changes only that', () => {
  const mark = arrow({ strokeOpacity: 75 });
  assert.equal(readRestyleStyle(mark).strokeOpacity, 75);
  const next = applyRestyleChange(mark, { kind: 'strokeOpacity', opacity: 50 });
  assert.equal(next.stroke, 'rgba(255, 0, 0, 0.5)');
  assert.deepEqual({ ...next, stroke: mark.stroke }, mark, 'nothing else on the line changes');
  assert.equal(applyRestyleChange(mark, { kind: 'strokeOpacity', opacity: 75 }), null);
});

test('the exported line and arrow carry that opacity in their appearance', async () => {
  const { savePDFWithAnnotationsPdfLib } = await import('../src/utils/pdfAnnotationsPdfLib.js');
  const source = await PDFDocument.create();
  source.addPage([400, 300]);
  const bytes = await source.save();
  const file = { name: 'blank.pdf', async arrayBuffer() { return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength); } };
  const out = await savePDFWithAnnotationsPdfLib(
    file,
    { 1: { objects: [line({ strokeOpacity: 50 }), arrow({ strokeOpacity: 50, start: { x: 60, y: 200 }, end: { x: 300, y: 260 } })] } },
    { 1: { width: 400, height: 300 } },
    null,
    { returnBytes: true },
  );
  const doc = await PDFDocument.load(out);
  const annots = doc.getPage(0).node.lookup(PDFName.of('Annots')).asArray().map((ref) => doc.context.lookup(ref));
  const lines = annots.filter((dict) => String(dict.get(PDFName.of('Subtype'))) === '/Line');
  assert.equal(lines.length, 2);
  for (const dict of lines) {
    const form = dict.lookup(PDFName.of('AP')).lookup(PDFName.of('N'));
    const states = form.dict.lookup(PDFName.of('Resources')).lookup(PDFName.of('ExtGState'));
    const alphas = states.keys().map((key) => Number(String(states.lookup(key).get(PDFName.of('CA')))));
    assert.ok(alphas.includes(0.5), `stroke alpha ${alphas}`);
  }
});
