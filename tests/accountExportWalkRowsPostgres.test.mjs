// KAL-1017: account_export_walkthru_rows on a real PostgreSQL. It returns what
// a person owns, everything on their walks whoever made it, and what they wrote
// on other people's walks; never someone else's labels, and never a link token.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const enabled = process.env.SURVEY_POSTGRES_INTEGRATION === '1';
const MIGRATION = readFileSync(new URL('../supabase/migrations/20261228235000_kal_1017_export_walk_rows.sql', import.meta.url), 'utf8');

const ME = '00000000-0000-4000-8000-000000000001';
const OTHER = '00000000-0000-4000-8000-000000000002';
const MINE = '00000000-0000-4000-8000-0000000000a1';
const THEIRS = '00000000-0000-4000-8000-0000000000a2';

test('KAL-1017: PostgreSQL returns a walk\'s comments, answers and marks with it', { skip: !enabled }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'survey-walk-export-'));
  const cluster = join(dir, 'db');
  const run = (cmd, args, input) => execFileSync(cmd, args, {
    encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' }, input,
  }).trim();
  const sql = (query) => run('psql', ['-h', dir, '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atq'], query);
  const rows = (user) => sql(`
    select set_config('test.role', 'service_role', false) \\g /dev/null
    select table_name || ':' || coalesce(row_data ->> 'id', '-') from public.account_export_walkthru_rows('${user}');
  `).split('\n').sort();
  let started = false;
  try {
    run('initdb', ['-D', cluster, '-A', 'trust', '-U', 'postgres', '--no-locale']);
    run('pg_ctl', ['-D', cluster, '-l', join(dir, 'log'), '-o', `-k ${dir} -c listen_addresses=''`, '-w', 'start']);
    started = true;
    sql(`
      create role anon;
      create role authenticated;
      create role service_role;
      create schema auth;
      create table auth.users (id uuid primary key);
      create function auth.role() returns text language sql as $$ select coalesce(nullif(current_setting('test.role', true), ''), 'anon') $$;
      insert into auth.users values ('${ME}'), ('${OTHER}');
      ${MIGRATION}
    `);
    // A database without Walkthru's tables answers with nothing, not an error.
    assert.deepEqual(rows(ME), ['']);

    sql(`
      create schema walkthru;
      create table walkthru.profiles (id uuid primary key);
      create table walkthru.walkthroughs (id uuid primary key, owner_id uuid references auth.users, name text);
      create table walkthru.templates (id text, owner_id uuid references auth.users);
      create table walkthru.annotations (id text, owner_id uuid references auth.users, walkthrough_id uuid);
      create table walkthru.annotation_comments (id text, author_id uuid, walkthrough_id uuid);
      create table walkthru.pdf_form_values (id text, updated_by uuid, walkthrough_id uuid);
      create table walkthru.walkthrough_labels (id text, user_id uuid, walkthrough_id uuid);
      create table walkthru.walkthrough_guest_links (id text, created_by uuid, walkthrough_id uuid, token_hash text);
      insert into walkthru.profiles values ('${ME}'), ('${OTHER}');
      insert into walkthru.walkthroughs values ('${MINE}', '${ME}', 'Mine'), ('${THEIRS}', '${OTHER}', 'Theirs');
      insert into walkthru.templates values ('t-mine', '${ME}'), ('t-theirs', '${OTHER}');
      insert into walkthru.annotations values
        ('mark-mine', '${ME}', '${MINE}'), ('mark-on-mine', '${OTHER}', '${MINE}'), ('mark-theirs', '${OTHER}', '${THEIRS}');
      insert into walkthru.annotation_comments values
        ('said-on-mine', '${OTHER}', '${MINE}'), ('i-said', '${ME}', '${THEIRS}'), ('not-mine', '${OTHER}', '${THEIRS}');
      insert into walkthru.pdf_form_values values ('answer', '${OTHER}', '${MINE}'), ('their-answer', '${OTHER}', '${THEIRS}');
      insert into walkthru.walkthrough_labels values ('my-label', '${ME}', '${THEIRS}'), ('their-label', '${OTHER}', '${MINE}');
      insert into walkthru.walkthrough_guest_links values ('link', '${ME}', '${MINE}', 'secret');
    `);
    assert.deepEqual(rows(ME), [
      'annotation_comments:i-said',
      'annotation_comments:said-on-mine',
      'annotations:mark-mine',
      'annotations:mark-on-mine',
      'pdf_form_values:answer',
      `profiles:${ME}`,
      'templates:t-mine',
      'walkthrough_guest_links:link',
      'walkthrough_labels:my-label',
      `walkthroughs:${MINE}`,
    ]);
    assert.equal(sql(`
      select set_config('test.role', 'service_role', false) \\g /dev/null
      select count(*) from public.account_export_walkthru_rows('${ME}') where row_data::text like '%secret%';
    `), '0');
    assert.throws(() => sql(`select * from public.account_export_walkthru_rows('${ME}')`), /service role required/);
    assert.equal(sql(`select has_function_privilege('authenticated', 'public.account_export_walkthru_rows(uuid)', 'execute')`), 'f');
  } finally {
    if (started) run('pg_ctl', ['-D', cluster, '-m', 'immediate', 'stop']);
    rmSync(dir, { recursive: true, force: true });
  }
});
