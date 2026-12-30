// #2481 / #2457: Issues and Tasks made or changed with no signal wait on this
// device and go when the signal is back; a clash with someone else's newer
// save keeps theirs and hands both values back for "Keep mine".
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  applyOutbox, clashToastText, typedOverToastText, flushOutbox, isWaitForSignalError, mergeSentRows, outboxKey,
  queueComment, queueCreate, queueUpdate, readOutbox, settleOutbox, waitingComments, writeOutbox,
} from '../src/projectItems/projectItemsOutbox.js';
import { itemCode } from '../src/projectItems/projectItems.js';

const PROJECT = '11111111-1111-4111-8111-111111111111';
const COLS = 'id, title';

function memoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
    map: m,
  };
}

const NO_SIGNAL = { message: 'TypeError: Failed to fetch', details: '', hint: '', code: '' };

// A fake Supabase with one project_items table. `down` makes every request
// fail as with no signal; `failNext` drops the next n requests.
function fakeServer(rows = []) {
  const table = new Map(rows.map((r) => [r.id, { ...r }]));
  let counter = rows.reduce((n, r) => Math.max(n, r.number || 0), 0);
  const server = { table, down: false, failNext: 0, calls: [] };
  const fail = () => {
    if (server.down) return true;
    if (server.failNext > 0) { server.failNext -= 1; return true; }
    return false;
  };
  server.from = (name) => {
    assert.equal(name, 'project_items');
    const q = { op: null, values: null, id: null };
    const exec = () => {
      server.calls.push({ op: q.op, id: q.id, values: q.values });
      if (fail()) return { data: null, error: NO_SIGNAL };
      if (q.op === 'insert') {
        if (table.has(q.values.id)) return { data: null, error: { code: '23505', message: 'duplicate key' } };
        counter += 1;
        const row = { ...q.values, number: counter, updated_at: `t${counter}` };
        table.set(row.id, row);
        return { data: { ...row }, error: null };
      }
      if (q.op === 'update') {
        const cur = table.get(q.id);
        if (!cur) return { data: null, error: { code: 'PGRST116', message: 'no rows' } };
        if (q.values.title === 'REFUSE') return { data: null, error: { code: '42501', message: 'not allowed' } };
        const next = { ...cur, ...q.values, updated_at: `${cur.updated_at}+` };
        table.set(q.id, next);
        return { data: { ...next }, error: null };
      }
      const cur = table.get(q.id);
      return { data: cur ? { ...cur } : null, error: null };
    };
    const chain = {
      insert(values) { q.op = 'insert'; q.values = values; return chain; },
      update(values) { q.op = 'update'; q.values = values; return chain; },
      select() { if (!q.op) q.op = 'select'; return chain; },
      eq(col, v) { if (col === 'id') q.id = v; return chain; },
      single() { return Promise.resolve(exec()); },
      maybeSingle() { return Promise.resolve(exec()); },
    };
    return chain;
  };
  return server;
}

const seed = () => ({ id: 'a', kind: 'issue', number: 1, title: 'P32 issue', status: 'open', tags: [], updated_at: 't1' });

test('a save with no signal waits; a refusal from the database does not', () => {
  assert.equal(isWaitForSignalError(NO_SIGNAL, { online: true }), true);
  assert.equal(isWaitForSignalError(new TypeError('Failed to fetch'), { online: true }), true);
  assert.equal(isWaitForSignalError({ name: 'AbortError', message: 'The user aborted a request.' }, { online: true }), true);
  assert.equal(isWaitForSignalError({ code: '42501', message: 'not allowed' }, { online: false }), false);
  assert.equal(isWaitForSignalError({ code: 'PGRST116', message: 'no rows' }, { online: true }), false);
  assert.equal(isWaitForSignalError({ code: '23514', message: 'item limit reached' }, { online: true }), false);
  assert.equal(isWaitForSignalError(null), false);
});

test('the queue and the last server list are kept per person and project', () => {
  const storage = memoryStorage();
  const key = outboxKey(PROJECT, 'u1');
  assert.notEqual(key, outboxKey(PROJECT, 'u2'));
  assert.deepEqual(readOutbox(storage, key), { ops: [], rows: null });
  const ops = queueUpdate([], { id: 'a', patch: { title: 'x' }, before: seed() });
  assert.equal(writeOutbox(storage, key, { ops }), true);
  assert.equal(writeOutbox(storage, key, { rows: [seed()] }), true);
  const back = readOutbox(storage, key);
  assert.equal(back.ops.length, 1);
  assert.equal(back.rows[0].title, 'P32 issue');
  // Emptying both removes the key.
  writeOutbox(storage, key, { ops: [], rows: null });
  assert.equal(storage.map.has(key), false);
  // Broken JSON reads as empty instead of throwing.
  storage.setItem(key, '{oops');
  assert.deepEqual(readOutbox(storage, key), { ops: [], rows: null });
});

test('a full storage still keeps the queue, dropping the cached list first', () => {
  let calls = 0;
  const storage = memoryStorage();
  const inner = storage.setItem;
  storage.setItem = (k, v) => { calls += 1; if (calls === 1) throw new Error('QuotaExceededError'); inner(k, v); };
  const key = outboxKey(PROJECT, 'u1');
  assert.equal(writeOutbox(storage, key, { ops: queueUpdate([], { id: 'a', patch: { title: 'x' }, before: seed() }), rows: [seed()] }), true);
  const back = readOutbox(storage, key);
  assert.equal(back.ops.length, 1);
  assert.equal(back.rows, null);
});

test('edits to one item merge, each field keeping its first base', () => {
  let ops = queueUpdate([], { id: 'a', patch: { title: 'one' }, before: seed() });
  const firstOpId = ops[0].opId;
  ops = queueUpdate(ops, { id: 'a', patch: { title: 'two', status: 'closed' }, before: { ...seed(), title: 'one' } });
  assert.equal(ops.length, 1);
  assert.deepEqual(ops[0].patch, { title: 'two', status: 'closed' });
  assert.deepEqual(ops[0].base, { title: 'P32 issue', status: 'open' });
  assert.notEqual(ops[0].opId, firstOpId, 'a merged edit is new work a send under way has not taken');
});

test('edits to a new item still waiting go into its insert, and it shows as ISS-new', () => {
  let ops = queueCreate([], { id: 'n1', project_id: PROJECT, kind: 'issue', title: 'P27-OFF-ISSUE' });
  ops = queueUpdate(ops, { id: 'n1', patch: { status: 'open' }, before: {} });
  assert.equal(ops.length, 1);
  assert.equal(ops[0].type, 'create');
  assert.equal(ops[0].row.status, 'open');
  const shown = applyOutbox([seed()], ops);
  assert.equal(shown.length, 2);
  assert.equal(shown[0].id, 'n1');
  assert.equal(shown[0].title, 'P27-OFF-ISSUE');
  assert.equal(itemCode('issue', shown[0].number), 'ISS-new');
  assert.equal(itemCode('issue', 4), 'ISS-4');
});

test('the list shows waiting edits over the server copy', () => {
  const ops = queueUpdate([], { id: 'a', patch: { title: 'offline text' }, before: seed() });
  const shown = applyOutbox([seed(), { ...seed(), id: 'b', number: 2 }], ops);
  assert.equal(shown.find((i) => i.id === 'a').title, 'offline text');
  assert.equal(shown.find((i) => i.id === 'b').title, 'P32 issue');
});

test('with no signal nothing is sent and the whole queue waits', async () => {
  const server = fakeServer([seed()]);
  server.down = true;
  let ops = queueUpdate([], { id: 'a', patch: { title: 'offline text' }, before: seed() });
  ops = queueCreate(ops, { id: 'n1', project_id: PROJECT, kind: 'issue', title: 'P27-OFF-ISSUE' });
  const res = await flushOutbox({ client: server, ops, columns: COLS });
  assert.equal(res.waiting, true);
  assert.equal(res.remaining.length, 2);
  assert.equal(res.sent.length, 0);
  assert.equal(server.table.get('a').title, 'P32 issue');
});

test('back online: the waiting edit and new item reach the server, once', async () => {
  const server = fakeServer([seed()]);
  let ops = queueUpdate([], { id: 'a', patch: { title: 'offline text' }, before: seed() });
  ops = queueCreate(ops, { id: 'n1', project_id: PROJECT, kind: 'issue', title: 'P27-OFF-ISSUE', created_by: 'u1' });
  const res = await flushOutbox({ client: server, ops, columns: COLS });
  assert.equal(res.waiting, false);
  assert.deepEqual(res.remaining, []);
  assert.equal(res.sent.length, 2);
  assert.equal(server.table.get('a').title, 'offline text');
  const made = server.table.get('n1');
  assert.equal(made.title, 'P27-OFF-ISSUE');
  assert.equal(made.number, 2);
  assert.equal('created_by' in made, false, 'the server, not the device, says who made it');
  assert.deepEqual(settleOutbox(ops, res), []);
  // Sending the same insert again (its answer was lost) finds the row instead of a second one.
  const again = await flushOutbox({ client: server, ops: [ops[1]], columns: COLS });
  assert.equal(again.sent.length, 1);
  assert.equal(again.sent[0].item.number, 2);
  assert.equal([...server.table.values()].filter((r) => r.title === 'P27-OFF-ISSUE').length, 1);
});

test('a request dropped part way keeps that change and every later one, in order', async () => {
  const server = fakeServer([seed(), { ...seed(), id: 'b', number: 2 }]);
  let ops = queueUpdate([], { id: 'a', patch: { title: 'A2' }, before: seed() });
  ops = queueUpdate(ops, { id: 'b', patch: { title: 'B2' }, before: { ...seed(), id: 'b' } });
  // a goes through; b's read is dropped.
  const original = server.from;
  let reads = 0;
  server.from = (name) => {
    const chain = original(name);
    const maybe = chain.maybeSingle;
    chain.maybeSingle = () => { reads += 1; if (reads === 2) return Promise.resolve({ data: null, error: NO_SIGNAL }); return maybe(); };
    return chain;
  };
  const res = await flushOutbox({ client: server, ops, columns: COLS });
  assert.equal(res.waiting, true);
  assert.equal(res.sent.length, 1);
  assert.deepEqual(res.remaining.map((op) => op.id), ['b']);
  assert.deepEqual(settleOutbox(ops, res).map((op) => op.id), ['b']);
  assert.equal(server.table.get('b').title, 'P32 issue');
});

test('a clash with someone else\'s newer save keeps theirs and hands back mine', async () => {
  const server = fakeServer([seed()]);
  // Olive goes offline and edits the summary and the status.
  const ops = queueUpdate([], { id: 'a', patch: { title: 'OLIVE-OFFLINE', status: 'closed' }, before: seed() });
  // Meanwhile Eddie, online, changes the summary.
  server.table.set('a', { ...server.table.get('a'), title: 'EDDIE-ONLINE', updated_at: 't9' });
  const res = await flushOutbox({ client: server, ops, columns: COLS });
  assert.equal(res.sent.length, 0);
  assert.equal(res.conflicts.length, 1);
  const c = res.conflicts[0];
  assert.deepEqual(c.fields, [{ field: 'title', mine: 'OLIVE-OFFLINE', theirs: 'EDDIE-ONLINE' }]);
  // Eddie's summary stays; Olive's status, which nobody else touched, is sent.
  assert.equal(server.table.get('a').title, 'EDDIE-ONLINE');
  assert.equal(server.table.get('a').status, 'closed');
  assert.equal(c.item.status, 'closed');
  assert.deepEqual(settleOutbox(ops, res), [], 'the clash is handed to the screen, not retried forever');
  const text = clashToastText(c, c.fields[0]);
  assert.match(text, /^Someone else changed the summary of ISS-1 while you were offline\./);
  assert.match(text, /Theirs is kept: "EDDIE-ONLINE"\./);
  assert.match(text, /Yours was "OLIVE-OFFLINE"\./);
});

test('both making the same change is no clash', async () => {
  const server = fakeServer([seed()]);
  const ops = queueUpdate([], { id: 'a', patch: { title: 'same' }, before: seed() });
  server.table.set('a', { ...server.table.get('a'), title: 'same' });
  const res = await flushOutbox({ client: server, ops, columns: COLS });
  assert.equal(res.conflicts.length, 0);
  assert.equal(res.sent.length, 1);
  assert.equal(server.calls.filter((c) => c.op === 'update').length, 0, 'nothing left to send');
});

test('clash words name the status and assignee as people read them', () => {
  const c = { op: { id: 'a' }, item: { kind: 'task', number: 3 } };
  const s = clashToastText(c, { field: 'status', mine: 'closed', theirs: 'open' });
  assert.match(s, /status of TSK-3/);
  assert.match(s, /Theirs is kept: Open\. Yours was Closed\./);
  const a = clashToastText(c, { field: 'assignee_id', mine: 'u1', theirs: null }, { memberName: (id) => (id === 'u1' ? 'Olive' : '') });
  assert.match(a, /Theirs is kept: nothing\. Yours was Olive\./);
});

test('a save over text that arrived while typing says what it replaced', () => {
  assert.equal(
    typedOverToastText({ kind: 'issue', number: 1 }, 'title', 'A wins'),
    'The summary of ISS-1 changed on another screen while you typed. Yours is saved. The other one was "A wins".',
  );
  assert.match(typedOverToastText({ kind: 'task', number: 3 }, 'description', ''), /description of TSK-3 .* was nothing\.$/);
});

test('a refused change, or one on an item that is gone, is dropped and reported', async () => {
  const server = fakeServer([seed()]);
  let ops = queueUpdate([], { id: 'a', patch: { title: 'REFUSE' }, before: seed() });
  ops = queueUpdate(ops, { id: 'gone', patch: { title: 'x' }, before: { id: 'gone', title: 'y' } });
  const res = await flushOutbox({ client: server, ops, columns: COLS });
  assert.equal(res.refused.length, 2);
  assert.equal(res.refused[0].error.code, '42501');
  assert.match(res.refused[1].error.message, /deleted/);
  assert.equal(res.waiting, false);
  assert.deepEqual(settleOutbox(ops, res), []);
});

test('edits made to a new item while its insert was being sent stay as an edit of the server row', async () => {
  const server = fakeServer([]);
  const ops = queueCreate([], { id: 'n1', project_id: PROJECT, kind: 'issue', title: 'first' });
  const res = await flushOutbox({ client: server, ops, columns: COLS });
  // While that send was under way the summary changed again on this device.
  const now = queueUpdate(ops, { id: 'n1', patch: { title: 'second' }, before: {} });
  const next = settleOutbox(now, res);
  assert.equal(next.length, 1);
  assert.equal(next[0].type, 'update');
  assert.deepEqual(next[0].patch, { title: 'second' });
  assert.deepEqual(next[0].base, { title: 'first' });
  const res2 = await flushOutbox({ client: server, ops: next, columns: COLS });
  assert.equal(res2.sent.length, 1);
  assert.equal(server.table.get('n1').title, 'second');
});

test('the saved server list takes in what a send brought back', () => {
  const rows = [seed()];
  const res = {
    sent: [{ op: { id: 'n1' }, item: { id: 'n1', number: 2 } }, { op: { id: 'a' }, item: { ...seed(), title: 'new' } }],
    conflicts: [], refused: [],
  };
  const merged = mergeSentRows(rows, res);
  assert.deepEqual(merged.map((r) => r.id), ['n1', 'a']);
  assert.equal(merged[1].title, 'new');
  assert.equal(mergeSentRows(null, res), null);
});

test('the Issues hook routes failed saves through the outbox and retries on reconnect', () => {
  const src = readFileSync(new URL('../src/projectItems/projectItemsData.js', import.meta.url), 'utf8');
  assert.match(src, /isWaitForSignalError\(err\)/);
  assert.match(src, /addEventListener\('online'/);
  assert.match(src, /queueCreate\(/);
  assert.match(src, /queueUpdate\(/);
  const panel = readFileSync(new URL('../src/projectItems/ProjectItemsPanel.jsx', import.meta.url), 'utf8');
  assert.match(panel, /Saved on this device/);
  assert.match(panel, /label: 'Keep mine'/);
});

test('two quick saves of one field that both drop are no clash when the base is the server copy', async () => {
  const server = fakeServer([seed()]);
  // First save "A" dropped; the second save "AB" dropped too. The hook keeps
  // both against the server's last copy, not the unsent "A".
  let ops = queueUpdate([], { id: 'a', patch: { title: 'A' }, before: seed() });
  ops = queueUpdate(ops, { id: 'a', patch: { title: 'AB' }, before: seed() });
  const res = await flushOutbox({ client: server, ops, columns: COLS });
  assert.equal(res.conflicts.length, 0);
  assert.equal(server.table.get('a').title, 'AB');
  // Keeping the second against the unsent "A" (the old way) is a false clash.
  const wrong = queueUpdate([], { id: 'a', patch: { title: 'AB' }, before: { ...seed(), title: 'A' } });
  const server2 = fakeServer([seed()]);
  const res2 = await flushOutbox({ client: server2, ops: wrong, columns: COLS });
  assert.equal(res2.conflicts.length, 1);
});

test('a clash nobody was shown stays queued for next time', async () => {
  const server = fakeServer([seed()]);
  const ops = queueUpdate([], { id: 'a', patch: { title: 'mine' }, before: seed() });
  server.table.set('a', { ...server.table.get('a'), title: 'theirs' });
  const res = await flushOutbox({ client: server, ops, columns: COLS });
  assert.equal(res.conflicts.length, 1);
  // The screen closed before the result came back: settle without the clash.
  assert.equal(settleOutbox(ops, { ...res, conflicts: [] }).length, 1);
  const again = await flushOutbox({ client: server, ops, columns: COLS });
  assert.equal(again.conflicts.length, 1, 'it clashes again, now where someone sees it');
});

test('a list read older than a finished send is read again, and screens share one queue', () => {
  const src = readFileSync(new URL('../src/projectItems/projectItemsData.js', import.meta.url), 'utf8');
  assert.match(src, /flushesDone\.get\(k\) \|\| 0\) !== sendsBefore/);
  assert.match(src, /syncScreens\.get\(k\) > 0/);
  const photos = readFileSync(new URL('../src/projectPhotos/ProjectPhotosPanel.jsx', import.meta.url), 'utf8');
  assert.match(photos, /useProjectItems\(\{ projectId: project\?\.id, userId: user\?\.id \|\| null/);
  const panel = readFileSync(new URL('../src/projectItems/ProjectItemsPanel.jsx', import.meta.url), 'utf8');
  assert.match(panel, /res\?\.queued \|\| !id/);
});

test('a send says which fields it wrote, so an offline assignment can email its assignee then', async () => {
  const server = fakeServer([seed()]);
  const ops = queueUpdate([], { id: 'a', patch: { assignee_id: 'u2', title: 'P32 issue' }, before: seed() });
  const res = await flushOutbox({ client: server, ops, columns: COLS });
  assert.deepEqual(res.sent[0].written, ['assignee_id'], 'the unchanged summary was not written');
  const panel = readFileSync(new URL('../src/projectItems/ProjectItemsPanel.jsx', import.meta.url), 'utf8');
  assert.match(panel, /x\.written\?\.includes\('assignee_id'\)/);
});

test('assigning a new item still waiting goes after its insert, so the assignee gets the email', async () => {
  const server = fakeServer([]);
  let ops = queueCreate([], { id: 'n1', project_id: PROJECT, kind: 'issue', title: 'new' });
  ops = queueUpdate(ops, { id: 'n1', patch: { assignee_id: 'u2', status: 'open' }, before: {} });
  ops = queueUpdate(ops, { id: 'n1', patch: { assignee_id: 'u3' }, before: {} });
  assert.deepEqual(ops.map((op) => op.type), ['create', 'update']);
  assert.equal(ops[0].row.status, 'open');
  assert.equal('assignee_id' in ops[0].row, false);
  assert.deepEqual(ops[1].patch, { assignee_id: 'u3' });
  const shown = applyOutbox([], ops);
  assert.equal(shown.length, 1);
  assert.equal(shown[0].assignee_id, 'u3', 'the list shows the waiting assignee on the new item');
  const res = await flushOutbox({ client: server, ops, columns: COLS });
  assert.equal(res.sent.length, 2);
  assert.deepEqual(res.sent[1].written, ['assignee_id']);
  assert.equal(server.table.get('n1').assignee_id, 'u3');
});

test('an edit made while its earlier edit was being sent builds on it, no false clash', async () => {
  const server = fakeServer([seed()]);
  const ops = queueUpdate([], { id: 'a', patch: { title: 'A' }, before: seed() });
  const res = await flushOutbox({ client: server, ops, columns: COLS });
  // While that send was under way the summary changed again on this device.
  const now = queueUpdate(ops, { id: 'a', patch: { title: 'AB' }, before: seed() });
  const next = settleOutbox(now, res);
  assert.equal(next.length, 1);
  assert.deepEqual(next[0].base, { title: 'A' });
  const res2 = await flushOutbox({ client: server, ops: next, columns: COLS });
  assert.equal(res2.conflicts.length, 0);
  assert.equal(server.table.get('a').title, 'AB');
});

test('reassigning a waiting duplicate takes the old assignee off its insert', async () => {
  const server = fakeServer([]);
  let ops = queueCreate([], { id: 'd1', project_id: PROJECT, kind: 'issue', title: 'copy', assignee_id: 'u-old' });
  ops = queueUpdate(ops, { id: 'd1', patch: { assignee_id: 'u-new' }, before: {} });
  assert.equal('assignee_id' in ops[0].row, false);
  assert.equal(applyOutbox([], ops)[0].assignee_id, 'u-new');
  // Only the insert goes before the signal drops again.
  const original = server.from;
  let calls = 0;
  server.from = (name) => { calls += 1; if (calls > 1) { server.down = true; } return original(name); };
  const res = await flushOutbox({ client: server, ops, columns: COLS });
  assert.equal(server.table.get('d1').assignee_id, undefined, 'never the old assignee in between');
  const next = settleOutbox(ops, res);
  server.down = false;
  server.from = original;
  const res2 = await flushOutbox({ client: server, ops: next, columns: COLS });
  assert.equal(res2.conflicts.length, 0);
  assert.equal(server.table.get('d1').assignee_id, 'u-new');
  // An in-flight assignee change made during the first send builds on it too.
  const s3 = fakeServer([]);
  let o3 = queueCreate([], { id: 'n2', project_id: PROJECT, kind: 'issue', title: 'x' });
  o3 = queueUpdate(o3, { id: 'n2', patch: { assignee_id: 'u2' }, before: {} });
  const r3 = await flushOutbox({ client: s3, ops: o3, columns: COLS });
  const during = queueUpdate(o3, { id: 'n2', patch: { assignee_id: 'u3' }, before: {} });
  const left = settleOutbox(during, r3);
  const r4 = await flushOutbox({ client: s3, ops: left, columns: COLS });
  assert.equal(r4.conflicts.length, 0);
  assert.equal(s3.table.get('n2').assignee_id, 'u3');
});

test('reassigning while the insert (with the old assignee) is under way is no clash', async () => {
  const server = fakeServer([]);
  const ops = queueCreate([], { id: 'd2', project_id: PROJECT, kind: 'issue', title: 'copy', assignee_id: 'u-old' });
  const res = await flushOutbox({ client: server, ops, columns: COLS });
  assert.equal(server.table.get('d2').assignee_id, 'u-old');
  // While the insert was out, the copy was reassigned on this device.
  const during = queueUpdate(ops, { id: 'd2', patch: { assignee_id: 'u-new' }, before: {} });
  const next = settleOutbox(during, res);
  assert.deepEqual(next.map((op) => op.type), ['update']);
  assert.deepEqual(next[0].base, { assignee_id: 'u-old' });
  const res2 = await flushOutbox({ client: server, ops: next, columns: COLS });
  assert.equal(res2.conflicts.length, 0);
  assert.equal(server.table.get('d2').assignee_id, 'u-new');
  // Same when the insert landed earlier but its answer was lost (retry hits 23505).
  const s2 = fakeServer([{ id: 'd3', kind: 'issue', number: 9, title: 'copy', assignee_id: 'u-old', updated_at: 't9' }]);
  const lost = queueUpdate(queueCreate([], { id: 'd3', project_id: PROJECT, kind: 'issue', title: 'copy', assignee_id: 'u-old' }), { id: 'd3', patch: { assignee_id: 'u-new' }, before: {} });
  const createOnly = lost.filter((op) => op.type === 'create');
  const r3 = await flushOutbox({ client: s2, ops: createOnly, columns: COLS });
  const left = settleOutbox(lost, r3);
  const r4 = await flushOutbox({ client: s2, ops: left, columns: COLS });
  assert.equal(r4.conflicts.length, 0);
  assert.equal(s2.table.get('d3').assignee_id, 'u-new');
});

test('a new item edited by someone else between its insert and its assignment still clashes with a later local edit', async () => {
  const server = fakeServer([]);
  let ops = queueCreate([], { id: 'n5', project_id: PROJECT, kind: 'issue', title: 'mine' });
  ops = queueUpdate(ops, { id: 'n5', patch: { assignee_id: 'u2' }, before: {} });
  // Someone else changes the summary right after the insert lands, so the
  // row the assignment brings back already carries their summary.
  const original = server.from;
  server.from = (name) => {
    const row = server.table.get('n5');
    if (row && row.title === 'mine') server.table.set('n5', { ...row, title: 'theirs', updated_at: `${row.updated_at}*` });
    return original(name);
  };
  const res = await flushOutbox({ client: server, ops, columns: COLS });
  server.from = original;
  assert.deepEqual(res.sent.map((x) => x.op.type), ['create', 'update']);
  assert.equal(res.sent[1].item.title, 'theirs');
  // While that send was under way this device changed the summary and the
  // assignee again.
  let during = queueUpdate(ops, { id: 'n5', patch: { title: 'mine again' }, before: {} });
  during = queueUpdate(during, { id: 'n5', patch: { assignee_id: 'u3' }, before: {} });
  const next = settleOutbox(during, res);
  const title = next.find((op) => op.patch.title !== undefined);
  assert.equal(title.base.title, 'mine', 'the base is what this device inserted, not their summary');
  const assignee = next.find((op) => op.patch.assignee_id !== undefined);
  assert.equal(assignee.base.assignee_id, 'u2', 'the base is the assignee this device wrote');
  const res2 = await flushOutbox({ client: server, ops: next, columns: COLS });
  const clashes = res2.conflicts.flatMap((c) => c.fields);
  assert.deepEqual(clashes, [{ field: 'title', mine: 'mine again', theirs: 'theirs' }]);
  assert.equal(server.table.get('n5').title, 'theirs', 'their summary is kept, not overwritten');
  assert.equal(server.table.get('n5').assignee_id, 'u3');
});

test('KAL-1052: with the sign-in gone, "not there" is no answer and the work keeps waiting', async () => {
  const ops = queueUpdate([], { id: 'a', patch: { title: 'New' }, before: { id: 'a', title: 'Old', updated_at: 't1' } });
  assert.equal(ops.length, 1);
  const server = fakeServer([]); // what a stranger is shown
  // It ends while the list is being sent: signed in at the start, gone after.
  for (const answers of [[null], [{}, null]]) {
    const left = [...answers];
    server.auth = { getSession: async () => ({ data: { session: left.length > 1 ? left.shift() : left[0] } }) };
    const result = await flushOutbox({ client: server, ops, columns: COLS, online: true });
    assert.deepEqual([result.waiting, result.refused.length, result.remaining.length], [true, 0, 1]);
    assert.equal(settleOutbox(ops, result).length, 1);
  }
  server.auth = { getSession: async () => ({ data: { session: {} } }) };
  assert.equal((await flushOutbox({ client: server, ops, columns: COLS, online: true })).refused.length, 1, 'signed in, it really is gone');
});

test('a comment written with no signal waits behind its new item and goes once (KAL-1018)', async () => {
  const storage = memoryStorage();
  let ops = queueCreate([], { id: 'n1', project_id: PROJECT, kind: 'issue', title: 'Made in the basement' });
  ops = queueComment(ops, { id: 'c1', itemId: 'n1', body: 'Door is stuck', authorId: 'me' });
  writeOutbox(storage, 'k', { ops });
  ops = readOutbox(storage, 'k').ops;
  assert.deepEqual(waitingComments(ops, 'n1').map((c) => [c.id, c.body, c.author_id, c.waiting]), [['c1', 'Door is stuck', 'me', true]]);
  assert.deepEqual(waitingComments(ops, 'other'), []);
  assert.equal(applyOutbox([], ops).length, 1, 'a comment is no item of the list');
  const sent = [];
  const client = (answers) => ({
    from: (name) => ({
      insert: (row) => {
        const answer = answers.shift() ?? { data: { ...row, number: 7 }, error: null };
        sent.push([name, row]);
        return { select: () => ({ single: async () => answer }), then: (ok) => ok(answer) };
      },
    }),
  });
  const down = await flushOutbox({ client: client([undefined, { data: null, error: NO_SIGNAL }]), ops, columns: COLS });
  assert.deepEqual([down.sent.length, down.remaining.length, down.waiting], [1, 1, true]);
  ops = settleOutbox(ops, down);
  assert.deepEqual(ops.map((op) => op.type), ['comment']);
  // The answer to an earlier try was lost: the server has it already.
  const again = await flushOutbox({ client: client([{ data: null, error: { code: '23505', message: 'duplicate key' } }]), ops, columns: COLS });
  assert.equal(again.sent.length, 1);
  assert.deepEqual(settleOutbox(ops, again), []);
  assert.deepEqual(sent.at(-1), ['project_item_comments', { id: 'c1', item_id: 'n1', body: 'Door is stuck' }]);
  // The item is gone: it is handed back, so the screen can say so.
  const gone = await flushOutbox({ client: client([{ data: null, error: { code: '23503', message: 'no such item' } }]), ops, columns: COLS });
  assert.equal(gone.refused[0].op.body, 'Door is stuck');
});
