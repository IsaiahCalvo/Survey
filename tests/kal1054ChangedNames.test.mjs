// A name changed in Settings reaches the Walkthru profile (KAL-1054), which
// comments, @mentions and "mentioned you" mails read. In a disposable local
// Postgres: skips cleanly without schema walkthru and can run twice.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
const migration = readFileSync(join(root, 'supabase/migrations/20261230201500_walkthru_kal_1054_changed_names.sql'), 'utf8');
const pgBinDirs = ['/usr/lib/postgresql/17/bin', '/usr/lib/postgresql/16/bin', '/usr/lib/postgresql/15/bin']
  .filter((dir) => existsSync(join(dir, 'initdb')));
const env = { ...process.env, LC_ALL: 'C', LANG: 'C', PATH: [...pgBinDirs, process.env.PATH].join(':') };
const hasPostgres = ['initdb', 'pg_ctl', 'psql'].every((bin) => spawnSync('which', [bin], { env }).status === 0);

const ANN = '11111111-1111-4111-8111-111111111111';
const BEN = '22222222-2222-4222-8222-222222222222';
const GUEST = '33333333-3333-4333-8333-333333333333';
const USERS = `
  create schema auth;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb, is_anonymous boolean default false, last_sign_in_at timestamptz);
  insert into auth.users (id, email, raw_user_meta_data, is_anonymous) values
    ('${ANN}', 'ann@example.com', '{"full_name":"Ann Old","display_name":"Ann Old"}', false),
    ('${BEN}', 'ben@example.com', '{"first_name":"Ben","last_name":"New","full_name":"Ben New","display_name":"ben"}', false),
    ('${GUEST}', null, '{"display_name":"Someone","guest":true}', true);`;
const PROFILES = `
  create schema walkthru; create schema walkthru_app_private;
  create table walkthru.profiles (id uuid primary key, email text, display_name text);
  insert into walkthru.profiles values ('${ANN}', 'ann@example.com', 'Ann Old'), ('${BEN}', 'ben@example.com', 'ben'), ('${GUEST}', null, 'Gus Typed');`;

test('a changed name and email reach the Walkthru profile', { skip: !hasPostgres && 'no local Postgres' }, (t) => {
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
  const name = (id) => sql(`select display_name from walkthru.profiles where id = '${id}'`);

  sql(USERS);
  sql(migration); // no schema walkthru: nothing to do
  sql(PROFILES);
  sql(migration);
  assert.equal(name(BEN), 'Ben New', 'a name changed before the fix is caught up');
  assert.equal(name(GUEST), 'Gus Typed', "a guest keeps the name they typed");
  sql(migration);

  sql(`update auth.users set raw_user_meta_data = raw_user_meta_data || '{"first_name":"Anna","last_name":" Maria  Bell"}' where id = '${ANN}'`);
  assert.equal(name(ANN), 'Anna Maria Bell');
  sql(`update auth.users set raw_user_meta_data = raw_user_meta_data || '{"theme":"dark"}', last_sign_in_at = now()`);
  assert.equal(name(GUEST), 'Gus Typed', 'a change of something else leaves the name');
  sql(`update auth.users set raw_user_meta_data = '{"full_name":"ann@example.com"}' where id = '${ANN}'`);
  assert.equal(name(ANN), 'Anna Maria Bell', 'an email address is never shown as a name');
  sql(`update auth.users set email = 'anna@example.com' where id = '${ANN}'`);
  assert.equal(sql(`select email from walkthru.profiles where id = '${ANN}'`), 'anna@example.com');

  // A fault in the copy never stops the account's own change.
  sql(`alter table walkthru.profiles add constraint short check (length(display_name) < 20);
    update auth.users set raw_user_meta_data = '{"full_name":"A name that is far too long to keep"}' where id = '${BEN}'`);
  assert.equal(name(BEN), 'Ben New');
});
