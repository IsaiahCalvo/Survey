// A file sent on its own, with no Project (supabase/migrations/
// 20261224120400_kal_1001_transfers_without_a_project.sql), run on a throwaway
// local Postgres: only the person who sent it can open it, and a Project's
// transfers keep their rules.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const tool = (name) => {
  try { return execFileSync('which', [name], { encoding: 'utf8' }).trim(); }
  catch { return ''; }
};
const pgEnv = { ...process.env, LC_ALL: 'C', LANG: 'C' };
const ALICE = '11111111-1111-4111-8111-111111111111';
const BOB = '22222222-2222-4222-8222-222222222222';
const PROJECT = '33333333-3333-4333-8333-333333333333';
const migration = (name) => readFileSync(new URL(`../supabase/migrations/${name}.sql`, import.meta.url), 'utf8');

test('a transfer with no Project is its sender\'s alone', {
  skip: !tool('initdb') || !tool('pg_ctl') || !tool('psql') || process.getuid?.() === 0,
}, () => {
  const cluster = mkdtempSync(join(tmpdir(), 'survey-own-transfer-'));
  const socket = join(cluster, 'socket');
  const data = join(cluster, 'data');
  const port = String(32000 + Math.floor(Math.random() * 10000));
  let started = false;
  const psql = (sql) => execFileSync('psql', ['-h', socket, '-p', port, '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atq'],
    { input: sql, encoding: 'utf8', env: pgEnv, stdio: ['pipe', 'pipe', 'pipe'] }).trim();
  const as = (uid, sql) => psql(`
    set role authenticated;
    select set_config('request.jwt.claims', '{"sub":"${uid}","role":"authenticated"}', false);
    ${sql}`).split('\n').pop();
  const create = (uid, project) => JSON.parse(as(uid, `select public.suite_create_transfer(${project}, 'walkthru', 'survey', 'Plan', 12);`));
  const seen = (uid, id) => as(uid, `select coalesce((public.suite_get_transfer('${id}')).id::text, 'none');`);

  try {
    mkdirSync(socket);
    execFileSync('initdb', ['-D', data, '-A', 'trust', '-U', 'postgres', '--no-locale'], { stdio: 'ignore', env: pgEnv });
    execFileSync('pg_ctl', ['-D', data, '-l', join(cluster, 'pg.log'), '-o', `-F -k ${socket} -p ${port}`, '-w', 'start'], { stdio: 'ignore', env: pgEnv });
    started = true;
    // Alice owns the Project; Bob has no part in it.
    psql(`
      create role anon; create role authenticated; create role service_role;
      create schema auth;
      grant usage on schema auth to authenticated, anon, service_role;
      create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid language sql stable
        as $$ select nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'sub', '')::uuid $$;
      grant usage on schema public to authenticated, anon, service_role;
      create table public.projects (id uuid primary key, user_id uuid);
      create function public.user_can_access_project(proj_id uuid, required_role text default 'viewer') returns boolean
        language sql stable as $$ select exists (select 1 from public.projects where id = proj_id and user_id = auth.uid()) $$;
      grant select on public.projects to authenticated;
      insert into auth.users values ('${ALICE}'), ('${BOB}');
      insert into public.projects values ('${PROJECT}', '${ALICE}');
    `);
    psql(migration('20261207000000_suite_transfers'));
    psql(migration('20261224120400_kal_1001_transfers_without_a_project'));

    const own = create(BOB, 'null');
    assert.equal(own.r2_key, `suite-transfers/own/${own.id}.kvjob`);
    assert.equal(seen(BOB, own.id), own.id);
    assert.equal(seen(ALICE, own.id), 'none');
    // The server marks it ready for its sender, and for nobody else.
    const commit = (uid) => psql(`select public.suite_commit_verified_transfer('${own.id}', 12, '${uid}');`);
    assert.throws(() => commit(ALICE), /insufficient|permission/i);
    assert.equal(commit(BOB), 't');

    const inProject = create(ALICE, `'${PROJECT}'`);
    assert.equal(inProject.r2_key, `suite-transfers/${PROJECT}/${inProject.id}.kvjob`);
    assert.equal(seen(ALICE, inProject.id), inProject.id);
    assert.equal(seen(BOB, inProject.id), 'none');
    assert.throws(() => create(BOB, `'${PROJECT}'`), /insufficient|permission/i);
    assert.throws(() => psql("set role anon; select public.suite_create_transfer(null, 'plot', 'survey', '', 12);"), /permission denied/);
  } finally {
    if (started) execFileSync('pg_ctl', ['-D', data, '-m', 'immediate', 'stop'], { stdio: 'ignore', env: pgEnv });
    rmSync(cluster, { recursive: true, force: true });
  }
});
