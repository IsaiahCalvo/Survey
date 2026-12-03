// Walkthru invites companion migration test:
// 1) Static checks on supabase/migrations/20261203060000_walkthru_walkthrough_invites.sql
//    (walkthru schema guard, one transaction, grants, no public.*).
// 2) Disposable local Postgres: clean skip without schema walkthru; applied
//    twice over stub walkthru tables, an invite is claimed only by its own
//    confirmed email, a Viewer invite never writes, a claimed Editor invite
//    writes through both write checks, and a removed invite stops at once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
const migrationName = '20261203060000_walkthru_walkthrough_invites.sql';
const sqlText = readFileSync(join(root, 'supabase/migrations', migrationName), 'utf8');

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

test('Walkthru invites migration text: schema guard, transaction, grants', () => {
  const migrations = readdirSync(join(root, 'supabase/migrations'))
    .filter((name) => name.endsWith('.sql'))
    .sort();
  assert.equal(migrations.at(-1) >= migrationName, true);
  assert.match(sqlText, /to_regnamespace\('walkthru'\)\s+is\s+null/i);
  assert.match(sqlText, /to_regclass\('walkthru\.walkthrough_shares'\)\s+is\s+null/i);
  assert.match(sqlText, /^\s*begin\s*;/im);
  assert.match(sqlText, /^\s*commit\s*;/im);
  assert.match(sqlText, /check \(role in \('viewer', 'editor'\)\)/);
  assert.match(sqlText, /grant execute on function walkthru\.claim_my_walkthrough_shares\(\) to authenticated;/);
  assert.match(sqlText, /grant execute on function walkthru\.current_user_walkthrough_share_role\(uuid\) to authenticated;/);
  assert.doesNotMatch(sqlText, /grant execute on function walkthru_private\./i);
  assert.match(sqlText, /email_confirmed_at is not null/);
  assert.doesNotMatch(sqlText.replace(/--[^\n]*/g, ''), /\bpublic\./i);
});

test(
  'Walkthru invites migration grants the right access in local Postgres',
  { skip: !hasPostgres && 'no local Postgres' },
  async (t) => {
    const temp = mkdtempSync(join(tmpdir(), 'survey-wtinv-'));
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
      rmSync(temp, { recursive: true, force: true });
      t.skip(`initdb would not run here: ${String(made.stderr).slice(-200)}`);
      return;
    }
    chmodSync(temp, 0o755);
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
    const VIEWER = '33333333-3333-4333-8333-333333333331';
    const EDITOR = '33333333-3333-4333-8333-333333333332';
    const UNCONFIRMED = '33333333-3333-4333-8333-333333333333';
    const WALK = '22222222-2222-4222-8222-222222222222';

    sql(`
      CREATE ROLE anon NOLOGIN;
      CREATE ROLE authenticated NOLOGIN;
      CREATE ROLE service_role NOLOGIN;
      CREATE SCHEMA auth;
      CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, email_confirmed_at timestamptz);
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
        $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS
        $$ select jsonb_build_object('email', nullif(current_setting('request.jwt.claim.email', true), '')) $$;
      GRANT USAGE ON SCHEMA auth TO authenticated;
      CREATE SCHEMA walkthru;
      CREATE SCHEMA walkthru_private;
      GRANT USAGE ON SCHEMA walkthru TO authenticated;
      CREATE TABLE walkthru.walkthroughs (
        id uuid PRIMARY KEY, owner_id uuid NOT NULL, organization_id uuid, deleted_at timestamptz
      );
      CREATE TABLE walkthru.organization_members (
        organization_id uuid, user_id uuid, status text
      );
      CREATE TABLE walkthru.walkthrough_guest_links (
        id uuid PRIMARY KEY, walkthrough_id uuid, revoked_at timestamptz, expires_at timestamptz
      );
      CREATE TABLE walkthru.walkthrough_guests (
        link_id uuid, user_id uuid, walkthrough_id uuid
      );
      CREATE TABLE walkthru.walkthrough_shares (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), walkthrough_id uuid NOT NULL,
        owner_id uuid NOT NULL, invitee_user_id uuid, invitee_email text NOT NULL,
        role text NOT NULL DEFAULT 'viewer',
        created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
        revoked_at timestamptz,
        CONSTRAINT walkthrough_shares_role_check CHECK (role = 'viewer')
      );
      CREATE FUNCTION walkthru_private.user_has_live_guest_grant(p_user_id uuid, p_walkthrough_id uuid)
        RETURNS boolean LANGUAGE sql STABLE AS $$ select false $$;

      INSERT INTO auth.users VALUES
        ('${OWNER}', 'owner@example.com', now()),
        ('${VIEWER}', 'viewer@example.com', now()),
        ('${EDITOR}', 'editor@example.com', now()),
        ('${UNCONFIRMED}', 'late@example.com', null);
      INSERT INTO walkthru.walkthroughs VALUES ('${WALK}', '${OWNER}', null, null);
      INSERT INTO walkthru.walkthrough_shares (walkthrough_id, owner_id, invitee_email)
        VALUES ('${WALK}', '${OWNER}', 'viewer@example.com');
    `);

    sql(sqlText);
    sql(sqlText);

    // An Editor invite now fits the role rule.
    sql(`
      INSERT INTO walkthru.walkthrough_shares (walkthrough_id, owner_id, invitee_email, role) VALUES
        ('${WALK}', '${OWNER}', 'Editor@Example.com', 'editor'),
        ('${WALK}', '${OWNER}', 'late@example.com', 'editor');
    `);
    assert.throws(() => sql(`
      INSERT INTO walkthru.walkthrough_shares (walkthrough_id, owner_id, invitee_email, role)
        VALUES ('${WALK}', '${OWNER}', 'x@example.com', 'owner');
    `));

    const as = (uid, email, body) => sql(`
      begin;
      set local role authenticated;
      select set_config('request.jwt.claim.sub', '${uid}', true);
      select set_config('request.jwt.claim.email', '${email}', true);
      ${body}
      commit;
    `).split('\n').at(-1);

    const canWrite = (uid) => sql(`select walkthru_private.user_can_write_walkthrough('${uid}', '${WALK}');`);
    const lockWrites = (uid) => {
      try {
        sql(`select walkthru_private.lock_actor_walkthrough_write_access('${uid}', '${WALK}');`);
        return true;
      } catch {
        return false;
      }
    };

    // Before claiming: the editor reads as a viewer and cannot write.
    assert.equal(as(EDITOR, 'editor@example.com', `select walkthru.current_user_walkthrough_share_role('${WALK}');`), 'viewer');
    assert.equal(canWrite(EDITOR), 'f');
    assert.equal(lockWrites(EDITOR), false);

    // Claiming ties each invite to its own confirmed email only.
    assert.equal(as(EDITOR, 'editor@example.com', 'select walkthru.claim_my_walkthrough_shares();'), '1');
    assert.equal(as(EDITOR, 'editor@example.com', 'select walkthru.claim_my_walkthrough_shares();'), '0');
    assert.equal(as(VIEWER, 'viewer@example.com', 'select walkthru.claim_my_walkthrough_shares();'), '1');
    assert.equal(as(UNCONFIRMED, 'late@example.com', 'select walkthru.claim_my_walkthrough_shares();'), '0');
    assert.equal(as(VIEWER, 'editor@example.com', 'select walkthru.claim_my_walkthrough_shares();'), '0');
    assert.equal(
      sql(`select count(*) from walkthru.walkthrough_shares where accepted_at is not null;`),
      '2',
    );

    assert.equal(as(EDITOR, 'editor@example.com', `select walkthru.current_user_walkthrough_share_role('${WALK}');`), 'editor');
    assert.equal(as(VIEWER, 'viewer@example.com', `select walkthru.current_user_walkthrough_share_role('${WALK}');`), 'viewer');
    assert.equal(as(UNCONFIRMED, 'nobody@example.com', `select coalesce(walkthru.current_user_walkthrough_share_role('${WALK}'), 'none');`), 'none');

    // Viewer never writes; claimed Editor writes through both checks; owner still writes.
    assert.equal(canWrite(VIEWER), 'f');
    assert.equal(lockWrites(VIEWER), false);
    assert.equal(canWrite(EDITOR), 't');
    assert.equal(lockWrites(EDITOR), true);
    assert.equal(canWrite(OWNER), 't');
    assert.equal(lockWrites(OWNER), true);
    assert.equal(canWrite(UNCONFIRMED), 'f');

    // Removing the invite or making it Viewer stops writes at once.
    sql(`update walkthru.walkthrough_shares set role = 'viewer' where invitee_user_id = '${EDITOR}';`);
    assert.equal(canWrite(EDITOR), 'f');
    sql(`update walkthru.walkthrough_shares set role = 'editor' where invitee_user_id = '${EDITOR}';`);
    assert.equal(canWrite(EDITOR), 't');
    sql(`update walkthru.walkthrough_shares set revoked_at = now() where invitee_user_id = '${EDITOR}';`);
    assert.equal(canWrite(EDITOR), 'f');
    assert.equal(lockWrites(EDITOR), false);
    assert.equal(as(EDITOR, 'editor@example.com', `select coalesce(walkthru.current_user_walkthrough_share_role('${WALK}'), 'none');`), 'none');
  },
);
