// Issues/Tasks and Photos lists stay live for two people on one project
// (#2454, #2490): src/projectItems/projectLiveSync.js and the publication
// migration that lets Realtime send these rows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  COMMENT_LIVE_TABLES, ITEM_LIVE_TABLES, PHOTO_LIVE_TABLES, acquireProjectLive, applyLiveComment, applyLiveItem, applyLivePhoto, applyLivePhotoLink,
  applySavedMarkup, createLiveReplay, heldLiveItem, liveChannelKey, liveChannelTopic, liveServerCopy, queuedField,
} from '../src/projectItems/projectLiveSync.js';
import { applyOutbox, queueCreate, queueUpdate } from '../src/projectItems/projectItemsOutbox.js';

const P = '11111111-1111-4111-8111-111111111111';
const OTHER_P = '22222222-2222-4222-8222-222222222222';
const item = (over = {}) => ({
  id: 'i1', project_id: P, kind: 'issue', number: 1, title: 'Duct clash', status: 'open', tags: [], links: [],
  updated_at: '2026-12-12T10:00:00.000000+00:00', archived_at: null, ...over,
});
const photo = (over = {}) => ({
  id: 'ph1', project_id: P, path: `${P}/ph1.jpg`, marked_path: null, caption: '', created_at: '2026-12-12T10:00:00+00:00', ...over,
});
const ins = (row) => ({ eventType: 'INSERT', new: row, old: {} });
const upd = (row) => ({ eventType: 'UPDATE', new: row, old: { id: row.id } });
const del = (old) => ({ eventType: 'DELETE', new: {}, old });

test('another person\'s new issue shows at the top of the list', () => {
  const list = [item()];
  const next = applyLiveItem(list, ins(item({ id: 'i2', number: 2, title: 'New' })), { projectId: P });
  assert.deepEqual(next.map((i) => i.id), ['i2', 'i1']);
});

test('another person\'s retitle replaces the title on screen', () => {
  const next = applyLiveItem([item()], upd(item({ title: 'olive live', updated_at: '2026-12-12T10:00:05+00:00' })), { projectId: P });
  assert.equal(next[0].title, 'olive live');
  assert.equal(next[0].updated_at, '2026-12-12T10:00:05+00:00');
});

test('a field this screen is still saving keeps this screen\'s value; other fields still update', () => {
  const list = [item({ title: 'my typing' })];
  const remote = item({ title: 'theirs', status: 'closed', updated_at: '2026-12-12T10:00:05+00:00' });
  const next = applyLiveItem(list, upd(remote), { projectId: P, isSaving: (id, f) => id === 'i1' && f === 'title' });
  assert.equal(next[0].title, 'my typing');
  assert.equal(next[0].status, 'closed');
});

test('an older copy never replaces a newer one (late echo of an earlier save)', () => {
  const list = [item({ title: 'second', updated_at: '2026-12-12T10:00:09+00:00' })];
  const next = applyLiveItem(list, upd(item({ title: 'first', updated_at: '2026-12-12T10:00:01+00:00' })), { projectId: P });
  assert.equal(next, list);
});

test('the echo of our own save changes nothing and keeps the same array', () => {
  const list = [item()];
  assert.equal(applyLiveItem(list, upd(item()), { projectId: P }), list);
});

test('a column Realtime left out keeps what is on screen', () => {
  const list = [item({ description: 'long text' })];
  const partial = { id: 'i1', project_id: P, title: 'renamed', updated_at: '2026-12-12T10:00:05+00:00' };
  const next = applyLiveItem(list, upd(partial), { projectId: P });
  assert.equal(next[0].description, 'long text');
  assert.equal(next[0].title, 'renamed');
});

test('archive by someone else shows; delete removes; rows of another project are ignored', () => {
  const list = [item()];
  const archived = applyLiveItem(list, upd(item({ archived_at: '2026-12-12T10:01:00+00:00', updated_at: '2026-12-12T10:01:00+00:00' })), { projectId: P });
  assert.ok(archived[0].archived_at);
  assert.deepEqual(applyLiveItem(list, del({ id: 'i1' }), { projectId: P }), []);
  assert.equal(applyLiveItem(list, del({ id: 'nope' }), { projectId: P }), list);
  assert.equal(applyLiveItem(list, ins(item({ id: 'x', project_id: OTHER_P })), { projectId: P }), list);
  assert.equal(applyLiveItem(list, { eventType: 'TRUNCATE' }, { projectId: P }), list);
});

test('another person\'s new photo shows in date order and asks for a signed URL', () => {
  const list = [photo({ id: 'a', created_at: '2026-12-12T10:05:00+00:00' }), photo({ id: 'b', created_at: '2026-12-12T09:00:00+00:00' })];
  const added = photo({ id: 'c', created_at: '2026-12-12T09:30:00+00:00' });
  const { photos, sign } = applyLivePhoto(list, ins(added), { projectId: P });
  assert.deepEqual(photos.map((p) => p.id), ['a', 'c', 'b']);
  assert.deepEqual(sign.map((p) => p.id), ['c']);
  const newest = applyLivePhoto(list, ins(photo({ id: 'n', created_at: '2026-12-12T11:00:00+00:00' })), { projectId: P });
  assert.equal(newest.photos[0].id, 'n');
});

test('photo markup by someone else repaints; a repeated insert changes nothing; delete removes', () => {
  const list = [photo()];
  const marked = applyLivePhoto(list, upd(photo({ marked_path: `${P}/ph1-m1.png` })), { projectId: P });
  assert.equal(marked.photos[0].marked_path, `${P}/ph1-m1.png`);
  assert.equal(marked.sign.length, 1);
  const caption = applyLivePhoto(list, upd(photo({ caption: 'Level 2' })), { projectId: P });
  assert.equal(caption.photos[0].caption, 'Level 2');
  assert.equal(caption.sign.length, 0);
  assert.equal(applyLivePhoto(list, ins(photo()), { projectId: P }).photos, list);
  assert.deepEqual(applyLivePhoto(list, del({ id: 'ph1' }), { projectId: P }).photos, []);
  assert.equal(applyLivePhoto(list, ins(photo({ id: 'z', project_id: OTHER_P })), { projectId: P }).photos, list);
});

test('photo links: add, no duplicates, remove, and a deleted photo takes its links', () => {
  const links = [{ photo_id: 'ph1', item_id: 'i1' }];
  const added = applyLivePhotoLink(links, 'project_photo_links', ins({ photo_id: 'ph2', item_id: 'i1', project_id: P }), { projectId: P });
  assert.equal(added.length, 2);
  assert.equal(applyLivePhotoLink(links, 'project_photo_links', ins({ photo_id: 'ph1', item_id: 'i1', project_id: P }), { projectId: P }), links);
  assert.deepEqual(applyLivePhotoLink(links, 'project_photo_links', del({ photo_id: 'ph1', item_id: 'i1' }), { projectId: P }), []);
  assert.deepEqual(applyLivePhotoLink(added, 'project_photos', del({ id: 'ph1' }), { projectId: P }), [{ photo_id: 'ph2', item_id: 'i1' }]);
  assert.equal(applyLivePhotoLink(links, 'project_photos', upd(photo()), { projectId: P }), links);
  assert.equal(applyLivePhotoLink(links, 'project_photo_links', ins({ photo_id: 'q', item_id: 'i1', project_id: OTHER_P }), { projectId: P }), links);
});

function fakeDoc(state = 'visible') {
  const fns = new Set();
  return {
    visibilityState: state,
    addEventListener: (e, fn) => { if (e === 'visibilitychange') fns.add(fn); },
    removeEventListener: (e, fn) => { fns.delete(fn); },
    set(next) { this.visibilityState = next; for (const fn of [...fns]) fn(); },
  };
}

function fakeClient() {
  const channels = [];
  const removed = [];
  return {
    channels,
    removed,
    channel(topic) {
      const ch = {
        topic,
        handlers: [],
        statusFn: null,
        on(type, filter, cb) { this.handlers.push({ type, filter, cb }); return this; },
        subscribe(fn) { this.statusFn = fn; return this; },
        fire(table, payload) { for (const h of this.handlers) if (h.filter.table === table && (h.filter.event === payload.eventType)) h.cb(payload); },
      };
      channels.push(ch);
      return ch;
    },
    removeChannel(ch) { removed.push(ch); },
  };
}

test('one filtered channel per project and list, shared by every screen, closed by the last', () => {
  const client = fakeClient();
  const doc = fakeDoc();
  const seenA = [];
  const seenB = [];
  const stopA = acquireProjectLive({ client, projectId: P, tables: ITEM_LIVE_TABLES, doc, random: () => 0, onChange: (t, p) => seenA.push([t, p]) });
  const stopB = acquireProjectLive({ client, projectId: P, tables: [...ITEM_LIVE_TABLES], doc, random: () => 0, onChange: (t, p) => seenB.push([t, p]) });
  assert.equal(client.channels.length, 1);
  const ch = client.channels[0];
  assert.match(ch.topic, new RegExp(`^project-live:items:${P}:`));
  const byEvent = Object.fromEntries(ch.handlers.map((h) => [h.filter.event, h.filter]));
  assert.deepEqual(Object.keys(byEvent).sort(), ['DELETE', 'INSERT', 'UPDATE']);
  assert.equal(byEvent.INSERT.filter, `project_id=eq.${P}`);
  assert.equal(byEvent.UPDATE.filter, `project_id=eq.${P}`);
  assert.equal(byEvent.DELETE.filter, undefined); // Postgres can't filter deletes
  assert.ok(ch.handlers.every((h) => h.type === 'postgres_changes' && h.filter.schema === 'public' && h.filter.table === 'project_items'));
  ch.fire('project_items', ins(item()));
  assert.equal(seenA.length, 1);
  assert.equal(seenB.length, 1);
  stopA();
  stopA(); // a second stop is a no-op
  assert.equal(client.removed.length, 0);
  stopB();
  assert.deepEqual(client.removed, [ch]);
  // A new screen after that opens a fresh channel.
  const stopC = acquireProjectLive({ client, projectId: P, tables: ITEM_LIVE_TABLES, doc, random: () => 0, onChange: () => {} });
  assert.equal(client.channels.length, 2);
  stopC();
});

test('photos listen to photos and links; links have no UPDATE listener', () => {
  const client = fakeClient();
  const stop = acquireProjectLive({ client, projectId: P, tables: PHOTO_LIVE_TABLES, doc: fakeDoc(), random: () => 0, onChange: () => {} });
  const ch = client.channels[0];
  assert.match(ch.topic, /^project-live:photos:/);
  const keys = ch.handlers.map((h) => `${h.filter.table}:${h.filter.event}`).sort();
  assert.deepEqual(keys, [
    'project_photo_links:DELETE', 'project_photo_links:INSERT',
    'project_photos:DELETE', 'project_photos:INSERT', 'project_photos:UPDATE',
  ]);
  stop();
});

test('different projects and lists get their own channels and keys', () => {
  assert.notEqual(liveChannelKey(P, ITEM_LIVE_TABLES), liveChannelKey(OTHER_P, ITEM_LIVE_TABLES));
  assert.notEqual(liveChannelKey(P, ITEM_LIVE_TABLES), liveChannelKey(P, PHOTO_LIVE_TABLES));
  // Each join has its own topic: supabase.channel() reuses a topic it already has.
  let n = 0;
  const rnd = () => { n += 1; return n / 10; };
  assert.notEqual(liveChannelTopic(P, ITEM_LIVE_TABLES, rnd), liveChannelTopic(P, ITEM_LIVE_TABLES, rnd));
});

test('a channel that drops and joins again asks the list to catch up once; the first join does not', () => {
  const client = fakeClient();
  let rejoins = 0;
  const stop = acquireProjectLive({ client, projectId: P, tables: ITEM_LIVE_TABLES, doc: fakeDoc(), random: () => 0, onChange: () => {}, onRejoin: () => { rejoins += 1; } });
  const ch = client.channels[0];
  ch.statusFn('SUBSCRIBED');
  assert.equal(rejoins, 0);
  ch.statusFn('SUBSCRIBED'); // a repeated status is not a new join
  assert.equal(rejoins, 0);
  ch.statusFn('CHANNEL_ERROR');
  ch.statusFn('SUBSCRIBED');
  assert.equal(rejoins, 1);
  stop();
});

test('after the hidden tab paused the channel, the new channel\'s join also catches up', async () => {
  const client = fakeClient();
  const doc = fakeDoc();
  let rejoins = 0;
  const stop = acquireProjectLive({
    client, projectId: P, tables: ITEM_LIVE_TABLES, doc, random: () => 0, hiddenGraceMs: 0,
    onChange: () => {}, onRejoin: () => { rejoins += 1; },
  });
  client.channels[0].statusFn('SUBSCRIBED');
  doc.set('hidden');
  assert.equal(client.removed.length, 1);
  doc.set('visible');
  assert.equal(client.channels.length, 2);
  client.channels[1].statusFn('SUBSCRIBED');
  assert.equal(rejoins, 1);
  stop();
});

test('a remote copy held back by an unsaved field is applied again after the save: the later save wins', () => {
  const saving = new Set(['i1:title']);
  const isSaving = (id, f) => saving.has(`${id}:${f}`);
  const theirs = upd(item({ title: 'olive', updated_at: '2026-12-12T10:00:05+00:00' }));
  assert.equal(heldLiveItem(theirs, isSaving), 'i1');
  assert.equal(heldLiveItem(theirs, () => false), null);
  assert.equal(heldLiveItem(del({ id: 'i1' }), isSaving), null);
  // Theirs arrives while ours is out: our typing stays, their time is taken.
  let list = applyLiveItem([item({ title: 'eddie' })], theirs, { projectId: P, isSaving });
  assert.equal(list[0].title, 'eddie');
  // Case A: ours committed first (older time), so theirs is the winner.
  saving.clear();
  const afterOursOlder = [{ ...list[0], title: 'eddie' }]; // update() writes back our field, keeps the newer time
  assert.equal(applyLiveItem(afterOursOlder, theirs, { projectId: P, isSaving })[0].title, 'olive');
  // Case B: ours committed later: its newer time stays and ours wins.
  const afterOursNewer = [{ ...list[0], title: 'eddie', updated_at: '2026-12-12T10:00:09+00:00' }];
  assert.equal(applyLiveItem(afterOursNewer, theirs, { projectId: P, isSaving })[0].title, 'eddie');
});

test('changes that arrive after a mark are kept for laying back on top; none kept with no mark open', () => {
  const replay = createLiveReplay();
  replay.record('project_items', 'before');
  assert.equal(replay.size, 0);
  const m = replay.mark();
  replay.record('project_items', 'during-1');
  const m2 = replay.mark();
  replay.record('project_photos', 'during-2');
  assert.deepEqual(replay.since(m), [['project_items', 'during-1'], ['project_photos', 'during-2']]);
  // Reading does not close: the settle window lays the same log on again.
  assert.deepEqual(replay.since(m).length, 2);
  replay.close(m);
  replay.record('project_items', 'during-3');
  assert.deepEqual(replay.since(m2), [['project_photos', 'during-2'], ['project_items', 'during-3']]);
  replay.close(m2);
  assert.equal(replay.size, 0);
  replay.record('project_items', 'after');
  assert.equal(replay.size, 0);
  const small = createLiveReplay({ max: 2 });
  const k = small.mark();
  for (const x of ['a', 'b', 'c']) small.record('t', x);
  assert.deepEqual(small.since(k).map((e) => e[1]), ['b', 'c']);
});

test('two reads that start with no change in between each keep their own mark', () => {
  const replay = createLiveReplay();
  const a = replay.mark();
  const b = replay.mark();
  assert.notEqual(a, b);
  replay.close(a);
  replay.record('project_items', 'x');
  assert.deepEqual(replay.since(b), [['project_items', 'x']]);
  replay.close(b);
  replay.close(b); // closing twice is harmless
  assert.equal(replay.size, 0);
});

test('laying the log on again converges: the last change for a row wins, older item copies are refused', () => {
  const events = [
    ins(item({ id: 'n', title: 'new', updated_at: '2026-12-12T10:00:01+00:00' })),
    upd(item({ id: 'n', title: 'renamed', updated_at: '2026-12-12T10:00:02+00:00' })),
    upd(item({ title: 'olive', updated_at: '2026-12-12T10:00:03+00:00' })),
  ];
  // A full read that landed late, older than the changes.
  let list = [item()];
  for (const e of events) list = applyLiveItem(list, e, { projectId: P });
  const once = list;
  for (const e of events) list = applyLiveItem(list, e, { projectId: P });
  assert.deepEqual(list, once);
  assert.deepEqual(list.map((i) => [i.id, i.title]), [['n', 'renamed'], ['i1', 'olive']]);
  // Photos: an add then a delete, laid on twice, stays deleted.
  let photos = [];
  for (let k = 0; k < 2; k += 1) {
    photos = applyLivePhoto(photos, ins(photo({ id: 'p2' })), { projectId: P }).photos;
    photos = applyLivePhoto(photos, del({ id: 'p2' }), { projectId: P }).photos;
  }
  assert.deepEqual(photos, []);
});

test('the channel pauses while the tab is hidden and joins again when it is back', async () => {
  const client = fakeClient();
  const doc = fakeDoc();
  const stop = acquireProjectLive({ client, projectId: P, tables: ITEM_LIVE_TABLES, doc, random: () => 0, onChange: () => {} });
  assert.equal(client.channels.length, 1);
  doc.set('hidden');
  await new Promise((r) => setTimeout(r, 0));
  // The pause waits a grace period (realtimePolicy.js), so a quick switch keeps it.
  doc.set('visible');
  assert.equal(client.removed.length, 0);
  stop();
  assert.equal(client.removed.length, 1);
});

test('no project, no tables or no client: nothing opens', () => {
  const client = fakeClient();
  acquireProjectLive({ client, projectId: '', tables: ITEM_LIVE_TABLES })();
  acquireProjectLive({ client, projectId: P, tables: [] })();
  acquireProjectLive({ client: null, projectId: P, tables: ITEM_LIVE_TABLES })();
  assert.equal(client.channels.length, 0);
});

test('one screen throwing never stops the others hearing a change', () => {
  const client = fakeClient();
  const doc = fakeDoc();
  let heard = 0;
  const s1 = acquireProjectLive({ client, projectId: P, tables: ITEM_LIVE_TABLES, doc, random: () => 0, onChange: () => { throw new Error('boom'); } });
  const s2 = acquireProjectLive({ client, projectId: P, tables: ITEM_LIVE_TABLES, doc, random: () => 0, onChange: () => { heard += 1; } });
  client.channels[0].fire('project_items', upd(item()));
  assert.equal(heard, 1);
  s1(); s2();
});

test('the migration adds exactly the three list tables to the publication, guarded and idempotent', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261214230000_project_lists_realtime.sql', import.meta.url), 'utf8');
  assert.match(sql, /array\['project_items', 'project_photos', 'project_photo_links'\]/);
  assert.match(sql, /alter publication supabase_realtime add table public\.%I/);
  assert.match(sql, /not exists \(\s*select 1 from pg_publication_tables/);
  assert.match(sql, /pg_publication where pubname = 'supabase_realtime'/);
  const code = sql.replace(/^--.*$/gm, '');
  assert.doesNotMatch(code, /drop table|for all tables/i);
});

test('both list hooks listen live and keep their own saves', () => {
  const items = readFileSync(new URL('../src/projectItems/projectItemsData.js', import.meta.url), 'utf8');
  assert.match(items, /useProjectLive\(\{[\s\S]*?tables: ITEM_LIVE_TABLES, reload[\s\S]*?fieldSaves\.current\.has[\s\S]*?applyLiveItem\(cur, payload[\s\S]*?heldLiveItem\(payload, isSaving\)[\s\S]*?saveChains\.current\.get\(held\)/);
  const photos = readFileSync(new URL('../src/projectPhotos/projectPhotosData.js', import.meta.url), 'utf8');
  assert.match(photos, /useProjectLive\(\{[\s\S]*?tables: PHOTO_LIVE_TABLES[\s\S]*?applyLivePhoto\(cur, payload/);
  assert.match(photos, /applyLivePhotoLink\(cur, table, payload/);
  // A markup answer is laid on only while the row shows the copy it replaced.
  assert.equal((photos.match(/setPhotos\(\(cur\) => applySavedMarkup\(cur, data, \{ was: before\.marked_path \}\)\)/g) || []).length, 2);
  assert.doesNotMatch(photos, /liveSeen/);
  // A photo deleted here while waiting is never put back by its late insert.
  assert.match(photos, /if \(id && isWaitingPhotoDeleted\(id\)\) return;/);
  // A late re-apply checks the project open now; waiting outbox fields are
  // kept; the winner is decided against serverRef, which the change joins.
  assert.match(items, /applyLiveItem\(cur, payload, \{ projectId: projectRef\.current, isSaving: keepMine, known \}\)/);
  assert.match(items, /queuedField\(pendingRef\.current, id, field\)/);
  assert.match(items, /const known = \(id\) => serverRef\.current\.get\(id\)/);
  assert.match(items, /liveServerCopy\(serverRef\.current\.get\(id\), payload/);
  const hook = readFileSync(new URL('../src/projectItems/useProjectLive.js', import.meta.url), 'utf8');
  assert.match(hook, /onRejoin: async \(\) => \{\s*const mark = replay\.mark\(\);\s*settle\(mark\);[\s\S]*?await reloadRef\.current[\s\S]*?layBack\(mark\)/);
  assert.match(hook, /visibilityState === 'visible'\) settle\(replay\.mark\(\)\)/);
  assert.match(hook, /for \(const t of timers\) clearTimeout\(t\)/);
});

/* With the offline outbox (#2516) and offline photos (#2521). */

test('which copy wins is the outbox rule against the newest server copy, not the row on screen', () => {
  // A change waiting on this device shows its own updated_at-less edit over
  // the server copy; the live copy is compared with the server copy.
  const server = item({ updated_at: '2026-12-12T10:00:05+00:00' });
  const shown = [item({ title: 'waiting edit', updated_at: '2026-12-12T10:00:05+00:00' })];
  const known = () => server;
  const older = upd(item({ status: 'closed', updated_at: '2026-12-12T10:00:01+00:00' }));
  assert.equal(applyLiveItem(shown, older, { projectId: P, known }), shown);
  const newer = upd(item({ status: 'closed', updated_at: '2026-12-12T10:00:09+00:00' }));
  assert.equal(applyLiveItem(shown, newer, { projectId: P, known })[0].status, 'closed');
  // No server copy known yet (the list opened from this device's cache):
  // the row on screen decides.
  assert.equal(applyLiveItem(shown, older, { projectId: P, known: () => undefined }), shown);
});

test('a change waiting in the outbox keeps its fields on screen; other fields still go live', () => {
  const base = item();
  let ops = queueUpdate([], { id: 'i1', patch: { title: 'typed offline' }, before: base });
  const shown = applyOutbox([base], ops);
  const theirs = upd(item({ title: 'theirs', status: 'closed', updated_at: '2026-12-12T10:00:05+00:00' }));
  const keep = (id, f) => queuedField(ops, id, f);
  const next = applyLiveItem(shown, theirs, { projectId: P, isSaving: keep, known: () => base });
  assert.equal(next[0].title, 'typed offline');
  assert.equal(next[0].status, 'closed');
  // The waiting change still carries the base it was made from, so the send
  // finds the clash on the title instead of losing either value.
  assert.equal(ops[0].base.title, 'Duct clash');
  // An item made here and still waiting keeps every field it was made with.
  ops = queueCreate([], { id: 'i9', project_id: P, kind: 'task', title: 'new here' });
  assert.equal(queuedField(ops, 'i9', 'title'), true);
  assert.equal(queuedField(ops, 'i9', 'status'), false);
  assert.equal(queuedField(ops, 'i1', 'title'), false);
});

test('a live change joins the newest server copy; older, other-project and deleted copies are handled', () => {
  const known = item({ description: 'long text', updated_at: '2026-12-12T10:00:05+00:00' });
  const partial = { id: 'i1', project_id: P, title: 'renamed', updated_at: '2026-12-12T10:00:09+00:00' };
  const joined = liveServerCopy(known, upd(partial), { projectId: P });
  assert.equal(joined.title, 'renamed');
  assert.equal(joined.description, 'long text');
  assert.equal(joined.updated_at, partial.updated_at);
  assert.equal(liveServerCopy(known, upd(item({ updated_at: '2026-12-12T10:00:01+00:00' })), { projectId: P }), known);
  assert.equal(liveServerCopy(known, upd(item({ project_id: OTHER_P, updated_at: '2026-12-12T10:01:00+00:00' })), { projectId: P }), known);
  assert.equal(liveServerCopy(known, del({ id: 'i1' }), { projectId: P }), undefined);
  assert.equal(liveServerCopy(known, del({ id: 'other' }), { projectId: P }), known);
  assert.equal(liveServerCopy(undefined, ins(item()), { projectId: P }).id, 'i1');
});

test('a markup answer is laid on while the row shows the copy it replaced, never over a newer one', () => {
  const was = `${P}/ph1-m1.png`;
  const saved = photo({ marked_path: `${P}/ph1-m2.png`, marked_by: 'me', marked_at: '2026-12-12T10:02:00+00:00', caption: 'old caption' });
  // A caption heard live meanwhile does not hold the answer back, and stays.
  const captioned = [photo({ marked_path: was, caption: 'new caption' })];
  const next = applySavedMarkup(captioned, saved, { was });
  assert.equal(next[0].marked_path, `${P}/ph1-m2.png`);
  assert.equal(next[0].caption, 'new caption');
  // Someone else's markup (or this save's own echo) already on screen stays.
  const theirs = [photo({ marked_path: `${P}/ph1-x.png` })];
  assert.equal(applySavedMarkup(theirs, saved, { was }), theirs);
  const echoed = [photo({ marked_path: `${P}/ph1-m2.png`, marked_by: 'me', marked_at: '2026-12-12T10:02:00+00:00' })];
  assert.equal(applySavedMarkup(echoed, saved, { was }), echoed);
  // Clear: back to the clean photo while the row still shows the old copy.
  const cleared = applySavedMarkup([photo({ marked_path: was })], photo({ marked_path: null, marked_at: null }), { was });
  assert.equal(cleared[0].marked_path, null);
  assert.equal(applySavedMarkup([photo()], photo({ marked_path: null }), { was }).length, 1);
});

test('a teammate\'s comment shows in order and a deleted one goes (#2551)', () => {
  const c = (id, at, item_id = 'i1') => ({ id, item_id, author_id: 'u2', body: id, created_at: `2026-12-12T10:0${at}:00+00:00` });
  const list = [c('a', 1), c('c', 3)];
  assert.deepEqual(applyLiveComment(list, ins(c('b', 2)), { itemId: 'i1' }).map((x) => x.id), ['a', 'b', 'c']);
  assert.deepEqual(applyLiveComment(list, ins(c('d', 4)), { itemId: 'i1' }).map((x) => x.id), ['a', 'c', 'd']);
  assert.deepEqual(applyLiveComment(list, del({ id: 'a' }), { itemId: 'i1' }).map((x) => x.id), ['c']);
  // Our own comment's echo, another item's comment and an unknown delete change nothing.
  assert.equal(applyLiveComment(list, ins(c('a', 1)), { itemId: 'i1' }), list);
  assert.equal(applyLiveComment(list, ins(c('x', 5, 'i2')), { itemId: 'i1' }), list);
  assert.equal(applyLiveComment(list, del({ id: 'x' }), { itemId: 'i1' }), list);
  const sql = readFileSync(new URL('../supabase/migrations/20261222235500_item_comments_realtime.sql', import.meta.url), 'utf8');
  for (const table of COMMENT_LIVE_TABLES) assert.ok(sql.includes(`public.${table}`));
  assert.match(liveChannelTopic(P, COMMENT_LIVE_TABLES), /^project-live:comments:/);
});
