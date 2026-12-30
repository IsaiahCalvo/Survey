// A plan that goes back to how it was before is a version of its own (KAL-1055).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { fileForVersion } from '../src/suite/versionFile.js';

const sha = async (file) => createHash('sha256').update(new Uint8Array(await file.arrayBuffer())).digest('hex');
const pdf = (words) => new File([words], 'Floor 1.pdf', { type: 'application/pdf' });

function project(rows) {
  return {
    from: () => {
      let list = rows;
      const query = {
        select: () => query, eq: (key, value) => { list = list.filter((row) => row[key] === value); return query; },
        is: (key, value) => { list = list.filter((row) => row[key] === value); return query; },
        limit: async () => ({ data: list, error: null }),
      };
      return query;
    },
  };
}
const row = async (id, file, more = {}) => ({ id, user_id: 'me', project_id: 'p', content_sha256: await sha(file), superseded_by: null, user_archived_at: null, ...more });
const to = (rows, replaced = null) => ({ supabase: project(rows), userId: 'me', projectId: 'p', replaced });

test('a plan back at an earlier version does not land on the old hidden one, however often it goes back', async () => {
  const [one, two] = [pdf('one'), pdf('two')];
  const rows = [await row('v1', one, { superseded_by: 'v2' }), await row('v2', two)];
  const third = await fileForVersion(one, to(rows, { id: 'v2' }));
  assert.notEqual(await sha(third), await sha(one));
  assert.match(await third.text(), /^one\n%KalVoe version 2\n$/);
  assert.equal(third.name, 'Floor 1.pdf');

  rows[1].superseded_by = 'v3';
  rows.push(await row('v3', third));
  const fourth = await fileForVersion(two, to(rows, { id: 'v3' }));
  rows[2].superseded_by = 'v4';
  rows.push(await row('v4', fourth));
  assert.match(await (await fileForVersion(one, to(rows, { id: 'v4' }))).text(), /version 3/);
  // An old version is no place for a drawing that replaces nothing either.
  assert.match(await (await fileForVersion(one, to(rows))).text(), /version 3/);
});

test('a version somebody deleted stays in Archive; with nothing to replace the drawing comes back out', async () => {
  const plan = pdf('two');
  const rows = [await row('v2', plan, { user_archived_at: '2026-12-10' })];
  assert.match(await (await fileForVersion(plan, to(rows, { id: 'v1' }))).text(), /version 2/);
  assert.equal(await fileForVersion(plan, to(rows)), plan);
});

test('a new file, the drawing itself and one in the lists are sent as they are, and a colleague’s does not count', async () => {
  const plan = pdf('one');
  for (const rows of [[], [await row('v1', plan)], [await row('left', plan)], [await row('x', plan, { user_id: 'you', superseded_by: 'y' })], [await row('x', plan, { project_id: 'q', superseded_by: 'y' })]]) {
    assert.equal(await fileForVersion(plan, to(rows, { id: 'v1' })), plan);
  }
});
