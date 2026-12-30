// A page's Building, Wing and Floor come with a job file, also for a page with no device to say them, and one
// taken off in the walk goes here too (KAL-1055).
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { jobToWalk } from '../src/suite/jobPackage.js';
import { sendWalkToProject } from '../src/suite/walkthruHandoffRun.js';
import { SUITE_PAGE_LOCATIONS_META_KEY } from '../src/suite/walkthruHandoff.js';
import { openWalkSheets, walkFromJobFile } from '../src/suite/walkSheets.js';

const job = (sourceApp, places) => ({
  format: 'kalvoe.job', version: 1, sourceApp, job: { suiteJobId: 'job-1', name: 'Set', source: { app: sourceApp, nativeId: 'job-1' } },
  pages: places.map((place, index) => ({ pageId: `P${index}`, file: `pages/P${index}.pdf`, pageIndex: sourceApp === 'plot' ? index : 0, widthPt: 100 + index, heightPt: 100, title: `P${index}`, source: { app: sourceApp, nativeId: `f1:${index}` }, ...place })),
  items: [], annotations: [],
});
const page = async (width) => {
  const pdf = await PDFDocument.create({ updateMetadata: false });
  pdf.addPage([width, 100]);
  return new Blob([await pdf.save()]);
};

function project() {
  const docs = new Map();
  const send = async (manifest) => {
    const raw = jobToWalk(manifest);
    const download = async (path) => ({ data: await page(100 + Number(path.match(/P(\d)/)[1])), error: null });
    const read = walkFromJobFile(raw, manifest, download);
    const files = [...docs.values()];
    return sendWalkToProject({
      supabase: null, walk: read.walk, categoryFor: {}, download: read.download,
      place: openWalkSheets({ files, readFile: async (path) => docs.get(path).blob }),
      addPdfToProject: async (file, name, _floor, known) => {
        const id = known?.id || name;
        docs.set(id, { id, name, file_path: id, markers: {}, meta: {}, ...docs.get(id), blob: file });
        return { id };
      },
      openDoc: async (id) => ({
        getSurveyMarkers: () => ({}), applySurveyMarkers: () => {},
        getMeta: (key) => docs.get(id).meta[key] ?? null, setMeta: (key, value) => { docs.get(id).meta[key] = value; },
      }),
      pageSizes: async () => () => ({ width: 100, height: 100, rotation: 0 }), newId: () => 'id',
    });
  };
  const places = () => [...docs.values()].map((doc) => Object.entries(doc.meta[SUITE_PAGE_LOCATIONS_META_KEY] || {})
    .map(([number, { building, wing, floor }]) => [number, building || '', wing || '', floor || '']));
  return { send, places };
}

for (const app of ['walkthru', 'plot']) {
  test(`each page of a ${app} job file with no devices has its place`, async () => {
    const p = project();
    await p.send(job(app, [{ building: 'Main', wing: 'East', floor: '1' }, { building: 'Main', floor: '2' }, {}]));
    assert.deepEqual(p.places(), [[['1', 'Main', 'East', '1']], [['1', 'Main', '', '2']], []]);
  });

  test(`a place changed or taken off in a ${app} job is so here too`, async () => {
    const p = project();
    await p.send(job(app, [{ building: 'Main', floor: '1' }, { building: 'Main', floor: '2' }]));
    await p.send(job(app, [{ building: 'Main Hall', floor: '1' }, {}]));
    assert.deepEqual(p.places(), [[['1', 'Main Hall', '', '1']], []]);
  });
}
