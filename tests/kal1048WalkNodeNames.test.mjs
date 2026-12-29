// Walkthru migration of KAL-1048 (Dec 29), in a disposable local Postgres: it
// skips cleanly without schema walkthru, can run twice, and two people who put
// a Node down at the same moment get two names.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

const migration = readFileSync(resolve(import.meta.dirname, '../supabase/migrations/20261229190000_walkthru_kal_1048_node_names.sql'), 'utf8');
const pgBinDirs = ['/usr/lib/postgresql/17/bin', '/usr/lib/postgresql/16/bin', '/usr/lib/postgresql/15/bin']
  .filter((dir) => existsSync(join(dir, 'initdb')));
const env = { ...process.env, LC_ALL: 'C', LANG: 'C', PATH: [...pgBinDirs, process.env.PATH].join(':') };
const hasPostgres = ['initdb', 'pg_ctl', 'psql'].every((bin) => spawnSync('which', [bin], { env }).status === 0);

const WALK = 'aaaaaaaa-1111-4111-8111-111111111111';
const ANN = '11111111-1111-4111-8111-111111111111';
const BEN = '22222222-2222-4222-8222-222222222222';

// The live functions, cut to the parts that name a Node.
const TABLES = `
  create schema walkthru;
  create table walkthru.walkthroughs (id uuid primary key, organization_id uuid, owner_id uuid, deleted_at timestamptz);
  create table walkthru.nodes (walkthrough_id uuid, owner_id uuid, title text, deleted_at timestamptz);
  create function walkthru.create_node_with_auto_name(p_walkthrough_id uuid, p_floor_id uuid, p_owner_id uuid, p_client_id text,
    p_page_index integer, p_x_pct numeric, p_y_pct numeric, p_node_type_id uuid default null) returns text
  language plpgsql set search_path to 'walkthru', 'pg_temp' as $f$
declare
  v_title text;
  v_organization_id uuid;
begin
  select w.organization_id into v_organization_id
  from walkthru.walkthroughs w where w.id = p_walkthrough_id;
  select 'Node ' || greatest(count(*), coalesce(max(substring(n.title from '^Node ([0-9]{1,9})$')::integer), 0)) + 1
    into v_title from walkthru.nodes n where n.walkthrough_id = p_walkthrough_id and n.deleted_at is null;
  insert into walkthru.nodes values (p_walkthrough_id, p_owner_id, v_title);
  return v_title;
end $f$;
  create function walkthru.agent_create_owned_node(p_owner_id uuid, p_walkthrough_id uuid, p_floor_id uuid, p_client_id text,
    p_page_index integer, p_x_pct numeric, p_y_pct numeric, p_node_type_id uuid) returns boolean
  language plpgsql set search_path to 'walkthru', 'pg_temp' as $f$
      declare
        company_id uuid;
        node_number bigint;
      begin
        select w.organization_id into company_id from walkthroughs w
        where w.id = p_walkthrough_id for update;
        select greatest(count(*), coalesce(max((substring(title from '^Node ([0-9]{1,9})$'))::integer), 0)) + 1
        into node_number from nodes
        where walkthrough_id = p_walkthrough_id and owner_id = p_owner_id and deleted_at is null;
        insert into nodes values (p_walkthrough_id, p_owner_id, 'Node ' || node_number);
        return true;
      end;
      $f$;`;

test('two Nodes put down at the same moment get two names', { skip: !hasPostgres && 'no local Postgres' }, async (t) => {
  const temp = mkdtempSync(join(tmpdir(), 'survey-kal1048-names-'));
  const data = join(temp, 'data');
  const socket = join(temp, 's');
  const port = 59000 + Math.floor(Math.random() * 3000);
  mkdirSync(socket);
  const made = spawnSync('initdb', ['-D', data, '-U', 'postgres', '--auth=trust', '--no-locale', '-E', 'UTF8'], { encoding: 'utf8', env });
  if (made.status !== 0) {
    rmSync(temp, { recursive: true, force: true });
    t.skip(`initdb would not run here: ${String(made.stderr).slice(-200)}`);
    return;
  }
  chmodSync(temp, 0o755);
  const started = spawnSync('pg_ctl', ['-D', data, '-l', join(temp, 'pg.log'), '-o', `-F -p ${port} -k ${socket}`, '-w', 'start'], { encoding: 'utf8', timeout: 15000, env });
  t.after(() => {
    spawnSync('pg_ctl', ['-D', data, '-m', 'immediate', 'stop'], { env });
    rmSync(temp, { recursive: true, force: true });
  });
  assert.equal(started.status, 0, started.stderr);
  const sql = (source) => {
    const result = spawnSync('psql', ['-h', socket, '-p', String(port), '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atq'], { encoding: 'utf8', env, input: source });
    assert.equal(result.status, 0, result.stderr);
    return { out: result.stdout.trim(), notes: result.stderr };
  };

  // No schema walkthru: it skips and does not fail.
  assert.match(sql(migration).notes, /skipped/);

  sql(TABLES);
  sql(migration);
  sql(migration);
  sql(`insert into walkthru.walkthroughs values ('${WALK}', null, '${ANN}')`);

  const place = `select walkthru.create_node_with_auto_name('${WALK}', null, '${BEN}', 'b', 0, 0, 0)`;
  // Ann's Node is placed but not saved yet while Ben places one.
  const args = ['-h', socket, '-p', String(port), '-U', 'postgres', '-d', 'postgres', '-Atq'];
  const ann = spawn('psql', args, { env });
  ann.stdin.end(`begin; ${place.replaceAll(BEN, ANN)}; select pg_sleep(1); commit;`);
  const first = new Promise((done) => ann.on('close', done));
  await new Promise((done) => ann.stdout.once('data', done));
  assert.equal(sql(place).out, 'Node 2');
  await first;

  // An agent for Ann counts Ben's Node too.
  sql(`select walkthru.agent_create_owned_node('${ANN}', '${WALK}', null, 'c', 0, 0, 0, null)`);
  assert.equal(sql(`select string_agg(title, ',' order by title) from walkthru.nodes`).out, 'Node 1,Node 2,Node 3');
});
