// A company's plain member may take back a document they made that nobody has
// opened (KAL-1054): half a job file whose window was closed. In a disposable
// local Postgres: skips cleanly without schema walkthru and can run twice.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
const migration = readFileSync(join(root, 'supabase/migrations/20261231101500_walkthru_kal_1054_take_back_unopened.sql'), 'utf8');
const pgBinDirs = ['/usr/lib/postgresql/17/bin', '/usr/lib/postgresql/16/bin', '/usr/lib/postgresql/15/bin']
  .filter((dir) => existsSync(join(dir, 'initdb')));
const env = { ...process.env, LC_ALL: 'C', LANG: 'C', PATH: [...pgBinDirs, process.env.PATH].join(':') };
const hasPostgres = ['initdb', 'pg_ctl', 'psql'].every((bin) => spawnSync('which', [bin], { env }).status === 0);

const [ADMIN, MEMBER, COLLEAGUE, LEFT] = [1, 2, 3, 4].map((n) => `${n}`.repeat(8) + '-1111-4111-8111-111111111111');
const walk = (n) => `aaaaaaa${n}-1111-4111-8111-111111111111`;
const ORG = 'bbbbbbbb-1111-4111-8111-111111111111';
const TABLES = `
  create schema walkthru; create schema walkthru_private;
  create table walkthru.walkthroughs (id uuid primary key, owner_id uuid, organization_id uuid, deleted_at timestamptz, locked_at timestamptz);
  create table walkthru.organization_members (organization_id uuid, user_id uuid, role text, status text);
  create table walkthru.walkthrough_opens (user_id uuid, walkthrough_id uuid);
  create table walkthru_private.walkthrough_upload_scaffolds (walkthrough_id uuid, status text);
  create function walkthru_private.user_can_manage_walkthrough(p_user_id uuid, p_walkthrough_id uuid) returns boolean language sql as $$
    select exists (select 1 from walkthru.walkthroughs w where w.id = p_walkthrough_id and ((w.organization_id is null and w.owner_id = p_user_id)
      or exists (select 1 from walkthru.organization_members m where m.organization_id = w.organization_id and m.user_id = p_user_id and m.status = 'active' and m.role in ('owner', 'admin')))) $$;
  create function walkthru_private.audio_actor_can_manage_walkthrough(p_user_id uuid, p_walkthrough_id uuid) returns boolean language sql as $$
    select walkthru_private.user_can_manage_walkthrough(p_user_id, p_walkthrough_id) $$;
  insert into walkthru.organization_members values ('${ORG}', '${ADMIN}', 'owner', 'active'), ('${ORG}', '${MEMBER}', 'member', 'active'),
    ('${ORG}', '${COLLEAGUE}', 'member', 'active'), ('${ORG}', '${LEFT}', 'member', 'removed');
  insert into walkthru.walkthroughs values
    ('${walk(1)}', '${MEMBER}', '${ORG}', null, null), ('${walk(2)}', '${MEMBER}', '${ORG}', null, null),
    ('${walk(3)}', '${MEMBER}', '${ORG}', null, now()), ('${walk(4)}', '${MEMBER}', '${ORG}', null, null),
    ('${walk(5)}', '${LEFT}', '${ORG}', null, null), ('${walk(6)}', '${MEMBER}', null, null, null);
  insert into walkthru.walkthrough_opens values ('${COLLEAGUE}', '${walk(2)}'), ('${MEMBER}', '${walk(6)}');
  insert into walkthru_private.walkthrough_upload_scaffolds values ('${walk(4)}', 'pending');`;

test('a member may take back what they made and nobody opened', { skip: !hasPostgres && 'no local Postgres' }, (t) => {
  const temp = mkdtempSync(join(tmpdir(), 'survey-kal1054-'));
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
  const sql = (text) => {
    const run = spawnSync('psql', ['-h', socket, '-p', String(port), '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atq'], { input: text, encoding: 'utf8', env });
    assert.equal(run.status, 0, run.stderr);
    return run.stdout.trim();
  };
  const may = (user, n) => sql(`select walkthru_private.audio_actor_can_manage_walkthrough('${user}', '${walk(n)}')`) === 't';

  sql(migration); // no schema walkthru: nothing to do
  sql(TABLES);
  assert.equal(may(MEMBER, 1), false, 'the fault: the maker could not');
  sql(migration);
  sql(migration);

  assert.equal(may(MEMBER, 1), true, 'the maker, not opened yet');
  assert.equal(may(COLLEAGUE, 1), false, 'not a colleague');
  assert.equal(may(MEMBER, 2), false, 'opened: it is the company\'s');
  assert.equal(may(MEMBER, 3), false, 'locked');
  assert.equal(may(MEMBER, 4), false, 'its upload is still going');
  assert.equal(may(LEFT, 5), false, 'no longer in the company');
  assert.equal(may(MEMBER, 6), true, 'their own, with no company, as before');
  for (const n of [1, 2, 3, 5]) assert.equal(may(ADMIN, n), true, `the owner of the company, ${n}`);
});
