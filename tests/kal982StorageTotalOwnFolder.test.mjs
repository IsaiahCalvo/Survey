// KAL-982 migration test: get_actual_storage_usage(uuid) adds up exactly the
// files it did before, now by the caller's own folder instead of reading every
// name in the documents bucket. Runs on a disposable local Postgres.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
const migrationPath = join(root, 'supabase/migrations/20261222161000_kal_982_storage_total_own_folder.sql');
const beforeSql = readFileSync(join(root, 'supabase/migrations/20261001131413_survey_media_bucket_20261001.sql'), 'utf8');
const sql = readFileSync(migrationPath, 'utf8');

const pgBinDirs = ['/usr/lib/postgresql/17/bin', '/usr/lib/postgresql/16/bin', '/usr/lib/postgresql/15/bin']
  .filter((dir) => existsSync(join(dir, 'initdb')));
const env = { ...process.env, LC_ALL: 'C', LANG: 'C', PATH: [...pgBinDirs, process.env.PATH].join(':') };
const hasPostgres = ['initdb', 'pg_ctl', 'psql'].every((bin) => spawnSync('which', [bin], { env }).status === 0);

test('KAL-982 storage total: the caller is always yourself, no bucket-wide name match', () => {
  assert.equal(sql.match(/coalesce\(auth\.uid\(\), p_user_id\)/g).length, 3);
  assert.doesNotMatch(sql, /\blike\b/i);
  assert.match(sql, /security definer\s+set search_path to ''/);
  assert.match(sql, /bucket_id = 'survey-media'\s+and o\.owner_id =/);
  assert.doesNotMatch(sql, /\b(delete from|update \w+\.|insert into|truncate|drop|grant|revoke)\b/i);
});

const A = '10000000-0000-4000-8000-00000000000a';
const B = '10000000-0000-4000-8000-00000000000b';
const EMPTY = '10000000-0000-4000-8000-00000000000c';

test('KAL-982 storage total on a disposable Postgres', { skip: !hasPostgres && 'no local Postgres' }, (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'kal982-'));
  const data = join(dir, 'data');
  const port = String(58000 + Math.floor(Math.random() * 2000));
  const run = (bin, args) => spawnSync(bin, args, { env, encoding: 'utf8' });
  const psql = (...args) => run('psql', ['-h', dir, '-p', port, '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-tAq', ...args]);
  const ok = (result) => { assert.equal(result.status, 0, result.stderr); return result.stdout.trim(); };
  try {
    const made = run('initdb', ['-D', data, '-U', 'postgres', '--auth=trust', '--no-locale', '-E', 'UTF8']);
    if (made.status !== 0) {
      // initdb refuses to run as root, as on some cloud machines.
      t.skip(`initdb would not run here: ${String(made.stderr).slice(-200)}`);
      return;
    }
    ok(run('pg_ctl', ['-D', data, '-l', join(dir, 'log'), '-o', `-p ${port} -k ${dir} -c listen_addresses=''`, '-w', 'start']));

    const total = beforeSql.match(/CREATE OR REPLACE FUNCTION public\.get_actual_storage_usage[\s\S]*?\$\$;/i);
    ok(psql('-c', `
      create role anon nologin; create role authenticated nologin; create role service_role nologin;
      create schema auth; create schema storage;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner_id text, metadata jsonb);
      create unique index objects_bucket_name on storage.objects (bucket_id, name collate "C");
      insert into storage.objects (bucket_id, name, owner_id, metadata) values
        ('documents', '${A}/a.pdf', null, '{"size": 100}'), ('documents', '${A}/deep/er/~z.pdf', null, '{"size": 20}'),
        ('documents', '${A}/no-size.pdf', null, '{}'), ('documents', '${A}/none.pdf', null, null),
        ('documents', '${A}', null, '{"size": 1000000}'), ('documents', '${A}0/x.pdf', null, '{"size": 1000000}'),
        ('documents', '${A}.pdf', null, '{"size": 1000000}'), ('documents', 'shared/${A}/x.pdf', null, '{"size": 1000000}'),
        ('avatars', '${A}/me.png', null, '{"size": 1000000}'),
        ('documents', '${B}/b.pdf', null, '{"size": 7}'),
        ('survey-media', 'walk/one.jpg', '${A}', '{"size": 3}'), ('survey-media', 'walk/two.jpg', '${B}', '{"size": 4}');
      insert into storage.objects (bucket_id, name, metadata) select 'documents', gen_random_uuid() || '/f.pdf', '{"size": 1}' from generate_series(1, 4000);
      analyze storage.objects;
      ${total ? total[0] : ''}
    `));
    ok(psql('-c', 'revoke all on function public.get_actual_storage_usage(uuid) from public, anon; grant execute on function public.get_actual_storage_usage(uuid) to authenticated, service_role;'));

    const ask = (sub, about) => ok(psql('-c', `select set_config('request.jwt.claim.sub', '${sub}', false)`, '-c', `select public.get_actual_storage_usage('${about}')`)).split('\n').at(-1);
    const grants = 'select proacl from pg_proc where proname = \'get_actual_storage_usage\'';
    const mayCall = ok(psql('-c', grants));
    for (let i = 0; i < 2; i += 1) ok(psql('-f', migrationPath));
    assert.equal(ok(psql('-c', grants)), mayCall);

    assert.equal(ask(A, A), '123');
    assert.equal(ask(B, B), '11');
    assert.equal(ask(EMPTY, EMPTY), '0');
    // Signed in, you only ever see your own total; the server asks about anyone.
    assert.equal(ask(B, A), '11');
    assert.equal(ask('', A), '123');
    assert.notEqual(psql('-c', 'set role anon', '-c', `select public.get_actual_storage_usage('${A}')`).status, 0);

    // By the index: far fewer pages than the 4,000 other people's files hold.
    const read = `select set_config('request.jwt.claim.sub', '${A}', false); select public.get_actual_storage_usage('${A}'); explain (analyze, buffers, costs off, timing off, format json) select public.get_actual_storage_usage('${A}')`;
    const plan = JSON.parse(ok(psql('-c', read)).split('\n').slice(-1000).join('\n').replace(/^[\s\S]*?(?=\[)/, ''));
    const pages = plan[0].Plan['Shared Hit Blocks'] + plan[0].Plan['Shared Read Blocks'];
    assert.ok(pages < 60, `read ${pages} pages`);
  } finally {
    spawnSync('pg_ctl', ['-D', data, '-m', 'immediate', 'stop'], { stdio: 'ignore', env });
    rmSync(dir, { recursive: true, force: true });
  }
});
