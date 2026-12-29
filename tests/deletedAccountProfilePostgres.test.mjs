// KAL-1017: a deleted account takes its name and email in public.users with it,
// on a real PostgreSQL, and touches nobody else's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const enabled = process.env.SURVEY_POSTGRES_INTEGRATION === '1';
const MIGRATION = readFileSync(new URL('../supabase/migrations/20261229010000_kal_1017_deleted_account_profile.sql', import.meta.url), 'utf8');

const GONE = '00000000-0000-4000-8000-000000000001';
const STAYS = '00000000-0000-4000-8000-000000000002';

test('KAL-1017: PostgreSQL removes the profile row with the account', { skip: !enabled }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'survey-gone-profile-'));
  const cluster = join(dir, 'db');
  const run = (cmd, args, input) => execFileSync(cmd, args, {
    encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' }, input,
  }).trim();
  const sql = (query) => run('psql', ['-h', dir, '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atq'], query);
  let started = false;
  try {
    run('initdb', ['-D', cluster, '-A', 'trust', '-U', 'postgres', '--no-locale']);
    run('pg_ctl', ['-D', cluster, '-l', join(dir, 'log'), '-o', `-k ${dir} -c listen_addresses=''`, '-w', 'start']);
    started = true;
    sql(`
      create role anon;
      create role authenticated;
      create role auth_admin;
      create schema auth;
      grant usage on schema auth to auth_admin;
      create table auth.users (id uuid primary key);
      grant select, delete on auth.users to auth_admin;
      create table public.users (id uuid primary key, email text);
      insert into auth.users values ('${GONE}'), ('${STAYS}');
      insert into public.users values ('${GONE}', 'gone@example.com'), ('${STAYS}', 'stays@example.com');
      ${MIGRATION}
      ${MIGRATION}
    `);
    // The sign-in service deletes accounts, and has no rights on public.users.
    sql(`set role auth_admin; delete from auth.users where id = '${GONE}';`);
    assert.equal(sql('select email from public.users'), 'stays@example.com');
  } finally {
    if (started) run('pg_ctl', ['-D', cluster, '-m', 'immediate', 'stop']);
    rmSync(dir, { recursive: true, force: true });
  }
});
