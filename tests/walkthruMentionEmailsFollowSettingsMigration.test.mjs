// Walkthru mention emails and Settings, Notifications (20270102010000): the
// function is the one 20261116070000 made with a single condition added, and
// in a disposable local Postgres it skips cleanly without schema walkthru,
// runs twice, leaves out the people who turned 'mentions' off, keeps everyone
// else, and keeps its grants.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
const read = (name) => readFileSync(join(root, 'supabase/migrations', name), 'utf8');
const before = read('20261116070000_walkthru_kal_610_annotation_comments.sql');
const sqlText = read('20270102010000_walkthru_mention_emails_follow_settings.sql');
const ADDED = `\n    and not coalesce((u.raw_user_meta_data->'email_off') @> '["mentions"]'::jsonb, false)`;
const functionIn = (sql) => {
  const from = sql.indexOf('create or replace function walkthru.claim_annotation_comment_mentions');
  return sql.slice(from, sql.indexOf('$fn$;', from) + 5);
};

test('the function is the old one, word for word, with one condition added', () => {
  assert.equal(functionIn(sqlText).split(ADDED).length, 2);
  assert.equal(functionIn(sqlText).replace(ADDED, ''), functionIn(before));
  for (const grant of [
    'revoke all on function walkthru.claim_annotation_comment_mentions(uuid) from public, anon;',
    'grant execute on function walkthru.claim_annotation_comment_mentions(uuid) to authenticated;',
  ]) {
    assert.ok(before.includes(grant) && sqlText.includes(grant), grant);
  }
  assert.doesNotMatch(sqlText.replace(/--[^\n]*/g, ''), /\bdrop\b|\bpublic\./i);
});

const pgBinDirs = ['/usr/lib/postgresql/17/bin', '/usr/lib/postgresql/16/bin', '/usr/lib/postgresql/15/bin']
  .filter((dir) => existsSync(join(dir, 'initdb')));
const env = { ...process.env, LC_ALL: 'C', LANG: 'C', PATH: [...pgBinDirs, process.env.PATH].join(':') };
const hasPostgres = ['initdb', 'pg_ctl', 'psql'].every((bin) => spawnSync('which', [bin], { env }).status === 0);

test('people who turned mention emails off are left out, in local Postgres', { skip: !hasPostgres && 'no local Postgres' }, (t) => {
  const temp = mkdtempSync(join(tmpdir(), 'survey-wtmail-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const data = join(temp, 'data');
  const socket = join(temp, 's');
  const port = 59000 + Math.floor(Math.random() * 3000);
  const sql = (source) => {
    const result = spawnSync('psql', ['-h', socket, '-p', String(port), '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atq', '-f', '-'], { encoding: 'utf8', env, input: source });
    if (result.status !== 0) throw new Error(`psql failed (${result.status})\n${result.stdout}\n${result.stderr}`);
    return result.stdout.trim();
  };
  mkdirSync(socket);
  const made = spawnSync('initdb', ['-D', data, '--auth=trust', '--no-locale', '-E', 'UTF8'], { encoding: 'utf8', env });
  if (made.status !== 0) {
    t.skip(`initdb would not run here: ${String(made.stderr).slice(-200)}`);
    return;
  }
  chmodSync(temp, 0o755);
  const started = spawnSync('pg_ctl', ['-D', data, '-l', join(temp, 'pg.log'), '-o', `-F -p ${port} -k ${socket}`, '-w', 'start'], { encoding: 'utf8', timeout: 15000, env });
  if (started.status !== 0) {
    t.skip('local Postgres would not start here');
    return;
  }
  t.after(() => spawnSync('pg_ctl', ['-D', data, '-m', 'immediate', 'stop'], { stdio: 'ignore', env }));

  sql(sqlText);
  assert.equal(sql("select to_regnamespace('walkthru') is null;"), 't', 'skips without schema walkthru');

  const id = (n) => `11111111-1111-4111-8111-${String(n).padStart(12, '0')}`;
  const AUTHOR = id(1);
  const WALK = id(50);
  const FLOOR = id(60);
  // One person for each thing email_off can hold; only the first two are off.
  const people = [
    ['off', { email_off: ['mentions'] }],
    ['bothoff', { email_off: ['assigned', 'mentions'] }],
    ['assignedoff', { email_off: ['assigned'] }],
    ['emptylist', { email_off: [] }],
    ['word', { email_off: 'mentions' }],
    ['object', { email_off: { mentions: true } }],
    ['null', { email_off: null }],
    ['nochoice', { full_name: 'Nora' }],
    ['nometa', null],
  ].map(([name, meta], i) => ({ name, meta, uid: id(10 + i) }));
  const STRANGER = id(40);

  sql(`
    CREATE ROLE anon NOLOGIN;
    CREATE ROLE authenticated NOLOGIN;
    CREATE ROLE service_role NOLOGIN;
    CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    GRANT USAGE ON SCHEMA auth TO authenticated;
    CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, raw_user_meta_data jsonb);
    CREATE SCHEMA walkthru;
    CREATE SCHEMA walkthru_private;
    GRANT USAGE ON SCHEMA walkthru TO authenticated;
    CREATE TABLE walkthru.walkthroughs (id uuid PRIMARY KEY, owner_id uuid NOT NULL, organization_id uuid, deleted_at timestamptz, name text);
    CREATE TABLE walkthru.floors (id uuid PRIMARY KEY, walkthrough_id uuid NOT NULL);
    CREATE TABLE walkthru.walkthrough_shares (walkthrough_id uuid NOT NULL, invitee_user_id uuid, revoked_at timestamptz);
    CREATE TABLE walkthru.organization_members (organization_id uuid, user_id uuid, status text);
    CREATE TABLE walkthru.profiles (id uuid PRIMARY KEY, display_name text);
    ${['write', 'read', 'manage'].map((verb) => `CREATE FUNCTION walkthru_private.current_user_can_${verb}_walkthrough(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ select true $$;`).join('\n')}
    INSERT INTO walkthru.walkthroughs VALUES ('${WALK}', '${AUTHOR}', null, null, 'Collier NYC');
    INSERT INTO walkthru.floors VALUES ('${FLOOR}', '${WALK}');
    INSERT INTO auth.users VALUES ('${AUTHOR}', 'author@example.com', '{"full_name":"Mia"}'), ('${STRANGER}', 'stranger@example.com', '{}');
    ${people.map(({ name, meta, uid }) => `
      INSERT INTO auth.users VALUES ('${uid}', '${name}@example.com', ${meta ? `'${JSON.stringify(meta)}'` : 'null'});
      INSERT INTO walkthru.walkthrough_shares VALUES ('${WALK}', '${uid}', null);`).join('')}
  `);
  sql(before);

  const describe = () => sql(`
    select pg_get_function_arguments(p.oid) || '|' || pg_get_function_result(p.oid) || '|' || p.prosecdef || '|' || p.provolatile::text
           || '|' || p.proconfig::text || '|' || p.proacl::text
    from pg_proc p where p.oid = 'walkthru.claim_annotation_comment_mentions(uuid)'::regprocedure;`);
  const shape = describe();
  let next = 100;
  const claim = (caller = AUTHOR) => {
    const comment = id(next += 1);
    sql(`insert into walkthru.annotation_comments (id, walkthrough_id, floor_id, page_index, author_id, body, mentions)
      values ('${comment}', '${WALK}', '${FLOOR}', 0, '${AUTHOR}', 'look', array['${[...people.map((p) => p.uid), STRANGER, AUTHOR].join("','")}']::uuid[]);`);
    const ask = (who) => sql(`
      begin;
      set local role authenticated;
      set local request.jwt.claim.sub = '${who}';
      select split_part(email, '@', 1) from walkthru.claim_annotation_comment_mentions('${comment}');
      commit;`).split('\n').filter(Boolean).sort();
    return { first: ask(caller), again: ask(AUTHOR) };
  };

  const everyone = people.map((p) => p.name).sort();
  assert.deepEqual(claim().first, everyone, 'before: everyone on the walk');

  sql(sqlText);
  sql(sqlText);
  const wanted = everyone.filter((name) => name !== 'off' && name !== 'bothoff');
  const { first, again } = claim();
  assert.deepEqual(first, wanted);
  assert.deepEqual(again, [], 'still once for a comment');
  assert.deepEqual(claim(STRANGER).first, [], 'still only its author');
  assert.equal(describe(), shape, 'same arguments, result, security, search_path and grants');
  assert.equal(sql("select has_function_privilege('anon', 'walkthru.claim_annotation_comment_mentions(uuid)', 'execute');"), 'f');
});
