// KAL-1055: what a walk loses when Survey sends its files on to Walkthru.
import test from 'node:test';
import assert from 'node:assert/strict';
import { exportSurveyJob } from '../src/suite/surveyJobExport.js';
import { openJobFile } from '../src/suite/jobPackage.js';
import { surveyMarkups } from '../src/suite/surveyMarkup.js';
import { walkMarkToSurvey } from '../src/suite/walkMarkToSurvey.js';
import { buildLinkMark } from '../src/utils/linkTool.js';
import { markKindOf } from '../src/utils/markKind.js';

const page = { width: 600, height: 400, rotation: 0 };
const out = (object) => surveyMarkups([object], { pageId: 'P01', page, pageIdOf: () => 'P01', pageAt: () => page })[0];

test('pages go out as a person counts them, page 2 before page 10', async () => {
  const blob = await exportSurveyJob({
    project: { id: 'p', name: 'Job' },
    documents: ['Site page 1.pdf', 'Site page 10.pdf', 'Site page 2.pdf'].map((name) => ({ id: name, name })),
    pageSizes: async () => (index) => (index === 1 ? { width: 100, height: 200 } : null),
    categoryOf: () => null,
    readDocument: async () => ({ pdf: new Blob(['PDF']), markers: {}, annotationsByPage: {} }),
  });
  const { manifest } = await openJobFile(await blob.arrayBuffer());
  assert.deepEqual(manifest.pages.map(({ title }) => title.match(/\d+/)[0]), ['1', '2', '10']);
});

test('a stamp of words stays a stamp here and going out again', () => {
  const box = [[0.1, 0.1], [0.3, 0.1], [0.3, 0.2], [0.1, 0.2]].map(([x, y]) => ({ x, y }));
  const stamp = { shape: 'text', points: [box[0]], box, text: 'APPROVED', color: '#aa0000', style: { stamp: true, fontSize: 14, border: '#aa0000', borderWidth: 2, padding: 6 } };
  const here = walkMarkToSurvey(stamp, { page, pageNumber: 1, id: 'a' });
  assert.equal(markKindOf(here), 'stamp');
  assert.equal(out(here).style.stamp, true);
  const words = walkMarkToSurvey({ ...stamp, style: { ...stamp.style, stamp: undefined } }, { page, pageNumber: 1, id: 'b' });
  assert.equal(out(words).style.stamp, undefined);
});

test("a link's own name goes out, Survey's stand-in name does not", () => {
  const link = buildLinkMark({ id: 'l', link: { kind: 'url', href: 'https://example.com/' }, color: '#0078d7', style: 'box', width: 1, box: { x: 10, y: 10, width: 50, height: 20 } });
  assert.equal(out(link).subject, undefined);
  assert.equal(out({ ...link, data: { ...link.data, subject: 'Camera sheet' } }).subject, 'Camera sheet');
});
