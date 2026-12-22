// KAL-980 migration tests: Walkthru's faster access checks and Home list let
// in exactly the people the old ones did, and open_floor_file gives a file
// only to someone who may read it. Runs on a disposable local Postgres, with
// the old functions kept in tests/fixtures/kal980-walkthru-access-before.sql.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
const accessPath = join(root, 'supabase/migrations/20261222130000_kal_980_walkthru_access_and_home.sql');
const openPath = join(root, 'supabase/migrations/20261222131000_kal_980_open_floor_file.sql');
const homePath = join(root, 'supabase/migrations/20261222160000_kal_982_walkthru_home_list.sql');
const beforePath = join(root, 'tests/fixtures/kal980-walkthru-access-before.sql');

const pgBinDirs = ['/usr/lib/postgresql/17/bin', '/usr/lib/postgresql/16/bin', '/usr/lib/postgresql/15/bin']
  .filter((dir) => existsSync(join(dir, 'initdb')));
const env = { ...process.env, LC_ALL: 'C', LANG: 'C', PATH: [...pgBinDirs, process.env.PATH].join(':') };
const hasPostgres = ['initdb', 'pg_ctl', 'psql'].every(
  (bin) => spawnSync('which', [bin], { env }).status === 0,
);

test('KAL-980 and KAL-982 migrations change no rows and drop nothing', () => {
  for (const path of [accessPath, openPath, homePath]) {
    const text = readFileSync(path, 'utf8');
    assert.doesNotMatch(text, /\b(delete from|update \w+\.|insert into|truncate|drop)\b/i);
    assert.match(text, /to_regprocedure/);
  }
});

const PEOPLE = ['owner', 'member', 'removed', 'viewer', 'editor', 'byemail', 'unconfirmed', 'late', 'revoked', 'guest', 'lateguest', 'stranger'];
const id = (n) => `10000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const person = (name) => id(PEOPLE.indexOf(name) + 1);
const WALKS = { mine: id(101), company: id(102), deleted: id(103), pending: id(104), left: id(105), archived: id(106) };
const ORG = id(201);

const STUB = `
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth; create schema walkthru; create schema walkthru_private;
grant usage on schema auth, walkthru to anon, authenticated, service_role;
grant usage on schema walkthru_private to authenticated, service_role;
create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz);
create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt() ->> 'sub')::uuid $$;
create table walkthru.walkthroughs (id uuid primary key, owner_id uuid, organization_id uuid, name text, address text, status text default 'draft', updated_at timestamptz default now(), deleted_at timestamptz, archived_at timestamptz, page_order jsonb default '[]');
create table walkthru.floors (id uuid primary key, walkthrough_id uuid, level_index integer, active_asset_id uuid, created_at timestamptz default now(), deleted_at timestamptz);
create table walkthru.floor_assets (id uuid primary key, walkthrough_id uuid, floor_id uuid, kind text, format text, storage_path text, original_filename text, width integer, height integer, source_asset_id uuid, created_at timestamptz default now(), deleted_at timestamptz);
create table walkthru.nodes (id uuid primary key default gen_random_uuid(), walkthrough_id uuid, floor_id uuid, page_index integer default 0, deleted_at timestamptz);
create table walkthru.notes (id uuid primary key default gen_random_uuid(), walkthrough_id uuid, deleted_at timestamptz);
create table walkthru.media_assets (id uuid primary key default gen_random_uuid(), walkthrough_id uuid, kind text, duration_ms integer, deleted_at timestamptz);
create table walkthru.audio_recordings (id uuid primary key default gen_random_uuid(), walkthrough_id uuid, duration_ms integer, ended_at timestamptz, deleted_at timestamptz);
create table walkthru.organization_members (organization_id uuid, user_id uuid, role text, status text);
create table walkthru.walkthrough_shares (walkthrough_id uuid, invitee_user_id uuid, invitee_email text, role text, revoked_at timestamptz, expires_at timestamptz);
create table walkthru.walkthrough_guest_links (id uuid primary key, walkthrough_id uuid, revoked_at timestamptz, expires_at timestamptz);
create table walkthru.walkthrough_guests (link_id uuid, walkthrough_id uuid, user_id uuid);
create table walkthru_private.walkthrough_upload_scaffolds (walkthrough_id uuid, actor_id uuid, status text);
create table walkthru.r2_test (ready boolean, room boolean, reserved bigint);
insert into walkthru.r2_test values (true, true, 0);
create function walkthru.r2_read_status(p_paths text[]) returns table(path text, storage_etag text, storage_size bigint, copy_ready boolean, copy_claimed boolean)
  language sql stable security definer as $$ select unnest(p_paths), 'e', 1::bigint, (select ready from walkthru.r2_test), false $$;
create function walkthru.r2_reserve(p_class_a bigint, p_class_b bigint) returns boolean language plpgsql security definer as $$
  begin
    if not (select room from walkthru.r2_test) then return false; end if;
    update walkthru.r2_test set reserved = reserved + p_class_b; return true;
  end $$;
revoke execute on function walkthru.r2_read_status(text[]), walkthru.r2_reserve(bigint, bigint) from public;
`;

const POLICIES = `
grant select on all tables in schema walkthru to authenticated;
revoke all on function walkthru.get_walkthrough_home_summary(integer, timestamptz, uuid) from public;
grant execute on function walkthru.get_walkthrough_home_summary(integer, timestamptz, uuid) to authenticated;
alter table walkthru.walkthroughs enable row level security;
create policy walkthroughs_canonical_read on walkthru.walkthroughs for select to authenticated using (walkthru_private.current_user_can_read_walkthrough(id));
${['floors', 'floor_assets', 'nodes', 'notes', 'media_assets', 'audio_recordings'].map((table) => `
alter table walkthru.${table} enable row level security;
create policy ${table}_canonical_read on walkthru.${table} for select to authenticated
  using (walkthru_private.current_user_can_write_walkthrough(walkthrough_id) or walkthru_private.current_user_can_read_walkthrough(walkthrough_id));`).join('')}
`;

const walkRows = Object.values(WALKS).map((walk, n) => `
insert into walkthru.floors (id, walkthrough_id, level_index, active_asset_id) values ('${id(300 + n)}', '${walk}', 0, '${id(400 + n)}');
insert into walkthru.floor_assets (id, walkthrough_id, floor_id, kind, format, storage_path, original_filename, width, height, source_asset_id) values
  ('${id(400 + n)}', '${walk}', '${id(300 + n)}', 'source', 'pdf', 'w${n}/plan.pdf', 'plan.pdf', 10, 20, null),
  ('${id(500 + n)}', '${walk}', '${id(300 + n)}', 'raster', 'jpeg', 'w${n}/first-page.jpg', 'first-page.jpg', 10, 20, '${id(400 + n)}');
insert into walkthru.nodes (walkthrough_id, floor_id) select '${walk}', '${id(300 + n)}' from generate_series(1, ${n + 2});
insert into walkthru.notes (walkthrough_id) values ('${walk}');
insert into walkthru.media_assets (walkthrough_id, kind, duration_ms) values ('${walk}', 'photo', null), ('${walk}', 'audio', 500);
insert into walkthru.audio_recordings (walkthrough_id, duration_ms, ended_at) values ('${walk}', 1000, now());`).join('');

const shareRows = [WALKS.mine, WALKS.deleted, WALKS.pending].map((walk, n) => `
insert into walkthru.walkthrough_shares values
  ('${walk}', '${person('viewer')}', 'viewer@example.com', 'viewer', null, null),
  ('${walk}', '${person('editor')}', 'editor@example.com', 'editor', null, null),
  ('${walk}', null, 'ByEmail@Example.com', 'editor', null, now() + interval '1 day'),
  ('${walk}', null, 'unconfirmed@example.com', 'viewer', null, now() + interval '1 day'),
  ('${walk}', null, 'late@example.com', 'viewer', null, now() - interval '1 day'),
  ('${walk}', '${person('revoked')}', 'revoked@example.com', 'editor', now(), null);
insert into walkthru.walkthrough_guest_links values
  ('${id(600 + n)}', '${walk}', null, now() + interval '1 day'), ('${id(610 + n)}', '${walk}', null, now() - interval '1 day');
insert into walkthru.walkthrough_guests values
  ('${id(600 + n)}', '${walk}', '${person('guest')}'), ('${id(610 + n)}', '${walk}', '${person('lateguest')}');`).join('');

const ROWS = `
insert into auth.users values ${PEOPLE.map((name) => `('${person(name)}', '${name}@example.com', ${name === 'unconfirmed' ? 'null' : 'now()'})`).join(', ')};
insert into walkthru.walkthroughs (id, owner_id, organization_id, name, updated_at, deleted_at, archived_at) values
  ('${WALKS.mine}', '${person('owner')}', null, 'mine', now(), null, null),
  ('${WALKS.company}', '${person('removed')}', '${ORG}', 'company', now() - interval '1 hour', null, null),
  ('${WALKS.deleted}', '${person('owner')}', null, 'deleted', now(), now(), null),
  ('${WALKS.pending}', '${person('owner')}', null, 'pending', now() - interval '2 hours', null, null),
  ('${WALKS.left}', '${person('stranger')}', null, 'left', now() - interval '3 hours', null, null),
  ('${WALKS.archived}', '${person('owner')}', null, 'archived', now() - interval '4 hours', null, now());
insert into walkthru.organization_members values ('${ORG}', '${person('member')}', 'member', 'active'), ('${ORG}', '${person('removed')}', 'member', 'removed');
insert into walkthru_private.walkthrough_upload_scaffolds values ('${WALKS.pending}', '${person('owner')}', 'pending');
${walkRows}
${shareRows}
`;

const as = (name, sql) => `begin; set local role ${name === 'nobody' ? 'anon' : 'authenticated'};
set local "request.jwt.claims" = '${name === 'nobody' ? '' : JSON.stringify({ sub: person(name), email: `${name}@example.com` })}';
${sql} commit;`;

const ANSWERS = `
select 'check', w, walkthru_private.current_user_can_read_walkthrough(w), walkthru_private.current_user_can_write_walkthrough(w),
  walkthru_private.current_user_has_active_walkthrough_share(w), walkthru_private.user_has_live_guest_grant(auth.uid(), w)
  from unnest('{${[...Object.values(WALKS), id(999)].join(',')}}'::uuid[]) w order by w;
select 'home', h.* from walkthru.get_walkthrough_home_summary() h;
select 'page', h.id from walkthru.get_walkthrough_home_summary(1, now() - interval '30 minutes', '${id(0)}') h;
select 'rows', (select count(*) from walkthru.nodes), (select count(*) from walkthru.floor_assets);
`;

// The shared suite keeps the tables in walkthru and walkthru_private; Walkthru
// on its own keeps them in public and private.
for (const [main, helper] of [['walkthru', 'walkthru_private'], ['public', 'private']])
test(`KAL-980 migrations on a disposable Postgres, tables in ${main}`, { skip: !hasPostgres && 'no local Postgres' }, (t) => {
  const here = (sql) => sql.replaceAll('walkthru_private', helper).replace(/\bwalkthru\b/g, main).replace('create schema public;', '');
  const dir = mkdtempSync(join(tmpdir(), 'kal980-'));
  const data = join(dir, 'data');
  const port = String(56000 + Math.floor(Math.random() * 2000));
  const run = (bin, args) => spawnSync(bin, args, { env, encoding: 'utf8' });
  const psql = (sql, file) => run('psql', [
    '-h', dir, '-p', port, '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-tAq',
    ...(file ? ['-1', '-f', file] : ['-c', here(sql)]),
  ]);
  const ok = (result) => { assert.equal(result.status, 0, result.stderr); return result; };
  const answers = () => Object.fromEntries(PEOPLE.map((name) => [name, ok(psql(as(name, ANSWERS))).stdout.trim()]));
  const open = (name, asset, firstPage) => ok(psql(as(name, `select * from walkthru.open_floor_file('${asset}', ${firstPage});`))).stdout.trim();
  try {
    const made = run('initdb', ['-D', data, '-U', 'postgres', '--auth=trust', '--no-locale', '-E', 'UTF8']);
    if (made.status !== 0) {
      // initdb refuses to run as root, as on some cloud machines.
      t.skip(`initdb would not run here: ${String(made.stderr).slice(-200)}`);
      return;
    }
    // -l: the server must not hold this process's output pipe open.
    ok(run('pg_ctl', ['-D', data, '-l', join(dir, 'log'), '-o', `-p ${port} -k ${dir} -c listen_addresses=''`, '-w', 'start']));

    // No schema walkthru: both skip.
    ok(psql(null, accessPath));
    ok(psql(null, openPath));
    ok(psql(null, homePath));

    ok(psql(`${STUB} set check_function_bodies = off;`));
    ok(psql(readFileSync(beforePath, 'utf8')));
    ok(psql(POLICIES));
    ok(psql(ROWS));
    const before = answers();
    // The rules themselves, so a test that compares two blanks can't pass.
    const homes = (all, name) => all[name].split('\n').filter((line) => line.startsWith('home|')).map((line) => line.split('|')[2]);
    assert.deepEqual(homes(before, 'owner'), ['mine', 'pending']);
    assert.deepEqual(homes(before, 'member'), ['company']);
    for (const name of ['viewer', 'editor', 'byemail', 'guest']) assert.deepEqual(homes(before, name), ['mine'], name);
    for (const name of ['removed', 'unconfirmed', 'late', 'revoked', 'lateguest']) assert.deepEqual(homes(before, name), [], name);

    // A rule that is not the one this file was written from stays as it is.
    ok(psql(`begin; create or replace function walkthru_private.user_has_live_guest_grant(p_user_id uuid, p_walkthrough_id uuid) returns boolean
      language sql stable security definer as 'select false'; commit;`));
    const refused = ok(psql(null, accessPath));
    assert.match(refused.stderr, /user_has_live_guest_grant changed since/);
    assert.equal(psql(`select to_regprocedure('walkthru_private.walkthrough_home_summary(integer,timestamptz,uuid)') is null`).stdout.trim(), 't');
    ok(psql(`drop policy walkthroughs_canonical_read on walkthru.walkthroughs`));
    ok(psql(readFileSync(beforePath, 'utf8')));
    ok(psql(`create policy walkthroughs_canonical_read on walkthru.walkthroughs for select to authenticated using (walkthru_private.current_user_can_read_walkthrough(id))`));

    for (let i = 0; i < 2; i += 1) {
      const applied = ok(psql(null, accessPath));
      assert.doesNotMatch(applied.stderr, /left schema/);
      ok(psql(null, openPath));
    }
    assert.deepEqual(answers(), before);
    assert.equal(psql(`select l.lanname from pg_proc p join pg_language l on l.oid = p.prolang where p.proname = 'user_can_read_walkthrough'`).stdout.trim(), 'plpgsql');
    // Nobody signed out can call it, and the helper that lists walks is not callable at all.
    assert.notEqual(psql(as('nobody', 'select * from walkthru.get_walkthrough_home_summary();')).status, 0);
    assert.notEqual(psql(as('owner', 'select walkthru_private.current_user_walkthrough_candidates();')).status, 0);

    // KAL-982: the lighter Home list gives the same answers, with deleted
    // pages (#690) in the walks: one of the current file, one of an older
    // file, ids in capitals, and a page list that is not a list.
    const page = (floor, asset, index, hidden) => ({ floorId: floor, assetId: asset, pageIndex: index, ...(hidden ? { hidden: true } : {}) });
    const setPages = (walk, pages) => ok(psql(`update walkthru.walkthroughs set page_order = '${JSON.stringify(pages)}' where id = '${walk}'`));
    ok(psql(`update walkthru.nodes n set page_index = o.rn % 3 from (select id, row_number() over (partition by walkthrough_id order by id) rn from walkthru.nodes) o where o.id = n.id`));
    const nodesOf = (all, name, walk) => Number(all[name].split('\n').find((line) => line.startsWith(`home|${walk}|`)).split('|')[8]);
    const shown = nodesOf(answers(), 'member', WALKS.company);
    setPages(WALKS.mine, [page(id(300), id(400), 0, true), page(id(300), id(999), 1, true)]);
    setPages(WALKS.company, [page(id(301).toUpperCase(), id(401).toUpperCase(), 1, true), page(id(301), id(401), 2, false)]);
    setPages(WALKS.pending, { hidden: true });
    const withDeletedPages = answers();
    assert.ok(nodesOf(withDeletedPages, 'member', WALKS.company) < shown, 'a deleted page is left out of the count');

    // A list someone changed by hand stays as it is.
    ok(psql(`create table walkthru.kept as select pg_get_functiondef(to_regprocedure('walkthru_private.walkthrough_home_summary(integer,timestamptz,uuid)')) as sql`));
    ok(psql(`do $x$ begin execute replace((select sql from walkthru.kept), 'cross join lateral', 'cross  join lateral'); end $x$`));
    assert.match(ok(psql(null, homePath)).stderr, /KAL-982 left schema \S+ alone/);
    ok(psql(`do $x$ begin execute (select sql from walkthru.kept); end $x$`));

    const grants = `select proacl, prosecdef, provolatile, array_to_string(proconfig, ' ') like '%search_path%' from pg_proc where proname = 'walkthrough_home_summary'`;
    const mayCall = psql(grants).stdout;
    for (let i = 0; i < 2; i += 1) assert.doesNotMatch(ok(psql(null, homePath)).stderr, /left schema/);
    assert.equal(psql(`select l.lanname || (p.prosrc like '%hidden_pages as materialized%') from pg_proc p join pg_language l on l.oid = p.prolang where p.proname = 'walkthrough_home_summary'`).stdout.trim(), 'plpgsqltrue');
    assert.equal(psql(grants).stdout, mayCall);
    assert.deepEqual(answers(), withDeletedPages);
    // Seven calls on one connection: the kept plan must not change the answer.
    const seven = ok(psql(as('owner', 'select count(*), sum(h.nodes_count) from walkthru.get_walkthrough_home_summary() h;'.repeat(7)))).stdout.trim().split('\n');
    assert.equal(new Set(seven).size, 1);
    assert.equal(seven.length, 7);
    assert.notEqual(psql(as('nobody', 'select * from walkthru_private.walkthrough_home_summary();')).status, 0);

    // One call opens a file for the people who may read its walk.
    const plan = id(400);
    for (const name of ['owner', 'viewer', 'editor', 'byemail', 'guest']) {
      assert.equal(open(name, plan, true), 'w0/first-page.jpg|first-page.jpg|jpeg|t', name);
      assert.equal(open(name, plan, false), 'w0/plan.pdf|plan.pdf|pdf|t', name);
    }
    for (const name of ['member', 'removed', 'unconfirmed', 'late', 'revoked', 'lateguest', 'stranger']) {
      assert.equal(open(name, plan, true) + open(name, plan, false), '', name);
    }
    assert.equal(open('owner', id(402), false), '', 'a deleted walk');
    assert.equal(open('viewer', id(403), false), '', 'an upload still under way');
    assert.notEqual(psql(as('nobody', `select * from walkthru.open_floor_file('${plan}', true);`)).status, 0);
    assert.equal(psql('select reserved from walkthru.r2_test').stdout.trim(), '20');
    // No current copy reserves nothing; no room left says not ready.
    ok(psql('update walkthru.r2_test set ready = false'));
    assert.match(open('owner', plan, true), /\|f$/);
    assert.equal(psql('select reserved from walkthru.r2_test').stdout.trim(), '20');
    ok(psql('update walkthru.r2_test set ready = true, room = false'));
    assert.match(open('owner', plan, true), /\|f$/);
  } finally {
    spawnSync('pg_ctl', ['-D', data, '-m', 'immediate', 'stop'], { stdio: 'ignore', env });
    rmSync(dir, { recursive: true, force: true });
  }
});
