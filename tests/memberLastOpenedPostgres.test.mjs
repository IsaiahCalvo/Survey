// KAL-1001: who may read when a person last opened a walk or a Plot job, on a
// real PostgreSQL. Only people who have the file now show, and only to someone
// who may see its people.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const enabled = process.env.SURVEY_POSTGRES_INTEGRATION === '1';
const FILE = readFileSync(new URL('../supabase/migrations/20261224173000_kal_1001_member_last_opened.sql', import.meta.url), 'utf8');
const id = (n) => `00000000-0000-4000-8000-0000000000${n}`;
const [OWNER, MEMBER, GONE, STRANGER, WAITING] = ['01', '02', '03', '04', '05'].map(id);
const [WALK, JOB, PROJECT, SHARE, OLD_SHARE, WAITING_SHARE] = ['a1', 'b1', 'c1', 'd1', 'd2', 'd3'].map(id);

test('KAL-1001: last opened shows for people who have the file, to people who may see them', { skip: !enabled }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'survey-last-opened-'));
  const cluster = join(dir, 'db');
  const run = (cmd, args, input) => execFileSync(cmd, args, {
    encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' }, input, stdio: ['pipe', 'pipe', 'pipe'],
  }).trim();
  const sql = (query) => run('psql', ['-h', dir, '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atq'], query);
  const as = (uid, query, guest = false) => sql(`set role authenticated; set test.uid = '${uid}'; set test.guest = '${guest}'; ${query}`);
  const walk = (uid, guest) => as(uid, `select coalesce(share_id::text, 'owner') from walkthru.walkthrough_member_activity('${WALK}') order by 1;`, guest);
  const job = (uid, guest) => as(uid, `select user_id from public.plot_job_member_activity('${JOB}') order by 1;`, guest);
  let started = false;
  try {
    run('initdb', ['-D', cluster, '-A', 'trust', '-U', 'postgres', '--no-locale']);
    run('pg_ctl', ['-D', cluster, '-l', join(dir, 'log'), '-o', `-k ${dir} -c listen_addresses=''`, '-w', 'start']);
    started = true;
    sql(`
      create role anon; create role authenticated;
      create schema auth; create schema walkthru; create schema walkthru_private; create schema plot;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
      create function auth.jwt() returns jsonb language sql stable as $$ select jsonb_build_object('is_anonymous', current_setting('test.guest', true) = 'true') $$;
      grant usage on schema auth, walkthru, plot to public;
      create table walkthru.walkthroughs (id uuid primary key, owner_id uuid);
      create table walkthru.walkthrough_opens (user_id uuid, walkthrough_id uuid, opened_at timestamptz default now());
      create table walkthru.walkthrough_shares (id uuid, walkthrough_id uuid, invitee_user_id uuid, accepted_at timestamptz, revoked_at timestamptz);
      create function walkthru_private.current_user_can_manage_walkthrough(p uuid) returns boolean language sql stable security definer as $$
        select exists (select 1 from walkthru.walkthroughs w where w.id = p and w.owner_id = auth.uid()) $$;
      create table public.projects (id uuid primary key, user_id uuid);
      create table public.project_collaborators (project_id uuid, user_id uuid, status text);
      create table plot.jobs (id uuid primary key, project_id uuid);
      create table plot.job_opens (user_id uuid, job_id uuid, opened_at timestamptz default now());
      create function public.user_can_access_project(p uuid, r text) returns boolean language sql stable security definer as $$
        select exists (select 1 from public.projects where id = p and user_id = auth.uid())
            or exists (select 1 from public.project_collaborators c where c.project_id = p and c.user_id = auth.uid() and c.status = 'active') $$;
      insert into walkthru.walkthroughs values ('${WALK}', '${OWNER}');
      insert into walkthru.walkthrough_shares values
        ('${SHARE}', '${WALK}', '${MEMBER}', now(), null),
        ('${OLD_SHARE}', '${WALK}', '${GONE}', now(), now()),
        ('${WAITING_SHARE}', '${WALK}', '${WAITING}', null, null);
      insert into walkthru.walkthrough_opens (user_id, walkthrough_id)
        select u::uuid, '${WALK}' from unnest(array['${OWNER}', '${MEMBER}', '${GONE}', '${STRANGER}', '${WAITING}']) u;
      insert into public.projects values ('${PROJECT}', '${OWNER}');
      insert into public.project_collaborators values ('${PROJECT}', '${MEMBER}', 'active'), ('${PROJECT}', '${GONE}', 'removed');
      insert into plot.jobs values ('${JOB}', '${PROJECT}');
      insert into plot.job_opens (user_id, job_id)
        select u::uuid, '${JOB}' from unnest(array['${OWNER}', '${MEMBER}', '${GONE}', '${STRANGER}']) u;
      ${FILE}
      ${FILE}
    `);

    assert.equal(walk(OWNER), [SHARE, 'owner'].join('\n'));
    for (const uid of [MEMBER, GONE, STRANGER]) assert.equal(walk(uid), '');
    assert.equal(walk(OWNER, true), '');

    for (const uid of [OWNER, MEMBER]) assert.equal(job(uid), [OWNER, MEMBER].join('\n'));
    for (const uid of [GONE, STRANGER]) assert.equal(job(uid), '');
    assert.equal(job(MEMBER, true), '');

    // Signed out, the calls are refused outright.
    for (const call of [`walkthru.walkthrough_member_activity('${WALK}')`, `public.plot_job_member_activity('${JOB}')`]) {
      assert.throws(() => sql(`set role anon; select * from ${call};`), /permission denied/);
    }
  } finally {
    if (started) run('pg_ctl', ['-D', cluster, '-m', 'immediate', 'stop']);
    rmSync(dir, { recursive: true, force: true });
  }
});
