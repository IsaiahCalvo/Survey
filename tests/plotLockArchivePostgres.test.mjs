// KAL-1001: Plot's Lock and Archive on a real PostgreSQL. A locked job takes no
// change and can't go to Archive; only the person who shared it or the
// Project's owner may lock, archive or restore it; nothing deletes a row.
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

test('KAL-1001: PostgreSQL holds a locked Plot job still and keeps an archived one', { skip: !enabled }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'survey-plot-lock-'));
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
      ${migration('20261224120430_plot_kal_1001_lock_and_archive')}
    `);
    assert.equal(as(SHARER, save('A', 'r1')), 'A');

    // Who may lock and archive.
    for (const uid of [VIEWER, EDITOR]) {
      assert.throws(() => as(uid, `select public.plot_lock_job('${JOB}');`), /Only the person who shared this job/);
      assert.throws(() => as(uid, `select public.plot_archive_job('${JOB}');`), /Only the person who shared this job/);
    }
    assert.throws(() => as(EDITOR, 'update plot.jobs set locked_at = now();'), /Only the person who shared this job/);

    // Locked: the last save's file still lands, and then nothing changes.
    as(SHARER, `select public.plot_lock_job('${JOB}', 'Issued');`);
    assert.equal(as(SHARER, `select public.plot_job_role('${JOB}');`), 'editor');
    sql('update plot.jobs set file_key = plot.job_file_key(id, revision), file_bytes = 5;');
    assert.equal(as(SHARER, `select public.plot_job_role('${JOB}');`), 'viewer');
    assert.throws(() => sql("update plot.jobs set file_key = 'x';"), /This job is locked/);
    assert.throws(() => as(SHARER, save('B', 'r2', 'r1')), /This job is locked/);
    assert.throws(() => as(OWNER, `update plot.jobs set project_id = '${OTHER_PROJECT}';`), /This job is locked/);
    assert.throws(() => as(OWNER, `select public.plot_archive_job('${JOB}');`), /This job is locked/);
    assert.throws(() => as(SHARER, `select public.plot_remove_job('${JOB}');`), /This job is locked/);
    assert.equal(as(VIEWER, 'select name, locked_label, can_manage from public.plot_list_jobs_with_state();'), 'A|Issued|f');

    // Unlocked: it takes changes and goes to Archive and back.
    as(OWNER, `select public.plot_unlock_job('${JOB}');`);
    assert.equal(as(SHARER, save('B', 'r2', 'r1')), 'B');
    as(SHARER, `select public.plot_archive_job('${JOB}');`);
    assert.equal(as(OWNER, 'select count(*) from public.plot_list_jobs();'), '0');
    assert.equal(as(OWNER, 'select name, archived_at is not null from public.plot_list_jobs_with_state();'), 'B|t');
    assert.equal(as(VIEWER, 'select count(*) from public.plot_list_jobs_with_state();'), '0');
    as(OWNER, `select public.plot_archive_job('${JOB}', false);`);
    assert.equal(as(VIEWER, 'select count(*) from public.plot_list_jobs();'), '1');

    // Delete forever leaves the row; deleting the sharer's account works.
    as(SHARER, `select public.plot_archive_job('${JOB}'); select public.plot_forget_archived_job('${JOB}');`);
    assert.equal(as(OWNER, 'select count(*) from public.plot_list_jobs_with_state();'), '0');
    assert.equal(sql('select count(*) from plot.jobs where removed_at is not null;'), '1');
    sql(`delete from auth.users where id = '${SHARER}';`);
    assert.equal(sql('select created_by is null, name from plot.jobs;'), 't|B');
    assert.throws(() => as(EDITOR, `select public.plot_forget_archived_job('${JOB}');`), /Only the person who shared this job/);
  } finally {
    if (started) run('pg_ctl', ['-D', cluster, '-m', 'fast', '-w', 'stop']);
    rmSync(dir, { recursive: true, force: true });
  }
});
