// What a PDF tool makes of a job's drawing ("Job - B05 First Floor (rotated)") is not that Sheet: its marks must not land on it (KAL-1055).
import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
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
  return { said, marks: pkg.annotations.map((mark) => [mark.id, mark.pageId]) };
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
