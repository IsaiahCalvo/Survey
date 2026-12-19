// Walkthru #690 companion migration test: Home's Nodes count leaves out a Node
// on a page the walk deleted (page_order "hidden": true for the plan's current
// file). 1) Static checks on the migration text. 2) Disposable local Postgres:
// skips cleanly without schema walkthru; edits the live node count text in
// place, keeps the archive filter and grants; running it twice changes nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
const migrationName = '20261208150000_walkthru_home_summary_skips_deleted_pages.sql';
const migrationPath = join(root, 'supabase/migrations', migrationName);
const sqlText = readFileSync(migrationPath, 'utf8');

const pgBinDirs = ['/usr/lib/postgresql/17/bin', '/usr/lib/postgresql/16/bin', '/usr/lib/postgresql/15/bin']
  .filter((dir) => existsSync(join(dir, 'initdb')));
const env = { ...process.env, LC_ALL: 'C', LANG: 'C', PATH: [...pgBinDirs, process.env.PATH].join(':') };
const hasPostgres = ['initdb', 'pg_ctl', 'psql'].every(
  (bin) => spawnSync('which', [bin], { env }).status === 0,
);

test('#690 migration: guarded, changes no rows, only rewrites the home summary', () => {
  assert.match(sqlText, /to_regprocedure\(format\('%I\.get_walkthrough_home_summary\(integer,timestamptz,uuid\)'/);
  assert.match(sqlText, /position\(old_count in summary_sql\) = 0/);
  assert.match(sqlText, /position\('hidden_page_nodes' in summary_sql\) > 0/);
  assert.doesNotMatch(sqlText, /\b(delete from|update \w|insert into|truncate|drop)\b/i);
});

const WALK = '10000000-0000-0000-0000-000000000001';
const FLOOR = '10000000-0000-0000-0000-000000000002';
const ASSET = '10000000-0000-0000-0000-000000000003';

// The live RPC's shape (Dec 8 2026), cut to the columns this change touches.
const STUB = `
create schema walkthru;
create table walkthru.walkthroughs (id uuid primary key, updated_at timestamptz default now(), deleted_at timestamptz, archived_at timestamptz, page_order jsonb default '[]');
create table walkthru.floors (id uuid primary key, walkthrough_id uuid, active_asset_id uuid, deleted_at timestamptz);
create table walkthru.nodes (id uuid primary key, walkthrough_id uuid, floor_id uuid, page_index integer, deleted_at timestamptz);
create table walkthru.notes (id uuid primary key, walkthrough_id uuid, deleted_at timestamptz);
create role authenticated nologin;
create function walkthru.get_walkthrough_home_summary(p_limit integer default 51, p_before_updated_at timestamptz default null, p_before_id uuid default null)
returns table (id uuid, nodes_count integer, notes_count integer)
language sql stable set search_path to 'walkthru', 'pg_temp' as $function$
  with visible_walkthroughs as (
    select w.id, w.updated_at
    from walkthru.walkthroughs w
    where w.deleted_at is null
      and w.archived_at is null
  ),
  node_counts as (
    select n.walkthrough_id, count(*)::integer as nodes_count
    from walkthru.nodes n
    join visible_walkthroughs vw on vw.id = n.walkthrough_id
    where n.deleted_at is null
    group by n.walkthrough_id
  ),
  note_counts as (
    select n.walkthrough_id, count(*)::integer as notes_count
    from walkthru.notes n
    join visible_walkthroughs vw on vw.id = n.walkthrough_id
    where n.deleted_at is null
    group by n.walkthrough_id
  )
  select vw.id, coalesce(nc.nodes_count, 0), coalesce(ntc.notes_count, 0)
  from visible_walkthroughs vw
  left join node_counts nc on nc.walkthrough_id = vw.id
  left join note_counts ntc on ntc.walkthrough_id = vw.id;
$function$;
revoke all on function walkthru.get_walkthrough_home_summary(integer, timestamptz, uuid) from public;
grant execute on function walkthru.get_walkthrough_home_summary(integer, timestamptz, uuid) to authenticated;
insert into walkthru.walkthroughs (id) values ('${WALK}');
insert into walkthru.floors (id, walkthrough_id, active_asset_id) values ('${FLOOR}', '${WALK}', '${ASSET}');
insert into walkthru.nodes (id, walkthrough_id, floor_id, page_index) values
  ('10000000-0000-0000-0000-000000000004', '${WALK}', '${FLOOR}', 0),
  ('10000000-0000-0000-0000-000000000005', '${WALK}', '${FLOOR}', 1000002);
insert into walkthru.notes (id, walkthrough_id) values ('10000000-0000-0000-0000-000000000006', '${WALK}');
`;

const order = (blank) => `update walkthru.walkthroughs set page_order = '${JSON.stringify([
  { floorId: FLOOR, assetId: ASSET, pageIndex: 0 },
  { floorId: FLOOR, assetId: ASSET, pageIndex: 1000002, sourcePageIndex: 0, blank: true, ...blank },
])}'::jsonb;`;
const COUNTS = `select nodes_count || ',' || notes_count from walkthru.get_walkthrough_home_summary();`;

test('#690 migration on a disposable Postgres', { skip: !hasPostgres && 'no local Postgres' }, (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'wt690-'));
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
    const aclBefore = psql(`select proacl::text from pg_proc where proname = 'get_walkthrough_home_summary'`).stdout;

    for (let i = 0; i < 2; i += 1) {
      res = psql(null, migrationPath);
      assert.equal(res.status, 0, res.stderr);
      assert.doesNotMatch(res.stderr, /left as it is/);
    }
    assert.equal(psql(COUNTS).stdout.trim(), '2,1');
    psql(order({ hidden: true }));
    assert.equal(psql(COUNTS).stdout.trim(), '1,1');
    // Undo shows the page again.
    psql(order({}));
    assert.equal(psql(COUNTS).stdout.trim(), '2,1');
    // A deleted page of the plan's older file no longer applies.
    psql(order({ hidden: true, assetId: '10000000-0000-0000-0000-000000000099' }));
    assert.equal(psql(COUNTS).stdout.trim(), '2,1');

    const def = psql(`select pg_get_functiondef('walkthru.get_walkthrough_home_summary(integer,timestamptz,uuid)'::regprocedure)`).stdout;
    assert.equal(def.split('hidden_page_nodes').length - 1, 1);
    assert.match(def, /w\.archived_at is null/);
    assert.equal(psql(`select proacl::text from pg_proc where proname = 'get_walkthrough_home_summary'`).stdout, aclBefore);
  } finally {
    spawnSync('pg_ctl', ['-D', data, '-m', 'immediate', 'stop'], { stdio: 'ignore', env });
    rmSync(dir, { recursive: true, force: true });
  }
});
