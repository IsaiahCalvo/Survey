// Home extras copied from Drawboard PDF's Home (src/home/homeLibrary.js):
// tags, Shared by me / with me, Last opened + Created, sorts, list sizes.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  allTags, firstSortDir, hasTag, homeLedgerColumns, homeViewCounts, inHomeView, matchesHomeSearch,
  limitTagInput, parseTagInput, readHomeSort, readListView, relativeTime, sortHomeRows, tagCounts, writeHomeSort, writeListView,
} from '../src/home/homeLibrary.js';
import { FEATURE_FLAGS } from '../src/featureFlags.js';

test('tags: comma list, trimmed, no repeats in any case, 40 letters at most', () => {
  assert.deepEqual(parseTagInput(' r2a,  r2a-two ,,R2A, Level   2 '), ['r2a', 'r2a-two', 'Level 2']);
  assert.deepEqual(parseTagInput(''), []);
  assert.equal(parseTagInput('x'.repeat(60))[0].length, 40);
  // The field itself stops at 40, so what you see is what you get.
  assert.equal(limitTagInput(`R2, ${'x'.repeat(60)}`), `R2, ${'x'.repeat(40)}`);
  assert.equal(limitTagInput('Level 2, '), 'Level 2, ');
  assert.ok(hasTag(['Electrical'], 'electrical'));
  assert.ok(!hasTag(['Electrical'], 'elec'));
});

test('tags: the Tags list counts only listed documents, a to z', () => {
  const tags = new Map([
    ['a', ['zeta', 'Alpha']],
    ['b', ['alpha']],
    ['gone', ['beta']],
  ]);
  assert.deepEqual(tagCounts(tags, ['a', 'b']), [{ tag: 'Alpha', count: 2 }, { tag: 'zeta', count: 1 }]);
  assert.deepEqual(allTags(tags), ['Alpha', 'beta', 'zeta']);
});

test('views: shared by me needs my own doc in the shared set; shared with me is someone else\'s', () => {
  const me = 'u1';
  const sharedByMeIds = new Set(['d1']);
  const docs = [
    { id: 'd1', user_id: me },
    { id: 'd2', user_id: me },
    { id: 'd3', user_id: 'u2' },
  ];
  assert.deepEqual(docs.filter((d) => inHomeView(d, { view: 'shared-by-me', userId: me, sharedByMeIds })).map((d) => d.id), ['d1']);
  assert.deepEqual(docs.filter((d) => inHomeView(d, { view: 'shared-with-me', userId: me })).map((d) => d.id), ['d3']);
  assert.equal(docs.filter((d) => inHomeView(d, { view: 'all' })).length, 3);
  assert.deepEqual(homeViewCounts(docs, { userId: me, sharedByMeIds }), { all: 3, 'shared-by-me': 1, 'shared-with-me': 1 });
  // Signed out: nothing is "shared with me".
  assert.equal(inHomeView(docs[2], { view: 'shared-with-me', userId: null }), false);
});

test('search: the name or any tag', () => {
  assert.ok(matchesHomeSearch('A-101 Plan.pdf', [], 'a-101'));
  assert.ok(matchesHomeSearch('Plan.pdf', ['Electrical'], 'elec'));
  assert.ok(!matchesHomeSearch('Plan.pdf', null, 'elec'));
  assert.ok(matchesHomeSearch('Plan.pdf', null, '  '));
});

test('sorts: dates newest first on the first click; never-opened rows sit last both ways', () => {
  const rows = [
    { name: 'b', openedMs: 0, createdMs: 3, editedMs: 1, sizeBytes: 5, pages: 2 },
    { name: 'a', openedMs: 200, createdMs: 1, editedMs: 3, sizeBytes: 9, pages: 0 },
    { name: 'c', openedMs: 100, createdMs: 2, editedMs: 2, sizeBytes: 1, pages: 7 },
  ];
  assert.equal(firstSortDir('opened'), 'desc');
  assert.equal(firstSortDir('name'), 'asc');
  assert.deepEqual(sortHomeRows(rows, 'opened', 'desc').map((r) => r.name), ['a', 'c', 'b']);
  assert.deepEqual(sortHomeRows(rows, 'opened', 'asc').map((r) => r.name), ['c', 'a', 'b']);
  assert.deepEqual(sortHomeRows(rows, 'created', 'desc').map((r) => r.name), ['b', 'c', 'a']);
  assert.deepEqual(sortHomeRows(rows, 'name', 'asc').map((r) => r.name), ['a', 'b', 'c']);
  assert.deepEqual(sortHomeRows(rows, 'pages', 'desc').map((r) => r.name), ['c', 'b', 'a']);
  // Sorting never changes the list it was given.
  assert.equal(rows[0].name, 'b');
});

test('relative times read like Drawboard', () => {
  const now = Date.UTC(2026, 10, 10, 12, 0, 0);
  assert.equal(relativeTime(now - 20_000, now), 'Just now');
  assert.equal(relativeTime(now - 60_000, now), '1 min ago');
  assert.equal(relativeTime(now - 3 * 60_000, now), '3 mins ago');
  assert.equal(relativeTime(now - 2 * 3600_000, now), '2 hours ago');
  assert.equal(relativeTime(now - 30 * 3600_000, now), 'Yesterday');
  assert.equal(relativeTime(now - 4 * 86400_000, now), '4 days ago');
  // Weeks, then months, as Drawboard's phone Dashboard (KAL-963).
  assert.equal(relativeTime(now - 7 * 86400_000, now), '1 week ago');
  assert.equal(relativeTime(now - 22 * 86400_000, now), '3 weeks ago');
  assert.equal(relativeTime(now - 40 * 86400_000, now), '1 month ago');
  assert.equal(relativeTime(now - 200 * 86400_000, now), '6 months ago');
  assert.match(relativeTime(now - 400 * 86400_000, now), /2025/);
  assert.equal(relativeTime(0, now), '');
});

test('columns drop one at a time as the list narrows, the name keeps 160 px', () => {
  const wide = homeLedgerColumns({ width: 1400, opened: true, created: true, tags: true });
  assert.deepEqual(wide.keys, ['project', 'opened', 'created', 'edited', 'size', 'tags']);
  const mid = homeLedgerColumns({ width: 760, opened: true, created: true, tags: true });
  assert.ok(!mid.keys.includes('size') && !mid.keys.includes('project'));
  // Size goes while the name still has 160 px; Project ("On this device") and
  // Tags stay as long as they fit (KAL-1053).
  const room = 32 + 36 + 2 + 54 + 24 + 160 + 120 + 108 + 110 + 156;
  assert.deepEqual(homeLedgerColumns({ width: room, opened: true, tags: true }).keys, ['project', 'opened', 'edited', 'tags']);
  assert.deepEqual(homeLedgerColumns({ width: room + 72 + 59, opened: true, tags: true }).keys, ['project', 'opened', 'edited', 'tags']);
  assert.ok(homeLedgerColumns({ width: room + 72 + 60, opened: true, tags: true }).keys.includes('size'));
  // Created is off until it is ticked, so once asked for it goes last.
  assert.ok(mid.keys.includes('opened') && mid.keys.includes('created'));
  const narrow = homeLedgerColumns({ width: 380, opened: true, created: true, tags: true });
  assert.deepEqual(narrow.keys, []);
  // The template always has check, thumbnail, name, the shown columns and More.
  assert.equal(wide.template.split(/ (?![^(]*\))/).length, 3 + wide.keys.length + 1);
  // Flags off for the extras: Survey's own four columns.
  assert.deepEqual(homeLedgerColumns({ width: 2000 }).keys, ['project', 'edited', 'size']);
  // A wide list gives the Project part of the room the name does not need (KAL-1053).
  const projectWidth = (width) => Number(homeLedgerColumns({ width, opened: true, tags: true }).template.match(/2fr\) (\d+)px/)[1]);
  assert.deepEqual([900, 1300, 2000, 3400].map(projectWidth), [120, 203, 360, 360]);
  // A third of an iPad's screen: the name takes what is left, so the row's menu
  // button (the last 36px) is still on the list.
  const third = homeLedgerColumns({ width: 254, opened: true, created: true, thumb: 30 });
  assert.equal(third.template, '32px 54px minmax(132px, 2fr) 36px');
});

test('list size is remembered on this device', () => {
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  assert.equal(readListView(storage).density, 'medium');
  writeListView(storage, { density: 'tiles' });
  assert.equal(readListView(storage).density, 'tiles');
  store.set('survey.home.listView', '{"density":"huge"}');
  assert.equal(readListView(storage).density, 'medium');
});

test('the picked order is remembered on this device (#2611)', () => {
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const newest = { key: 'edited', dir: 'desc' };
  assert.deepEqual(readHomeSort(storage), newest);
  writeHomeSort(storage, { key: 'name', dir: 'asc' });
  assert.deepEqual(readHomeSort(storage), { key: 'name', dir: 'asc' });
  // A sort this list no longer offers (its flag is off) is not used.
  assert.deepEqual(readHomeSort(storage, ['edited', 'size']), newest);
  writeHomeSort(storage, { key: 'sheet', dir: 'asc' });
  assert.deepEqual(readHomeSort(storage), newest);
  assert.deepEqual(readHomeSort(storage, ['edited', 'sheet']), { key: 'sheet', dir: 'asc' });
  for (const bad of ['{', 'null', '{"key":"name","dir":"up"}']) {
    store.set('kalvoe.home.sort', bad);
    assert.deepEqual(readHomeSort(storage), newest);
  }
});

test('flags and migration: each Home extra has its own flag and a row, stable since Dec 7', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261110171000_home_library.sql', import.meta.url), 'utf8');
  for (const key of ['home-tags', 'home-shared-views', 'home-columns']) {
    assert.equal(FEATURE_FLAGS[key]?.stage, 'rollout', key);
    assert.match(sql, new RegExp(`'${key}', 'off'`));
  }
  // Personal rows: RLS on both tables, reads only your own.
  assert.match(sql, /ALTER TABLE public\.document_tags ENABLE ROW LEVEL SECURITY/);
  assert.match(sql, /ALTER TABLE public\.document_opens ENABLE ROW LEVEL SECURITY/);
  assert.equal((sql.match(/USING \(user_id = auth\.uid\(\)\)/g) || []).length, 3);
  // Guests never tag or stamp opens; the open stamp uses the server clock.
  assert.match(sql, /NOT public\.is_guest_session\(\)\s+AND public\.user_can_access_document\(document_id, 'viewer'\)/);
  assert.match(sql, /v_now timestamptz := now\(\)/);
  // No direct writes to document_opens (only the definer function).
  assert.doesNotMatch(sql, /GRANT [^;]*INSERT[^;]*ON public\.document_opens/);
});

test('Documents search ignores accents both ways (#2529)', () => {
  assert.ok(matchesHomeSearch('P43 café.pdf', [], 'cafe'));
  assert.ok(matchesHomeSearch('cafe.pdf', [], 'CAFÉ'));
  assert.ok(matchesHomeSearch('x.pdf', ['Électrique'], 'elec'));
  assert.ok(!matchesHomeSearch('x.pdf', null, 'cafe'));
});
