// The database copy into Cloudflare R2 (scripts/database-backup.mjs,
// KAL-980): old copies go only after the new one is there, the R2 share is
// reserved first, and a stale or missing copy is reported. Fakes stand in for
// Supabase, R2 and the dump, so no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { r2ConfigFromEnv } from '../supabase/functions/_shared/r2.js';
import { PREFIX, backupDatabase, checkDatabaseBackup, expiredDays, failureKind } from '../scripts/database-backup.mjs';

const r2 = r2ConfigFromEnv((name) => ({ R2_ENDPOINT: 'https://acct.r2.cloudflarestorage.com', R2_BUCKET: 'suite-backups', R2_ACCESS_KEY_ID: 'k', R2_SECRET_ACCESS_KEY: 's' })[name]);
const days = (from, count) => Array.from({ length: count }, (_, i) =>
  new Date(Date.parse(`${from}T00:00:00Z`) - i * 86_400_000).toISOString().slice(0, 10));

function world({ refuse = () => false, store = new Map(), lose = false } = {}) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const { pathname } = new URL(url);
    if (pathname === '/rest/v1/rpc/r2_reserve') {
      const body = JSON.parse(init.body);
      calls.push(['reserve', body]);
      return Response.json(!refuse(body));
    }
    const key = decodeURIComponent(pathname.slice(pathname.indexOf('survey/')));
    const method = init.method ?? 'GET';
    calls.push([method, key]);
    if (method === 'PUT') { if (!lose) store.set(key, Buffer.from(init.body)); return new Response(null, { status: 200 }); }
    if (method === 'DELETE') { store.delete(key); return new Response(null, { status: 204 }); }
    if (!store.has(key)) return new Response(null, { status: 404 });
    const body = store.get(key);
    return new Response(method === 'HEAD' ? null : body, { headers: { 'content-length': String(body.length) } });
  };
  return { calls, store, options: { supabaseUrl: 'https://p.supabase.co', serviceKey: 'svc', r2, fetchImpl, log: () => {} } };
}
const dump = () => ({ bytes: Buffer.from('packed'), rawSize: 40 });

test('keeps the newest seven copies, then Sundays for five weeks', () => {
  const held = days('2026-12-22', 60);
  const kept = held.filter((day) => !expiredDays(held, new Date('2026-12-22T08:00:00Z')).includes(day));
  assert.deepEqual(kept, [...days('2026-12-22', 7), '2026-12-13', '2026-12-06', '2026-11-29', '2026-11-22']);
  // A long stop leaves the newest copies alone, however old.
  assert.deepEqual(expiredDays(days('2026-01-10', 3), new Date('2026-12-22T08:00:00Z')), []);
});

test('a run copies the dump, checks it, then drops old copies', async () => {
  const { calls, store, options } = world();
  for (const day of days('2026-12-21', 10)) await backupDatabase({ ...options, dump, today: new Date(`${day}T07:00:00Z`) });
  calls.length = 0;
  const { copies, dropped } = await backupDatabase({ ...options, dump, today: new Date('2026-12-22T07:00:00Z') });
  assert.ok(copies['2026-12-22'] && dropped.length > 0);
  const order = calls.map(([kind, key]) => `${kind} ${typeof key === 'string' ? key : ''}`);
  assert.ok(order.indexOf(`HEAD ${PREFIX}2026-12-22.tar.gz`) < order.findIndex((line) => line.startsWith('DELETE')));
  assert.equal(calls[0][0], 'reserve');
  assert.equal([...store.keys()].filter((key) => key.endsWith('.tar.gz')).length, Object.keys(copies).length);
  assert.equal(calls.at(-1)[1].p_bytes, Object.keys(copies).length * 6);
});

test('no room in the R2 share, or a copy that did not land, keeps every old copy', async () => {
  const { store, options } = world();
  await backupDatabase({ ...options, dump, today: new Date('2026-12-01T07:00:00Z') });
  const before = [...store.keys()];
  const full = world({ store, refuse: (body) => body.p_path !== null });
  await assert.rejects(backupDatabase({ ...full.options, dump, today: new Date('2026-12-22T07:00:00Z') }), /R2 share/);
  const lost = world({ store, lose: true });
  await assert.rejects(backupDatabase({ ...lost.options, dump, today: new Date('2026-12-22T07:00:00Z') }), /not the size/);
  assert.deepEqual([...store.keys()], before);
});

test('a dump that another job locks out runs again, and gives up after the last wait', async () => {
  const { store, options } = world();
  const lines = [];
  const failing = (times) => {
    let left = times;
    return () => { if (left > 0) { left -= 1; throw new Error('signed out by another job'); } return dump(); };
  };
  const today = new Date('2026-12-30T15:20:00Z');
  const { copies } = await backupDatabase({ ...options, dump: failing(2), today, retryWaits: [1, 1], log: (line) => lines.push(line) });
  assert.ok(copies['2026-12-30'] && store.has(`${PREFIX}2026-12-30.tar.gz`));
  assert.equal(lines.filter((line) => /trying again/.test(line)).length, 2);
  const never = world();
  await assert.rejects(backupDatabase({ ...never.options, dump: failing(3), today, retryWaits: [1, 1] }), /signed out/);
  assert.equal(never.store.size, 0);
});

test('a failure is named in fixed words, never the tool\'s own', () => {
  assert.equal(failureKind('FATAL: password authentication failed for user "x" at db.example.co'), 'signed out by another job');
  assert.equal(failureKind('Error pulling image: toomanyrequests: Rate exceeded'), 'could not fetch the dump tool');
  assert.equal(failureKind('COPY public.people: a private row'), 'unknown reason');
});

test('the check names a missing, old or damaged copy', async () => {
  const { store, options } = world();
  const now = new Date('2026-12-22T12:00:00Z');
  assert.match(await checkDatabaseBackup({ ...options, now }), /no backup has run/);
  await backupDatabase({ ...options, dump, today: new Date('2026-12-22T07:00:00Z') });
  assert.equal(await checkDatabaseBackup({ ...options, now }), '');
  assert.match(await checkDatabaseBackup({ ...options, now: new Date('2026-12-26T12:00:00Z') }), /101 hours old/);
  store.delete(`${PREFIX}2026-12-22.tar.gz`);
  assert.match(await checkDatabaseBackup({ ...options, now }), /missing/);
});

test('the dump never leaves the runner except to R2', () => {
  const yml = fs.readFileSync(new URL('../.github/workflows/database-backup.yml', import.meta.url), 'utf8');
  assert.doesNotMatch(yml, /upload-artifact/);
});
