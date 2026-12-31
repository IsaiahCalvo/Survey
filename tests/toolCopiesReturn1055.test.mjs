// What a PDF tool makes of a job's drawing ("Job - B05 First Floor (rotated)") is not that Sheet: its marks must not land on it (KAL-1055).
import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { importJobMarkups } from '../src/suite/jobMarkupImport.js';
import { JOB_MARKUPS_META } from '../src/suite/jobReturn.js';
import { buildPlotReturn } from '../src/suite/plotReturn.js';

const PAGE = { width: 792, height: 612 };
const rect = (id) => ({ 1: { objects: [{ type: 'rect', left: 50, top: 60, width: 40, height: 30, stroke: '#d32f2f', strokeWidth: 2, data: { id } }] } });
const drawing = (name, over = {}) => ({ documentId: name, name: `${name}.pdf`, filePath: name, markers: {}, importedMarkups: null, plotJob: null, sentToPlot: null, measureScales: null, marks: {}, ownPages: null, ...over });
const kept = (pageId) => ({ jobId: 'job-1', name: 'Hoboken', pages: [{ pageNumber: 1, pageId, page: PAGE }], devices: {} });
const device = { id: 'm', suiteId: 'cam', name: 'C-1', pageNumber: 1, bounds: { x: 10, y: 10, width: 8, height: 8 }, suiteOrigin: { app: 'plot', pageId: 'B02', page: PAGE, position: { x: 0.1, y: 0.1 }, tag: 'C-1' } };

async function sent(documents) {
  const said = [];
  const rpc = (name) => { const answer = Promise.resolve({ data: name === 'plot_list_jobs' ? [{ id: 'job-1', name: 'Hoboken' }] : [], error: null }); answer.eq = () => answer; return answer; };
  const blob = await buildPlotReturn({ client: { rpc }, projectId: 'p', documents, libraryOf: () => null, templates: [], pageSizesOf: async () => () => PAGE, onMediaLeftOut: (words) => said.push(words) });
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  const pkg = JSON.parse(await zip.file('package.json').async('string'));
  return { said, annotations: pkg.annotations, marks: pkg.annotations.map((mark) => [mark.id, mark.pageId]) };
}

test('marks on a rotated or split copy stay in Survey, and the person is told', async () => {
  const { marks, said } = await sent([
    drawing('Hoboken - B05 First Floor (rotated)', { marks: rect('on-copy') }),
    drawing('Hoboken - B05 First Floor set (page 2)', { marks: rect('on-split') }),
    drawing('Hoboken - B05 First Floor', { plotJob: kept('B05'), marks: rect('on-sheet') }),
  ]);
  assert.deepEqual(marks, [['on-sheet', 'B05']]);
  assert.deepEqual(said, ['2 marks didn’t go to Plot: they are on drawings that aren’t in this Plot job.']);
});

test('a drawing from before Survey kept its Sheet is still found by name, and its copy is not, marked or not', async () => {
  const old = drawing('Hoboken - B02 Second Floor', { markers: { m: device } });
  const { marks } = await sent([old, drawing('Hoboken - B05 First Floor (organized)', { marks: rect('on-copy') }), drawing('Hoboken - B05 First Floor', { marks: rect('on-sheet') })]);
  assert.deepEqual(marks, [['on-sheet', 'B05']]);
  const bare = await sent([old, drawing('Hoboken - B05 First Floor (organized)', { marks: rect('on-copy') }), drawing('Hoboken - B05 First Floor')]);
  assert.deepEqual(bare.marks, []);
  assert.deepEqual(bare.said, ['1 mark didn’t go to Plot: it is on a drawing that isn’t in this Plot job.']);
});

const tri = (x, id, rings) => { const points = [[x, 0.2], [x + 0.1, 0.2], [x + 0.1, 0.3]].map(([a, b]) => ({ x: a, y: b })); return { pageNumber: 1, mark: { id, pageId: 'B05', shape: 'polygon', color: '#ff0000', points, ...(rings ? { rings: [points], style: { ink: true, fill: '#ff0000', width: 1 } } : { style: { fill: '#ff0000', width: 1 } }) } }; };
function opened() {
  let byPage = {}; const meta = {}; let made = 0;
  const handle = { getByPage: () => byPage, applyByPage: (next) => { byPage = next; }, getMeta: (key) => meta[key], setMeta: (key, value) => { meta[key] = value; } };
  return { meta, objects: () => byPage[1]?.objects || [], byPage: () => byPage, bring: (markups) => importJobMarkups({ handle, pageSize: () => PAGE, jobId: 'job-1', newId: () => `new-${made += 1}`, floor: { markups } }) };
}

test('ink the eraser cut in pieces is one mark here, and goes back to Plot with every piece when the crew moves it', async () => {
  const one = opened();
  one.bring([tri(0.1, 'field-mark-m1', true), tri(0.4, 'field-mark-m1:outline:1', true), tri(0.7, 'field-mark-m1:outline:2', true)]);
  const [ink, ...rest] = one.objects();
  assert.deepEqual([rest.length, ink.polygons.length], [0, 3]);
  const back = async (object) => (await sent([drawing('Hoboken - B05 First Floor', { plotJob: kept('B05'), importedMarkups: one.meta[JOB_MARKUPS_META], marks: { 1: { objects: [object] } } })])).annotations;
  const [mark, ...more] = await back({ ...ink, left: ink.left + 79.2 });
  assert.equal(more.length, 0);
  assert.deepEqual([mark.id, mark.shape, mark.style.ink, mark.rings.length], ['field-mark-m1', 'polygon', true, 3]);
  assert.deepEqual(mark.rings.map((ring) => Math.round(Math.min(...ring.map(({ x }) => x)) * 100) / 100), [0.2, 0.5, 0.8]);
});

test('pieces an older job made marks of their own stay as they are', () => {
  const one = opened();
  const older = [tri(0.1, 'field-mark-m1'), tri(0.4, 'field-mark-m1:outline:1')];
  one.bring(older);
  assert.equal(one.objects().length, 2);
  one.bring([tri(0.1, 'field-mark-m1', true), tri(0.4, 'field-mark-m1:outline:1', true)]);
  assert.equal(one.objects().length, 2);
});

test('the lines of a cut pen go when the cut is undone and come back when it is cut again, and one changed here stays', () => {
  const pen = (id, x) => ({ pageNumber: 1, mark: { id, pageId: 'B05', shape: 'pen', color: '#ff0000', points: [{ x, y: 0.2 }, { x: x + 0.05, y: 0.3 }, { x: x + 0.1, y: 0.2 }], style: { width: 2, opacity: 1 } } });
  const cut = [pen('field-mark-p', 0.1), pen('field-mark-p:run:1', 0.4), pen('field-mark-q', 0.7)];
  const whole = [pen('field-mark-p', 0.15), pen('field-mark-q', 0.7)];
  const idOf = (object) => object.data?.id || object.id;
  const one = opened();
  one.bring(cut);
  const ids = one.objects().map(idOf);
  assert.equal(ids.length, 3);
  one.bring(whole);
  assert.deepEqual(one.objects().map(idOf), [ids[0], ids[2]]);
  one.bring(whole);
  assert.equal(one.objects().length, 2);
  one.bring(cut);
  assert.deepEqual(one.objects().map(idOf).sort(), [...ids].sort());
  const run = one.objects().find((object) => idOf(object) === ids[1]);
  run.stroke = '#00aa00';
  run.fill = run.fill ? '#00aa00' : run.fill;
  one.bring(whole);
  assert.equal(one.objects().length, 3);
});
