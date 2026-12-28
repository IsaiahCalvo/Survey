import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The module reads the app's Supabase client; the pure rules don't need it.
const source = `import { inIdChunks } from '${new URL('../src/utils/inIdChunks.js', import.meta.url).href}';\n` + readFileSync(new URL('../src/home/sharedProjectWatch.js', import.meta.url), 'utf8')
  .replace(/^import .*$/gm, '')
  .replace('client = defaultClient', 'client');
const { sharedProjects, readMyProjectIds, findEndedProjects, endedProjectMessage } = await import(
  `data:text/javascript,${encodeURIComponent(source)}`
);

const P = (id, user_id, name = id) => ({ id, user_id, name });

test('only projects that belong to someone else are watched', () => {
  assert.deepEqual(sharedProjects([P('a', 'me'), P('b', 'boss'), { id: 'local' }], 'me').map((p) => p.id), ['b']);
  assert.deepEqual(sharedProjects([P('b', 'boss')], null), []);
});

test('a project counts as ended only when two answers agree', async () => {
  const shared = [P('b', 'boss'), P('c', 'boss')];
  assert.deepEqual((await findEndedProjects(shared, async () => new Set(['b']))).map((p) => p.id), ['c']);
  const answers = [new Set(['b']), new Set(['c'])];
  assert.deepEqual(await findEndedProjects(shared, async () => answers.shift()), []);
  assert.deepEqual(await findEndedProjects(shared, async () => null), []);
});

test('a failed read or another account in the browser is "unknown"', async () => {
  const client = (userId, answer) => ({
    auth: { getSession: async () => ({ data: { session: userId ? { user: { id: userId } } : null } }) },
    from: () => { const q = { select: () => q, eq: () => q, in: async () => answer }; return q; },
  });
  assert.deepEqual(await readMyProjectIds(client('me', { data: [{ project_id: 'b' }] }), 'me', ['b']), new Set(['b']));
  assert.equal(await readMyProjectIds(client('me', { data: null, error: { message: 'x' } }), 'me', ['b']), null);
  assert.equal(await readMyProjectIds(client(null, { data: [] }), 'me', ['b']), null);
  assert.equal(await readMyProjectIds(client('other', { data: [] }), 'me', ['b']), null);
});

test('the words name the project', () => {
  assert.equal(endedProjectMessage([P('b', 'boss', 'Dock 9')]), 'You no longer have access to Dock 9.');
  assert.equal(endedProjectMessage([P('b', 'x'), P('c', 'x')]), 'You no longer have access to 2 projects.');
});
