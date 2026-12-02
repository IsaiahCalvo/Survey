// Walkthru #591 companion migration test:
// 1) Static contract checks on
//    supabase/migrations/20261202040000_walkthru_backfill_company_template_categories_org_id.sql
//    (ordering after 20261202020000 on main and 20261202030000 in PR 1951,
//    walkthru schema/table guards, exact backfill predicate against walkthru.*,
//    no stray public.* references, transaction wrapping, no DDL).
// 2) Disposable local Postgres verification: clean skip when schema walkthru is
//    absent (and when schema walkthru exists without its tables), fixing only
//    Company template categories whose organization_id is null, leaving personal
//    template categories, already-assigned categories, walkthrough-scoped
//    categories, and unattached library categories untouched, and confirming a
//    second run updates 0 rows (verified by both an UPDATE trigger log and MVCC
//    ctid/xmin stability).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
const migrationName = '20261202040000_walkthru_backfill_company_template_categories_org_id.sql';
const migrationPath = join(root, 'supabase/migrations', migrationName);
const sqlText = readFileSync(migrationPath, 'utf8');
const hasPostgres = ['initdb', 'pg_ctl', 'psql'].every(
  (bin) => spawnSync('which', [bin]).status === 0,
);
const env = { ...process.env, LC_ALL: 'C', LANG: 'C' };

test('Walkthru #591 companion migration text satisfies ordering, schema guard, predicate, and no-DDL rules', () => {
  // Ordered strictly after main's newest Walkthru companion migration (20261202020000)
  // and after open PR 1951's migration (20261202030000_walkthru_note_write_version_check.sql).
  const migrations = readdirSync(join(root, 'supabase/migrations'))
    .filter((name) => name.endsWith('.sql'))
    .sort();
  const prevMainIdx = migrations.indexOf('20261202020000_walkthru_public_share_annotations.sql');
  const curIdx = migrations.indexOf(migrationName);
  assert.ok(prevMainIdx >= 0, 'expected 20261202020000_walkthru_public_share_annotations.sql to exist');
  assert.ok(curIdx > prevMainIdx, `${migrationName} must sort after 20261202020000`);
  assert.ok(
    migrationName.slice(0, 14) > '20261202030000',
    `${migrationName} timestamp must sort after PR 1951's 20261202030000`,
  );

  // Guard skips cleanly when schema walkthru or its required tables are absent.
  assert.match(sqlText, /to_regnamespace\('walkthru'\)\s+is\s+null/i);
  assert.match(sqlText, /to_regclass\('walkthru\.node_types'\)\s+is\s+null/i);
  assert.match(sqlText, /to_regclass\('walkthru\.templates'\)\s+is\s+null/i);

  const bodyWithoutComments = sqlText.replace(/--[^\n]*/g, '');

  // Must target walkthru.* exclusively (no stray public.* references in executable SQL).
  assert.doesNotMatch(
    bodyWithoutComments,
    /\bpublic\./i,
    'migration must schema-qualify Walkthru tables under walkthru.*, not public.*',
  );

  // Wrapped in one transaction and matches Walkthru PR 595's exact backfill predicate.
  const beginIdx = bodyWithoutComments.search(/^\s*begin\s*;/im);
  const updateIdx = bodyWithoutComments.search(/\bupdate\s+walkthru\.node_types\s+as\s+nt\b/i);
  const commitIdx = bodyWithoutComments.search(/^\s*commit\s*;/im);
  assert.ok(beginIdx >= 0, 'migration must start a transaction with begin;');
  assert.ok(updateIdx > beginIdx, 'UPDATE walkthru.node_types must appear inside the transaction');
  assert.ok(commitIdx > updateIdx, 'commit; must close the transaction after UPDATE');

  assert.match(bodyWithoutComments, /\bset\s+organization_id\s*=\s*t\.organization_id\b/i);
  assert.match(bodyWithoutComments, /\bfrom\s+walkthru\.templates\s+as\s+t\b/i);
  assert.match(bodyWithoutComments, /\bnt\.template_id\s*=\s*t\.id\b/i);
  assert.match(bodyWithoutComments, /\bnt\.walkthrough_id\s+is\s+null\b/i);
  assert.match(bodyWithoutComments, /\bnt\.organization_id\s+is\s+null\b/i);
  assert.match(bodyWithoutComments, /\bt\.organization_id\s+is\s+not\s+null\b/i);

  // Pure DML backfill: no DDL statements.
  assert.doesNotMatch(
    bodyWithoutComments,
    /\b(create|alter|drop|truncate|grant|revoke)\s+(table|function|procedure|trigger|index|policy|schema|view|role|all|execute|usage)\b/i,
    'migration must not introduce unnecessary DDL',
  );
});

test(
  'Walkthru #591 companion migration skips cleanly without schema walkthru, backfills only missing Company template categories, and is idempotent',
  { skip: !hasPostgres && 'no local Postgres' },
  async (t) => {
    const temp = mkdtempSync(join(tmpdir(), 'survey-wt591-'));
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

    // 2. With an empty walkthru schema (tables absent), migration must still skip cleanly.
    sql('CREATE SCHEMA walkthru;');
    sql(sqlText);
    assert.equal(sql("select to_regclass('walkthru.node_types') is null;"), 't');
    assert.equal(sql("select to_regclass('walkthru.templates') is null;"), 't');

    // 3. Seed walkthru.templates and walkthru.node_types covering Company templates,
    //    personal templates, already-assigned categories, walkthrough-scoped categories,
    //    and unattached library categories.
    const OWNER = '11111111-1111-4111-8111-111111111111';
    const ORG_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
    const ORG_B = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
    const WALK = '22222222-2222-4222-8222-222222222222';

    const TPL_CO_A = '33333333-3333-4333-8333-333333333301';
    const TPL_CO_B = '33333333-3333-4333-8333-333333333302';
    const TPL_PERSONAL = '33333333-3333-4333-8333-333333333303';

    const CAT_CO_A_MISSING_1 = '44444444-4444-4444-8444-444444444401';
    const CAT_CO_A_MISSING_2 = '44444444-4444-4444-8444-444444444402';
    const CAT_CO_B_MISSING = '44444444-4444-4444-8444-444444444403';
    const CAT_CO_A_ALREADY_SET = '44444444-4444-4444-8444-444444444404';
    const CAT_CO_A_DIFFERENT_ORG = '44444444-4444-4444-8444-444444444405';
    const CAT_PERSONAL_NULL_ORG = '44444444-4444-4444-8444-444444444406';
    const CAT_WALKTHROUGH_SCOPED = '44444444-4444-4444-8444-444444444407';
    const CAT_UNATTACHED_LIBRARY = '44444444-4444-4444-8444-444444444408';

    sql(`
      CREATE TABLE walkthru.templates (
        id uuid PRIMARY KEY,
        owner_id uuid NOT NULL,
        organization_id uuid,
        name text NOT NULL,
        description text,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        deleted_at timestamptz
      );

      CREATE TABLE walkthru.node_types (
        id uuid PRIMARY KEY,
        owner_id uuid NOT NULL,
        organization_id uuid,
        walkthrough_id uuid,
        template_id uuid REFERENCES walkthru.templates(id) ON DELETE CASCADE,
        client_id text NOT NULL,
        version integer NOT NULL DEFAULT 1,
        name text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        deleted_at timestamptz
      );

      CREATE TABLE public.test_update_log (
        seq bigserial PRIMARY KEY,
        row_id uuid NOT NULL,
        old_org uuid,
        new_org uuid
      );

      CREATE FUNCTION public.log_node_type_update() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        INSERT INTO public.test_update_log (row_id, old_org, new_org)
        VALUES (NEW.id, OLD.organization_id, NEW.organization_id);
        RETURN NEW;
      END;
      $$;

      CREATE TRIGGER track_node_type_updates
        AFTER UPDATE ON walkthru.node_types
        FOR EACH ROW EXECUTE FUNCTION public.log_node_type_update();

      INSERT INTO walkthru.templates (id, owner_id, organization_id, name) VALUES
        ('${TPL_CO_A}', '${OWNER}', '${ORG_A}', 'Company A Standard'),
        ('${TPL_CO_B}', '${OWNER}', '${ORG_B}', 'Company B Standard'),
        ('${TPL_PERSONAL}', '${OWNER}', NULL, 'Personal Checklist');

      INSERT INTO walkthru.node_types (id, owner_id, organization_id, walkthrough_id, template_id, client_id, name) VALUES
        ('${CAT_CO_A_MISSING_1}', '${OWNER}', NULL, NULL, '${TPL_CO_A}', 'c-1', 'Doors (missing org)'),
        ('${CAT_CO_A_MISSING_2}', '${OWNER}', NULL, NULL, '${TPL_CO_A}', 'c-2', 'Cameras (missing org)'),
        ('${CAT_CO_B_MISSING}', '${OWNER}', NULL, NULL, '${TPL_CO_B}', 'c-3', 'Sensors (missing org)'),
        ('${CAT_CO_A_ALREADY_SET}', '${OWNER}', '${ORG_A}', NULL, '${TPL_CO_A}', 'c-4', 'Panels (already org A)'),
        ('${CAT_CO_A_DIFFERENT_ORG}', '${OWNER}', '${ORG_B}', NULL, '${TPL_CO_A}', 'c-5', 'Legacy non-null org'),
        ('${CAT_PERSONAL_NULL_ORG}', '${OWNER}', NULL, NULL, '${TPL_PERSONAL}', 'c-6', 'Personal item'),
        ('${CAT_WALKTHROUGH_SCOPED}', '${OWNER}', NULL, '${WALK}', '${TPL_CO_A}', 'c-7', 'Walkthrough-scoped copy'),
        ('${CAT_UNATTACHED_LIBRARY}', '${OWNER}', NULL, NULL, NULL, 'c-8', 'Unattached library category');
    `);

    const snapshotRows = () => JSON.parse(sql(`
      SELECT json_agg(
        json_build_object(
          'id', id,
          'organization_id', organization_id,
          'ctid', ctid::text,
          'xmin', xmin::text
        ) ORDER BY id
      )
      FROM walkthru.node_types;
    `));

    const readUpdateLog = () => JSON.parse(sql(`
      SELECT coalesce(
        json_agg(
          json_build_object('row_id', row_id, 'old_org', old_org, 'new_org', new_org)
          ORDER BY row_id
        ),
        '[]'::json
      )
      FROM public.test_update_log;
    `));

    const beforeFirst = snapshotRows();
    const byId = (rows) => Object.fromEntries(rows.map((r) => [r.id, r]));

    // 4. First run: backfills ONLY the three Company template categories whose
    //    organization_id was null; all other rows are untouched (even at MVCC ctid/xmin level).
    sql(sqlText);

    const firstRunLog = readUpdateLog();
    assert.deepEqual(firstRunLog, [
      { row_id: CAT_CO_A_MISSING_1, old_org: null, new_org: ORG_A },
      { row_id: CAT_CO_A_MISSING_2, old_org: null, new_org: ORG_A },
      { row_id: CAT_CO_B_MISSING, old_org: null, new_org: ORG_B },
    ]);

    const afterFirst = snapshotRows();
    const firstMap = byId(afterFirst);
    const beforeMap = byId(beforeFirst);

    assert.equal(firstMap[CAT_CO_A_MISSING_1].organization_id, ORG_A);
    assert.equal(firstMap[CAT_CO_A_MISSING_2].organization_id, ORG_A);
    assert.equal(firstMap[CAT_CO_B_MISSING].organization_id, ORG_B);

    // Untouched rows retain both their organization_id AND original tuple ctid/xmin.
    assert.equal(firstMap[CAT_CO_A_ALREADY_SET].organization_id, ORG_A);
    assert.equal(firstMap[CAT_CO_A_DIFFERENT_ORG].organization_id, ORG_B);
    assert.equal(firstMap[CAT_PERSONAL_NULL_ORG].organization_id, null);
    assert.equal(firstMap[CAT_WALKTHROUGH_SCOPED].organization_id, null);
    assert.equal(firstMap[CAT_UNATTACHED_LIBRARY].organization_id, null);

    for (const untouchedId of [
      CAT_CO_A_ALREADY_SET,
      CAT_CO_A_DIFFERENT_ORG,
      CAT_PERSONAL_NULL_ORG,
      CAT_WALKTHROUGH_SCOPED,
      CAT_UNATTACHED_LIBRARY,
    ]) {
      assert.deepEqual(
        firstMap[untouchedId],
        beforeMap[untouchedId],
        `untouched row ${untouchedId} must not be rewritten`,
      );
    }

    // 5. Second run: strictly idempotent — updates 0 rows and preserves every row's ctid/xmin.
    sql('TRUNCATE public.test_update_log;');
    sql(sqlText);

    const secondRunLog = readUpdateLog();
    assert.deepEqual(secondRunLog, [], 'second run must update 0 rows');

    const afterSecond = snapshotRows();
    assert.deepEqual(
      afterSecond,
      afterFirst,
      'second run must leave every walkthru.node_types row and its ctid/xmin identical',
    );
  },
);
