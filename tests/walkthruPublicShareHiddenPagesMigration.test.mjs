// Walkthru #621 companion migration test:
// 1) Static checks on supabase/migrations/20261202200000_walkthru_public_share_hidden_pages.sql
//    (walkthru schema guard, one transaction, service_role-only grant, no public.*).
// 2) Disposable local Postgres: clean skip without schema walkthru; applied over
//    the #574 function (twice), a share leaves out a deleted page's Nodes, their
//    notes and media, and its imported PDF edits, and keeps everything else.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
const migrationName = '20261202200000_walkthru_public_share_hidden_pages.sql';
const baseName = '20261202020000_walkthru_public_share_annotations.sql';
const sqlText = readFileSync(join(root, 'supabase/migrations', migrationName), 'utf8');
const baseText = readFileSync(join(root, 'supabase/migrations', baseName), 'utf8');

// Debian keeps the server tools off PATH; look there too.
const pgBinDirs = ['/usr/lib/postgresql/17/bin', '/usr/lib/postgresql/16/bin', '/usr/lib/postgresql/15/bin']
  .filter((dir) => existsSync(join(dir, 'initdb')));
const env = {
  ...process.env,
  LC_ALL: 'C',
  LANG: 'C',
  PATH: [...pgBinDirs, process.env.PATH].join(':'),
};
const hasPostgres = ['initdb', 'pg_ctl', 'psql'].every(
  (bin) => spawnSync('which', [bin], { env }).status === 0,
);

test('Walkthru #621 companion migration text: schema guard, transaction, grants', () => {
  const migrations = readdirSync(join(root, 'supabase/migrations'))
    .filter((name) => name.endsWith('.sql'))
    .sort();
  assert.ok(migrations.indexOf(migrationName) > migrations.indexOf(baseName));

  assert.match(sqlText, /to_regnamespace\('walkthru'\)\s+is\s+null/i);
  assert.match(sqlText, /to_regclass\('walkthru\.nodes'\)\s+is\s+null/i);
  assert.match(sqlText, /^\s*begin\s*;/im);
  assert.match(sqlText, /^\s*commit\s*;/im);
  assert.match(sqlText, /\bsecurity\s+definer\b/i);
  assert.match(sqlText, /\bset\s+search_path\s*=\s*''/i);
  assert.match(
    sqlText,
    /grant\s+execute\s+on\s+function\s+walkthru\.get_public_share_walkthrough\s*\(\s*text\s*\)\s+to\s+service_role\s*;/i,
  );
  assert.doesNotMatch(
    sqlText,
    /grant\s+execute\s+on\s+function\s+walkthru\.get_public_share_walkthrough\b[^;]*\b(public|anon|authenticated)\b/i,
  );
  assert.doesNotMatch(sqlText.replace(/--[^\n]*/g, ''), /\bpublic\./i);
});

test(
  'Walkthru #621 companion migration leaves a deleted page out of the share in local Postgres',
  { skip: !hasPostgres && 'no local Postgres' },
  async (t) => {
    const temp = mkdtempSync(join(tmpdir(), 'survey-wt621-'));
    const data = join(temp, 'data');
    const socket = join(temp, 's');
    const port = 59000 + Math.floor(Math.random() * 3000);
    const psqlArgs = ['-h', socket, '-p', String(port), '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atq'];
    const run = (command, args, input) => {
      const result = spawnSync(command, args, { cwd: root, encoding: 'utf8', env, input });
      if (result.status !== 0) {
        throw new Error(`${command} failed (${result.status})\n${result.stdout}\n${result.stderr}`);
      }
      return String(result.stdout || '').trim();
    };
    const sql = (source) => run('psql', [...psqlArgs, '-f', '-'], source);

    run('mkdir', ['-p', socket]);
    const made = spawnSync('initdb', ['-D', data, '--auth=trust', '--no-locale', '-E', 'UTF8'], {
      encoding: 'utf8',
      env,
    });
    if (made.status !== 0) {
      // initdb refuses to run as root, as on some cloud machines.
      rmSync(temp, { recursive: true, force: true });
      t.skip(`initdb would not run here: ${String(made.stderr).slice(-200)}`);
      return;
    }
    const started = spawnSync(
      'pg_ctl',
      ['-D', data, '-l', join(temp, 'pg.log'), '-o', `-F -p ${port} -k ${socket}`, '-w', 'start'],
      { encoding: 'utf8', timeout: 15000, env },
    );
    if (started.status !== 0) {
      rmSync(temp, { recursive: true, force: true });
      t.skip('local Postgres would not start here');
      return;
    }
    t.after(() => {
      spawnSync('pg_ctl', ['-D', data, '-m', 'immediate', 'stop'], { stdio: 'ignore', env });
      rmSync(temp, { recursive: true, force: true });
    });

    // Without schema walkthru the file skips and creates nothing.
    sql(sqlText);
    assert.equal(sql("select to_regnamespace('walkthru') is null;"), 't');

    const OWNER = '11111111-1111-4111-8111-111111111111';
    const WALK = '22222222-2222-4222-8222-222222222222';
    const FLOOR = '44444444-4444-4444-8444-444444444444';
    const ASSET = '55555555-5555-4555-8555-555555555555';
    const NODE_VISIBLE = '66666666-6666-4666-8666-666666666661';
    const NODE_LEGACY = '66666666-6666-4666-8666-666666666662';
    const NODE_HIDDEN = '66666666-6666-4666-8666-666666666663';

    sql(`
      CREATE ROLE anon NOLOGIN;
      CREATE ROLE authenticated NOLOGIN;
      CREATE ROLE service_role NOLOGIN;
      CREATE SCHEMA extensions;
      CREATE EXTENSION pgcrypto WITH SCHEMA extensions;
      CREATE SCHEMA walkthru;
      CREATE TABLE walkthru.walkthroughs (
        id uuid PRIMARY KEY, owner_id uuid NOT NULL, name text NOT NULL, address text,
        status text NOT NULL DEFAULT 'active', updated_at timestamptz NOT NULL DEFAULT now(),
        page_order jsonb NOT NULL DEFAULT '[]'::jsonb,
        annotation_layers jsonb NOT NULL DEFAULT '{}'::jsonb, deleted_at timestamptz
      );
      CREATE TABLE walkthru.share_links (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), walkthrough_id uuid NOT NULL,
        token_hash text NOT NULL UNIQUE, created_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL, revoked_at timestamptz,
        view_count integer NOT NULL DEFAULT 0, last_viewed_at timestamptz
      );
      CREATE TABLE walkthru.floors (
        id uuid PRIMARY KEY, owner_id uuid NOT NULL, walkthrough_id uuid NOT NULL,
        name text NOT NULL, level_index integer NOT NULL DEFAULT 0, active_asset_id uuid,
        deleted_at timestamptz
      );
      CREATE TABLE walkthru.floor_assets (
        id uuid PRIMARY KEY, walkthrough_id uuid NOT NULL, floor_id uuid NOT NULL,
        kind text NOT NULL, format text NOT NULL, storage_path text NOT NULL,
        original_filename text, width integer, height integer, source_asset_id uuid,
        deleted_at timestamptz
      );
      CREATE TABLE walkthru.nodes (
        id uuid PRIMARY KEY, walkthrough_id uuid NOT NULL, floor_id uuid, title text,
        page_index integer, x_pct double precision, y_pct double precision,
        x double precision, y double precision, updated_at timestamptz DEFAULT now(),
        node_type_id uuid, created_during_recording_id uuid, deleted_at timestamptz
      );
      CREATE TABLE walkthru.media_assets (
        id uuid PRIMARY KEY, walkthrough_id uuid NOT NULL, kind text, node_id uuid,
        captured_at_ms bigint, storage_path text, created_during_recording_id uuid,
        deleted_at timestamptz
      );
      CREATE TABLE walkthru.notes (
        id uuid PRIMARY KEY, node_id uuid, floor_id uuid, walkthrough_id uuid NOT NULL,
        input_kind text, text text, updated_at timestamptz DEFAULT now(),
        created_during_recording_id uuid, deleted_at timestamptz
      );
      CREATE TABLE walkthru.audio_recordings (
        id uuid PRIMARY KEY, walkthrough_id uuid NOT NULL, duration_ms bigint, storage_path text,
        started_at timestamptz, ended_at timestamptz, paused_at timestamptz,
        paused_duration_ms bigint, deleted_at timestamptz
      );
      CREATE TABLE walkthru.transcripts (
        id uuid PRIMARY KEY, walkthrough_id uuid NOT NULL, recording_id uuid, kind text,
        storage_path text, created_at timestamptz, deleted_at timestamptz
      );
      CREATE TABLE walkthru.action_items (
        id uuid PRIMARY KEY, walkthrough_id uuid NOT NULL, transcript_id uuid, title text,
        status text, created_at timestamptz, deleted_at timestamptz
      );
      CREATE TABLE walkthru.imported_pdf_annotation_edits (
        walkthrough_id uuid NOT NULL, floor_id uuid NOT NULL, asset_id uuid NOT NULL,
        source_asset_id uuid NOT NULL, page_index integer NOT NULL,
        source_annotation_id text NOT NULL, left_pct double precision NOT NULL,
        top_pct double precision NOT NULL, width_pct double precision NOT NULL,
        height_pct double precision NOT NULL, rotation_deg double precision NOT NULL,
        hidden boolean NOT NULL DEFAULT false, style jsonb, copy_source_id text,
        copy_origin text, revision integer NOT NULL DEFAULT 1,
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE walkthru.annotations (
        id uuid PRIMARY KEY, owner_id uuid NOT NULL, walkthrough_id uuid NOT NULL,
        floor_id uuid, page_index integer NOT NULL, kind text NOT NULL, stroke jsonb NOT NULL,
        client_id uuid NOT NULL, version integer NOT NULL DEFAULT 1,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz
      );

      -- Page 2 (index 1) was deleted in Pages. A malformed entry must not break the share.
      INSERT INTO walkthru.walkthroughs (id, owner_id, name, page_order) VALUES (
        '${WALK}', '${OWNER}', 'Walk',
        '[{"floorId":"${FLOOR}","assetId":"${ASSET}","pageIndex":0},
          {"floorId":"${FLOOR.toUpperCase()}","assetId":"${ASSET}","pageIndex":1,"hidden":true},
          {"floorId":"not-a-uuid","pageIndex":"x","hidden":true}]'::jsonb
      );
      INSERT INTO walkthru.share_links (walkthrough_id, token_hash, expires_at)
        VALUES ('${WALK}', encode(extensions.digest('tok-621', 'sha256'), 'hex'), now() + interval '1 day');
      INSERT INTO walkthru.floors (id, owner_id, walkthrough_id, name, active_asset_id)
        VALUES ('${FLOOR}', '${OWNER}', '${WALK}', 'Level 1', '${ASSET}');
      INSERT INTO walkthru.floor_assets (id, walkthrough_id, floor_id, kind, format, storage_path)
        VALUES ('${ASSET}', '${WALK}', '${FLOOR}', 'source', 'pdf', 'walk/plan.pdf');
      INSERT INTO walkthru.nodes (id, walkthrough_id, floor_id, title, page_index) VALUES
        ('${NODE_VISIBLE}', '${WALK}', '${FLOOR}', 'Door', 0),
        ('${NODE_LEGACY}', '${WALK}', '${FLOOR}', 'Old', null),
        ('${NODE_HIDDEN}', '${WALK}', '${FLOOR}', 'Camera', 1);
      INSERT INTO walkthru.media_assets (id, walkthrough_id, kind, node_id, captured_at_ms, storage_path) VALUES
        ('77777777-7777-4777-8777-777777777771', '${WALK}', 'photo', '${NODE_VISIBLE}', 1, 'walk/visible.jpg'),
        ('77777777-7777-4777-8777-777777777772', '${WALK}', 'photo', '${NODE_HIDDEN}', 2, 'walk/hidden.jpg'),
        ('77777777-7777-4777-8777-777777777773', '${WALK}', 'photo', null, 3, 'walk/general.jpg');
      INSERT INTO walkthru.notes (id, node_id, floor_id, walkthrough_id, input_kind, text) VALUES
        ('88888888-8888-4888-8888-888888888881', '${NODE_VISIBLE}', '${FLOOR}', '${WALK}', 'text', 'ok'),
        ('88888888-8888-4888-8888-888888888882', '${NODE_HIDDEN}', '${FLOOR}', '${WALK}', 'text', 'secret'),
        ('88888888-8888-4888-8888-888888888883', null, null, '${WALK}', 'text', 'general');
      INSERT INTO walkthru.imported_pdf_annotation_edits
        (walkthrough_id, floor_id, asset_id, source_asset_id, page_index, source_annotation_id,
         left_pct, top_pct, width_pct, height_pct, rotation_deg) VALUES
        ('${WALK}', '${FLOOR}', '${ASSET}', '${ASSET}', 0, 'ink-visible', 0.1, 0.1, 0.2, 0.2, 0),
        ('${WALK}', '${FLOOR}', '${ASSET}', '${ASSET}', 1, 'ink-hidden', 0.1, 0.1, 0.2, 0.2, 0);
    `);

    const share = () => JSON.parse(sql(`
      select jsonb_build_object(
        'nodes', (select jsonb_agg(n->>'title' order by n->>'title') from jsonb_array_elements(s.nodes) n),
        'media', (select jsonb_agg(m->>'storage_path' order by m->>'storage_path') from jsonb_array_elements(s.media_assets) m),
        'notes', (select jsonb_agg(n->>'text' order by n->>'text') from jsonb_array_elements(s.notes) n),
        'edits', (select jsonb_agg(e->>'source_annotation_id' order by e->>'source_annotation_id') from jsonb_array_elements(s.imported_pdf_annotation_edits) e)
      )
      from walkthru.get_public_share_walkthrough('tok-621') s;
    `));

    // The #574 function (what production runs today) leaks the deleted page.
    sql(baseText);
    assert.deepEqual(share().nodes, ['Camera', 'Door', 'Old']);

    sql(sqlText);
    const oid = sql("select 'walkthru.get_public_share_walkthrough(text)'::regprocedure::oid;");
    sql(sqlText);
    assert.equal(
      sql("select 'walkthru.get_public_share_walkthrough(text)'::regprocedure::oid;"),
      oid,
      'a second run must leave the function alone',
    );

    assert.deepEqual(share(), {
      nodes: ['Door', 'Old'],
      media: ['walk/general.jpg', 'walk/visible.jpg'],
      notes: ['general', 'ok'],
      edits: ['ink-visible'],
    });

    // Undo (the page shown again) brings everything back.
    sql(`update walkthru.walkthroughs set page_order = '[]'::jsonb where id = '${WALK}';`);
    assert.deepEqual(share(), {
      nodes: ['Camera', 'Door', 'Old'],
      media: ['walk/general.jpg', 'walk/hidden.jpg', 'walk/visible.jpg'],
      notes: ['general', 'ok', 'secret'],
      edits: ['ink-hidden', 'ink-visible'],
    });

    // Only service_role may call it.
    assert.equal(
      sql(`select has_function_privilege('anon', 'walkthru.get_public_share_walkthrough(text)', 'execute')::text
        || has_function_privilege('authenticated', 'walkthru.get_public_share_walkthrough(text)', 'execute')::text
        || has_function_privilege('service_role', 'walkthru.get_public_share_walkthrough(text)', 'execute')::text;`),
      'falsefalsetrue',
    );
  },
);
