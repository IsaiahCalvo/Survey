import test from 'node:test';
import assert from 'node:assert/strict';
import { movedBackAsk, movedStaysWords, movedThereAsk } from '../src/suite/movedDrawings.js';
import { devicesGone } from '../src/suite/walkSheets.js';
import { movedDrawings } from '../src/suite/suiteArrival.js';

const floor = (id, ...devices) => ({ id, name: id, nodes: devices.map((device) => ({ id: device, suite_device_id: device })) });
const walk = { source: 'Walkthru', walk: { id: 'w', name: 'Harbor' }, floors: [floor('First', 'a'), floor('Second', 'b')] };
const marker = (suiteId) => ({ [suiteId]: { suiteId, name: suiteId, suiteWalkBaseline: { from: `n-${suiteId}` } } });
const file = (id, suiteId) => ({ id, name: `Harbor - ${id}.pdf`, markers: marker(suiteId), plotJob: null, markupJobs: [] });

/** One other Project, with Second in it. */
const look = ({ arrivedIn = 'here', role = 'editor', files, name = 'Harbor - Second.pdf', device = 'b' }) => {
  let opened = 0;
  const rows = [{ id: 'd2', name, project_id: 'other' }];
  const answer = { documents: rows, annotation_snapshots: [{ document_id: 'd2' }] };
  const supabase = {
    rpc: async () => ({ data: [{ project_id: 'here', name: 'A', role: 'owner' }, { project_id: 'other', name: 'Phase 2', role }], error: null }),
    from: (table) => { const q = { then: (ok, no) => Promise.resolve({ data: answer[table] || [], error: null }).then(ok, no) }; for (const step of ['select', 'in', 'eq', 'is', 'limit']) q[step] = () => q; return q; },
  };
  const openDoc = async () => { opened += 1; return { getSurveyMarkers: () => marker(device), getMeta: (key) => (key === 'suite.arrivedIn' ? arrivedIn : null), getByPage: () => ({}) }; };
  return movedDrawings({ supabase, projectId: 'here', openDoc, walk, here: { files } }).then((moved) => ({ moved, opened }));
};

test('a drawing somebody moved to another Project is found, and only that', async () => {
  const some = await look({ files: [file('First', 'a')] });
  assert.deepEqual([some.moved.drawings.map((one) => one.id), some.moved.projects, some.moved.all], [['d2'], [{ id: 'other', name: 'Phase 2' }], false]);
  assert.equal((await look({ files: [] })).moved.all, true);
  assert.equal((await look({ files: [file('First', 'a')], arrivedIn: 'other' })).moved, null, 'that Project got its own set');
  assert.equal((await look({ files: [file('First', 'a')], arrivedIn: null })).moved.drawings.length, 1, 'from before it was kept: the rest of its set is here');
  assert.equal((await look({ files: [], arrivedIn: null })).moved, null, 'from before it was kept: nobody can say');
  assert.equal((await look({ files: [file('First', 'a')], role: 'viewer' })).moved, null, 'not theirs to move');
});

test('with every drawing here nothing else is opened', async () => {
  assert.deepEqual(await look({ files: [file('First', 'a'), file('Second', 'b')] }), { moved: null, opened: 0 });
  assert.deepEqual(await look({ files: [file('First', 'a')], name: 'Tower.pdf' }), { moved: null, opened: 0 });
});

test('the words name the drawing and the Project', () => {
  const projects = [{ id: 'other', name: 'Phase 2' }];
  assert.match(movedBackAsk({ drawings: [{ name: 'First.pdf' }], projects }).message, /^“First” is now in “Phase 2”\. Move it back here and update it,/);
  assert.match(movedBackAsk({ drawings: [{ name: 'a' }, { name: 'b' }], projects }).message, /^2 drawings of this job are now in “Phase 2”\. Move them back/);
  assert.match(movedThereAsk({ projects }, 'Harbor').message, /now in “Phase 2”\. Update them there, or add this job again as new files in “Harbor”\./);
  assert.equal(movedStaysWords([]), '');
  assert.equal(movedStaysWords([{ name: 'First.pdf', projectName: 'Phase 2' }]), '“First” is now in “Phase 2”, so the work on it didn’t go to Plot. Send it from there.');
});

test('a walk’s device that never was in the Plot job is not called gone from it', () => {
  const files = [{ id: 'd1', plotJob: { jobId: 'job', devices: { a: ['a', 'p', 'n-a'], c: ['c', 'p', 'n-c'] } }, markers: { ...marker('a'), ...marker('b'), ...marker('c') } }];
  const job = { walk: { id: 'job' }, floors: [{ id: 'f', nodes: [{ id: 'n-a', suite_device_id: 'a' }] }] };
  assert.deepEqual(devicesGone({ walk: job, files, touchedIds: ['d1'], isWalk: false }), ['c']);
});
