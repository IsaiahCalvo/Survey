// Walkthru #922 companion migration test: a finished audio upload stops
// holding its reserve. 1) Static checks on the migration text. 2) Disposable
// local Postgres: skips cleanly without schema walkthru; rewrites only the two
// predicates; running it twice changes nothing more.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
const migrationName = '20261208020000_walkthru_finished_audio_frees_its_reserve.sql';
const migrationPath = join(root, 'supabase/migrations', migrationName);
const sqlText = readFileSync(migrationPath, 'utf8');

const pgBinDirs = ['/usr/lib/postgresql/17/bin', '/usr/lib/postgresql/16/bin', '/usr/lib/postgresql/15/bin']
  .filter((dir) => existsSync(join(dir, 'initdb')));
const env = { ...process.env, LC_ALL: 'C', LANG: 'C', PATH: [...pgBinDirs, process.env.PATH].join(':') };
const hasPostgres = ['initdb', 'pg_ctl', 'psql'].every(
  (bin) => spawnSync('which', [bin], { env }).status === 0,
);

test('#922 migration: guarded, changes no rows, touches only the reserve function', () => {
  assert.match(sqlText, /to_regprocedure\(\s*'walkthru\.reserve_audio_upload_quota\(/);
  assert.match(sqlText, /if fn is null then\s+return;/);
  assert.doesNotMatch(sqlText, /\b(delete|update|insert|truncate|drop)\b/i);
  assert.doesNotMatch(sqlText, /\bpublic\./);
});

// The live function's two predicates, word for word (Dec 8 2026).
const STUB = `
create schema walkthru;
create table walkthru.audio_upload_reservations (
  recording_id uuid, owner_id uuid, status text, expires_at timestamptz, reserved_bytes bigint
);
create function walkthru.reserve_audio_upload_quota(
  p_recording_id uuid, p_owner_id uuid, p_organization_id uuid, p_walkthrough_id uuid,
  p_storage_path text, p_content_type text, p_expected_size_bytes bigint,
  p_reserved_bytes bigint, p_plan text, p_quota_limit_bytes bigint
) returns table(outcome text, outstanding integer, other_reserved bigint)
language plpgsql security definer set search_path to 'pg_catalog', 'walkthru', 'pg_temp' as $function$
declare
  v_actor_outstanding integer := 0;
  v_other_reserved_bytes bigint := 0;
begin
  select count(*)::integer into v_actor_outstanding
  from walkthru.audio_upload_reservations r
  where r.owner_id = p_owner_id
    and r.recording_id <> p_recording_id
    and r.expires_at > now()
    and r.status <> 'expired';
  select coalesce(sum(r.reserved_bytes), 0)::bigint
  into v_other_reserved_bytes
  from walkthru.audio_upload_reservations r
  where r.status <> 'expired'
    and r.expires_at > now()
    and r.recording_id <> p_recording_id
    and r.owner_id = p_owner_id;
  return query select 'reserved'::text, v_actor_outstanding, v_other_reserved_bytes;
end;
$function$;
revoke all on function walkthru.reserve_audio_upload_quota(uuid,uuid,uuid,uuid,text,text,bigint,bigint,text,bigint) from public;
insert into walkthru.audio_upload_reservations values
  ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000aa', 'finalized', now() + interval '1 day', 104857600),
  ('00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000aa', 'reserved', now() + interval '1 day', 104857600);
`;

const CALL = `select outstanding || ',' || other_reserved from walkthru.reserve_audio_upload_quota(
  '00000000-0000-0000-0000-000000000009', '00000000-0000-0000-0000-0000000000aa', null, null,
  '', 'audio/webm', 1, 1, 'free', null);`;

test('#922 migration on a disposable Postgres', { skip: !hasPostgres && 'no local Postgres' }, (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'wt922-'));
  const data = join(dir, 'data');
  const port = String(56000 + Math.floor(Math.random() * 2000));
  const run = (bin, args) => spawnSync(bin, args, { env, encoding: 'utf8' });
  const psql = (sql, file) => run('psql', [
    '-h', dir, '-p', port, '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-tAq',
    ...(file ? ['-1', '-f', file] : ['-c', sql]),
  ]);
  try {
    const made = run('initdb', ['-D', data, '-U', 'postgres', '--auth=trust', '--no-locale', '-E', 'UTF8']);
    if (made.status !== 0) {
      // initdb refuses to run as root, as on some cloud machines.
      t.skip(`initdb would not run here: ${String(made.stderr).slice(-200)}`);
      return;
    }
    // -l: the server must not hold this process's output pipe open.
    const started = run('pg_ctl', ['-D', data, '-l', join(dir, 'log'), '-o', `-p ${port} -k ${dir} -c listen_addresses=''`, '-w', 'start']);
    assert.equal(started.status, 0, started.stderr);

    // No schema walkthru: skips.
    let res = psql(null, migrationPath);
    assert.equal(res.status, 0, res.stderr);

    res = psql(STUB);
    assert.equal(res.status, 0, res.stderr);
    assert.equal(psql(CALL).stdout.trim(), '2,209715200');
    const aclBefore = psql(`select proacl::text from pg_proc where proname = 'reserve_audio_upload_quota'`).stdout;

    for (let i = 0; i < 2; i += 1) {
      res = psql(null, migrationPath);
      assert.equal(res.status, 0, res.stderr);
      assert.doesNotMatch(res.stderr, /left unchanged/);
    }
    // The finished upload no longer counts, toward the bytes or the 32 limit.
    assert.equal(psql(CALL).stdout.trim(), '1,104857600');
    const def = psql(`select pg_get_functiondef('walkthru.reserve_audio_upload_quota(uuid,uuid,uuid,uuid,text,text,bigint,bigint,text,bigint)'::regprocedure)`).stdout;
    assert.equal(def.split("not in ('expired', 'finalized')").length - 1, 2);
    assert.doesNotMatch(def, /status <> 'expired'/);
    assert.equal(psql(`select proacl::text from pg_proc where proname = 'reserve_audio_upload_quota'`).stdout, aclBefore);
    assert.equal(psql('select count(*) from walkthru.audio_upload_reservations').stdout.trim(), '2');
  } finally {
    spawnSync('pg_ctl', ['-D', data, '-m', 'immediate', 'stop'], { stdio: 'ignore', env });
    rmSync(dir, { recursive: true, force: true });
  }
});
