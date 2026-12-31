// A crew's own new version of a Plot drawing stays in Survey: the sender is told, and Plot is told by the page (KAL-1055).
import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { buildPlotReturn } from '../src/suite/plotReturn.js';

const PAGE = { width: 792, height: 612 };
const drawing = (pageId, over = {}) => ({
  documentId: pageId, name: `Hoboken - ${pageId} Plan.pdf`, filePath: pageId, markers: {}, importedMarkups: null, sentToPlot: null, measureScales: null, ownPages: null,
  plotJob: { jobId: 'job-1', name: 'Hoboken', pages: [{ pageNumber: 1, pageId, page: PAGE }], devices: {} },
  marks: { 1: { objects: [{ type: 'rect', left: 50, top: 60, width: 40, height: 30, stroke: '#d32f2f', strokeWidth: 2, data: { id: `on-${pageId}` } }] } }, ...over,
});

async function sent(documents) {
  const said = [];
  const rpc = (name) => { const answer = Promise.resolve({ data: name === 'plot_list_jobs' ? [{ id: 'job-1', name: 'Hoboken' }] : [], error: null }); answer.eq = () => answer; return answer; };
  const blob = await buildPlotReturn({ client: { rpc }, projectId: 'p', documents, libraryOf: () => null, templates: [], pageSizesOf: async () => () => PAGE, onMediaLeftOut: (words) => said.push(words) });
  const { pages } = JSON.parse(await (await JSZip.loadAsync(await blob.arrayBuffer())).file('package.json').async('string'));
  return { said, own: pages.filter((page) => page.ownPlan).map((page) => page.pageId) };
}

test('a crew\u2019s own plan is named to the sender and to Plot', async () => {
  assert.deepEqual(await sent([drawing('B01'), drawing('B02')]), { said: [], own: [] });
  assert.deepEqual(await sent([drawing('B01'), drawing('B02', { ownPlan: true })]), { said: ['The new plan on “Hoboken - B02 Plan” stays in Survey.'], own: ['B02'] });
  assert.deepEqual(await sent([drawing('B01', { ownPlan: true }), drawing('B02', { ownPlan: true })]), { said: ['The new plans on 2 drawings stay in Survey.'], own: ['B01', 'B02'] });
});
