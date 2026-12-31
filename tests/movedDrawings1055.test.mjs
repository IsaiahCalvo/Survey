import test from 'node:test';
import assert from 'node:assert/strict';
import { movedBackAsk, movedInAsk, movedRestAsk, movedStaysWords, movedThereAsk } from '../src/suite/movedDrawings.js';
import { devicesGone } from '../src/suite/walkSheets.js';
import { movedDrawings } from '../src/suite/suiteArrival.js';

const floor = (id, ...devices) => ({ id, name: id, nodes: devices.map((device) => ({ id: device, suite_device_id: device })) });
const walk = { source: 'Walkthru', walk: { id: 'w', name: 'Harbor' }, floors: [floor('First', 'a'), floor('Second', 'b')] };
const marker = (suiteId) => ({ [suiteId]: { suiteId, name: suiteId, suiteWalkBaseline: { from: `n-${suiteId}` } } });
const file = (id, suiteId) => ({ id, name: `Harbor - ${id}.pdf`, markers: marker(suiteId), plotJob: null, markupJobs: [] });

/** One other Project, with Second in it. */
const look = ({ arrivedIn = 'here', role = 'editor', files, name = 'Harbor - Second.pdf', device = 'b', at = 'other', projectId = 'here', job = walk, sentAt = null }) => {
  let opened = 0;
  const rows = [{ id: 'd2', name, project_id: at }];
  const answer = { documents: rows, annotation_snapshots: [{ document_id: 'd2' }] };
  const supabase = {
    rpc: async () => ({ data: [{ project_id: 'here', name: 'A', role: 'owner' }, { project_id: 'other', name: 'Phase 2', role }], error: null }),
    from: (table) => {
      let list = answer[table] || [];
      const q = { then: (ok, no) => Promise.resolve({ data: list, error: null }).then(ok, no) };
      for (const step of ['select', 'eq', 'limit']) q[step] = () => q;
      q.in = (column, ids) => { list = list.filter((row) => ids.includes(row[column])); return q; };
      q.is = (column) => { if (column === 'project_id') list = list.filter((row) => !row.project_id); return q; };
      return q;
    },
  };
  const openDoc = async () => { opened += 1; return { getSurveyMarkers: () => (device ? marker(device) : {}), getMeta: (key) => ({ 'suite.arrivedIn': arrivedIn, 'suite.sentAt': sentAt }[key] || null), getByPage: () => ({}) }; };
  return movedDrawings({ supabase, projectId, userId: 'me', openDoc, walk: job, here: { files } }).then((moved) => ({ moved, opened }));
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

test('a set that came in with no Project is found when the job goes to one, and the other way round', async () => {
  const loose = await look({ files: [], arrivedIn: 'none', at: null });
  assert.deepEqual([loose.moved.projects, loose.moved.all], [[{ id: null, name: null }], true]);
  assert.equal((await look({ files: [{ ...file('First', 'a'), arrivedIn: 'none' }], arrivedIn: 'none', at: null })).moved.drawings.length, 1, 'one filed by hand, the rest still loose');
  assert.equal((await look({ files: [{ ...file('First', 'a'), arrivedIn: 'here' }], arrivedIn: 'none', at: null })).moved, null, 'a send put this set here');
  const filed = await look({ files: [file('First', 'a')], arrivedIn: 'none', projectId: null });
  assert.deepEqual([filed.moved.projects[0].name, filed.moved.ours.length], ['Phase 2', 1]);
  assert.equal((await look({ files: [file('First', 'a')], arrivedIn: 'other', projectId: null })).moved, null, 'that Project got its own set');
});

test('a page with no device on it is known by its title and the job that sent it', async () => {
  const job = { ...walk, floors: [floor('First', 'a'), floor('Second')] };
  const one = { files: [file('First', 'a')], job, device: null };
  assert.equal((await look({ ...one, sentAt: { w: '2026-12-30' } })).moved.drawings.length, 1);
  assert.equal((await look({ ...one, sentAt: { x: '2026-12-30' } })).moved, null, 'another job’s page of that name');
  const both = { ...job, floors: [floor('First', 'a'), floor('Schedules'), floor('Cable and other Schedules')] };
  const longer = await look({ files: [file('First', 'a'), file('G06 Cable and other Schedules', 'z')], job: both, device: null, name: 'Harbor - G01 Schedules.pdf', sentAt: { w: '2026-12-30' } });
  assert.equal(longer.moved.drawings.length, 1, 'a page whose title ends the same is another page');
});

test('a drawing made here with nothing on it is known by the page Plot says it started as', async () => {
  const job = { source: 'Plot', walk: { id: 'j', name: 'Harbor' }, floors: [{ ...floor('B02 Lobby'), startedAs: 'd2:1' }] };
  const one = { files: [], device: null, name: 'Lobby.pdf' };
  assert.deepEqual((await look({ ...one, job })).moved?.drawings.map(({ id }) => id), ['d2']);
  assert.equal((await look({ ...one, job: { ...job, floors: [floor('B02 Lobby')] } })).moved, null);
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
  assert.match(movedInAsk({ drawings: [{ name: 'a' }, { name: 'b' }] }, 'Harbor').message, /^2 drawings of this job are already in Survey with no project\. Move them to “Harbor” and update them,/);
  assert.match(movedRestAsk({ drawings: [{ name: 'First.pdf' }], projects }).message, /^“First” is now in “Phase 2”\. Move the rest there and update them all,/);
  assert.match(movedBackAsk({ drawings: [{ name: 'a' }, { name: 'b' }], projects: [...projects, { id: null, name: null }] }).message, /now in “Phase 2” and no project\./);
  assert.equal(movedStaysWords([]), '');
  assert.equal(movedStaysWords([{ name: 'First.pdf', projectName: 'Phase 2' }]), '“First” is now in “Phase 2”, so the work on it didn’t go to Plot. Send it from there.');
});

test('a walk’s device that never was in the Plot job is not called gone from it', () => {
  const files = [{ id: 'd1', plotJob: { jobId: 'job', devices: { a: ['a', 'p', 'n-a'], c: ['c', 'p', 'n-c'] } }, markers: { ...marker('a'), ...marker('b'), ...marker('c') } }];
  const job = { walk: { id: 'job' }, floors: [{ id: 'f', nodes: [{ id: 'n-a', suite_device_id: 'a' }] }] };
  assert.deepEqual(devicesGone({ walk: job, files, touchedIds: ['d1'], isWalk: false }), ['c']);
});
