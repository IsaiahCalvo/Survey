// The Walkthru migrations of KAL-1017 (Dec 28), in a disposable local
// Postgres: all skip cleanly without schema walkthru and can run twice. Marks
// and invites send row notes with keys alone; every Category with no library
// entry gets one, by its owner and exact name, and no existing link changes.
// Walkthru Pro on its own is not held to one Project.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
const read = (file) => readFileSync(join(root, 'supabase/migrations', file), 'utf8');
const notes = read('20261228210000_kal_1017_walk_mark_notes.sql');
const links = read('20261228210100_kal_1017_link_walk_categories.sql');
const guests = read('20261228220000_kal_1017_guest_names.sql');
const projects = read('20261228220100_kal_1017_walkthru_pro_projects.sql');
const pgBinDirs = ['/usr/lib/postgresql/17/bin', '/usr/lib/postgresql/16/bin', '/usr/lib/postgresql/15/bin']
  .filter((dir) => existsSync(join(dir, 'initdb')));
const env = { ...process.env, LC_ALL: 'C', LANG: 'C', PATH: [...pgBinDirs, process.env.PATH].join(':') };
const hasPostgres = ['initdb', 'pg_ctl', 'psql'].every((bin) => spawnSync('which', [bin], { env }).status === 0);

const ANN = '11111111-1111-4111-8111-111111111111';
const BEN = '22222222-2222-4222-8222-222222222222';
const CAL = '55555555-5555-4555-8555-555555555555';
const TABLES = `
  create schema auth; create table auth.users (id uuid primary key);
  insert into auth.users values ('${ANN}'), ('${BEN}');
  create schema walkthru;
  create table walkthru.annotations (id text, walkthrough_id text, version int, body text);
  create table walkthru.walkthrough_shares (id text, walkthrough_id text, invitee_email text);
  create table sent (words text);
  create function public.send_row_notes() returns trigger language plpgsql as $f$
    begin insert into sent values (tg_table_name || ' ' || tg_op || ' ' || array_to_string(tg_argv, ',')); return null; end $f$;
  create table public.library_entries (id uuid primary key, kind text, scope text, name text, created_by uuid,
    removed_at timestamptz, created_at timestamptz default now());
  create table walkthru.node_types (id text primary key, owner_id uuid, walkthrough_id text, name text,
    library_entry_id uuid, deleted_at timestamptz);
  create function refuse() returns trigger language plpgsql as $f$ begin raise exception 'nobody is signed in'; end $f$;`;

test('walk marks and invites send notes, and Categories get their library entry', { skip: !hasPostgres && 'no local Postgres' }, (t) => {
  const temp = mkdtempSync(join(tmpdir(), 'survey-kal1017-'));
  const data = join(temp, 'data');
  const socket = join(temp, 's');
  const port = 59000 + Math.floor(Math.random() * 3000);
  mkdirSync(socket);
  const made = spawnSync('initdb', ['-D', data, '-U', 'postgres', '--auth=trust', '--no-locale', '-E', 'UTF8'], { encoding: 'utf8', env });
  if (made.status !== 0) {
    rmSync(temp, { recursive: true, force: true });
    t.skip(`initdb would not run here: ${String(made.stderr).slice(-200)}`);
    return;
  }
  chmodSync(temp, 0o755);
  const started = spawnSync('pg_ctl', ['-D', data, '-l', join(temp, 'pg.log'), '-o', `-F -p ${port} -k ${socket}`, '-w', 'start'], { encoding: 'utf8', timeout: 15000, env });
  t.after(() => {
    spawnSync('pg_ctl', ['-D', data, '-m', 'immediate', 'stop'], { env });
    rmSync(temp, { recursive: true, force: true });
  });
  assert.equal(started.status, 0, started.stderr);

  const psql = (source) => spawnSync('psql', ['-h', socket, '-p', String(port), '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atq'], { encoding: 'utf8', env, input: source });
  const sql = (source) => {
    const result = psql(source);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };

  // No schema walkthru: both skip, neither fails.
  sql(notes);
  sql(links);
  sql(guests);

  sql(TABLES);
  sql(notes);
  sql(notes);
  sql(`insert into walkthru.annotations values ('m', 'w', 1, 'secret');
    update walkthru.annotations set version = 2;
    insert into walkthru.walkthrough_shares values ('s', 'w', 'ann@example.com');
    update walkthru.walkthrough_shares set walkthrough_id = 'w';
    delete from walkthru.walkthrough_shares;`);
  assert.deepEqual(sql('select words from sent').split('\n'), [
    'annotations INSERT walkthrough,walkthrough_id,id,version',
    'annotations UPDATE walkthrough,walkthrough_id,id,version',
    'walkthrough_shares UPDATE walkthrough,walkthrough_id,id',
    'walkthrough_shares DELETE walkthrough,walkthrough_id,id',
  ]);

  const kept = '33333333-3333-4333-8333-333333333333';
  const removed = '44444444-4444-4444-8444-444444444444';
  sql(`insert into public.library_entries (id, kind, scope, name, created_by, removed_at) values
      ('${kept}', 'category', 'mine', 'Camera', '${ANN}', null),
      ('${removed}', 'category', 'mine', 'Door', '${ANN}', now());
    insert into walkthru.node_types values
      ('has', '${ANN}', null, 'Old name', '${kept}', null),
      ('same', '${ANN}', 'w', 'Camera ', null, null),
      ('door1', '${ANN}', 'w', 'Door', null, null), ('door2', '${ANN}', null, 'Door', null, null),
      ('bens', '${BEN}', null, 'Camera', null, null),
      ('gone', '${BEN}', null, 'Speaker', null, now()), ('blank', '${BEN}', null, ' ', null, null);
    create trigger enforce_row_owner_can_write_walkthrough before update on walkthru.node_types
      for each row execute function refuse();`);
  sql(links);
  sql(links);
  assert.equal(sql(`select string_agg(t.id || '=' || coalesce(case when e.id = '${kept}' then 'kept' else e.name end, 'none'), ' ' order by t.id)
    from walkthru.node_types t left join public.library_entries e on e.id = t.library_entry_id and e.created_by = t.owner_id and e.removed_at is null`),
    'bens=Camera blank=none door1=Door door2=Door gone=none has=kept same=kept');
  // One new Door for Ann and one Camera for Ben, however often it runs.
  assert.equal(sql('select count(*) from public.library_entries'), '4');
  // The rule it stepped round is back.
  assert.notEqual(psql(`update walkthru.node_types set name = 'x' where id = 'has'`).status, 0);

  // A guest comes back with the name they typed, once, a removed person with
  // their own, both with no email, and only to a reader.
  sql(`create schema walkthru_private;
    create function auth.uid() returns uuid language sql as $f$ select '${ANN}'::uuid $f$;
    create function walkthru_private.current_user_can_read_walkthrough(p uuid) returns boolean language sql as $f$ select p = '${kept}'::uuid $f$;
    alter table auth.users add email text, add raw_user_meta_data jsonb;
    update auth.users set email = 'ann@example.com', raw_user_meta_data = '{"name":"Ann"}' where id = '${ANN}';
    create table walkthru.walkthroughs (id uuid, owner_id uuid, organization_id uuid);
    create table walkthru.organization_members (user_id uuid, organization_id uuid, status text);
    create table walkthru.profiles (id uuid, display_name text);
    create table walkthru.walkthrough_guests (user_id uuid, walkthrough_id uuid, display_name text, joined_at timestamptz);
    drop table walkthru.walkthrough_shares;
    create table walkthru.walkthrough_shares (walkthrough_id uuid, invitee_user_id uuid, revoked_at timestamptz);
    insert into auth.users values ('${CAL}', 'cal@example.com', '{}');
    insert into walkthru.walkthrough_shares values ('${kept}', '${CAL}', now());
    insert into walkthru.walkthroughs values ('${kept}', '${ANN}', null), ('${removed}', '${ANN}', null);
    insert into walkthru.walkthrough_guests values
      ('${BEN}', '${kept}', 'Gus', '2026-12-01'), ('${BEN}', '${kept}', 'Gus Guest', '2026-12-02'), ('${ANN}', '${kept}', 'Me again', '2026-12-02');
    create function walkthru.annotation_comment_people(p_walkthrough_id uuid) returns table(user_id uuid, name text, email text)
      language sql as $f$ select null::uuid, null, null $f$;`);
  sql(guests);
  sql(guests);
  assert.deepEqual(sql(`select * from walkthru.annotation_comment_people('${kept}')`).split('\n'), [
    `${ANN}|Ann|ann@example.com`,
    `${BEN}|Gus Guest|`,
    `${CAL}|cal|`,
  ]);
  assert.equal(sql(`select * from walkthru.annotation_comment_people('${removed}')`), '');

  // Walkthru Pro on its own is not held to one Project, and may invite.
  sql(`do $f$ declare r text; begin foreach r in array array['anon', 'authenticated', 'service_role'] loop
      if not exists (select 1 from pg_roles where rolname = r) then execute 'create role ' || r; end if; end loop; end $f$;
    create function get_user_tier(p uuid) returns text language sql as $f$ select 'free' $f$;
    create table public.project_invites (id uuid, project_id uuid);
    alter table public.project_invites enable row level security;
    create policy owner_insert on public.project_invites for insert to authenticated with check (true);
    create policy project_invites_need_paid_plan on public.project_invites as restrictive for insert to authenticated
      with check (get_user_tier(auth.uid()) <> 'free');
    grant usage on schema public, auth to authenticated; grant insert on public.project_invites to authenticated;
    alter table auth.users add raw_app_meta_data jsonb;`);
  sql(projects);
  sql(projects);
  const limit = () => sql(`select get_project_limit('${ANN}')`);
  const invite = () => psql(`set role authenticated; insert into public.project_invites values ('${kept}', '${kept}');`).status === 0;
  for (const plan of [null, '{"account_plan":"free"}', '{"account_plan":"pro"}']) {
    sql(`update auth.users set raw_app_meta_data = ${plan ? `'${plan}'` : 'null'} where id = '${ANN}'`);
    const paid = Boolean(plan?.includes('pro'));
    assert.deepEqual([limit(), invite()], paid ? ['999999', true] : ['1', false], String(plan));
  }
});
