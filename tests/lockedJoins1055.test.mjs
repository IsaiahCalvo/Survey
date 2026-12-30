// A locked drawing when its walk or Plot job is sent again (KAL-1055).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bringFromArchive, refuseLocked } from '../src/suite/suiteArrival.js';

const LOCKED = '2026-12-10T00:00:00Z';
/** The documents the server has, with its own filters. */
function server(rows) {
  const restored = [];
  const openDoc = async () => ({ getSurveyMarkers: () => ({ a: { suiteId: 'cam-1' } }), getByPage: () => ({}), getMeta: () => null });
  const supabase = {
    from: (table) => {
      let list = table === 'documents' ? rows.map((row) => ({ user_id: 'me', project_id: 'p', archived: false, superseded_by: null, user_archived_at: null, archive_group_id: null, locked_at: null, ...row })) : table === 'annotation_snapshots' ? rows.map((row) => ({ document_id: row.id })) : [];
      const query = {
        select: () => query, limit: () => query, in: () => query, order: () => query,
        eq: (key, value) => { if (table === 'documents') list = list.filter((row) => row[key] === value); return query; },
        is: (key, value) => { list = list.filter((row) => row[key] === value); return query; },
        not: (key, _is, value) => { list = list.filter((row) => row[key] !== value); return query; },
        then: (done, failed) => Promise.resolve({ data: list, error: null }).then(done, failed),
      };
      return query;
    },
    rpc: async (_name, { p_document_id: id }) => { restored.push(id); return { data: { ok: true }, error: null }; },
  };
  return { supabase, openDoc, restored };
}
const walk = { source: 'Walkthru', walk: { id: 'w1', name: 'Harbor' }, floors: [{ name: 'Floor 1', nodes: [{ suite_device_id: 'cam-1' }] }, { name: 'Floor 2', nodes: [{ suite_device_id: 'cam-2' }] }] };
const file = (id, ...devices) => ({ id, name: `${id}.pdf`, markupJobs: [], markers: Object.fromEntries(devices.map((suiteId) => [suiteId, { suiteId }])) });
const here = { files: [file('one', 'cam-1'), file('two', 'cam-2'), file('theirs', 'cam-9')] };
const ask = (rows, more = {}) => refuseLocked({ ...server(rows), projectId: 'p', userId: 'me', walk, here, ...more });

test('a send stops before it starts when one of its drawings is locked, and says which', async () => {
  await assert.rejects(ask([{ id: 'one', name: 'one.pdf', locked_at: LOCKED }, { id: 'two', name: 'two.pdf' }]),
    { message: '“one.pdf” is locked, so nothing was added. Unlock it, then send this again.' });
  await assert.rejects(ask([{ id: 'one', name: 'one.pdf', locked_at: LOCKED }, { id: 'two', name: 'two.pdf', locked_at: LOCKED }]),
    { message: '2 of these drawings are locked (one.pdf, two.pdf), so nothing was added. Unlock them, then send this again.' });
});

test("only a drawing's owner can unlock it, so somebody else is told to ask", async () => {
  await assert.rejects(ask([{ id: 'one', name: 'one.pdf', locked_at: LOCKED, user_id: 'sam' }]), /Ask its owner to unlock it, then send this again\.$/);
});

test('a locked drawing of another job, an older version or another Project does not stop a send', async () => {
  await ask([{ id: 'theirs', name: 'theirs.pdf', locked_at: LOCKED }]);
  await ask([{ id: 'one', name: 'one.pdf', locked_at: LOCKED, superseded_by: 'newer' }]);
  await ask([{ id: 'one', name: 'one.pdf', locked_at: LOCKED, project_id: 'q' }]);
  await ask([], { here: null });
});

test('with no Project it looks at your own files', async () => {
  await assert.rejects(ask([{ id: 'one', name: 'one.pdf', locked_at: LOCKED, project_id: null }], { projectId: null }), /is locked/);
});

test('a locked drawing in Archive stays there', async () => {
  const s = server([{ id: 'old', name: 'old.pdf', user_archived_at: LOCKED, locked_at: LOCKED }]);
  await assert.rejects(bringFromArchive({ ...s, projectId: 'p', userId: 'me', walk, here: { files: [] } }), /“old\.pdf” is locked/);
  assert.deepEqual(s.restored, []);
});

test('every send into Survey asks first', () => {
  const source = readFileSync(new URL('../src/Dashboard.jsx', import.meta.url), 'utf8');
  const work = source.slice(source.indexOf('const asOneUpload'), source.indexOf('const [arrivingWords'));
  assert.ok(work.indexOf('await refuseLocked(') > 0 && work.indexOf('await refuseLocked(') < work.indexOf('await bringFromArchive('));
});
