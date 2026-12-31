// A crew's new version of a drawing goes to Plot again, and a walk's bare page comes back in a Plot job (KAL-1055).
import test from 'node:test';
import assert from 'node:assert/strict';
import { earlierVersions } from '../src/suite/earlierVersions.js';
import { openJobFile } from '../src/suite/jobPackage.js';
import { pageSentAs } from '../src/suite/sourcePages.js';
import { exportSurveyJob } from '../src/suite/surveyJobExport.js';

/** `rows` are { id: the id of its next version }. */
function client(rows, { fails = false } = {}) {
  let reads = 0;
  const from = () => {
    let wanted = [];
    const query = {
      select: () => query,
      in: (_column, ids) => { wanted = ids; return query; },
      order: () => query,
      range: () => query,
      then: (resolve, reject) => {
        reads += 1;
        if (fails) return Promise.resolve({ data: null, error: { message: 'no answer' } }).then(resolve, reject);
        const data = Object.entries(rows).filter(([, next]) => wanted.includes(next)).map(([id, next]) => ({ id, superseded_by: next }));
        return Promise.resolve({ data, error: null }).then(resolve, reject);
      },
    };
    return query;
  };
  return { from, reads: () => reads };
}

test('every version before a drawing is found, newest first, each for its own drawing', async () => {
  const found = await earlierVersions(client({ a1: 'a2', a2: 'a3', b1: 'b2' }), ['a3', 'b2', 'c1']);
  assert.deepEqual([...found], [['a3', ['a2', 'a1']], ['b2', ['b1']]]);
});

test('versions that name each other in a ring end the search, and a failed read says nothing', async () => {
  assert.deepEqual([...await earlierVersions(client({ a1: 'a2', a2: 'a1' }), ['a2'])], [['a2', ['a1']]]);
  assert.deepEqual([...await earlierVersions(client({ a1: 'a2' }, { fails: true }), ['a2'])], []);
});

test('no drawings asks the server nothing', async () => {
  const server = client({});
  assert.equal((await earlierVersions(server, [])).size, 0);
  assert.equal(server.reads(), 0);
});

const PAGE = { width: 1000, height: 500 };
const pagesOf = async (earlierIds) => (await openJobFile(await (await exportSurveyJob({
  project: { id: 'p', name: 'Office' }, documents: [{ id: 'new', name: 'Office.pdf' }], pageSizes: async () => (index) => (index <= 2 ? PAGE : null), categoryOf: () => 'Camera',
  readDocument: async () => ({ pdf: new Blob(['PDF']), markers: {}, annotationsByPage: {}, earlierIds }),
})).arrayBuffer())).manifest.pages;

test('a page says what it was called in the versions before', async () => {
  assert.deepEqual((await pagesOf(['mid', 'old'])).map(({ source, earlier }) => [source.nativeId, earlier]), [['new:1', ['mid:1', 'old:1']], ['new:2', ['mid:2', 'old:2']]]);
  assert.ok((await pagesOf([])).every((page) => !('earlier' in page)));
});

test('a walk\u2019s own page is the drawing that walk made here', () => {
  const files = [
    { id: 'taken', walkPages: { walk: { 1: 'f1:0' } }, plotJob: { jobId: 'job' } },
    { id: 'doc', walkPages: { walk: { 1: 'f1:0', 2: 'f1:1' } } },
  ];
  assert.deepEqual(pageSentAs('walkthru:f1:1', files), { file: files[1], pageNumber: 2 });
  assert.equal(pageSentAs('walkthru:f1:0', files).file.id, 'doc');
  assert.equal(pageSentAs('walkthru:f2:0', files), null);
  assert.equal(pageSentAs('walkthru:doc:1', files), null);
});
