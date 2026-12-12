// KAL-925 / #2492 project walk files migration (20261212120000): in a
// disposable local Postgres, the file skips cleanly without schema walkthru;
// over a small copy of the real tables it runs twice, lets the editor and the
// viewer of a Project read the files of the walk linked to it, and nobody
// else: not a stranger, not a removed member, not the files of a walk that is
// not linked, deleted, or on a deleted floor, and not other kinds of file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
const sqlText = readFileSync(
  join(root, 'supabase/migrations/20261212120000_kal_925_project_walk_files.sql'),
  'utf8',
);
const pgBinDirs = ['/usr/lib/postgresql/17/bin', '/usr/lib/postgresql/16/bin', '/usr/lib/postgresql/15/bin']
  .filter((dir) => existsSync(join(dir, 'initdb')));
const env = { ...process.env, LC_ALL: 'C', LANG: 'C', PATH: [...pgBinDirs, process.env.PATH].join(':') };
const hasPostgres = ['initdb', 'pg_ctl', 'psql'].every((bin) => spawnSync('which', [bin], { env }).status === 0);

test('migration text: guarded, one transaction, read only, project members only', () => {
  const code = sqlText.replace(/--[^\n]*/g, '');
  assert.match(code, /to_regnamespace\('walkthru'\)\s+is\s+null/i);
  assert.match(code, /^\s*begin\s*;/im);
  assert.match(code, /^\s*commit\s*;/im);
  assert.match(code, /for select to authenticated/i);
  assert.doesNotMatch(code, /for (insert|update|delete|all)\b/i);
  assert.match(code, /public\.user_can_access_project\(pw\.project_id, 'viewer'\)/);
  assert.match(code, /revoke all on function [^']+ from public, anon/i);
  assert.doesNotMatch(code, /\bdrop policy if exists walkthrough_assets_(shared|owner)/i);
});

test('project members read the linked walk\'s files in local Postgres', { skip: !hasPostgres && 'no local Postgres' }, async (t) => {
  const temp = mkdtempSync(join(tmpdir(), 'survey-k925-'));
  const data = join(temp, 'data');
  const socket = join(temp, 's');
  const port = 59000 + Math.floor(Math.random() * 3000);
  const psqlArgs = ['-h', socket, '-p', String(port), '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atq'];
  const run = (command, args, input) => {
    const result = spawnSync(command, args, { cwd: root, encoding: 'utf8', env, input });
    if (result.status !== 0) throw new Error(`${command} failed (${result.status})\n${result.stdout}\n${result.stderr}`);
    return String(result.stdout || '').trim();
  };
  const sql = (source) => run('psql', [...psqlArgs, '-f', '-'], source);
  run('mkdir', ['-p', socket]);
  const made = spawnSync('initdb', ['-D', data, '--auth=trust', '--no-locale', '-E', 'UTF8'], { encoding: 'utf8', env });
  if (made.status !== 0) {
    rmSync(temp, { recursive: true, force: true });
    t.skip(`initdb would not run here: ${String(made.stderr).slice(-200)}`);
    return;
  }
  chmodSync(temp, 0o755);
  const started = spawnSync('pg_ctl', ['-D', data, '-l', join(temp, 'pg.log'), '-o', `-F -p ${port} -k ${socket}`, '-w', 'start'], { encoding: 'utf8', timeout: 15000, env });
  if (started.status !== 0) {
    rmSync(temp, { recursive: true, force: true });
    t.skip('local Postgres would not start here');
    return;
  }
  t.after(() => {
    spawnSync('pg_ctl', ['-D', data, '-m', 'immediate', 'stop'], { stdio: 'ignore', env });
    rmSync(temp, { recursive: true, force: true });
  });

  // Without schema walkthru the file does nothing and does not fail.
  sql(sqlText);
  assert.equal(sql("select to_regnamespace('walkthru') is null;"), 't');

  const OWNER = '11111111-1111-4111-8111-111111111111';
  const EDITOR = '11111111-1111-4111-8111-111111111112';
  const VIEWER = '11111111-1111-4111-8111-111111111113';
  const STRANGER = '11111111-1111-4111-8111-111111111114';
  const REMOVED = '11111111-1111-4111-8111-111111111115';
  const PROJECT = '22222222-2222-4222-8222-222222222221';
  const WALK = '33333333-3333-4333-8333-333333333331';
  const LOOSE_WALK = '33333333-3333-4333-8333-333333333332';
  const GONE_WALK = '33333333-3333-4333-8333-333333333333';
  const FLOOR = '44444444-4444-4444-8444-444444444441';
  const GONE_FLOOR = '44444444-4444-4444-8444-444444444442';
  const LOOSE_FLOOR = '44444444-4444-4444-8444-444444444443';
  sql(`
    CREATE ROLE anon NOLOGIN;
    CREATE ROLE authenticated NOLOGIN;
    CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    GRANT USAGE ON SCHEMA auth TO authenticated;

    CREATE TABLE public.projects (id uuid PRIMARY KEY, user_id uuid NOT NULL);
    CREATE TABLE public.project_collaborators (project_id uuid, user_id uuid, role text, status text);
    -- The real rule's shape: owner, else an active collaborator with the role.
    CREATE FUNCTION public.user_can_access_project(proj_id uuid, required_role text DEFAULT 'viewer')
      RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
      DECLARE owner_id uuid; user_role text;
      BEGIN
        SELECT user_id INTO owner_id FROM public.projects WHERE id = proj_id;
        IF owner_id IS NULL THEN RETURN false; END IF;
        IF owner_id = auth.uid() THEN RETURN true; END IF;
        SELECT role INTO user_role FROM public.project_collaborators
         WHERE project_id = proj_id AND user_id = auth.uid() AND status = 'active';
        IF user_role IS NULL THEN RETURN false; END IF;
        RETURN CASE required_role
          WHEN 'viewer' THEN user_role IN ('viewer', 'commenter', 'editor', 'owner')
          WHEN 'editor' THEN user_role IN ('editor', 'owner')
          ELSE false END;
      END $$;
    GRANT EXECUTE ON FUNCTION public.user_can_access_project(uuid, text) TO authenticated;

    CREATE SCHEMA walkthru;
    CREATE SCHEMA walkthru_private;
    GRANT USAGE ON SCHEMA walkthru_private TO authenticated;
    CREATE TABLE walkthru.walkthroughs (id uuid PRIMARY KEY, owner_id uuid NOT NULL, deleted_at timestamptz);
    CREATE TABLE walkthru.floors (id uuid PRIMARY KEY, walkthrough_id uuid NOT NULL, deleted_at timestamptz);
    CREATE TABLE walkthru.floor_assets (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), walkthrough_id uuid, floor_id uuid, storage_path text, deleted_at timestamptz);
    CREATE TABLE walkthru.media_assets (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), walkthrough_id uuid, storage_path text, deleted_at timestamptz);
    CREATE TABLE walkthru.audio_recordings (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), walkthrough_id uuid, storage_path text, deleted_at timestamptz);
    CREATE TABLE walkthru.transcripts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), walkthrough_id uuid, storage_path text, deleted_at timestamptz);
    CREATE TABLE walkthru.node_types (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), walkthrough_id uuid, icon_storage_path text, deleted_at timestamptz);
    CREATE TABLE public.project_walkthroughs (project_id uuid, walkthrough_id uuid, PRIMARY KEY (project_id, walkthrough_id));

    CREATE SCHEMA storage;
    GRANT USAGE ON SCHEMA storage TO authenticated;
    CREATE TABLE storage.objects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text, name text);
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
    GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects TO authenticated;

    INSERT INTO public.projects VALUES ('${PROJECT}', '${OWNER}');
    INSERT INTO public.project_collaborators VALUES
      ('${PROJECT}', '${EDITOR}', 'editor', 'active'),
      ('${PROJECT}', '${VIEWER}', 'viewer', 'active'),
      ('${PROJECT}', '${REMOVED}', 'editor', 'removed');
    INSERT INTO walkthru.walkthroughs VALUES
      ('${WALK}', '${OWNER}', null), ('${LOOSE_WALK}', '${OWNER}', null), ('${GONE_WALK}', '${OWNER}', now());
    INSERT INTO walkthru.floors VALUES
      ('${FLOOR}', '${WALK}', null), ('${GONE_FLOOR}', '${WALK}', now()), ('${LOOSE_FLOOR}', '${LOOSE_WALK}', null);
    INSERT INTO public.project_walkthroughs VALUES ('${PROJECT}', '${WALK}'), ('${PROJECT}', '${GONE_WALK}');
    INSERT INTO walkthru.floor_assets (walkthrough_id, floor_id, storage_path, deleted_at) VALUES
      ('${WALK}', '${FLOOR}', 'o/w/plan.pdf', null),
      ('${WALK}', '${GONE_FLOOR}', 'o/w/old-floor.pdf', null),
      ('${LOOSE_WALK}', '${LOOSE_FLOOR}', 'o/loose/plan.pdf', null);
    INSERT INTO walkthru.media_assets (walkthrough_id, storage_path, deleted_at) VALUES
      ('${WALK}', 'o/w/photo.jpg', null),
      ('${WALK}', 'o/w/deleted-photo.jpg', now()),
      ('${GONE_WALK}', 'o/gone/photo.jpg', null);
    INSERT INTO walkthru.audio_recordings (walkthrough_id, storage_path) VALUES ('${WALK}', 'o/w/clip.webm');
    INSERT INTO walkthru.transcripts (walkthrough_id, storage_path) VALUES ('${WALK}', 'o/w/clip.json');
    INSERT INTO walkthru.node_types (walkthrough_id, icon_storage_path) VALUES ('${WALK}', 'o/w/icon.png');
    INSERT INTO storage.objects (bucket_id, name) VALUES
      ('walkthrough-assets', 'o/w/plan.pdf'),
      ('walkthrough-assets', 'o/w/old-floor.pdf'),
      ('walkthrough-assets', 'o/loose/plan.pdf'),
      ('walkthrough-assets', 'o/w/photo.jpg'),
      ('walkthrough-assets', 'o/w/deleted-photo.jpg'),
      ('walkthrough-assets', 'o/gone/photo.jpg'),
      ('walkthrough-assets', 'o/w/clip.webm'),
      ('walkthrough-assets', 'o/w/clip.json'),
      ('walkthrough-assets', 'o/w/icon.png'),
      ('project-photos', 'o/w/photo.jpg');
  `);

  sql(sqlText);
  sql(sqlText);

  const as = (user, query) => sql(`
    begin;
    set local role authenticated;
    select set_config('request.jwt.claim.sub', '${user}', true);
    ${query}
    commit;
  `).split('\n').filter(Boolean).at(-1) ?? '';
  // 'r:' keeps an empty answer from reading as set_config's line.
  const seen = (user) => as(user, "select 'r:' || coalesce(string_agg(bucket_id || ':' || name, ',' order by bucket_id, name), '') from storage.objects;").replace(/^r:/, '');
  const walkFiles = 'walkthrough-assets:o/w/clip.json,walkthrough-assets:o/w/clip.webm,walkthrough-assets:o/w/photo.jpg,walkthrough-assets:o/w/plan.pdf';

  assert.equal(seen(EDITOR), walkFiles);
  assert.equal(seen(VIEWER), walkFiles);
  assert.equal(seen(OWNER), walkFiles);
  assert.equal(seen(STRANGER), '');
  assert.equal(seen(REMOVED), '');
  assert.equal(seen(''), '');

  // Read only: the rule lets nobody change or remove a file.
  assert.equal(as(EDITOR, "with gone as (delete from storage.objects where name = 'o/w/photo.jpg' returning 1) select count(*) from gone;"), '0');
  assert.equal(as(EDITOR, "with moved as (update storage.objects set name = 'x' where name = 'o/w/plan.pdf' returning 1) select count(*) from moved;"), '0');

  // Unlinking the walk takes the files away again.
  sql(`DELETE FROM public.project_walkthroughs WHERE walkthrough_id = '${WALK}';`);
  assert.equal(seen(EDITOR), '');

  assert.equal(sql("select count(*) from pg_policies where schemaname = 'storage' and policyname = 'walkthrough_assets_project_member_select';"), '1');
  assert.equal(sql("select has_function_privilege('anon', 'walkthru_private.current_user_can_read_project_walk_storage_object(text)', 'execute');"), 'f');
});
