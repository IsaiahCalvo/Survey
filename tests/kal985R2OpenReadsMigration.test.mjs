import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

// KAL-985: Walkthru's file links ask the database once, not twice.
const root = new URL('../supabase/migrations/', import.meta.url).pathname;
const path = join(root, '20261223003000_kal_985_r2_open_reads.sql');

const pgBinDirs = (() => {
  try {
    return readdirSync('/usr/lib/postgresql').sort((a, b) => Number(b) - Number(a)).map((v) => `/usr/lib/postgresql/${v}/bin`);
  } catch {
    return [];
  }
})();
const env = { ...process.env, LC_ALL: 'C', LANG: 'C', PATH: [...pgBinDirs, process.env.PATH].join(':') };
const hasPostgres = ['initdb', 'pg_ctl', 'psql'].every((bin) => spawnSync('which', [bin], { env }).status === 0);

test('KAL-985 r2_open_reads changes no rows, drops nothing and stays with the server', () => {
  const text = readFileSync(path, 'utf8');
  assert.doesNotMatch(text, /\b(delete from|update \w+\.|insert into|truncate|drop)\b/i);
  assert.match(text, /revoke all on function walkthru\.r2_open_reads\(text\[\], bigint, bigint\) from public, anon, authenticated/);
  assert.match(text, /set search_path to ''/);
});

const STUB = `
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema walkthru; grant usage on schema walkthru to anon, authenticated, service_role;
create table walkthru.files (path text primary key, etag text, size bigint, ready boolean, claimed boolean);
create table walkthru.counted (ops bigint, room bigint);
insert into walkthru.counted values (0, 1000);
insert into walkthru.files values ('w/small.jpg', 'e1', 10, true, false), ('w/big.pdf', 'e2', 600000, true, false),
  ('w/new.pdf', 'e3', 50, false, false), ('w/copying.pdf', 'e4', 60, false, true);
create function walkthru.r2_read_status(p_paths text[]) returns table(path text, storage_etag text, storage_size bigint, copy_ready boolean, copy_claimed boolean)
  language sql stable security definer set search_path = '' as $$
  select w, f.etag, f.size, coalesce(f.ready, false), coalesce(f.claimed, false) from (select distinct unnest(p_paths) w) x left join walkthru.files f on f.path = w $$;
create function walkthru.r2_reserve(p_class_a bigint, p_class_b bigint) returns boolean
  language plpgsql security definer set search_path = '' as $$
  begin update walkthru.counted set ops = ops + p_class_b where ops + p_class_b <= room; return found; end $$;
`;

test('KAL-985 r2_open_reads on a disposable Postgres', { skip: !hasPostgres && 'no local Postgres' }, (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'kal985-r2-'));
  const data = join(dir, 'data');
  const port = String(56000 + Math.floor(Math.random() * 2000));
  const run = (bin, args) => spawnSync(bin, args, { env, encoding: 'utf8' });
  const psql = (...args) => run('psql', ['-h', dir, '-p', port, '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-tAq', ...args]);
  const ok = (result) => { assert.equal(result.status, 0, result.stderr); return result.stdout.trim(); };
  const open = (args, role = 'service_role') => psql('-c', `set role ${role}; select path, storage_size, copy_ready, copy_claimed, reserved from walkthru.r2_open_reads(${args}) order by path;`);
  const counted = () => Number(ok(psql('-c', 'select ops from walkthru.counted')));
  try {
    const made = run('initdb', ['-D', data, '-U', 'postgres', '--auth=trust', '--no-locale', '-E', 'UTF8']);
    if (made.status !== 0) {
      // initdb refuses to run as root, as on some cloud machines.
      t.skip(`initdb would not run here: ${String(made.stderr).slice(-200)}`);
      return;
    }
    ok(run('pg_ctl', ['-D', data, '-l', join(dir, 'log'), '-o', `-p ${port} -k ${dir} -c listen_addresses=''`, '-w', 'start']));
    ok(psql('-1', '-f', path)); // no schema walkthru: skips
    ok(psql('-c', STUB));
    ok(psql('-1', '-f', path));
    ok(psql('-1', '-f', path)); // and can run twice

    // Links for the browser: each file in 256 KB ranges, plus four probes.
    assert.equal(ok(open(`array['w/small.jpg','w/big.pdf','w/new.pdf','w/copying.pdf','w/gone.pdf'], 262144, 4`)),
      'w/big.pdf|600000|t|f|t\nw/copying.pdf|60|f|t|t\nw/gone.pdf||f|f|t\nw/new.pdf|50|f|f|t\nw/small.jpg|10|t|f|t');
    assert.equal(counted(), (3 + 4) + (1 + 4));
    // The server's own read: two, whatever the size.
    ok(open(`array['w/big.pdf']`));
    assert.equal(counted(), 14);
    // Nothing ready, or nothing asked: nothing counted.
    assert.equal(ok(open(`array['w/new.pdf']`)), 'w/new.pdf|50|f|f|f');
    assert.equal(ok(open(`'{}'`)), '');
    assert.equal(ok(open('null')), '');
    assert.equal(counted(), 14);
    // Over the allowance: still says what is there, counts nothing.
    ok(psql('-c', 'update walkthru.counted set room = 15'));
    assert.equal(ok(open(`array['w/big.pdf']`)), 'w/big.pdf|600000|t|f|f');
    assert.equal(counted(), 14);

    for (const role of ['anon', 'authenticated']) assert.match(open(`array['w/big.pdf']`, role).stderr, /permission denied/);
    assert.match(open(`array['w/big.pdf'], 0, 4`).stderr, /bad amounts/);
    assert.match(open(`array['w/big.pdf'], null, -1`).stderr, /bad amounts/);
  } finally {
    run('pg_ctl', ['-D', data, '-m', 'immediate', 'stop']);
    rmSync(dir, { recursive: true, force: true });
  }
});
