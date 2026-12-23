#!/usr/bin/env node
// evals/db/free.mjs — the same playback on a real Supabase Free project.
//
//   node evals/db/free.mjs --phases 0x5,100x30,790x10,100x30 --rest-pool 4 --listen notes|poll|none
//
// Makes a project in a Free organization of its own, copies the local stack
// into it (made-up accounts and rows only), plays the recorded calls back phase
// by phase (calls a minute x minutes) and prints the machine's own counters
// each minute. Then it deletes the project. The API can't delete an
// organization, so the empty one stays and is used again next time.
//
// Needs SUPABASE_ACCESS_TOKEN, the local stack and a recording. It refuses to
// make a project in any organization that isn't on the Free plan, and it only
// ever deletes a project with its own name in its own organization.
import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { restorableRoles, withoutEmptyCopies } from '../../scripts/backup-drill.mjs';
import { appendPlatformRules, ask } from '../../scripts/platform-rules.mjs';
import { compareSamples, fetchSample, print } from '../../scripts/database-machine.mjs';
import { DB, readEnv } from './run.mjs';
import { openPlayer, readRecording, sleep } from './play.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const NAME = 'survey-free-plan-test';
const args = process.argv.slice(2);
const flag = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const phases = flag('phases', '0x5,100x30,790x10,100x30').split(',');
const log = (text) => console.log(`[free] ${new Date().toISOString().slice(11, 19)} ${text}`);
// The repo's logs are public.
const hide = (secret) => { if (process.env.GITHUB_ACTIONS) console.log(`::add-mask::${secret}`); return secret; };

async function api(method, route, body) {
  const ask = () => fetch(`https://api.supabase.com/v1${route}`, {
    method, headers: { authorization: `Bearer ${process.env.SUPABASE_ACCESS_TOKEN}`, 'content-type': 'application/json' },
    body: body && JSON.stringify(body), signal: AbortSignal.timeout(60_000),
  });
  // The copy blocks this program for minutes, and Supabase hangs up meanwhile.
  // A POST is never sent twice: it could make a second project.
  const res = await ask().catch((error) => { if (method === 'POST') throw error; return sleep(2000).then(ask); });
  const text = await res.text();
  if (!res.ok) throw new Error(`Supabase ${method} ${route.replace(/projects\/[a-z]{20}/, 'projects/…')}: ${res.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

async function freeOrganization() {
  const found = (await api('GET', '/organizations')).find(({ name }) => name === NAME);
  const { slug, id } = found || await api('POST', '/organizations', { name: NAME });
  const organization = slug || id;
  const { plan, name } = await api('GET', `/organizations/${organization}`);
  if (plan !== 'free' || name !== NAME) throw new Error(`the test organization is on the "${plan}" plan, not free; nothing made`);
  log(`${found ? 'using' : 'made'} a separate organization on the ${plan} plan`);
  return organization;
}

const mine = async (organization) => (await api('GET', '/projects'))
  .filter((project) => project.name === NAME && [project.organization_slug, project.organization_id].includes(organization));

async function deleteMine(organization) {
  for (const { id, ref } of await mine(organization)) {
    await api('DELETE', `/projects/${ref || id}`);
    log('deleted the test project');
  }
}

async function makeProject(organization) {
  const password = hide(randomBytes(24).toString('hex'));
  const made = await api('POST', '/projects', { name: NAME, organization_slug: organization, db_pass: password, region: 'us-east-1' });
  const ref = hide(made.ref || made.id);
  for (let i = 0; ; i += 1) {
    const { status } = await api('GET', `/projects/${ref}`);
    if (status === 'ACTIVE_HEALTHY') break;
    if (i > 60 || /FAILED|REMOVED/.test(status)) throw new Error(`the project is ${status}`);
    await sleep(10_000);
  }
  const keys = await api('GET', `/projects/${ref}/api-keys?reveal=true`);
  const key = (name, type) => hide((keys.find((each) => each.name === name) || keys.find((each) => each.type === type)).api_key);
  const pooler = (await api('GET', `/projects/${ref}/config/database/pooler`)).find(({ database_type: type }) => type === 'PRIMARY');
  // Port 5432 on the shared pooler is a session of one's own, as psql needs.
  const env = { PGHOST: pooler.db_host, PGPORT: '5432', PGUSER: pooler.db_user, PGPASSWORD: password, PGDATABASE: 'postgres' };
  // The pooler learns of a new project a little later than the API does.
  for (let i = 0; ; i += 1) {
    try { psql(env, ['-c', 'select 1']); break; } catch (error) { if (i > 30) throw error; }
    await sleep(10_000);
  }
  log('the project is up');
  return { ref, env, url: `https://${ref}.supabase.co`, keys: { anon: key('anon', 'publishable'), service: key('service_role', 'secret') } };
}

function psql(env, psqlArgs) {
  const result = spawnSync('psql', ['--no-psqlrc', '--quiet', '-At', '-v', 'ON_ERROR_STOP=1', ...psqlArgs], { env: { ...process.env, ...env }, encoding: 'utf8', maxBuffer: 1 << 28 });
  if (result.status !== 0) throw new Error(`psql: ${(result.stderr || String(result.error)).split('\n').filter((line) => /ERROR|FATAL|error/.test(line)).slice(0, 3).join(' / ').slice(0, 500)}`);
  return result.stdout.trim();
}

const local = (text) => execFileSync('docker', ['exec', '-i', DB, 'psql', '-U', 'supabase_admin', '-d', 'postgres', '-qAt'], { input: text, encoding: 'utf8', maxBuffer: 1 << 28 }).trim();

// The way Supabase's own guide moves a database, as the restore drill does it.
function dumpLocal(work) {
  const file = (name) => path.join(work, name);
  // The CLI dumps from a container of its own, where 127.0.0.1 is not this machine.
  const { Gateway: here } = JSON.parse(execFileSync('docker', ['network', 'inspect', 'bridge'], { encoding: 'utf8' }))[0].IPAM.Config[0];
  const from = `postgresql://postgres:postgres@${here}:54422/postgres`;
  const dump = (name, more) => execFileSync('supabase', ['db', 'dump', '--db-url', from, ...more, '-f', file(name)], { cwd: ROOT, stdio: ['ignore', 'ignore', 'pipe'] });
  dump('roles.sql', ['--role-only']);
  dump('schema.sql', []);
  dump('data.sql', ['--use-copy', '--data-only']);
  appendPlatformRules(file('schema.sql'), ask(['supabase'], ['--db-url', from]));
  fs.writeFileSync(file('roles.sql'), restorableRoles(fs.readFileSync(file('roles.sql'), 'utf8')));
  // Hosted projects have no supabase_functions schema until they use webhooks.
  fs.writeFileSync(file('data.sql'), withoutEmptyCopies(fs.readFileSync(file('data.sql'), 'utf8'))
    .split('\n').filter((line) => !line.startsWith("SELECT pg_catalog.setval('\"supabase_functions\"")).join('\n'));
  // walkthru-schema.mjs makes its tables as the local superuser; hosted has
  // them, as everything here, under postgres.
  fs.writeFileSync(file('schema.sql'), fs.readFileSync(file('schema.sql'), 'utf8').replaceAll('"supabase_admin"', '"postgres"'));
}

function copyLocalInto(env) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'free-'));
  const file = (name) => path.join(work, name);
  dumpLocal(work);
  psql(env, ['--single-transaction', '-f', file('roles.sql'), '-f', file('schema.sql'), '-c', 'set session_replication_role = replica', '-f', file('data.sql')]);
  const tables = local("select format('%I.%I', schemaname, tablename) from pg_publication_tables where pubname = 'supabase_realtime'").split('\n').filter(Boolean);
  const there = psql(env, ['-c', "select format('%I.%I', schemaname, tablename) from pg_publication_tables where pubname = 'supabase_realtime'"]).split('\n');
  for (const table of tables.filter((name) => !there.includes(name))) psql(env, ['-c', `alter publication supabase_realtime add table ${table}`]);
  psql(env, ['-c', 'analyze']);
  fs.rmSync(work, { recursive: true, force: true });
  log(`copied the made-up data: ${psql(env, ['-c', "select pg_size_pretty(pg_database_size('postgres'))"])}`);
}

// The copied rows name the files; the bytes sit in the local stack's own store.
async function copyFiles(actions, { url, keys }) {
  const here = readEnv();
  const bearer = (key) => ({ apikey: key, authorization: `Bearer ${key}` });
  const paths = new Set(actions.flatMap(({ calls }) => calls)
    .filter(({ method, path: at }) => method === 'GET' && /^\/storage\/v1\/object\/(?!info|sign|public|list)/.test(at))
    .map(({ path: at }) => at.split('?')[0].replace('/object/authenticated/', '/object/')));
  let bytes = 0;
  for (const at of paths) {
    const file = await fetch(here.VITE_SUPABASE_URL + at, { headers: bearer(here.SUPABASE_SERVICE_ROLE_KEY) });
    if (!file.ok) throw new Error(`a recorded file is not in the local store: ${file.status}`);
    const body = Buffer.from(await file.arrayBuffer());
    const sent = await fetch(url + at, { method: 'POST', headers: { ...bearer(keys.service), 'content-type': file.headers.get('content-type'), 'x-upsert': 'true' }, body });
    if (!sent.ok) throw new Error(`a file did not copy: ${sent.status} ${(await sent.text()).slice(0, 200)}`);
    bytes += body.length;
  }
  log(`copied ${paths.size} files, ${(bytes / 1e6).toFixed(1)} MB`);
}

async function main() {
  // To try the copy without a project: --dump <folder>, then backup-drill.mjs --files <folder>.
  if (args.includes('--dump')) { dumpLocal(path.resolve(flag('dump'))); return; }
  if (!process.env.SUPABASE_ACCESS_TOKEN) throw new Error('SUPABASE_ACCESS_TOKEN is needed');
  const actions = readRecording(path.join(ROOT, '.e2e/db-evals', `${flag('calls', 'recorded')}.json`));
  const organization = await freeOrganization();
  await deleteMine(organization);
  if (args.includes('--delete')) return;
  try {
    const { ref, env, url, keys } = await makeProject(organization);
    process.env.SUPABASE_PROJECT_ID = ref;
    copyLocalInto(env);
    await api('PATCH', `/projects/${ref}/postgrest`, { db_schema: 'public,graphql_public,walkthru', db_extra_search_path: 'public,extensions', max_rows: 1000, db_pool: Number(flag('rest-pool', '4')) });
    log(psql(env, ['-F', ' ', '-c', "select name, setting, unit from pg_settings where name in ('shared_buffers','effective_cache_size','work_mem','max_connections','jit','max_parallel_workers_per_gather')"]).replaceAll('\n', ', '));
    await sleep(30_000);
    await copyFiles(actions, { url, keys });
    const player = await openPlayer({ url, keys, actions, seed: Number(flag('seed', '1')), listen: flag('listen', 'notes') });
    const { calls, refused } = await player.check();
    log(`${calls} different calls tried once, ${refused.length} kinds refused`);
    refused.forEach((line) => log(`refused: ${line}`));
    if (refused.length) throw new Error('a refused call does less work, so this run would prove nothing');
    let last = await fetchSample();
    const results = [];
    for (const phase of phases) {
      // set:shared_buffers=64MB changes the machine's settings between two spells.
      if (phase.startsWith('set:')) {
        const [name, value] = phase.slice(4).split('=');
        await api('PUT', `/projects/${ref}/config/database/postgres`, { [name]: value, restart_database: true });
        await sleep(120_000);
        for (let i = 0; i < 30 && !(await fetch(`${url}/rest/v1/`, { headers: { apikey: keys.service } }).then((res) => res.ok, () => false)); i += 1) await sleep(10_000);
        log(`set ${name}: ${psql(env, ['-c', `show ${name}`])}`);
        last = await fetchSample();
        continue;
      }
      const [rate, minutes] = phase.split('x').map(Number);
      const first = last;
      const ask = (...query) => { try { return psql(env, query); } catch (error) { return error.message; } };
      ask('-c', 'select extensions.pg_stat_statements_reset()');
      let watching = true;
      const watch = (async () => {
        while (watching) {
          for (let second = 0; second < 60 && watching; second += 1) await sleep(1000);
          const next = await fetchSample().catch((error) => { log(error.message); return null; });
          if (!next) continue;
          print(`${rate}/min`, compareSamples(last, next), next);
          last = next;
        }
      })();
      const { trouble = [], ...score } = (rate ? await player.play(rate, minutes) : await sleep(minutes * 60_000)) || {};
      watching = false;
      await watch;
      const { diskOpsPerSecond, diskMBPerSecond, swapPagesPerSecond, busy, held } = compareSamples(first, last);
      results.push({ rate, minutes, ...score, diskCallsPerSecond: Math.round(diskOpsPerSecond), diskMBPerSecond: Number(diskMBPerSecond.toFixed(2)), swapPagesPerSecond: Math.round(swapPagesPerSecond), processorsUsed: Number(busy.toFixed(3)), heldBack: Number(held.toFixed(3)), freeMB: Math.round(last.availableMB), swapMB: Math.round(last.swapUsedMB) });
      log(`RESULT ${JSON.stringify(results.at(-1))}`);
      trouble.forEach((line) => log(`trouble: ${line}`));
      log(`heaviest: ${ask('-F', ' ', '-c', "select calls, round(total_exec_time) || ' ms', shared_blks_read || ' read', left(regexp_replace(query, '\\s+', ' ', 'g'), 110) from extensions.pg_stat_statements order by total_exec_time desc limit 6").replaceAll('\n', '\n    ')}`);
    }
    await player.close();
  } finally {
    await deleteMine(organization);
  }
}

main().then(() => process.exit(0), (error) => { console.error(`[free] ${error.message}`); process.exit(1); });
