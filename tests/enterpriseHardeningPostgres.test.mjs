import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const migration = (name) => readFileSync(new URL(`../supabase/migrations/${name}.sql`, import.meta.url), 'utf8');

test('Postgres enforces SSO provider binding, pending-code cap and sliding rate limit', {
  skip: process.env.SURVEY_POSTGRES_INTEGRATION !== '1',
}, () => {
  const dir = mkdtempSync(join(tmpdir(), 'survey-enterprise-pg-'));
  const cluster = join(dir, 'db');
  const run = (cmd, args, input) => execFileSync(cmd, args, { encoding: 'utf8', input, env: { ...process.env, LC_ALL: 'C' } }).trim();
  const sql = (query) => run('psql', ['-h', dir, '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atq'], query);
  const user = '20000000-0000-4000-8000-000000000001';
  const provider = '20000000-0000-4000-8000-000000000002';
  const hook = (method, providerId = provider, userId = user) => {
    const event = { user_id: userId, claims: { email: 'operator@company.example', amr: [{ method, provider: providerId }] } };
    return sql(`select coalesce(public.custom_access_token_hook('${JSON.stringify(event)}')->'error'->>'http_code', 'allowed');`);
  };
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
      create schema storage;
      create table auth.users (id uuid, email text);
      create table auth.sso_providers (id uuid, disabled boolean);
      create table auth.sso_domains (sso_provider_id uuid, domain text);
      create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
      create table storage.buckets (id text, name text, public boolean, file_size_limit bigint);
      create table storage.objects (bucket_id text, name text);
      create function storage.foldername(text) returns text[] language sql as $$ select array[]::text[] $$;
      create table public.organizations (id uuid, sso_provider_id uuid, require_sso boolean);
      create table public.organization_domains (organization_id uuid, domain text, verified_at timestamptz);
      create table public.agent_links (status text, code_expires_at timestamptz, created_at timestamptz default now());
      create function public._amr_has_sso(jsonb) returns boolean language sql as $$
        select exists (select 1 from jsonb_array_elements($1) entry where entry->>'method' like 'sso%')
      $$;
      create function public._sso_required_for_email(text) returns boolean language sql as $$
        select $1 like '%@company.example'
      $$;
      insert into auth.users values ('${user}', 'operator@company.example');
      insert into auth.sso_providers values ('${provider}', false);
      insert into auth.sso_domains values ('${provider}', 'company.example');
      insert into public.organizations values ('${provider}', '${provider}', true);
      insert into public.organization_domains values ('${provider}', 'company.example', now());
      ${migration('20261021190100_agent_link_ip_limit')}
      insert into public.agent_links(status, code_expires_at)
        select 'pending', now() + interval '5 minutes' from generate_series(1, 4);
      ${migration('20261204020100_sso_fail_closed_and_agent_ip_limit')}
    `);
    assert.equal(hook('sso/saml'), 'allowed');
    assert.equal(hook('password'), '403');
    assert.equal(hook('sso/saml', user), '403');
    assert.equal(hook('sso/saml', provider, 'invalid-uuid'), '403');
    sql('update auth.sso_providers set disabled = true;');
    assert.equal(hook('sso/saml'), '403');
    sql("update auth.users set email = 'operator@personal.example';");
    assert.equal(hook('password'), 'allowed');
    assert.equal(hook('sso/saml'), '403');
    sql("insert into agent_links(status, code_expires_at) values ('pending', now() + interval '5 minutes');");
    assert.throws(() => sql("insert into agent_links(status, code_expires_at) values ('pending', now() + interval '5 minutes');"), /agent_link_ip_limit/);
    sql("update agent_links set code_expires_at = now() - interval '1 second';");
    sql("insert into agent_links(status, code_expires_at) values ('pending', now() + interval '5 minutes');");
    const consume = () => Number(sql("set role service_role; select consume_edge_rate_limit('ip', 2);"));
    assert.equal(consume(), 0);
    assert.equal(consume(), 0);
    assert.ok(consume() > 0);
    assert.throws(() => sql("set role authenticated; select consume_edge_rate_limit('ip', 2);"), /permission denied/);
    sql("update edge_rate_limits set hits = array[now() - interval '61 seconds', now()] where key = 'ip';");
    assert.equal(consume(), 0);
    assert.ok(consume() > 0);
  } finally {
    if (started) run('pg_ctl', ['-D', cluster, '-m', 'fast', '-w', 'stop']);
    rmSync(dir, { recursive: true, force: true });
  }
});
