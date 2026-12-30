import test from 'node:test';
import assert from 'node:assert/strict';
import { everyRow } from '../supabase/functions/_shared/suite/everyRow.js';
import { projectFileNames } from '../supabase/functions/_shared/suite/projectFileName.js';
import { readLateFiles, readProjectFiles, refuseLocked } from '../src/suite/suiteArrival.js';

/** A server as ours is: 1,000 rows an answer at most, and no word of the rest. */
function server(documents) {
  const asked = [];
  const from = (table) => {
    const tests = [];
    const orders = [];
    let part = [0, 999];
    const query = {
      select: () => query,
      eq: (column, value) => { tests.push((row) => row[column] === value); return query; },
      is: (column, value) => { tests.push((row) => (row[column] ?? null) === value); return query; },
      not: (column, _is, value) => { tests.push((row) => (row[column] ?? null) !== value); return query; },
      in: (column, values) => { tests.push((row) => values.includes(row[column])); return query; },
      order: (column, { ascending = true } = {}) => { orders.push([column, ascending ? 1 : -1]); return query; },
      limit: () => query,
      range: (start, end) => { part = [start, Math.min(end, start + 999)]; return query; },
      then: (resolve, reject) => {
        asked.push({ table, part });
        const rows = (table === 'documents' ? documents : []).filter((row) => tests.every((ok) => ok(row)));
        // With no order the rows come as they like, another way each time.
        if (!orders.length) rows.sort((a, b) => (asked.length % 2 ? 1 : -1) * (a.id < b.id ? -1 : 1));
        else rows.sort((a, b) => orders.reduce((found, [column, way]) => found || (a[column] < b[column] ? -way : a[column] > b[column] ? way : 0), 0));
        return Promise.resolve({ data: rows.slice(part[0], part[1] + 1), error: null }).then(resolve, reject);
      },
    };
    return query;
  };
  return { from, asked };
}
const doc = (n, more = {}) => ({
  id: `d${String(n).padStart(5, '0')}`, name: `Sheet ${n}.pdf`, project_id: 'p1', user_id: 'me', archived: false,
  user_archived_at: null, superseded_by: null, locked_at: null, created_at: `2026-12-${String(1 + (n % 28)).padStart(2, '0')}`, ...more,
});
const many = (count, more) => Array.from({ length: count }, (_, n) => doc(n, more));
const openDoc = async () => { throw new Error('a drawing nobody worked on is not opened'); };

test('a short list is one read', async () => {
  const client = server(many(999));
  const { data } = await everyRow(() => client.from('documents').select('id'));
  assert.equal(data.length, 999);
  assert.equal(client.asked.length, 1);
});

test('a long list is read to its end, each row once, in its order', async () => {
  for (const count of [1000, 1001, 2000, 2350]) {
    const client = server(many(count));
    const { data } = await everyRow(() => client.from('documents').select('id').order('created_at', { ascending: false }));
    assert.equal(new Set(data.map((row) => row.id)).size, count);
    assert.equal(data.length, count);
    assert.ok(data.every((row, i) => !i || data[i - 1].created_at >= row.created_at), 'newest first');
  }
});

test('a part that fails is told, not left out', async () => {
  let asks = 0;
  const client = server(many(1500));
  const { data, error } = await everyRow(() => {
    asks += 1;
    if (asks < 3) return client.from('documents').select('id');
    const query = { order: () => query, range: async () => ({ data: null, error: { message: 'no' } }) };
    return query;
  });
  assert.equal(data, null);
  assert.equal(error.message, 'no');
});

test('a Project of more than 1,000 drawings is read whole, with their earlier versions', async () => {
  const now = many(1200);
  const before = Array.from({ length: 1400 }, (_, n) => doc(5000 + n, { superseded_by: now[n % 1200].id }));
  const client = server([...now, ...before]);
  const { files } = await readProjectFiles({ supabase: client, projectId: 'p1', openDoc });
  assert.equal(files.length, 1200);
  assert.equal(files.flatMap((file) => file.earlierIds || []).length, 1400);
  assert.equal((await projectFileNames(client, 'p1')).length, 2600);
  const here = { files };
  assert.equal(await readLateFiles({ supabase: client, projectId: 'p1', openDoc, here }), here, 'nothing new came in');
});

test('a locked drawing past the first 1,000 still keeps the send out', async () => {
  const locked = many(1300, { locked_at: '2026-12-30' });
  const walk = { id: 'w1', name: 'Job', floors: [{ id: 'f1', name: 'Plan', nodes: [{ id: 'n1', suite_device_id: 'n1' }], markups: [] }] };
  const here = { files: [{ ...locked[1250], markers: { m: { suiteId: 'n1', suiteOrigin: { walkId: 'w1' } } }, markupJobs: [] }] };
  await assert.rejects(refuseLocked({ supabase: server(locked), projectId: 'p1', userId: 'me', walk, here }), /Sheet 1250|locked/i);
});
