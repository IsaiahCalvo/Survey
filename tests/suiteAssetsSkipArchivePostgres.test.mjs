// KAL-978: a document in Survey's Archive (user_archived_at) must not show in
// the project file list Walkthru and Plot read. The migration runs against a
// throwaway local Postgres; the text check runs everywhere.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
const migration = join(root, 'supabase/migrations/20261222150000_suite_assets_skip_user_archive.sql');
const walkRows = join(root, 'supabase/migrations/20261228220200_kal_1017_project_walk_rows.sql');
const hasPostgres = ['initdb', 'pg_ctl', 'psql'].every((bin) => spawnSync('which', [bin]).status === 0);
const env = { ...process.env, LC_ALL: 'C', LANG: 'C' };
const PROJECT = '11111111-1111-1111-1111-111111111111';

for (const file of [migration, walkRows]) test(`the project file list leaves out both kinds of archived document (${file.slice(-30)})`, () => {
  const sql = readFileSync(file, 'utf8');
  assert.match(sql, /create or replace function public\.suite_list_project_assets/);
  assert.match(sql, /d\.archived is not true and d\.user_archived_at is null/);
  assert.match(sql, /user_can_access_project\(p_project_id, 'viewer'\)/);
});

test('only open documents come back', { skip: !hasPostgres && 'no local Postgres' }, (t) => {
  const temp = mkdtempSync(join(tmpdir(), 'survey-assets-'));
  const data = join(temp, 'data');
  const socket = join(temp, 'socket');
  const port = 59000 + Math.floor(Math.random() * 3000);
  const psqlArgs = ['-h', socket, '-p', String(port), '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atq'];
  const run = (command, args) => {
    const result = spawnSync(command, args, { cwd: root, encoding: 'utf8', env });
    if (result.status !== 0) throw new Error(`${command} failed\n${result.stdout}\n${result.stderr}`);
    return String(result.stdout || '').trim();
  };
  mkdirSync(socket);
  run('initdb', ['-D', data, '--auth=trust', '--no-locale', '-E', 'UTF8']);
  const started = spawnSync('pg_ctl', ['-D', data, '-l', join(temp, 'pg.log'), '-o', `-F -p ${port} -k ${socket}`, '-w', 'start'], { encoding: 'utf8', timeout: 15000, env });
  t.after(() => {
    spawnSync('pg_ctl', ['-D', data, '-m', 'immediate', 'stop'], { env });
    rmSync(temp, { recursive: true, force: true });
  });
  if (started.status !== 0) {
    t.skip('local Postgres would not start here');
    return;
  }
  run('psql', [...psqlArgs, '-c', `
    create schema auth; create schema plot;
    create function auth.uid() returns uuid language sql as $$ select '${PROJECT}'::uuid $$;
    create function public.user_can_access_project(uuid, text) returns boolean language sql as $$ select true $$;
    create table public.documents (id uuid primary key default gen_random_uuid(), name text, project_id uuid, archived boolean, user_archived_at timestamptz);
    create table public.project_items (id uuid, project_id uuid, archived_at timestamptz, links jsonb);
    create table plot.jobs (id uuid, name text, sheets int, project_id uuid, removed_at timestamptz);
    insert into public.documents (name, project_id, archived, user_archived_at) values
      ('open.pdf', '${PROJECT}', false, null),
      ('never marked.pdf', '${PROJECT}', null, null),
      ('downgraded.pdf', '${PROJECT}', true, null),
      ('in archive.pdf', '${PROJECT}', false, now());`]);
  run('psql', [...psqlArgs, '-f', migration]);
  const answer = JSON.parse(run('psql', [...psqlArgs, '-c', `select public.suite_list_project_assets('${PROJECT}')`]));
  assert.deepEqual(answer.documents.map(({ name }) => name), ['never marked.pdf', 'open.pdf']);

  // KAL-1017: a teammate's walk brings its owner, date and first page along,
  // and one its owner archived stays out.
  const [OWNER, WALK, OLD, FLOOR, PDF, PHOTO, SPOT, PICTURE] = ['2', '3', '4', '5', '6', '7', '8', '9'].map((n) => n.repeat(8) + '-0000-4000-8000-000000000000');
  run('psql', [...psqlArgs, '-c', `
    create schema walkthru;
    create function public.project_event_person_name(uuid) returns text language sql as $$ select 'Ana Reyes'::text $$;
    create table walkthru.walkthroughs (id uuid, name text, owner_id uuid, updated_at timestamptz, archived_at timestamptz, deleted_at timestamptz, page_order jsonb);
    create table walkthru.floors (id uuid, walkthrough_id uuid, active_asset_id uuid, level_index int, created_at timestamptz, deleted_at timestamptz);
    create table walkthru.floor_assets (id uuid default gen_random_uuid(), walkthrough_id uuid, source_asset_id uuid, kind text, format text, original_filename text,
      storage_path text, width int, height int, created_at timestamptz default now(), deleted_at timestamptz);
    create table public.project_walkthroughs (project_id uuid, walkthrough_id uuid);
    insert into walkthru.walkthroughs values ('${WALK}', 'Level 1', '${OWNER}', '2026-12-28T10:00:00Z', null, null),
      ('${OLD}', 'Put away', '${OWNER}', now(), now(), null),
      ('${PHOTO}', 'Lobby photo', '${OWNER}', '2026-12-28T11:00:00Z', null, null);
    insert into public.project_walkthroughs values ('${PROJECT}', '${WALK}'), ('${PROJECT}', '${OLD}'), ('${PROJECT}', '${PHOTO}');
    insert into walkthru.floors values ('${FLOOR}', '${WALK}', '${PDF}', 0, now(), null),
      ('${SPOT}', '${PHOTO}', '${PICTURE}', 0, now(), null);
    insert into walkthru.floor_assets (id, walkthrough_id, kind, format, original_filename, storage_path, width, height) values
      ('${PICTURE}', '${PHOTO}', 'source', 'png', 'lobby.png', 'a/lobby.png', 800, 600);
    update walkthru.walkthroughs set page_order = '[{"assetId":"${PICTURE}","pageIndex":0,"rotation":90}]' where id = '${PHOTO}';
    insert into walkthru.floor_assets (walkthrough_id, source_asset_id, kind, format, original_filename, storage_path, width, height) values
      ('${WALK}', null, 'source', 'pdf', 'plan.pdf', 'a/plan.pdf', null, null),
      ('${WALK}', '${PDF}', 'raster', 'jpeg', 'page-2.jpg', 'a/page-2.jpg', 1280, 828),
      ('${WALK}', '${PDF}', 'raster', 'jpeg', 'first-page.jpg', 'a/first-page.jpg', 1280, 828);`]);
  run('psql', [...psqlArgs, '-f', walkRows]);
  run('psql', [...psqlArgs, '-f', walkRows]);
  const next = JSON.parse(run('psql', [...psqlArgs, '-c', `set timezone='UTC'; select public.suite_list_project_assets('${PROJECT}')`]));
  assert.deepEqual(next.documents.map(({ name }) => name), ['never marked.pdf', 'open.pdf']);
  assert.deepEqual(next.walkthroughs, [{
    id: WALK, name: 'Level 1', owner_id: OWNER, owner_name: 'Ana Reyes', updated_at: '2026-12-28T10:00:00+00:00',
    preview: { path: 'a/first-page.jpg', format: 'jpeg', width: 1280, height: 828, rotation: null },
  }, {
    // A picture plan has no page pictures made from it: it is the page.
    id: PHOTO, name: 'Lobby photo', owner_id: OWNER, owner_name: 'Ana Reyes', updated_at: '2026-12-28T11:00:00+00:00',
    preview: { path: 'a/lobby.png', format: 'png', width: 800, height: 600, rotation: 90 },
  }]);
});
