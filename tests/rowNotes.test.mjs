// "This row changed" notes from the database (KAL-985): src/services/rowNotes.js
// and the migration that posts them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { listenToRowNotes, listenToRows, rowNotesTopic } from '../src/services/rowNotes.js';
import { createVisibilityGatedSubscription } from '../src/utils/realtimePolicy.js';
import { afterReads, fakeNotesClient } from './helpers/rowNote.mjs';

const root = new URL('../', import.meta.url);
const sql = readFileSync(new URL(
  `supabase/migrations/${readdirSync(new URL('supabase/migrations/', root)).find((f) => f.endsWith('_kal_985_row_notes.sql'))}`,
  root,
), 'utf8');

test('listeners on one topic share one private channel; each hears only its tables', async () => {
  const client = fakeNotesClient();
  const heard = { a: [], b: [] };
  const statuses = [];
  const stopA = listenToRowNotes(client, { scope: 'document', id: 'd1', tables: ['mark_comments'], onNote: (n) => heard.a.push(n) });
  const [channel] = client.channels;
  assert.equal(channel.topic, rowNotesTopic('document', 'd1'));
  assert.equal(channel.options.config.private, true);
  assert.deepEqual([channel.type, channel.filter], ['broadcast', { event: 'rows' }]);
  channel.status('SUBSCRIBED');
  const stopB = listenToRowNotes(client, { scope: 'document', id: 'd1', tables: ['documents'], onNote: (n) => heard.b.push(n), onStatus: (s) => statuses.push(s) });
  await afterReads(1);
  assert.deepEqual(statuses, ['SUBSCRIBED'], 'a late listener learns the channel is up, once');
  assert.equal(client.channels.length, 1);
  channel.note('mark_comments', 'INSERT', { id: 'c1' });
  channel.note('documents', 'UPDATE', { id: 'd1' });
  channel.handler({ payload: { table: 'documents' } }); // no rows: not a note
  assert.deepEqual(heard.a.map((n) => n.rows), [[{ id: 'c1' }]]);
  assert.deepEqual(heard.b.map((n) => n.op), ['UPDATE']);
  stopA();
  await afterReads(5);
  assert.equal(client.removed.length, 0, 'the other listener keeps it');
  stopB();
  await afterReads(5);
  assert.deepEqual(client.removed, [channel]);
});

test('a listener swapped for another keeps the channel; one that comes while it closes opens a new one', async () => {
  const client = fakeNotesClient();
  let closed;
  client.removeChannel = (channel) => { client.removed.push(channel); return new Promise((resolve) => { closed = resolve; }); };
  const listen = () => listenToRowNotes(client, { scope: 'document', id: 'd1', tables: ['documents'] });
  listen()();
  const stop = listen();
  await afterReads(5);
  assert.equal(client.channels.length, 1);
  assert.equal(client.removed.length, 0);
  stop();
  await afterReads(5);
  assert.equal(client.removed.length, 1);
  const stopLast = listen();
  assert.equal(client.channels.length, 1, 'the topic is still closing');
  closed();
  await afterReads(5);
  assert.equal(client.channels.length, 2);
  stopLast();
});

test('a refused join is left, and asked again later rather than by Realtime every few seconds', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const flush = async () => { for (let i = 0; i < 5; i += 1) await Promise.resolve(); };
  const client = fakeNotesClient();
  const statuses = [];
  const stop = listenToRowNotes(client, { scope: 'project', id: 'p1', tables: ['project_items'], onStatus: (s) => statuses.push(s) });
  const refuse = async () => {
    client.channels.at(-1).status('CHANNEL_ERROR', new Error('Unauthorized: You do not have permissions to read from this Channel topic'));
    await flush();
  };
  await refuse();
  assert.equal(client.removed.length, 1);
  t.mock.timers.tick(2_000);
  await flush();
  assert.equal(client.channels.length, 2);
  await refuse();
  t.mock.timers.tick(2_000);
  await flush();
  assert.equal(client.channels.length, 2, 'the second wait is longer');
  t.mock.timers.tick(6_000);
  await flush();
  assert.equal(client.channels.length, 3);
  client.channels.at(-1).status('SUBSCRIBED');
  assert.deepEqual(statuses, ['CHANNEL_ERROR', 'CHANNEL_ERROR', 'SUBSCRIBED']);
  // Another error (the network) is Realtime's own to mend.
  client.channels.at(-1).status('CHANNEL_ERROR', new Error('socket closed'));
  assert.equal(client.removed.length, 2);
  stop();
});

test('rows named together are read once; a row this person may not see is left out', async () => {
  const client = fakeNotesClient({ tables: { mark_comments: [{ id: 'c1', body: 'a' }, { id: 'c2', body: 'b' }] } });
  const seen = [];
  const stop = listenToRows(client, { scope: 'document', id: 'd1', tables: { mark_comments: 'id, body' }, onChange: (table, p) => seen.push([table, p.eventType, p.new.id]) });
  const [channel] = client.channels;
  channel.note('mark_comments', 'INSERT', [{ id: 'c1' }, { id: 'c2' }]);
  channel.note('mark_comments', 'UPDATE', [{ id: 'c1' }, { id: 'hidden' }]);
  await afterReads();
  assert.deepEqual(client.reads, [{ table: 'mark_comments', columns: 'id, body', ids: ['c1', 'c2', 'hidden'] }]);
  assert.deepEqual(seen, [['mark_comments', 'INSERT', 'c1'], ['mark_comments', 'INSERT', 'c2']], 'made and changed at once is still new');
  channel.note('mark_comments', 'INSERT', Array.from({ length: 200 }, (_, n) => ({ id: `n${n}` })));
  await afterReads();
  assert.equal(client.reads.length, 3, '200 rows are two reads');
  stop();
});

test('a delete, or a newer change, that overtakes a read wins', async () => {
  const client = fakeNotesClient({ tables: { mark_comments: [{ id: 'c1', body: 'old' }, { id: 'c2', body: 'x' }] } });
  const from = client.from.bind(client);
  const holds = [];
  client.from = (table) => {
    const query = from(table);
    const { then } = query;
    query.then = (resolve, reject) => then((answer) => { holds.push(() => resolve(answer)); }, reject);
    return query;
  };
  const seen = [];
  const stop = listenToRows(client, { scope: 'document', id: 'd1', tables: { mark_comments: '*' }, onChange: (_t, p) => seen.push([p.eventType, p.new.id || p.old.id, p.new.body]) });
  const [channel] = client.channels;
  channel.note('mark_comments', 'UPDATE', [{ id: 'c1' }, { id: 'c2' }]);
  await afterReads();
  client.tables.mark_comments = [{ id: 'c1', body: 'new' }];
  channel.note('mark_comments', 'UPDATE', { id: 'c1' });
  channel.note('mark_comments', 'DELETE', { id: 'c2' });
  await afterReads();
  assert.equal(holds.length, 2);
  holds[1]();
  holds[0](); // the first read answers last, with old copies
  await afterReads(5);
  assert.deepEqual(seen, [['DELETE', 'c2', undefined], ['UPDATE', 'c1', 'new']]);
  stop();
});

test('a failed read is tried again; nothing is told after the stop', async (t) => {
  const client = fakeNotesClient({ tables: { documents: [{ id: 'd1' }] } });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const flush = async () => { for (let i = 0; i < 8; i += 1) await Promise.resolve(); };
  const seen = [];
  const stop = listenToRows(client, { scope: 'document', id: 'd1', tables: { documents: 'id' }, onChange: (_t, p) => seen.push(p.new.id) });
  client.failReads = { message: 'timeout' };
  client.channels[0].note('documents', 'UPDATE', { id: 'd1' });
  t.mock.timers.tick(60);
  await flush();
  client.failReads = null;
  t.mock.timers.tick(1_000);
  await flush();
  assert.deepEqual(seen, ['d1']);
  client.channels[0].note('documents', 'UPDATE', { id: 'd1' });
  stop();
  t.mock.timers.tick(5_000);
  await flush();
  assert.deepEqual(seen, ['d1']);
});

test('nothing in the app listens to the database the costly way any more', () => {
  const live = [
    'src/services/annotationDocSync.js', 'src/services/documentLockService.js', 'src/hooks/useMarkComments.js',
    'src/projectItems/projectLiveSync.js', 'src/markLibrary/markLibraryStore.js', 'src/components/collab/YDocProvider.jsx',
  ];
  for (const file of live) {
    assert.doesNotMatch(readFileSync(new URL(file, root), 'utf8'), /\.on\(\s*'postgres_changes'/, file);
  }
});

test('the migration: keys only, reading rights checked at the join, and a failed note never fails a save', () => {
  assert.match(sql, /exception when others/i);
  assert.match(sql, /realtime\.send\(/);
  assert.match(sql, /on realtime\.messages/i);
  assert.match(sql, /for select/i);
  assert.doesNotMatch(sql, /for insert\s+to/i, 'no client may post a note');
  const code = sql.replace(/^\s*--.*$/gm, '');
  assert.doesNotMatch(code, /drop table|drop publication|delete from/i);
  assert.match(code, /walkthru/);
});

test('a join waits for the saved sign-in to be read, and asks for it once', async () => {
  const client = fakeNotesClient();
  let asked = 0;
  let read;
  client.realtime = {
    accessTokenValue: null,
    setAuth: () => { asked += 1; return new Promise((resolve) => { read = () => { client.realtime.accessTokenValue = 'jwt'; resolve(); }; }); },
  };
  const listen = () => listenToRowNotes(client, { scope: 'document', id: 'd9', tables: ['documents'] });
  const stops = [listen(), listen()];
  await afterReads(2);
  assert.equal(client.channels.length, 0, 'no join as a stranger');
  assert.equal(asked, 1);
  read();
  await afterReads(2);
  assert.equal(client.channels.length, 1);
  stops.forEach((stop) => stop());
});

test('signed out elsewhere: a topic the server shuts is asked for again, and at once after a new sign-in', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const flush = async () => { for (let i = 0; i < 8; i += 1) await Promise.resolve(); };
  const client = fakeNotesClient();
  let signedIn;
  client.auth = { onAuthStateChange: (heard) => { signedIn = heard; } };
  const statuses = [];
  const stop = listenToRowNotes(client, { scope: 'document', id: 'd1', tables: ['documents'], onStatus: (s) => statuses.push(s) });
  signedIn('INITIAL_SESSION', { access_token: 'one' });
  t.mock.timers.tick(0);
  client.channels.at(-1).status('SUBSCRIBED');
  client.channels.at(-1).status('CLOSED');
  await flush();
  for (const wait of [2_000, 8_000]) {
    t.mock.timers.tick(wait);
    await flush();
    client.channels.at(-1).status('CHANNEL_ERROR', new Error('Unauthorized'));
    await flush();
  }
  const asked = client.channels.length;
  signedIn('SIGNED_IN', { access_token: 'one' });
  t.mock.timers.tick(0);
  await flush();
  assert.equal(client.channels.length, asked, 'the same sign-in, said again by a tab that comes back');
  signedIn('SIGNED_IN', { access_token: 'two' });
  t.mock.timers.tick(0);
  await flush();
  assert.equal(client.channels.length, asked + 1, 'the next wait was 32 seconds');
  client.channels.at(-1).status('SUBSCRIBED');
  assert.equal(statuses.at(-1), 'SUBSCRIBED');
  stop();
});

test('a network that shuts live updates: the list is read by itself until notes come, never after a refusal', async (t) => {
  let now = 1_000_000;
  t.mock.method(Date, 'now', () => now);
  const open = () => {
    const client = fakeNotesClient();
    let reads = 0;
    const gated = createVisibilityGatedSubscription({
      doc: null, behindReadMs: 5, onResume: () => { reads += 1; },
      subscribe: () => listenToRows(client, { scope: 'document', id: 'd1', tables: { mark_comments: '*' } }),
    });
    return { channel: client.channels[0], gated, reads: async () => { reads = 0; await afterReads(30); return reads; } };
  };
  const shut = open();
  assert.equal(await shut.reads(), 0, 'a join gets its few seconds');
  now += 9_000;
  assert.ok(await shut.reads() > 0, 'then the list is read');
  shut.channel.status('SUBSCRIBED');
  assert.equal(await shut.reads(), 0, 'notes come: no more reads');
  shut.gated.dispose();

  const refused = open();
  refused.channel.status('CHANNEL_ERROR', new Error('Unauthorized'));
  now += 9_000;
  assert.equal(await refused.reads(), 0, 'no access: nothing to read');
  refused.gated.dispose();
});
