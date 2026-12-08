// Walk invite mail end date migration (20261208170000): in a disposable local
// Postgres, the file skips cleanly without schema walkthru; over the old
// walkthrough_invite_mail it runs twice, hands back expires_at for an
// unopened invite and null for an opened one, and still answers only a
// manager of the walk.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
const sqlText = readFileSync(
  join(root, 'supabase/migrations/20261208170000_walkthru_walk_invite_mail_end_date.sql'),
  'utf8',
);
const pgBinDirs = ['/usr/lib/postgresql/17/bin', '/usr/lib/postgresql/16/bin', '/usr/lib/postgresql/15/bin']
  .filter((dir) => existsSync(join(dir, 'initdb')));
const env = { ...process.env, LC_ALL: 'C', LANG: 'C', PATH: [...pgBinDirs, process.env.PATH].join(':') };
const hasPostgres = ['initdb', 'pg_ctl', 'psql'].every((bin) => spawnSync('which', [bin], { env }).status === 0);

test('migration text: schema guard, one transaction, no public.*', () => {
  assert.match(sqlText, /to_regnamespace\('walkthru'\)\s+is\s+null/i);
  assert.match(sqlText, /^\s*begin\s*;/im);
  assert.match(sqlText, /^\s*commit\s*;/im);
  assert.doesNotMatch(sqlText.replace(/--[^\n]*/g, ''), /\bpublic\./i);
});

test('walk invite mail hands back the end date in local Postgres', { skip: !hasPostgres && 'no local Postgres' }, async (t) => {
  const temp = mkdtempSync(join(tmpdir(), 'survey-wtend-'));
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

  sql(sqlText);
  assert.equal(sql("select to_regnamespace('walkthru') is null;"), 't');

  const OWNER = '11111111-1111-4111-8111-111111111111';
  const OTHER = '11111111-1111-4111-8111-111111111112';
  const WALK = '22222222-2222-4222-8222-222222222222';
  const OPEN = '33333333-3333-4333-8333-333333333331';
  const OPENED = '33333333-3333-4333-8333-333333333332';
  sql(`
    CREATE ROLE anon NOLOGIN;
    CREATE ROLE authenticated NOLOGIN;
    CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    GRANT USAGE ON SCHEMA auth TO authenticated;
    CREATE SCHEMA walkthru;
    CREATE SCHEMA walkthru_private;
    GRANT USAGE ON SCHEMA walkthru TO authenticated;
    CREATE TABLE walkthru.walkthroughs (id uuid PRIMARY KEY, owner_id uuid NOT NULL, deleted_at timestamptz, name text);
    CREATE TABLE walkthru.walkthrough_shares (
      id uuid PRIMARY KEY, walkthrough_id uuid NOT NULL, invitee_email text NOT NULL,
      role text NOT NULL DEFAULT 'viewer', revoked_at timestamptz, accepted_at timestamptz, expires_at timestamptz
    );
    CREATE FUNCTION walkthru_private.current_user_can_manage_walkthrough(p_walkthrough_id uuid)
      RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS
      $$ select exists (select 1 from walkthru.walkthroughs w where w.id = p_walkthrough_id and w.owner_id = auth.uid()) $$;
    -- The function as 20261203100000 made it, without expires_at.
    CREATE FUNCTION walkthru.walkthrough_invite_mail(p_invite_id uuid)
      RETURNS TABLE (invitee_email text, walkthrough_id uuid, walkthrough_name text, role text)
      LANGUAGE sql STABLE AS $$ select null::text, null::uuid, null::text, null::text where false $$;
    INSERT INTO walkthru.walkthroughs VALUES ('${WALK}', '${OWNER}', null, 'Collier NYC');
    INSERT INTO walkthru.walkthrough_shares VALUES
      ('${OPEN}', '${WALK}', 'A@Example.com', 'viewer', null, null, '2026-12-15T09:00:00Z'),
      ('${OPENED}', '${WALK}', 'b@example.com', 'editor', null, now(), '2026-12-15T09:00:00Z');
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
  const row = (id) => `select invitee_email || '|' || role || '|' || coalesce(to_char(expires_at at time zone 'UTC', 'YYYY-MM-DD'), 'none') from walkthru.walkthrough_invite_mail('${id}');`;

  assert.equal(as(OWNER, row(OPEN)), 'a@example.com|viewer|2026-12-15');
  assert.equal(as(OWNER, row(OPENED)), 'b@example.com|editor|none');
  assert.equal(as(OTHER, `select count(*) from walkthru.walkthrough_invite_mail('${OPEN}');`), '0');
  assert.equal(sql("select has_function_privilege('anon', 'walkthru.walkthrough_invite_mail(uuid)', 'execute');"), 'f');
  assert.equal(sql("select has_function_privilege('authenticated', 'walkthru.walkthrough_invite_mail(uuid)', 'execute');"), 't');
});
