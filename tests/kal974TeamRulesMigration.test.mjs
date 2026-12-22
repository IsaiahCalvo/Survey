// KAL-974 team rules migration (20261222070000), in a disposable local
// Postgres: Project Activity never keeps an email, a Free account cannot make a
// Project invite, and a company member whose own invite is taken back keeps the
// company's access.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
const sqlText = readFileSync(join(root, 'supabase/migrations/20261222070000_kal_974_team_rules.sql'), 'utf8');
const pgBinDirs = ['/usr/lib/postgresql/17/bin', '/usr/lib/postgresql/16/bin', '/usr/lib/postgresql/15/bin']
  .filter((dir) => existsSync(join(dir, 'initdb')));
const env = { ...process.env, LC_ALL: 'C', LANG: 'C', PATH: [...pgBinDirs, process.env.PATH].join(':') };
const hasPostgres = ['initdb', 'pg_ctl', 'psql'].every((bin) => spawnSync('which', [bin], { env }).status === 0);

test('a Project\'s people follow the rules in local Postgres', { skip: !hasPostgres && 'no local Postgres' }, async (t) => {
  const temp = mkdtempSync(join(tmpdir(), 'survey-k974t-'));
  const data = join(temp, 'data');
  const socket = join(temp, 's');
  const port = 59000 + Math.floor(Math.random() * 3000);
  const psql = (source) => spawnSync('psql', ['-h', socket, '-p', String(port), '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atq', '-f', '-'], { encoding: 'utf8', env, input: source });
  const sql = (source) => {
    const result = psql(source);
    if (result.status !== 0) throw new Error(result.stderr);
    return result.stdout.trim();
  };
  spawnSync('mkdir', ['-p', socket]);
  const made = spawnSync('initdb', ['-D', data, '--auth=trust', '--no-locale', '-E', 'UTF8'], { encoding: 'utf8', env });
  if (made.status !== 0) {
    rmSync(temp, { recursive: true, force: true });
    t.skip(`initdb would not run here: ${String(made.stderr).slice(-200)}`);
    return;
  }
  chmodSync(temp, 0o755);
  const started = spawnSync('pg_ctl', ['-D', data, '-l', join(temp, 'pg.log'), '-o', `-F -p ${port} -k ${socket}`, '-w', 'start'], { encoding: 'utf8', timeout: 15000, env });
  if (started.status !== 0) {
    rmSync(temp, { recursive: true, force: true });
    t.skip('local Postgres would not start here');
    return;
  }
  t.after(() => {
    spawnSync('pg_ctl', ['-D', data, '-m', 'immediate', 'stop'], { stdio: 'ignore', env });
    rmSync(temp, { recursive: true, force: true });
  });

  const older = readFileSync(join(root, 'supabase/migrations/20261114130000_project_access.sql'), 'utf8');
  const companySync = older.slice(older.indexOf('CREATE OR REPLACE FUNCTION public._project_company_sync('));
  const [owner, editor, noName, free] = [1, 2, 3, 4].map((n) => `00000000-0000-4000-8000-00000000000${n}`);
  const [org, project] = ['00000000-0000-4000-8000-0000000000aa', '00000000-0000-4000-8000-0000000000bb'];
  sql(`
    create role anon; create role authenticated;
    create schema auth;
    create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb not null default '{}');
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.uid', true), '')::uuid $$;
    grant usage on schema auth to authenticated;
    create table public.projects (id uuid primary key, user_id uuid, company_id uuid, company_access text);
    create table public.organization_members (organization_id uuid, user_id uuid);
    create table public.project_collaborators (project_id uuid references public.projects on delete cascade, user_id uuid, invited_by uuid,
      role text, email text, status text default 'active', access_source text default 'invite', unique (project_id, user_id));
    create table public.project_events (n serial, project_id uuid references public.projects on delete cascade, action text, subject_id uuid, subject_name text);
    create table public.project_invites (project_id uuid, created_by uuid);
    create function public.project_event_add(p uuid, a text, s uuid, name text, f text, t text) returns void language sql security definer as
      $$ insert into public.project_events (project_id, action, subject_id, subject_name) select p, a, s, name where exists (select 1 from public.projects where id = p) $$;
    create function public.get_user_tier(p uuid) returns text language sql as $$ select case when p = '${free}' then 'free' else 'pro' end $$;
    alter table public.project_invites enable row level security;
    create policy own on public.project_invites for insert to authenticated with check (created_by = auth.uid());
    grant insert on public.project_invites to authenticated;
    insert into auth.users values ('${owner}', 'o@x.test', '{"full_name":"Olive"}'), ('${editor}', 'e@x.test', '{"full_name":"Ed Itor"}'),
      ('${noName}', 'n@x.test', '{"name":"n@x.test"}'), ('${free}', 'f@x.test', '{}');
    insert into public.projects values ('${project}', '${owner}', '${org}', 'viewer');
    insert into public.organization_members select '${org}', u::uuid from unnest(array['${owner}', '${editor}', '${noName}']) u;
    insert into public.project_events (project_id, action, subject_id, subject_name) values
      ('${project}', 'member_added', '${editor}', 'e@x.test'), ('${project}', 'member_added', '${noName}', 'n@x.test');
    ${companySync.slice(0, companySync.indexOf('$$;') + 3)}
  `);
  sql(sqlText);
  sql(sqlText); // it can run twice
  sql(`create trigger project_events_from_members after insert or update or delete on public.project_collaborators
    for each row execute function public.project_events_from_members();`);

  assert.equal(sql("select string_agg(coalesce(subject_name, '-'), ',' order by n) from public.project_events"), 'Ed Itor,-', 'old rows lose the email');

  const access = () => sql(`select coalesce((select role || ' ' || access_source from public.project_collaborators
    where project_id = '${project}' and user_id = '${editor}'), 'none')`);
  const invite = `insert into public.project_collaborators (project_id, user_id, role, email) values ('${project}', '${editor}', 'editor', 'e@x.test')`;
  const remove = (by) => sql(`begin; select set_config('t.uid', '${by}', true); delete from public.project_collaborators
    where project_id = '${project}' and user_id = '${editor}'; commit;`);
  sql(invite);
  remove(owner);
  assert.equal(access(), 'viewer company', 'a taken-back invite leaves the company role');
  sql(`delete from public.project_collaborators; ${invite}`);
  remove(editor);
  assert.equal(access(), 'none', 'someone who leaves stays out');
  sql(`update public.projects set company_access = null; ${invite}`);
  remove(owner);
  assert.equal(access(), 'none', 'a Private project gives nothing back');
  assert.equal(sql("select count(*) from public.project_events where subject_name like '%@%'"), '0');

  const inviteAs = (user) => psql(`begin; select set_config('t.uid', '${user}', true); set local role authenticated;
    insert into public.project_invites values ('${project}', '${user}'); rollback;`);
  assert.equal(inviteAs(owner).status, 0);
  assert.match(inviteAs(free).stderr, /row-level security/);
  sql(`delete from public.projects`);
});
