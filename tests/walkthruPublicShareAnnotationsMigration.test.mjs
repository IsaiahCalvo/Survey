// Walkthru #574 companion migration test:
// 1) Static contract checks on supabase/migrations/20261202020000_walkthru_public_share_annotations.sql
//    (walkthru schema guard, DROP + CREATE in one transaction, service_role-only
//    grants, SECURITY DEFINER + search_path = '', no regex patching).
// 2) Disposable local Postgres verification: clean skip without schema walkthru,
//    applying twice over an older 11-column walkthru.get_public_share_walkthrough(text),
//    role grants, annotation filtering (live/null floor, deleted, other walk, hidden layers),
//    no owner-only columns, and token/expiry/revoke/deleted-walkthrough checks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
const migrationName = '20261202020000_walkthru_public_share_annotations.sql';
const migrationPath = join(root, 'supabase/migrations', migrationName);
const sqlText = readFileSync(migrationPath, 'utf8');
const hasPostgres = ['initdb', 'pg_ctl', 'psql'].every(
  (bin) => spawnSync('which', [bin]).status === 0,
);
const env = { ...process.env, LC_ALL: 'C', LANG: 'C' };

test('Walkthru #574 companion migration text satisfies schema guard, transaction, grant, and no-regex rules', () => {
  // Ordered strictly after the prior Walkthru companion migration (20261202010000).
  const migrations = readdirSync(join(root, 'supabase/migrations'))
    .filter((name) => name.endsWith('.sql'))
    .sort();
  const prevIdx = migrations.indexOf('20261202010000_walkthru_transcript_cue_speakers.sql');
  const curIdx = migrations.indexOf(migrationName);
  assert.ok(prevIdx >= 0, 'expected 20261202010000_walkthru_transcript_cue_speakers.sql to exist');
  assert.ok(curIdx > prevIdx, `${migrationName} must sort after 20261202010000`);

  // No regex patching of pg_get_functiondef.
  assert.doesNotMatch(sqlText, /\bregexp_replace\b/i, 'migration must not regex-patch function SQL');
  assert.doesNotMatch(sqlText, /\bpg_get_functiondef\b/i, 'migration must write the function out in full');

  // Guard skips cleanly when schema walkthru is absent, and skips as a true
  // no-op when walkthru.get_public_share_walkthrough(text) already returns annotations jsonb.
  assert.match(sqlText, /to_regnamespace\('walkthru'\)\s+is\s+null/i);
  assert.match(sqlText, /to_regclass\('walkthru\.walkthroughs'\)\s+is\s+null/i);
  assert.match(sqlText, /to_regclass\('walkthru\.share_links'\)\s+is\s+null/i);
  assert.match(sqlText, /to_regclass\('walkthru\.annotations'\)\s+is\s+null/i);
  assert.match(sqlText, /to_regclass\('walkthru\.floors'\)\s+is\s+null/i);
  assert.match(
    sqlText,
    /position\('annotations jsonb' in pg_catalog\.pg_get_function_result\(v_oid\)\)\s*>\s*0/i,
  );

  // One transaction wrapping DROP FUNCTION then CREATE FUNCTION then REVOKE/GRANT.
  const beginIdx = sqlText.search(/^\s*begin\s*;/im);
  const dropIdx = sqlText.search(/drop\s+function\s+if\s+exists\s+walkthru\.get_public_share_walkthrough\s*\(\s*text\s*\)\s*;/i);
  const createIdx = sqlText.search(/create\s+function\s+walkthru\.get_public_share_walkthrough\s*\(\s*p_token\s+text\s*\)/i);
  const revokeIdx = sqlText.search(/revoke\s+all\s+on\s+function\s+walkthru\.get_public_share_walkthrough\s*\(\s*text\s*\)\s+from\s+public,\s*anon,\s*authenticated,\s*service_role\s*;/i);
  const grantIdx = sqlText.search(/grant\s+execute\s+on\s+function\s+walkthru\.get_public_share_walkthrough\s*\(\s*text\s*\)\s+to\s+service_role\s*;/i);
  const commitIdx = sqlText.search(/^\s*commit\s*;/im);

  assert.ok(beginIdx >= 0, 'migration must start a transaction with begin;');
  assert.ok(dropIdx > beginIdx, 'DROP FUNCTION must appear inside the transaction');
  assert.ok(createIdx > dropIdx, 'CREATE FUNCTION must follow DROP FUNCTION');
  assert.ok(revokeIdx > createIdx, 'REVOKE ALL must follow CREATE FUNCTION');
  assert.ok(grantIdx > revokeIdx, 'GRANT EXECUTE to service_role must follow REVOKE ALL');
  assert.ok(commitIdx > grantIdx, 'commit; must close the transaction after grants');

  // Must never grant execute to public, anon, or authenticated.
  assert.doesNotMatch(
    sqlText,
    /grant\s+execute\s+on\s+function\s+walkthru\.get_public_share_walkthrough\b[^;]*\b(public|anon|authenticated)\b/i,
  );

  // Must target walkthru.* exclusively (no stray public.* object references in executable SQL).
  const bodyWithoutComments = sqlText.replace(/--[^\n]*/g, '');
  assert.doesNotMatch(
    bodyWithoutComments,
    /\bpublic\./i,
    'migration must schema-qualify Walkthru objects under walkthru.*, not public.*',
  );

  // Preserves SECURITY DEFINER, empty search_path, token/expiry/revoke checks, and all columns.
  assert.match(sqlText, /\bsecurity\s+definer\b/i);
  assert.match(sqlText, /\bset\s+search_path\s*=\s*''/i);
  assert.match(sqlText, /extensions\.digest\s*\(\s*p_token\s*,\s*'sha256'\s*\)/i);
  assert.match(sqlText, /link\.revoked_at\s+is\s+null/i);
  assert.match(sqlText, /link\.expires_at\s*>\s*now\(\)/i);
  assert.match(sqlText, /walkthrough\.deleted_at\s+is\s+null/i);
  assert.match(sqlText, /annotations\s+jsonb/i);
  assert.match(sqlText, /walkthrough\.annotation_layers/i);
  assert.match(sqlText, /walkthrough_layers\s+hidden_layer/i);
});

test(
  'Walkthru #574 companion migration skips cleanly without schema walkthru and runs twice in local Postgres',
  { skip: !hasPostgres && 'no local Postgres' },
  async (t) => {
    const temp = mkdtempSync(join(tmpdir(), 'survey-wt574-'));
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
    const runAs = (role, source) => {
      const result = spawnSync(
        'psql',
        [...psqlArgs, '-f', '-'],
        {
          cwd: root,
          encoding: 'utf8',
          env,
          input: `BEGIN; SET LOCAL ROLE ${role}; ${source}; ROLLBACK;`,
        },
      );
      return {
        ok: result.status === 0,
        stdout: String(result.stdout || '').trim(),
        stderr: String(result.stderr || '').trim(),
      };
    };

    run('mkdir', ['-p', socket]);
    run('initdb', ['-D', data, '--auth=trust', '--no-locale', '-E', 'UTF8']);
    const started = spawnSync(
      'pg_ctl',
      ['-D', data, '-l', join(temp, 'pg.log'), '-o', `-F -p ${port} -k ${socket}`, '-w', 'start'],
      { encoding: 'utf8', timeout: 15000, env },
    );
    if (started.status !== 0) {
      let log = '';
      try {
        log = readFileSync(join(temp, 'pg.log'), 'utf8');
      } catch {
        /* none */
      }
      rmSync(temp, { recursive: true, force: true });
      t.skip(`local Postgres would not start here: ${(log || started.stderr).slice(-400)}`);
      return;
    }
    t.after(() => {
      spawnSync('pg_ctl', ['-D', data, '-m', 'immediate', 'stop'], { stdio: 'ignore', env });
      rmSync(temp, { recursive: true, force: true });
    });

    // 1. Without schema walkthru, migration must skip cleanly and create nothing.
    sql(sqlText);
    assert.equal(sql("select to_regnamespace('walkthru') is null;"), 't');

    // 2. Provision Supabase-like roles, extensions.pgcrypto, and schema walkthru
    //    with the pre-#574 11-column get_public_share_walkthrough(text).
    const OWNER = '11111111-1111-4111-8111-111111111111';
    const WALK = '22222222-2222-4222-8222-222222222222';
    const OTHER_WALK = '33333333-3333-4333-8333-333333333333';
    const FLOOR = '44444444-4444-4444-8444-444444444444';
    const DELETED_FLOOR = '55555555-5555-4555-8555-555555555555';
    const OTHER_FLOOR = '66666666-6666-4666-8666-666666666666';
    const ANN_LIVE = '77777777-7777-4777-8777-777777777771';
    const ANN_NULL_FLOOR = '77777777-7777-4777-8777-777777777772';
    const ANN_DELETED = '77777777-7777-4777-8777-777777777773';
    const ANN_DELETED_FLOOR = '77777777-7777-4777-8777-777777777774';
    const ANN_OTHER_WALK = '77777777-7777-4777-8777-777777777775';
    const ANN_HIDDEN_LAYER = '77777777-7777-4777-8777-777777777776';
    const ANN_DELETED_LAYER = '77777777-7777-4777-8777-777777777777';
    const ANN_VISIBLE_NAMED_LAYER = '77777777-7777-4777-8777-777777777778';
    const CLIENT_ID = '88888888-8888-4888-8888-888888888888';

    sql(`
      CREATE ROLE anon NOLOGIN;
      CREATE ROLE authenticated NOLOGIN;
      CREATE ROLE service_role NOLOGIN;
      CREATE SCHEMA extensions;
      CREATE EXTENSION pgcrypto WITH SCHEMA extensions;
      CREATE SCHEMA walkthru;
      GRANT USAGE ON SCHEMA walkthru TO anon, authenticated, service_role;

      CREATE TABLE walkthru.walkthroughs (
        id uuid PRIMARY KEY,
        owner_id uuid NOT NULL,
        name text NOT NULL,
        address text,
        status text NOT NULL DEFAULT 'active',
        updated_at timestamptz NOT NULL DEFAULT now(),
        page_order jsonb NOT NULL DEFAULT '[]'::jsonb,
        annotation_layers jsonb NOT NULL DEFAULT '{}'::jsonb,
        deleted_at timestamptz
      );
      CREATE TABLE walkthru.share_links (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        walkthrough_id uuid NOT NULL REFERENCES walkthru.walkthroughs(id),
        token_hash text NOT NULL UNIQUE,
        created_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL,
        revoked_at timestamptz,
        view_count integer NOT NULL DEFAULT 0,
        last_viewed_at timestamptz
      );
      CREATE TABLE walkthru.floors (
        id uuid PRIMARY KEY,
        owner_id uuid NOT NULL,
        walkthrough_id uuid NOT NULL REFERENCES walkthru.walkthroughs(id),
        name text NOT NULL,
        level_index integer NOT NULL DEFAULT 0,
        active_asset_id uuid,
        deleted_at timestamptz
      );
      CREATE TABLE walkthru.floor_assets (
        id uuid PRIMARY KEY,
        walkthrough_id uuid NOT NULL,
        floor_id uuid NOT NULL,
        kind text NOT NULL,
        format text NOT NULL,
        storage_path text NOT NULL,
        original_filename text,
        width integer,
        height integer,
        source_asset_id uuid,
        deleted_at timestamptz
      );
      CREATE TABLE walkthru.nodes (
        id uuid PRIMARY KEY,
        walkthrough_id uuid NOT NULL,
        floor_id uuid,
        title text,
        page_index integer,
        x_pct double precision,
        y_pct double precision,
        x double precision,
        y double precision,
        updated_at timestamptz,
        node_type_id uuid,
        created_during_recording_id uuid,
        deleted_at timestamptz
      );
      CREATE TABLE walkthru.media_assets (
        id uuid PRIMARY KEY,
        walkthrough_id uuid NOT NULL,
        kind text,
        node_id uuid,
        captured_at_ms bigint,
        storage_path text,
        created_during_recording_id uuid,
        deleted_at timestamptz
      );
      CREATE TABLE walkthru.notes (
        id uuid PRIMARY KEY,
        node_id uuid,
        floor_id uuid,
        walkthrough_id uuid NOT NULL,
        input_kind text,
        text text,
        updated_at timestamptz,
        created_during_recording_id uuid,
        deleted_at timestamptz
      );
      CREATE TABLE walkthru.audio_recordings (
        id uuid PRIMARY KEY,
        walkthrough_id uuid NOT NULL,
        duration_ms bigint,
        storage_path text,
        started_at timestamptz,
        ended_at timestamptz,
        paused_at timestamptz,
        paused_duration_ms bigint,
        deleted_at timestamptz
      );
      CREATE TABLE walkthru.transcripts (
        id uuid PRIMARY KEY,
        walkthrough_id uuid NOT NULL,
        recording_id uuid,
        kind text,
        storage_path text,
        created_at timestamptz,
        deleted_at timestamptz
      );
      CREATE TABLE walkthru.action_items (
        id uuid PRIMARY KEY,
        walkthrough_id uuid NOT NULL,
        transcript_id uuid,
        title text,
        status text,
        created_at timestamptz,
        deleted_at timestamptz
      );
      CREATE TABLE walkthru.imported_pdf_annotation_edits (
        walkthrough_id uuid NOT NULL,
        floor_id uuid NOT NULL,
        asset_id uuid NOT NULL,
        source_asset_id uuid NOT NULL,
        page_index integer NOT NULL,
        source_annotation_id text NOT NULL,
        left_pct double precision NOT NULL,
        top_pct double precision NOT NULL,
        width_pct double precision NOT NULL,
        height_pct double precision NOT NULL,
        rotation_deg double precision NOT NULL,
        hidden boolean NOT NULL DEFAULT false,
        style jsonb,
        copy_source_id text,
        copy_origin text,
        revision integer NOT NULL DEFAULT 1,
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE walkthru.annotations (
        id uuid PRIMARY KEY,
        owner_id uuid NOT NULL,
        walkthrough_id uuid NOT NULL,
        floor_id uuid,
        page_index integer NOT NULL,
        kind text NOT NULL,
        stroke jsonb NOT NULL,
        client_id uuid NOT NULL,
        version integer NOT NULL DEFAULT 1,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        deleted_at timestamptz
      );

      -- Existing pre-#574 11-column signature that requires DROP + CREATE.
      CREATE FUNCTION walkthru.get_public_share_walkthrough(p_token text)
      RETURNS TABLE (
        link_created_at timestamptz,
        link_expires_at timestamptz,
        walkthrough jsonb,
        floors jsonb,
        nodes jsonb,
        media_assets jsonb,
        notes jsonb,
        audio_recordings jsonb,
        transcripts jsonb,
        action_items jsonb,
        imported_pdf_annotation_edits jsonb
      )
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
      BEGIN RETURN; END;
      $$;
    `);

    // 3. Apply the migration TWICE: first run upgrades from 11-column stub,
    //    second run is a true no-op that preserves the function OID and definition.
    const inspectFn = () => JSON.parse(sql(`
      SELECT json_build_object(
        'oid', p.oid::text,
        'prosecdef', p.prosecdef,
        'proconfig', p.proconfig,
        'result_type', pg_catalog.pg_get_function_result(p.oid),
        'definition', pg_catalog.pg_get_functiondef(p.oid)
      )
      FROM pg_catalog.pg_proc p
      JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'walkthru'
        AND p.proname = 'get_public_share_walkthrough'
        AND pg_catalog.oidvectortypes(p.proargtypes) = 'text';
    `));

    const beforeUpgrade = inspectFn();
    assert.ok(!beforeUpgrade.result_type.includes('annotations jsonb'));

    sql(sqlText);
    const afterFirst = inspectFn();
    assert.notEqual(afterFirst.oid, beforeUpgrade.oid, 'first run must replace the pre-#574 stub');
    assert.equal(afterFirst.prosecdef, true);
    assert.deepEqual(afterFirst.proconfig, ['search_path=""']);
    assert.match(afterFirst.result_type, /\bannotations jsonb\b/);

    sql(sqlText);
    const afterSecond = inspectFn();
    assert.equal(afterSecond.oid, afterFirst.oid, 'second run must be a true no-op leaving OID unchanged');
    assert.equal(afterSecond.definition, afterFirst.definition);
    assert.equal(afterSecond.result_type, afterFirst.result_type);
    assert.equal(afterSecond.prosecdef, true);
    assert.deepEqual(afterSecond.proconfig, ['search_path=""']);

    // 5. Seed walkthroughs, floors, share link, and annotations.
    const layers = JSON.stringify({
      layers: [
        { id: 'default', name: 'Default layer', visible: true },
        { id: 'internal', name: 'Internal', visible: false },
        { id: 'field', name: 'Field', visible: true },
      ],
      pdfOpacity: 1,
    });
    const stroke = (value, layerId) => JSON.stringify({
      points: [{ xPct: 0.1, yPct: 0.2 }, { xPct: 0.4, yPct: 0.2 }],
      color: '#d92d20',
      opacity: 1,
      widthPx: 2,
      ...(layerId ? { layerId } : {}),
      text: { kind: 'text', value, fontSizePx: 18 },
    }).replace(/'/g, "''");

    sql(`
      INSERT INTO walkthru.walkthroughs (id, owner_id, name, page_order, annotation_layers) VALUES
        ('${WALK}', '${OWNER}', 'Main Walk', '[]'::jsonb, '${layers}'::jsonb),
        ('${OTHER_WALK}', '${OWNER}', 'Other Walk', '[]'::jsonb, '{}'::jsonb);

      INSERT INTO walkthru.floors (id, owner_id, walkthrough_id, name, level_index, deleted_at) VALUES
        ('${FLOOR}', '${OWNER}', '${WALK}', 'Floor 1', 0, null),
        ('${DELETED_FLOOR}', '${OWNER}', '${WALK}', 'Deleted Floor', 1, now()),
        ('${OTHER_FLOOR}', '${OWNER}', '${OTHER_WALK}', 'Other Floor', 0, null);

      INSERT INTO walkthru.share_links (token_hash, walkthrough_id, expires_at) VALUES
        (encode(extensions.digest('live-token', 'sha256'), 'hex'), '${WALK}', now() + interval '7 days');

      INSERT INTO walkthru.annotations (
        id, owner_id, walkthrough_id, floor_id, page_index, kind, stroke,
        client_id, version, created_at, updated_at, deleted_at
      ) VALUES
        ('${ANN_LIVE}', '${OWNER}', '${WALK}', '${FLOOR}', 0, 'pen', '${stroke('Install camera above Door 4.2')}'::jsonb, '${CLIENT_ID}', 1, '2026-12-02T00:01:00Z', '2026-12-02T00:01:00Z', null),
        ('${ANN_NULL_FLOOR}', '${OWNER}', '${WALK}', null, 0, 'pen', '${stroke('Legacy null-floor note')}'::jsonb, '${CLIENT_ID}', 1, '2026-12-02T00:02:00Z', '2026-12-02T00:02:00Z', null),
        ('${ANN_DELETED}', '${OWNER}', '${WALK}', '${FLOOR}', 0, 'pen', '${stroke('Soft deleted mark')}'::jsonb, '${CLIENT_ID}', 1, '2026-12-02T00:03:00Z', '2026-12-02T00:03:00Z', '2026-12-02T00:10:00Z'),
        ('${ANN_DELETED_FLOOR}', '${OWNER}', '${WALK}', '${DELETED_FLOOR}', 0, 'pen', '${stroke('Deleted floor mark')}'::jsonb, '${CLIENT_ID}', 1, '2026-12-02T00:04:00Z', '2026-12-02T00:04:00Z', null),
        ('${ANN_OTHER_WALK}', '${OWNER}', '${OTHER_WALK}', '${OTHER_FLOOR}', 0, 'pen', '${stroke('Other walkthrough mark')}'::jsonb, '${CLIENT_ID}', 1, '2026-12-02T00:05:00Z', '2026-12-02T00:05:00Z', null),
        ('${ANN_HIDDEN_LAYER}', '${OWNER}', '${WALK}', '${FLOOR}', 0, 'pen', '${stroke('Internal hidden layer note', 'internal')}'::jsonb, '${CLIENT_ID}', 1, '2026-12-02T00:06:00Z', '2026-12-02T00:06:00Z', null),
        ('${ANN_DELETED_LAYER}', '${OWNER}', '${WALK}', '${FLOOR}', 0, 'pen', '${stroke('Falls back to default layer', 'deleted-layer-id')}'::jsonb, '${CLIENT_ID}', 1, '2026-12-02T00:07:00Z', '2026-12-02T00:07:00Z', null),
        ('${ANN_VISIBLE_NAMED_LAYER}', '${OWNER}', '${WALK}', '${FLOOR}', 0, 'pen', '${stroke('Visible named layer note', 'field')}'::jsonb, '${CLIENT_ID}', 1, '2026-12-02T00:08:00Z', '2026-12-02T00:08:00Z', null);
    `);

    // 6. Grants: anon and authenticated are denied; service_role succeeds.
    const anonRes = runAs('anon', "SELECT * FROM walkthru.get_public_share_walkthrough('live-token')");
    assert.equal(anonRes.ok, false, 'anon must not execute walkthru.get_public_share_walkthrough');
    assert.match(anonRes.stderr, /permission denied/i);

    const authRes = runAs('authenticated', "SELECT * FROM walkthru.get_public_share_walkthrough('live-token')");
    assert.equal(authRes.ok, false, 'authenticated must not execute walkthru.get_public_share_walkthrough');
    assert.match(authRes.stderr, /permission denied/i);

    const svcRes = runAs(
      'service_role',
      "SELECT row_to_json(r) FROM walkthru.get_public_share_walkthrough('live-token') r",
    );
    assert.equal(svcRes.ok, true, `service_role call failed: ${svcRes.stderr}`);
    const bundle = JSON.parse(svcRes.stdout);

    assert.deepEqual(Object.keys(bundle), [
      'link_created_at',
      'link_expires_at',
      'walkthrough',
      'floors',
      'nodes',
      'media_assets',
      'notes',
      'audio_recordings',
      'transcripts',
      'action_items',
      'imported_pdf_annotation_edits',
      'annotations',
    ]);
    assert.deepEqual(bundle.walkthrough.page_order, []);
    assert.deepEqual(bundle.walkthrough.annotation_layers, JSON.parse(layers));
    assert.deepEqual(
      bundle.annotations.map((a) => a.id),
      [ANN_LIVE, ANN_NULL_FLOOR, ANN_DELETED_LAYER, ANN_VISIBLE_NAMED_LAYER],
    );
    assert.equal('owner_id' in bundle.annotations[0], false);
    assert.equal('client_id' in bundle.annotations[0], false);
    assert.equal('deleted_at' in bundle.annotations[0], false);

    // 7. Hiding the default layer hides unlayered and deleted-layer marks
    //    while keeping explicitly visible named-layer marks.
    const defaultHiddenLayers = JSON.stringify({
      layers: [
        { id: 'default', name: 'Default layer', visible: false },
        { id: 'internal', name: 'Internal', visible: false },
        { id: 'field', name: 'Field', visible: true },
      ],
      pdfOpacity: 1,
    });
    sql(`UPDATE walkthru.walkthroughs SET annotation_layers = '${defaultHiddenLayers}'::jsonb WHERE id = '${WALK}';`);
    const hiddenRes = runAs(
      'service_role',
      "SELECT annotations FROM walkthru.get_public_share_walkthrough('live-token')",
    );
    assert.equal(hiddenRes.ok, true);
    assert.deepEqual(
      JSON.parse(hiddenRes.stdout).map((a) => a.id),
      [ANN_VISIBLE_NAMED_LAYER],
    );

    // 8. Token, expiry, revoke, and deleted-walkthrough checks remain intact.
    assert.equal(
      runAs('service_role', "SELECT count(*) FROM walkthru.get_public_share_walkthrough('wrong-token')").stdout,
      '0',
    );
    assert.equal(
      runAs('service_role', "SELECT count(*) FROM walkthru.get_public_share_walkthrough('   ')").stdout,
      '0',
    );

    sql(`UPDATE walkthru.share_links SET revoked_at = now() WHERE walkthrough_id = '${WALK}';`);
    assert.equal(
      runAs('service_role', "SELECT count(*) FROM walkthru.get_public_share_walkthrough('live-token')").stdout,
      '0',
    );

    sql(`UPDATE walkthru.share_links SET revoked_at = null, expires_at = now() - interval '1 second' WHERE walkthrough_id = '${WALK}';`);
    assert.equal(
      runAs('service_role', "SELECT count(*) FROM walkthru.get_public_share_walkthrough('live-token')").stdout,
      '0',
    );

    sql(`
      UPDATE walkthru.share_links SET expires_at = now() + interval '1 day' WHERE walkthrough_id = '${WALK}';
      UPDATE walkthru.walkthroughs SET deleted_at = now() WHERE id = '${WALK}';
    `);
    assert.equal(
      runAs('service_role', "SELECT count(*) FROM walkthru.get_public_share_walkthrough('live-token')").stdout,
      '0',
    );
  },
);
