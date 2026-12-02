// Walkthru #579 companion migration test:
// 1) Static contract checks on supabase/migrations/20261202030000_walkthru_note_write_version_check.sql
//    (walkthru schema guard, true no-op guard, DROP + CREATE in one transaction,
//    service_role-only grants, SECURITY DEFINER + walkthru/walkthru_private search_path,
//    no regex patching, no stray public./private. references).
// 2) Disposable local Postgres verification: clean skip without schema walkthru,
//    applying twice over the pre-#579 7-arg walkthru.upsert_walkthrough_note_content
//    (confirming upgrade + unchanged OID on second run), role grants, stale write
//    refusal with SQLSTATE PT409 (walkthrough notes, node notes, missing row),
//    lost-reply retry reconciliation, and legacy 7-arg compatibility.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
const migrationName = '20261202030000_walkthru_note_write_version_check.sql';
const migrationPath = join(root, 'supabase/migrations', migrationName);
const sqlText = readFileSync(migrationPath, 'utf8');
const hasPostgres = ['initdb', 'pg_ctl', 'psql'].every(
  (bin) => spawnSync('which', [bin]).status === 0,
);
const env = { ...process.env, LC_ALL: 'C', LANG: 'C' };

test('Walkthru #579 companion migration text satisfies schema guard, transaction, grant, and no-regex rules', () => {
  // Ordered strictly after main's prior Walkthru companion migration (20261202020000).
  const migrations = readdirSync(join(root, 'supabase/migrations'))
    .filter((name) => name.endsWith('.sql'))
    .sort();
  const prevIdx = migrations.indexOf('20261202020000_walkthru_public_share_annotations.sql');
  const curIdx = migrations.indexOf(migrationName);
  assert.ok(prevIdx >= 0, 'expected 20261202020000_walkthru_public_share_annotations.sql to exist');
  assert.ok(curIdx > prevIdx, `${migrationName} must sort after 20261202020000`);

  // No regex patching of pg_get_functiondef.
  assert.doesNotMatch(sqlText, /\bregexp_replace\b/i, 'migration must not regex-patch function SQL');
  assert.doesNotMatch(sqlText, /\bpg_get_functiondef\b/i, 'migration must write the function out in full');

  // Guard skips cleanly when schema walkthru / walkthru_private or required tables are absent,
  // and skips as a true no-op when the 8-arg walkthru.upsert_walkthrough_note_content
  // returning version integer is already installed without the legacy 7-arg overload.
  assert.match(sqlText, /to_regnamespace\('walkthru'\)\s+is\s+null/i);
  assert.match(sqlText, /to_regnamespace\('walkthru_private'\)\s+is\s+null/i);
  assert.match(sqlText, /to_regclass\('walkthru\.notes'\)\s+is\s+null/i);
  assert.match(sqlText, /to_regclass\('walkthru\.nodes'\)\s+is\s+null/i);
  assert.match(sqlText, /to_regclass\('walkthru\.audio_recordings'\)\s+is\s+null/i);
  assert.match(
    sqlText,
    /position\('version integer' in pg_catalog\.pg_get_function_result\(v_oid\)\)\s*>\s*0/i,
  );

  // One transaction wrapping DROP FUNCTION (7-arg & 8-arg) then CREATE FUNCTION then REVOKE/GRANT.
  const beginIdx = sqlText.search(/^\s*begin\s*;/im);
  const dropLegacyIdx = sqlText.search(
    /drop\s+function\s+if\s+exists\s+walkthru\.upsert_walkthrough_note_content\s*\(\s*uuid,\s*uuid,\s*uuid,\s*text,\s*text,\s*uuid,\s*text\s*\)\s*;/i,
  );
  const dropNewIdx = sqlText.search(
    /drop\s+function\s+if\s+exists\s+walkthru\.upsert_walkthrough_note_content\s*\(\s*uuid,\s*uuid,\s*uuid,\s*text,\s*text,\s*uuid,\s*text,\s*integer\s*\)\s*;/i,
  );
  const createIdx = sqlText.search(
    /create\s+function\s+walkthru\.upsert_walkthrough_note_content\s*\(/i,
  );
  const revokeIdx = sqlText.search(
    /revoke\s+all\s+on\s+function\s+walkthru\.upsert_walkthrough_note_content\s*\(\s*uuid,\s*uuid,\s*uuid,\s*text,\s*text,\s*uuid,\s*text,\s*integer\s*\)\s*from\s+public,\s*anon,\s*authenticated,\s*service_role\s*;/i,
  );
  const grantIdx = sqlText.search(
    /grant\s+execute\s+on\s+function\s+walkthru\.upsert_walkthrough_note_content\s*\(\s*uuid,\s*uuid,\s*uuid,\s*text,\s*text,\s*uuid,\s*text,\s*integer\s*\)\s*to\s+service_role\s*;/i,
  );
  const notifyIdx = sqlText.search(/notify\s+pgrst\s*,\s*'reload schema'\s*;/i);
  const commitIdx = sqlText.search(/^\s*commit\s*;/im);

  assert.ok(beginIdx >= 0, 'migration must start a transaction with begin;');
  assert.ok(dropLegacyIdx > beginIdx, 'legacy 7-arg DROP FUNCTION must appear inside the transaction');
  assert.ok(dropNewIdx > dropLegacyIdx, '8-arg DROP FUNCTION must follow 7-arg DROP FUNCTION');
  assert.ok(createIdx > dropNewIdx, 'CREATE FUNCTION must follow DROP FUNCTION');
  assert.ok(revokeIdx > createIdx, 'REVOKE ALL must follow CREATE FUNCTION');
  assert.ok(grantIdx > revokeIdx, 'GRANT EXECUTE to service_role must follow REVOKE ALL');
  assert.ok(notifyIdx > grantIdx, 'NOTIFY pgrst must follow grants');
  assert.ok(commitIdx > notifyIdx, 'commit; must close the transaction after NOTIFY');

  // Must never grant execute to public, anon, or authenticated.
  assert.doesNotMatch(
    sqlText,
    /grant\s+execute\s+on\s+function\s+walkthru\.upsert_walkthrough_note_content\b[^;]*\b(public|anon|authenticated)\b/i,
  );

  // Must target walkthru.* / walkthru_private.* exclusively (no stray public.* or private.* in executable SQL).
  const bodyWithoutComments = sqlText.replace(/--[^\n]*/g, '');
  assert.doesNotMatch(
    bodyWithoutComments,
    /\bpublic\./i,
    'migration must schema-qualify Walkthru objects under walkthru.*, not public.*',
  );
  assert.doesNotMatch(
    bodyWithoutComments,
    /(?<!walkthru_)\bprivate\./i,
    'migration must schema-qualify private helpers under walkthru_private.*, not private.*',
  );

  // Preserves SECURITY DEFINER, walkthru search_path, PT409 conflict errcode, and version return column.
  assert.match(sqlText, /\bsecurity\s+definer\b/i);
  assert.match(
    sqlText,
    /\bset\s+search_path\s*=\s*pg_catalog,\s*walkthru,\s*walkthru_private,\s*pg_temp\b/i,
  );
  assert.match(sqlText, /p_expected_version\s+integer\s+default\s+null/i);
  assert.match(sqlText, /returns\s+table\s*\(\s*note_id\s+uuid,\s*updated_at\s+timestamptz,\s*version\s+integer\s*\)/i);
  assert.match(sqlText, /raise\s+exception\s+'note version conflict'\s+using\s+errcode\s*=\s*'PT409'/i);
  assert.match(sqlText, /walkthru_private\.is_trusted_audio_server_request\(\)/i);
  assert.match(sqlText, /walkthru_private\.lock_actor_walkthrough_write_access\(/i);
  assert.match(sqlText, /walkthru_private\.user_can_access_pending_walkthrough\(/i);
});

test(
  'Walkthru #579 companion migration skips cleanly without schema walkthru, runs twice with unchanged OID, and refuses stale writes',
  { skip: !hasPostgres && 'no local Postgres' },
  async (t) => {
    const temp = mkdtempSync(join(tmpdir(), 'survey-wt579-'));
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
    const runAs = (role, source, { verbose = false } = {}) => {
      const prefix = verbose ? '\\set VERBOSITY verbose\n' : '';
      const result = spawnSync(
        'psql',
        [...psqlArgs, '-f', '-'],
        {
          cwd: root,
          encoding: 'utf8',
          env,
          input: `${prefix}BEGIN; SET LOCAL request.jwt.claim.role = '${role}'; SET LOCAL ROLE ${role}; ${source}; COMMIT;`,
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

    // 2. Provision Supabase-like roles, schemas walkthru + walkthru_private,
    //    core tables, helper functions, and the pre-#579 7-arg signature.
    const ORG = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const OWNER = '11111111-1111-4111-8111-111111111111';
    const COLLABORATOR = '22222222-2222-4222-8222-222222222222';
    const WALK = '33333333-3333-4333-8333-333333333333';
    const WALK_LEGACY = '33333333-3333-4333-8333-333333333334';
    const WALK_LOST = '33333333-3333-4333-8333-333333333335';
    const NODE = '44444444-4444-4444-8444-444444444444';

    sql(`
      CREATE ROLE anon NOLOGIN;
      CREATE ROLE authenticated NOLOGIN;
      CREATE ROLE service_role NOLOGIN;
      CREATE SCHEMA walkthru;
      CREATE SCHEMA walkthru_private;
      GRANT USAGE ON SCHEMA walkthru TO anon, authenticated, service_role;

      CREATE TABLE walkthru.walkthroughs (
        id uuid PRIMARY KEY,
        owner_id uuid NOT NULL,
        organization_id uuid,
        name text NOT NULL,
        deleted_at timestamptz
      );
      CREATE TABLE walkthru.nodes (
        id uuid PRIMARY KEY,
        owner_id uuid NOT NULL,
        organization_id uuid,
        walkthrough_id uuid NOT NULL REFERENCES walkthru.walkthroughs(id),
        deleted_at timestamptz
      );
      CREATE TABLE walkthru.audio_recordings (
        id uuid PRIMARY KEY,
        walkthrough_id uuid NOT NULL REFERENCES walkthru.walkthroughs(id),
        deleted_at timestamptz
      );
      CREATE TABLE walkthru.notes (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        owner_id uuid NOT NULL,
        organization_id uuid,
        walkthrough_id uuid NOT NULL REFERENCES walkthru.walkthroughs(id),
        floor_id uuid,
        node_id uuid,
        client_id text NOT NULL,
        version integer NOT NULL DEFAULT 1,
        input_kind text NOT NULL DEFAULT 'typed',
        text text NOT NULL,
        created_during_recording_id uuid,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        deleted_at timestamptz
      );
      CREATE UNIQUE INDEX notes_one_active_node_idx
        ON walkthru.notes(walkthrough_id, node_id)
        WHERE deleted_at IS NULL AND node_id IS NOT NULL;
      CREATE UNIQUE INDEX notes_one_active_walkthrough_idx
        ON walkthru.notes(walkthrough_id)
        WHERE deleted_at IS NULL AND node_id IS NULL AND floor_id IS NULL;

      CREATE FUNCTION walkthru_private.is_trusted_audio_server_request()
      RETURNS boolean
      LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
        SELECT current_setting('request.jwt.claim.role', true) = 'service_role';
      $$;

      CREATE FUNCTION walkthru_private.lock_actor_walkthrough_write_access(
        p_actor_id uuid,
        p_walkthrough_id uuid
      )
      RETURNS uuid
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, walkthru, walkthru_private, pg_temp AS $$
      DECLARE
        v_org uuid;
      BEGIN
        SELECT w.organization_id INTO v_org
        FROM walkthru.walkthroughs w
        WHERE w.id = p_walkthrough_id AND w.deleted_at IS NULL
        FOR SHARE;
        IF NOT FOUND THEN
          RAISE EXCEPTION 'walkthrough write authorization failed' USING ERRCODE = '42501';
        END IF;
        RETURN v_org;
      END;
      $$;

      CREATE FUNCTION walkthru_private.user_can_access_pending_walkthrough(
        p_actor_id uuid,
        p_walkthrough_id uuid
      )
      RETURNS boolean
      LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, walkthru, pg_temp AS $$
        SELECT EXISTS (
          SELECT 1 FROM walkthru.walkthroughs w
          WHERE w.id = p_walkthrough_id AND w.deleted_at IS NULL
        );
      $$;

      -- Existing pre-#579 7-argument signature that must be dropped and replaced.
      CREATE FUNCTION walkthru.upsert_walkthrough_note_content(
        p_actor_id uuid,
        p_walkthrough_id uuid,
        p_node_id uuid,
        p_text text,
        p_input_kind text,
        p_created_during_recording_id uuid,
        p_client_id text
      )
      RETURNS TABLE(note_id uuid, updated_at timestamptz)
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, walkthru, walkthru_private, pg_temp AS $$
      BEGIN RETURN; END;
      $$;

      INSERT INTO walkthru.walkthroughs (id, owner_id, organization_id, name, deleted_at) VALUES
        ('${WALK}', '${OWNER}', '${ORG}', 'Main Walk', null),
        ('${WALK_LEGACY}', '${OWNER}', '${ORG}', 'Legacy Walk', null),
        ('${WALK_LOST}', '${OWNER}', '${ORG}', 'Lost Reply Walk', null);

      INSERT INTO walkthru.nodes (id, owner_id, organization_id, walkthrough_id, deleted_at) VALUES
        ('${NODE}', '${OWNER}', '${ORG}', '${WALK}', null);
    `);

    // 3. Apply the migration TWICE: first run replaces the legacy 7-arg stub
    //    with the 8-arg function; second run is a true no-op leaving OID unchanged.
    const inspectFns = () => JSON.parse(sql(`
      SELECT coalesce(json_agg(row_to_json(t) ORDER BY t.argtypes), '[]'::json)
      FROM (
        SELECT
          p.oid::text AS oid,
          pg_catalog.oidvectortypes(p.proargtypes) AS argtypes,
          p.prosecdef,
          p.proconfig,
          pg_catalog.pg_get_function_result(p.oid) AS result_type,
          pg_catalog.pg_get_functiondef(p.oid) AS definition,
          has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_can_exec,
          has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_can_exec,
          has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can_exec,
          has_function_privilege('public', p.oid, 'EXECUTE') AS public_can_exec
        FROM pg_catalog.pg_proc p
        JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'walkthru'
          AND p.proname = 'upsert_walkthrough_note_content'
      ) t;
    `));

    const beforeUpgrade = inspectFns();
    assert.equal(beforeUpgrade.length, 1);
    assert.equal(beforeUpgrade[0].argtypes, 'uuid, uuid, uuid, text, text, uuid, text');

    sql(sqlText);
    const afterFirst = inspectFns();
    assert.equal(afterFirst.length, 1, 'legacy 7-arg overload must be dropped leaving only the 8-arg function');
    assert.notEqual(afterFirst[0].oid, beforeUpgrade[0].oid, 'first run must replace the pre-#579 stub');
    assert.equal(afterFirst[0].argtypes, 'uuid, uuid, uuid, text, text, uuid, text, integer');
    assert.equal(afterFirst[0].prosecdef, true);
    assert.deepEqual(afterFirst[0].proconfig, [
      'search_path=pg_catalog, walkthru, walkthru_private, pg_temp',
    ]);
    assert.match(afterFirst[0].result_type, /\bversion integer\b/);
    assert.equal(afterFirst[0].service_can_exec, true);
    assert.equal(afterFirst[0].auth_can_exec, false);
    assert.equal(afterFirst[0].anon_can_exec, false);
    assert.equal(afterFirst[0].public_can_exec, false);

    sql(sqlText);
    const afterSecond = inspectFns();
    assert.deepEqual(afterSecond, afterFirst, 'second run must be a true no-op leaving OID, definition, and grants unchanged');

    // 4. Grants at runtime: anon and authenticated are denied; service_role succeeds.
    const anonRes = runAs(
      'anon',
      `SELECT * FROM walkthru.upsert_walkthrough_note_content('${OWNER}', '${WALK}', null, 'denied', 'typed', null, 'c-anon', 0)`,
    );
    assert.equal(anonRes.ok, false, 'anon must not execute walkthru.upsert_walkthrough_note_content');
    assert.match(anonRes.stderr, /permission denied/i);

    const authRes = runAs(
      'authenticated',
      `SELECT * FROM walkthru.upsert_walkthrough_note_content('${OWNER}', '${WALK}', null, 'denied', 'typed', null, 'c-auth', 0)`,
    );
    assert.equal(authRes.ok, false, 'authenticated must not execute walkthru.upsert_walkthrough_note_content');
    assert.match(authRes.stderr, /permission denied/i);

    // 5. Stale offline walkthrough note write is refused with SQLSTATE PT409
    //    and preserves the newer saved note from session B.
    const upsertAsService = (actor, walk, node, text, expectedVersion, clientId, { verbose = false } = {}) => {
      const nodeSql = node ? `'${node}'::uuid` : 'null::uuid';
      const versionArg = expectedVersion === undefined
        ? ''
        : `, ${expectedVersion === null ? 'null::integer' : String(expectedVersion)}`;
      const escaped = text.replace(/'/g, "''");
      return runAs(
        'service_role',
        `SELECT row_to_json(r) FROM walkthru.upsert_walkthrough_note_content(
          '${actor}'::uuid, '${walk}'::uuid, ${nodeSql}, '${escaped}', 'typed', null::uuid, '${clientId}'${versionArg}
        ) r`,
        { verbose },
      );
    };

    const r1 = upsertAsService(OWNER, WALK, null, 'Initial note', 0, 'client-1');
    assert.equal(r1.ok, true, `initial write failed: ${r1.stderr}`);
    assert.equal(JSON.parse(r1.stdout).version, 1);

    const r2 = upsertAsService(OWNER, WALK, null, 'Initial note\nShared line', 1, 'client-2');
    assert.equal(r2.ok, true, `second write failed: ${r2.stderr}`);
    assert.equal(JSON.parse(r2.stdout).version, 2);

    const sessionBText = 'Initial note\nShared line\nBring the 12-foot ladder for the west stair.';
    const rB = upsertAsService(COLLABORATOR, WALK, null, sessionBText, 2, 'client-b');
    assert.equal(rB.ok, true, `session B write failed: ${rB.stderr}`);
    assert.equal(JSON.parse(rB.stdout).version, 3);

    const sessionAText = 'Initial note\nShared line\nConfirm door wiring on the west wall.';
    const staleWalk = upsertAsService(OWNER, WALK, null, sessionAText, 2, 'client-a', { verbose: true });
    assert.equal(staleWalk.ok, false, 'stale walkthrough note write must be refused');
    assert.match(staleWalk.stderr, /PT409/);
    assert.match(staleWalk.stderr, /note version conflict/i);

    const storedWalk = JSON.parse(sql(`
      SELECT json_build_object('text', text, 'version', version)
      FROM walkthru.notes
      WHERE walkthrough_id = '${WALK}' AND node_id IS NULL AND floor_id IS NULL AND deleted_at IS NULL;
    `));
    assert.deepEqual(storedWalk, { text: sessionBText, version: 3 });

    // 6. Stale offline node note write (expected_version = 0 against already-created note)
    //    and expecting positive version when no live row exists are both refused with PT409.
    const nodeB = upsertAsService(COLLABORATOR, WALK, NODE, 'Session B node note', 0, 'client-node-b');
    assert.equal(nodeB.ok, true, `node create failed: ${nodeB.stderr}`);
    assert.equal(JSON.parse(nodeB.stdout).version, 1);

    const staleNode = upsertAsService(OWNER, WALK, NODE, 'Session A offline node note', 0, 'client-node-a', { verbose: true });
    assert.equal(staleNode.ok, false, 'stale node note write must be refused');
    assert.match(staleNode.stderr, /PT409/);
    assert.match(staleNode.stderr, /note version conflict/i);

    const storedNode = JSON.parse(sql(`
      SELECT json_build_object('text', text, 'version', version)
      FROM walkthru.notes
      WHERE walkthrough_id = '${WALK}' AND node_id = '${NODE}' AND deleted_at IS NULL;
    `));
    assert.deepEqual(storedNode, { text: 'Session B node note', version: 1 });

    const missingRow = upsertAsService(OWNER, WALK_LOST, null, 'Stale edit against missing note', 2, 'client-missing', { verbose: true });
    assert.equal(missingRow.ok, false, 'expecting positive version on missing note must be refused');
    assert.match(missingRow.stderr, /PT409/);

    const negativeVersion = upsertAsService(OWNER, WALK_LOST, null, 'Invalid version', -1, 'client-neg', { verbose: true });
    assert.equal(negativeVersion.ok, false, 'negative expected_version must be rejected');
    assert.match(negativeVersion.stderr, /22023/);

    // 7. Lost-reply retry reconciliation returns existing row without bumping version.
    const lostCreate = upsertAsService(OWNER, WALK_LOST, null, 'First offline note', 0, 'first-attempt');
    assert.equal(lostCreate.ok, true, `lost-reply create failed: ${lostCreate.stderr}`);
    const lostCreateRow = JSON.parse(lostCreate.stdout);
    assert.equal(lostCreateRow.version, 1);

    const lostCreateRetry = upsertAsService(OWNER, WALK_LOST, null, 'First offline note', 0, 'retry-attempt');
    assert.equal(lostCreateRetry.ok, true, `lost-reply create retry failed: ${lostCreateRetry.stderr}`);
    assert.deepEqual(JSON.parse(lostCreateRetry.stdout), lostCreateRow);

    const lostUpdate = upsertAsService(OWNER, WALK_LOST, null, 'Updated note text', 1, 'second-attempt');
    assert.equal(lostUpdate.ok, true, `lost-reply update failed: ${lostUpdate.stderr}`);
    const lostUpdateRow = JSON.parse(lostUpdate.stdout);
    assert.equal(lostUpdateRow.version, 2);

    const lostUpdateRetry = upsertAsService(OWNER, WALK_LOST, null, 'Updated note text', 1, 'second-retry');
    assert.equal(lostUpdateRetry.ok, true, `lost-reply update retry failed: ${lostUpdateRetry.stderr}`);
    assert.deepEqual(JSON.parse(lostUpdateRetry.stdout), lostUpdateRow);

    // 8. Legacy 7-argument call (omitting p_expected_version -> default null) still works.
    const legacyFirst = upsertAsService(OWNER, WALK_LEGACY, null, 'Legacy write 1', undefined, 'legacy-1');
    assert.equal(legacyFirst.ok, true, `legacy 7-arg create failed: ${legacyFirst.stderr}`);
    assert.equal(JSON.parse(legacyFirst.stdout).version, 1);

    const legacySecond = upsertAsService(OWNER, WALK_LEGACY, null, 'Legacy write 2', undefined, 'legacy-2');
    assert.equal(legacySecond.ok, true, `legacy 7-arg update failed: ${legacySecond.stderr}`);
    assert.equal(JSON.parse(legacySecond.stdout).version, 2);
  },
);
