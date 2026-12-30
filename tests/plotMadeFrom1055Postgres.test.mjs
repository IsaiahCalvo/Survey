// KAL-1055: a shared Plot job says which walks and Survey jobs it was made from,
// so a colleague who opens the same walk finds it. On a real PostgreSQL.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const enabled = process.env.SURVEY_POSTGRES_INTEGRATION === '1';
const migration = (name) => readFileSync(new URL(`../supabase/migrations/${name}.sql`, import.meta.url), 'utf8');
const person = (n) => `00000000-0000-4000-8000-00000000000${n}`;
const [OWNER, SHARER, VIEWER, EDITOR] = [1, 2, 3, 4].map(person);
const PROJECT = '00000000-0000-4000-8000-0000000000a1';
const OTHER_PROJECT = '00000000-0000-4000-8000-0000000000a2';
const JOB = '00000000-0000-4000-8000-0000000000b1';

test('KAL-1055: PostgreSQL finds the shared Plot job a walk was made into', { skip: !enabled }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'survey-plot-made-from-'));
  const cluster = join(dir, 'db');
  const run = (cmd, args, input) => execFileSync(cmd, args, {
    encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' }, input, stdio: ['pipe', 'pipe', 'pipe'],
  }).trim();
  const sql = (query) => run('psql', ['-h', dir, '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atq'], query);
  const as = (uid, query) => sql(`set role authenticated; set test.uid = '${uid}'; ${query}`);
  const save = (name, revision, before) => `select name from public.plot_save_job('${JOB}', '${PROJECT}', '${name}', 'A.plt', 1, 1, '${revision}', now()${before ? `, '${before}'` : ''});`;
  let started = false;
  try {
    run('initdb', ['-D', cluster, '-A', 'trust', '-U', 'postgres', '--no-locale']);
    run('pg_ctl', ['-D', cluster, '-l', join(dir, 'log'), '-o', `-k ${dir} -c listen_addresses=''`, '-w', 'start']);
    started = true;
    sql(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth;
      create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
      create function auth.role() returns text language sql stable as $$ select current_user::text $$;
      grant usage on schema auth to public;
      create table public.projects (
        id uuid primary key, user_id uuid, name text, updated_at timestamptz,
        user_archived_at timestamptz, archived boolean
      );
      create table public.project_collaborators (project_id uuid, user_id uuid, status text, role text);
      create function public.user_can_access_project(p uuid, r text) returns boolean language sql stable security definer as $$
        select coalesce(max(have.level), 0) >= (case r when 'owner' then 3 when 'editor' then 2 else 1 end) from (
          select 3 as level from public.projects where id = p and user_id = auth.uid()
          union all
          select case c.role when 'owner' then 3 when 'editor' then 2 else 1 end from public.project_collaborators c
           where c.project_id = p and c.user_id = auth.uid() and c.status = 'active'
        ) have $$;
      insert into auth.users values ('${OWNER}'), ('${SHARER}'), ('${VIEWER}'), ('${EDITOR}');
      insert into public.projects (id, user_id, name) values ('${PROJECT}', '${OWNER}', 'P'), ('${OTHER_PROJECT}', '${OWNER}', 'Q');
      insert into public.project_collaborators values
        ('${PROJECT}', '${SHARER}', 'active', 'editor'), ('${PROJECT}', '${VIEWER}', 'active', 'viewer'), ('${PROJECT}', '${EDITOR}', 'active', 'editor');
      ${migration('20261123213000_plot_kal_580_jobs')}
      ${migration('20261203060000_plot_save_job_base_revision')}
      ${migration('20261203070000_plot_kal_581_files')}
      ${migration('20261204000000_plot_r2_exact_upload_bytes')}
      ${migration('20261224120430_plot_kal_1001_lock_and_archive')}
      ${migration('20261230193000_plot_kal_1055_job_made_from')}
      ${migration('20261230193000_plot_kal_1055_job_made_from')}
    `);
    const note = (...sources) => `select public.plot_note_job_sources('${JOB}', array[${sources.map((each) => `'${each}'`).join(',')}]::text[]);`;
    const find = (source) => `select public.plot_jobs_made_from('${source}');`;
    const NOBODY = person(9);
    assert.equal(as(SHARER, save('A', 'r1')), 'A');
    assert.equal(as(SHARER, find('walkthru:w1')), '');

    // An editor says it once; the same again changes nothing, and what is no walk or Survey job stays out.
    assert.equal(as(SHARER, note('walkthru:w1', 'survey:s1', 'walkthru:w1', 'other:x', 'walkthru:')), 't');
    assert.equal(sql('select array_to_string(made_from, \',\') from plot.jobs;'), 'survey:s1,walkthru:w1');
    assert.equal(as(EDITOR, note('walkthru:w1', 'survey:s1')), 'f');

    // Whoever can open the Project finds it, and nobody else does or may change it.
    for (const uid of [OWNER, SHARER, VIEWER, EDITOR]) assert.equal(as(uid, find('walkthru:w1')), JOB);
    assert.equal(as(NOBODY, find('walkthru:w1')), '');
    assert.equal(as(VIEWER, note('walkthru:w2')), 'f');
    assert.equal(as(NOBODY, note('walkthru:w2')), 'f');
    assert.throws(() => sql("set role anon; select public.plot_jobs_made_from('walkthru:w1');"), /permission denied/);
    assert.throws(() => as('', note('walkthru:w2')), /Sign in/);

    // A later save keeps it, a locked job too. One in Archive is found, one taken out of its Project is not.
    assert.equal(as(SHARER, save('B', 'r2', 'r1')), 'B');
    as(SHARER, `select public.plot_lock_job('${JOB}');`);
    assert.equal(as(EDITOR, find('survey:s1')), JOB);
    as(SHARER, `select public.plot_unlock_job('${JOB}'); select public.plot_archive_job('${JOB}');`);
    assert.equal(as(EDITOR, find('survey:s1')), JOB);
    as(SHARER, `select public.plot_forget_archived_job('${JOB}');`);
    assert.equal(as(EDITOR, find('survey:s1')), '');
  } finally {
    if (started) run('pg_ctl', ['-D', cluster, '-m', 'fast', '-w', 'stop']);
    rmSync(dir, { recursive: true, force: true });
  }
});
