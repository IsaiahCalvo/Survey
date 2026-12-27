// The Block and Typical a company picks for a walk's Categories in Plot (KAL-1011,
// supabase/migrations/20261227000500_kal_1011_plot_category_picks.sql), run on a throwaway local Postgres.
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
const BEN = '22222222-2222-4222-8222-222222222222';
const EVE = '33333333-3333-4333-8333-333333333333';
const ACME = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

test("a company's people share its picks, and nobody else reads or changes them", {
  skip: !tool('initdb') || !tool('pg_ctl') || !tool('psql'),
}, () => {
  const cluster = mkdtempSync(join(tmpdir(), 'survey-plot-picks-postgres-'));
  const socket = join(cluster, 'socket');
  const data = join(cluster, 'data');
  const port = String(32000 + Math.floor(Math.random() * 10000));
  let started = false;
  const psql = (sql) => execFileSync('psql', ['-h', socket, '-p', port, '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atq'],
    { input: sql, encoding: 'utf8', env: pgEnv, stdio: ['pipe', 'pipe', 'pipe'] }).trim();
  // Run as a signed-in person, like PostgREST does.
  const as = (uid, sql) => psql(`
    set role authenticated;
    select set_config('request.jwt.claims', '{"sub":"${uid}","role":"authenticated"}', false);
    ${sql}`).split('\n').slice(1).join('\n');
  const refused = (run) => assert.throws(run, /permission denied|violates row-level security/);
  const pick = (org, category, block, typical = '') => `
    insert into public.plot_category_picks (organization_id, category, block_id, typical_id)
    values ('${org}', '${category}', '${block}', '${typical}')
    on conflict (organization_id, category) do update set block_id = excluded.block_id, typical_id = excluded.typical_id;`;
  const all = 'select category, block_id, typical_id from public.plot_category_picks order by category;';

  try {
    mkdirSync(socket);
    execFileSync('initdb', ['-D', data, '-A', 'trust', '-U', 'postgres', '--no-locale'], { stdio: 'ignore', env: pgEnv });
    execFileSync('pg_ctl', ['-D', data, '-l', join(cluster, 'pg.log'), '-o', `-F -k ${socket} -p ${port}`, '-w', 'start'], { stdio: 'ignore', env: pgEnv });
    started = true;
    psql(`
      create role anon; create role authenticated; create role service_role;
      create schema auth;
      grant usage on schema auth to authenticated, anon, service_role;
      create function auth.uid() returns uuid language sql stable
        as $$ select nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'sub', '')::uuid $$;
      grant usage on schema public to authenticated, anon, service_role;
      -- Supabase gives new tables to both roles; the migration must take that back.
      alter default privileges in schema public grant all on tables to anon, authenticated;
      create table public.organizations (id uuid primary key);
      create table public.organization_members (organization_id uuid, user_id uuid, role text);
      create function public.my_org_role(p_org uuid) returns text language sql stable security definer set search_path = ''
        as $$ select m.role from public.organization_members m where m.organization_id = p_org and m.user_id = auth.uid(); $$;
      insert into public.organizations values ('${ACME}'), ('${OTHER}');
      insert into public.organization_members values ('${ACME}', '${ALICE}', 'owner'), ('${ACME}', '${BEN}', 'member'), ('${OTHER}', '${EVE}', 'owner');
    `);
    const migration = readFileSync(new URL('../supabase/migrations/20261227000500_kal_1011_plot_category_picks.sql', import.meta.url), 'utf8');
    psql(migration);
    psql(migration); // a second run changes nothing

    as(ALICE, pick(ACME, 'Card reader', 'block-cr', 'lib-door-a7'));
    as(ALICE, pick(ACME, 'Camera', 'block-vk-cd43'));
    assert.equal(as(BEN, all), 'Camera|block-vk-cd43|\nCard reader|block-cr|lib-door-a7');
    // A plain member may pick again; the last pick stands.
    as(BEN, pick(ACME, 'Card reader', 'block-cr', 'lib-door-a6'));
    assert.equal(as(ALICE, all), 'Camera|block-vk-cd43|\nCard reader|block-cr|lib-door-a6');

    // Another company sees none of it, can't write there, and can't move its own row there.
    assert.equal(as(EVE, all), '');
    refused(() => as(EVE, pick(ACME, 'Door', 'block-d')));
    as(EVE, `update public.plot_category_picks set block_id = 'x' where organization_id = '${ACME}';`);
    as(EVE, pick(OTHER, 'Door', 'block-d'));
    refused(() => as(EVE, `update public.plot_category_picks set organization_id = '${ACME}';`));
    assert.equal(as(BEN, all), 'Camera|block-vk-cd43|\nCard reader|block-cr|lib-door-a6');

    // No account: nothing at all. Signed in: no delete.
    refused(() => psql(`set role anon; ${all}`));
    refused(() => as(ALICE, 'delete from public.plot_category_picks;'));

    // The picks go with their company.
    psql(`delete from public.organizations where id = '${ACME}';`);
    assert.equal(psql(all), 'Door|block-d|');
  } finally {
    if (started) execFileSync('pg_ctl', ['-D', data, '-m', 'immediate', 'stop'], { stdio: 'ignore', env: pgEnv });
    rmSync(cluster, { recursive: true, force: true });
  }
});
