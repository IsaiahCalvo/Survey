// Only the owner may set a project's or template's archive columns, on a real
// PostgreSQL. An Editor keeps renaming and describing; the nightly sweep and
// plan changes (no signed-in user) keep working.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const enabled = process.env.SURVEY_POSTGRES_INTEGRATION === '1';
const FILE = readFileSync(new URL('../supabase/migrations/20261227200000_only_the_owner_archives.sql', import.meta.url), 'utf8');
const id = (n) => `00000000-0000-4000-8000-0000000000${n}`;
const [OWNER, EDITOR, PROJECT, TEMPLATE] = ['01', '02', 'c1', 'd1'].map(id);

test('only the owner archives a project or a template', { skip: !enabled }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'survey-owner-archives-'));
  const cluster = join(dir, 'db');
  const run = (cmd, args, input) => execFileSync(cmd, args, {
    encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' }, input, stdio: ['pipe', 'pipe', 'pipe'],
  }).trim();
  const sql = (query) => run('psql', ['-h', dir, '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atq'], query);
  const as = (uid, query) => sql(`set role authenticated; set test.role = 'authenticated'; set test.uid = '${uid}'; ${query}`);
  let started = false;
  try {
    run('initdb', ['-D', cluster, '-A', 'trust', '-U', 'postgres', '--no-locale']);
    run('pg_ctl', ['-D', cluster, '-l', join(dir, 'log'), '-o', `-k ${dir} -c listen_addresses=''`, '-w', 'start']);
    started = true;
    sql(`
      create role anon; create role authenticated;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
      create function auth.role() returns text language sql stable as $$ select nullif(current_setting('test.role', true), '') $$;
      grant usage on schema auth to public;
      create table public.projects (id uuid primary key, user_id uuid, name text, description text, archived boolean not null default false,
        archived_by_downgrade boolean not null default false, user_archived_at timestamptz, user_archive_expires_at timestamptz, user_archived_by uuid, archive_group_id uuid);
      create table public.templates (id uuid primary key, user_id uuid, name text,
        user_archived_at timestamptz, user_archive_expires_at timestamptz, user_archived_by uuid, archive_group_id uuid);
      grant select, update on public.projects, public.templates to authenticated;
      insert into public.projects (id, user_id, name) values ('${PROJECT}', '${OWNER}', 'Tower');
      insert into public.templates (id, user_id, name) values ('${TEMPLATE}', '${OWNER}', 'Cameras');
    `);
    sql(FILE);
    sql(FILE); // a second run changes nothing

    for (const table of ['projects', 'templates']) {
      for (const change of ['user_archived_at = now()', "user_archive_expires_at = now() - interval '1 day'", `user_archived_by = '${EDITOR}'`]) {
        assert.throws(() => as(EDITOR, `update public.${table} set ${change};`), /only_the_owner_can_archive/, `${table}: ${change}`);
      }
      as(EDITOR, `update public.${table} set name = 'Renamed';`);
      as(OWNER, `update public.${table} set user_archived_at = now(), user_archive_expires_at = now() + interval '30 days';`);
      as(OWNER, `update public.${table} set user_archived_at = null, user_archive_expires_at = null;`);
      sql(`update public.${table} set user_archived_at = now();`);
      assert.equal(sql(`select name || (user_archived_at is not null)::text from public.${table};`), 'Renamedtrue');
    }
    assert.throws(() => as(EDITOR, 'update public.projects set archived = true;'), /only_the_owner_can_archive/);
  } finally {
    if (started) run('pg_ctl', ['-D', cluster, '-m', 'immediate', 'stop']);
    rmSync(dir, { recursive: true, force: true });
  }
});
