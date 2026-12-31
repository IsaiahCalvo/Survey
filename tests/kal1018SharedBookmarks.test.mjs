// KAL-1018: a Walkthru walk's bookmarks are shared, in a disposable local
// Postgres. The migration skips cleanly without schema walkthru and can run
// twice. People who can edit the walk write its bookmarks, people who can open
// it read them, nobody deletes a row, and a copied walk and "Download my data"
// take them along.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const dir = join(resolve(import.meta.dirname, '..'), 'supabase/migrations');
const read = (file) => readFileSync(join(dir, file), 'utf8');
const NAME = '20261231010000_walkthru_kal_1018_shared_bookmarks.sql';
const migration = read(NAME);
const pgBinDirs = ['/usr/lib/postgresql/17/bin', '/usr/lib/postgresql/16/bin', '/usr/lib/postgresql/15/bin']
  .filter((bin) => existsSync(join(bin, 'initdb')));
const env = { ...process.env, LC_ALL: 'C', LANG: 'C', PATH: [...pgBinDirs, process.env.PATH].join(':') };
const hasPostgres = ['initdb', 'pg_ctl', 'psql'].every((bin) => spawnSync('which', [bin], { env }).status === 0);

const ANN = '11111111-1111-4111-8111-111111111111';
const BEN = '22222222-2222-4222-8222-222222222222';
const WALK = 'aaaaaaaa-0000-4000-8000-000000000001';
const COPY = 'aaaaaaaa-0000-4000-8000-000000000002';
const FLOOR = 'bbbbbbbb-0000-4000-8000-000000000001';
const FLOOR2 = 'bbbbbbbb-0000-4000-8000-000000000002';
const FILE = 'cccccccc-0000-4000-8000-000000000001';
const FILE2 = 'cccccccc-0000-4000-8000-000000000002';

// Ann edits the walk, Ben may only look at it.
const TABLES = `
  create role anon; create role authenticated; create role service_role;
  create schema auth; create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('test.person', true), '')::uuid $f$;
  grant usage on schema auth to authenticated;
  insert into auth.users values ('${ANN}'), ('${BEN}');
  create schema walkthru; create schema walkthru_private;
  grant usage on schema walkthru, walkthru_private to authenticated;
  create table walkthru.walkthroughs (id uuid primary key, locked boolean not null default false);
  insert into walkthru.walkthroughs values ('${WALK}'), ('${COPY}');
  create table walkthru.page_locations (walkthrough_id uuid);
  create table sent (words text);
  create function public.send_row_notes() returns trigger language plpgsql security definer as $f$
    begin insert into public.sent values (tg_table_name || ' ' || tg_op || ' ' || array_to_string(tg_argv, ',')); return null; end $f$;
  create function walkthru_private.current_user_can_write_walkthrough(walk uuid) returns boolean language sql stable as $f$ select auth.uid() = '${ANN}' $f$;
  create function walkthru_private.current_user_can_read_walkthrough(walk uuid) returns boolean language sql stable as $f$ select auth.uid() is not null $f$;
  create function walkthru_private.refuse_locked_walkthrough_change() returns trigger language plpgsql security definer as $f$
    begin
      if exists (select 1 from walkthru.walkthroughs w where w.id = new.walkthrough_id and w.locked) then
        raise exception 'This document is locked.' using errcode = '42501';
      end if;
      return new;
    end $f$;
  create function walkthru_private.duplicate_walkthrough_internal(p_source_walkthrough_id uuid, p_plan jsonb) returns void language plpgsql as $f$
declare
  v_place record;
  v_new_id uuid := '${COPY}';
  v_floors jsonb := p_plan -> 'floors';
  v_assets jsonb := p_plan -> 'assets';
begin
  for v_place in
    select * from walkthru.page_locations p
  loop
    null;
  end loop;
end $f$;`;

test('a walk\'s bookmarks are shared by the people on it', { skip: !hasPostgres && 'no local Postgres' }, (t) => {
  const temp = mkdtempSync(join(tmpdir(), 'survey-kal1018-'));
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
  const as = (user, source) => `begin; set local test.person = '${user}'; set local role authenticated; ${source}; commit;`;
  const put = (id, name, more = '') => `insert into walkthru.walkthrough_bookmarks
    (walkthrough_id, bookmark_id, kind, name, parent_id, place, floor_id, page_index, page_number, deleted)
    values ('${WALK}', '${id}', 'bookmark', '${name}', null, 0, '${FLOOR}', 0, 1, false) ${more}`;

  // No schema walkthru: it skips.
  sql(migration);
  sql(TABLES);
  sql(read('20261228235000_kal_1017_export_walk_rows.sql'));
  sql(migration);
  sql(migration);

  sql(as(ANN, put('a', 'Lobby')));
  // The app's save: a new row, or the same one changed.
  sql(as(ANN, put('a', 'Main lobby', 'on conflict (walkthrough_id, bookmark_id) do update set walkthrough_id = excluded.walkthrough_id, bookmark_id = excluded.bookmark_id, name = excluded.name, deleted = excluded.deleted')));
  assert.equal(sql(`select name, updated_by from walkthru.walkthrough_bookmarks`), `Main lobby|${ANN}`);
  assert.equal(sql('select distinct words from sent order by words'),
    'walkthrough_bookmarks INSERT walkthrough,walkthrough_id,bookmark_id\nwalkthrough_bookmarks UPDATE walkthrough,walkthrough_id,bookmark_id');

  // Ben reads them and changes nothing.
  assert.equal(sql(as(BEN, 'select name from walkthru.walkthrough_bookmarks')), 'Main lobby');
  assert.match(psql(as(BEN, put('b', 'Mine'))).stderr, /row-level security/);
  sql(as(BEN, `update walkthru.walkthrough_bookmarks set name = 'Hacked'`));
  assert.equal(sql('select name from walkthru.walkthrough_bookmarks'), 'Main lobby');
  // A row is never taken away, only marked, so it cannot come back from a file.
  assert.match(psql(as(ANN, 'delete from walkthru.walkthrough_bookmarks')).stderr, /permission denied/);
  assert.match(psql('set role anon; select * from walkthru.walkthrough_bookmarks').stderr, /permission denied/);

  sql(`insert into walkthru.walkthrough_bookmarks (walkthrough_id, bookmark_id, kind, name) values ('${WALK}', 'file:${FILE}', 'file', '${FILE}')`);
  sql(`select walkthru_private.duplicate_walkthrough_internal('${WALK}', '${JSON.stringify({ floors: { [FLOOR]: FLOOR2 }, assets: { [FILE]: { id: FILE2 } } })}')`);
  assert.equal(sql(`select bookmark_id, name, floor_id from walkthru.walkthrough_bookmarks where walkthrough_id = '${COPY}' order by bookmark_id`),
    `a|Main lobby|${FLOOR2}\nfile:${FILE2}|${FILE2}|`);

  sql(`update walkthru.walkthroughs set locked = true where id = '${WALK}'`);
  assert.match(psql(as(ANN, put('c', 'Late'))).stderr, /This document is locked/);
  assert.match(sql(`select pg_get_functiondef('public.account_export_walkthru_rows(uuid)'::regprocedure)`), /'walkthrough_bookmarks', 'updated_by', true/);
});

test('the newest copy function still has the place the bookmarks go in', () => {
  const newest = readdirSync(dir).filter((file) => file < NAME).sort().reverse().map(read)
    .find((text) => /create or replace function walkthru_private\.duplicate_walkthrough_internal/i.test(text));
  assert.ok(newest.includes('  for v_place in\n    select * from walkthru.page_locations p'));
});
