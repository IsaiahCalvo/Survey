#!/usr/bin/env node
// evals/db/run.mjs — how much work the three apps give the database, scored.
//
//   npm run e2e:stack:up                    # the local Supabase stack
//   node evals/db/walkthru-schema.mjs       # adds Walkthru's tables to it
//   node evals/db/run.mjs --label before    # seed, drive the apps, score
//   node evals/db/run.mjs --label before-small --cpu 0.1   # same, on a database
//                                           # held to a tenth of a processor
//   node evals/db/run.mjs --record          # keep every call, for machine.mjs
//
// It drives the real web apps in a browser (Survey from this repo, Walkthru
// from ../Walkthu or WALKTHRU_DIR) as a signed-in person with a full account,
// and reads what each action cost out of pg_stat_statements and the API log.
// Local stack only: it refuses any other host.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { createClient } from '@supabase/supabase-js';
import { r2Request } from '../../supabase/functions/_shared/r2.js';
import { E2E_R2 } from '../../scripts/e2e-minio.mjs';
import { scoreActions } from './score.mjs';

const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const WALKTHRU = path.resolve(process.env.WALKTHRU_DIR || path.join(ROOT, '../Walkthu'));
const OUT = path.join(ROOT, '.e2e/db-evals');
export const DB = 'supabase_db_survey-e2e';
const KONG = 'supabase_kong_survey-e2e';
export const PASSWORD = 'Eval-local-only-123!';
export const HEAVY = 'db-eval-1@example.com';
const LIGHT = 'db-eval-2@example.com';
const SURVEY_URL = 'http://127.0.0.1:5199';
const WALKTHRU_URL = 'http://127.0.0.1:5288';

const args = process.argv.slice(2);
const flag = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const label = flag('label', 'run');
const only = flag('only', '');
const cpuLimit = Number(flag('cpu', '0'));
const recordCalls = args.includes('--record');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function readEnv() {
  const file = path.join(ROOT, '.env.e2e');
  if (!fs.existsSync(file)) throw new Error('no .env.e2e; start the stack with npm run e2e:stack:up');
  const env = Object.fromEntries(fs.readFileSync(file, 'utf8').split('\n').filter((line) => line.includes('='))
    .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));
  if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(env.VITE_SUPABASE_URL || '')) {
    throw new Error(`refusing non-local Supabase URL ${env.VITE_SUPABASE_URL}`);
  }
  return env;
}

export function sql(text, vars = {}) {
  const set = Object.entries(vars).flatMap(([key, value]) => ['-v', `${key}=${value}`]);
  return execFileSync('docker', ['exec', '-i', DB, 'psql', '-U', 'supabase_admin', '-d', 'postgres', '-qAt', '-F', '\t', '-v', 'ON_ERROR_STOP=1', ...set],
    { input: text, encoding: 'utf8', maxBuffer: 1 << 28 });
}

async function seed(env) {
  const admin = createClient(env.VITE_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const ids = {};
  for (const email of [HEAVY, LIGHT]) {
    ids[email] = sql(`select id from auth.users where email = '${email}'`).trim();
    if (!ids[email]) {
      const { data, error } = await admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true, app_metadata: { account_plan: 'pro' } });
      if (error) throw error;
      ids[email] = data.user.id;
    }
  }
  sql(fs.readFileSync(path.join(HERE, 'seed.sql'), 'utf8'), { heavy: ids[HEAVY], light: ids[LIGHT] });

  // Real bytes for the heavy account's files, so nothing on screen fails and retries.
  const { PDFDocument } = require('pdf-lib');
  const pdf = await PDFDocument.create();
  pdf.addPage([612, 792]).drawText('Eval plan', { x: 50, y: 700 });
  const bytes = { pdf: await pdf.save(), jpg: fs.readFileSync(path.join(HERE, 'page.jpg')) };
  const config = {
    bucket: E2E_R2.R2_BUCKET, region: E2E_R2.R2_REGION, accessKeyId: E2E_R2.R2_ACCESS_KEY_ID,
    secretAccessKey: E2E_R2.R2_SECRET_ACCESS_KEY, endpoint: E2E_R2.R2_ENDPOINT, serverEndpoint: E2E_R2.R2_ENDPOINT,
  };
  const names = sql(`select name from storage.objects where owner = '${ids[HEAVY]}' and bucket_id = 'walkthrough-assets'`).trim().split('\n');
  for (let at = 0; at < names.length; at += 25) {
    await Promise.all(names.slice(at, at + 25).map((name) => r2Request(config, 'PUT', `walkthrough-assets/${name}`, {
      body: new Uint8Array(name.endsWith('.pdf') ? bytes.pdf : bytes.jpg),
      headers: { 'content-type': name.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg' },
    }).then((res) => res.arrayBuffer())));
  }
  const files = sql(`select name from storage.objects where owner = '${ids[HEAVY]}' and bucket_id = 'documents' and version = md5(name)`).trim().split('\n').filter(Boolean);
  for (let at = 0; at < files.length; at += 25) {
    await Promise.all(files.slice(at, at + 25).map(async (name) => {
      const { error } = await admin.storage.from('documents').upload(name, bytes.pdf, { upsert: true, contentType: 'application/pdf' });
      if (error) throw error;
    }));
  }
  const walkId = sql(`select id from walkthru.walkthroughs where owner_id = '${ids[HEAVY]}' and name = 'Walk 1'`).trim();
  return { ids, walkId };
}

async function serve(env) {
  const running = [];
  const up = async (url) => fetch(url).then(() => true, () => false);
  const start = async (url, cwd, command, extra) => {
    if (await up(url)) return;
    const child = spawn('npx', command, { cwd, env: { ...process.env, ...extra }, stdio: 'ignore', detached: true });
    running.push(child);
    for (let i = 0; i < 120 && !(await up(url)); i += 1) await sleep(500);
  };
  if (only !== 'walkthru') await start(SURVEY_URL, ROOT, ['vite', '--mode', 'e2e', '--host', '127.0.0.1', '--port', '5199', '--strictPort'], { VITE_SUPABASE_URL: env.VITE_SUPABASE_URL });
  if (only !== 'survey' && !(await up(WALKTHRU_URL))) {
    // The build that ships, on Cloudflare's own local runtime: the dev server
    // draws every page twice (StrictMode) and would double the score.
    const web = path.join(WALKTHRU, 'apps/web');
    const settings = {
      NEXT_PUBLIC_SUPABASE_URL: env.VITE_SUPABASE_URL,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: env.VITE_SUPABASE_ANON_KEY,
      NEXT_PUBLIC_SUPABASE_DB_SCHEMA: 'walkthru',
      NEXT_PUBLIC_RELEASE_CHANNEL: 'stable',
    };
    execFileSync('npx', ['vite', 'build'], { cwd: web, env: { ...process.env, ...settings }, stdio: 'ignore' });
    const secrets = { ...settings, SUPABASE_SERVICE_ROLE_KEY: env.SUPABASE_SERVICE_ROLE_KEY, R2_READS: 'on', ...E2E_R2 };
    await start(WALKTHRU_URL, web, ['wrangler', 'pages', 'dev', 'dist', '--port', '5288', '--ip', '127.0.0.1', '--log-level', 'error',
      ...Object.entries(secrets).flatMap(([key, value]) => ['-b', `${key}=${value}`])], {});
  }
  return () => running.forEach((child) => { try { process.kill(-child.pid); } catch { /* already gone */ } });
}

// Stands between the apps and the local gateway and keeps every call, with its
// body and its time, so machine.mjs can play the same calls back.
const recorded = [];
async function recordThrough(target) {
  const { hostname, port } = new URL(target);
  const server = http.createServer((req, res) => {
    const chunks = [];
    const at = Date.now();
    req.on('data', (chunk) => chunks.push(chunk)).on('end', () => {
      const body = Buffer.concat(chunks);
      const { host, connection, 'content-length': length, 'accept-encoding': encoding, ...headers } = req.headers;
      recorded.push({ at, method: req.method, path: req.url, headers, body: body.toString('base64') });
      http.request({ hostname, port, method: req.method, path: req.url, headers: { ...req.headers, host: `${hostname}:${port}` } }, (answer) => {
        res.writeHead(answer.statusCode, answer.headers);
        answer.pipe(res);
      }).on('error', () => res.destroy()).end(body);
    });
  });
  server.on('upgrade', (req, socket, head) => {
    const through = http.request({ hostname, port, method: 'GET', path: req.url, headers: { ...req.headers, host: `${hostname}:${port}` } });
    through.on('upgrade', (answer, upstream, first) => {
      socket.write(`HTTP/1.1 101 Switching Protocols\r\n${Object.entries(answer.headers).map(([key, value]) => `${key}: ${value}`).join('\r\n')}\r\n\r\n`);
      upstream.write(head);
      socket.write(first);
      upstream.pipe(socket).pipe(upstream);
      upstream.on('error', () => socket.destroy());
      socket.on('error', () => upstream.destroy());
    }).on('error', () => socket.destroy()).end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => { server.closeAllConnections(); server.close(); } };
}

// Processor time the project's own machine has used so far, in ms. On hosted
// Supabase the database, its REST API and sign-in share that one machine;
// Storage and Realtime run elsewhere.
export const MACHINE = [DB, 'supabase_rest_survey-e2e', 'supabase_auth_survey-e2e'];
export async function machineMs() {
  const used = await Promise.all(MACHINE.map((name) => new Promise((resolve, reject) => {
    http.get({ socketPath: '/var/run/docker.sock', path: `/containers/${name}/stats?stream=false&one-shot=true` }, (res) => {
      let body = '';
      res.on('data', (chunk) => { body += chunk; }).on('end', () => resolve(JSON.parse(body).cpu_stats.cpu_usage.total_usage / 1e6));
    }).on('error', reject);
  })));
  return used.reduce((total, ms) => total + ms, 0);
}

// What one action cost: API calls from the gateway's log, and time, pages read
// and bytes written from Postgres.
async function measure(name, action, settleMs) {
  await sleep(300);
  sql('select pg_stat_statements_reset()');
  const since = new Date().toISOString();
  const cpuBefore = await machineMs();
  const firstCall = recorded.length;
  const readyAt = await action();
  await sleep(settleMs);
  const cpu = (await machineMs()) - cpuBefore;
  const seconds = (Date.now() - Date.parse(since)) / 1000;
  const statements = sql(`select calls, total_exec_time + total_plan_time, shared_blks_hit + shared_blks_read, wal_bytes, regexp_replace(query, '\\s+', ' ', 'g')
    from pg_stat_statements where query not ilike '%pg_stat_statements%' order by 2 desc`).trim().split('\n').filter(Boolean)
    .map((line) => { const [calls, ms, pages, wal, query] = line.split('\t'); return { calls: +calls, ms: +ms, pages: +pages, wal: +wal, query }; });
  const log = execFileSync('docker', ['logs', '--since', since, KONG], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] });
  const requests = new Map();
  let bytes = 0;
  for (const line of log.split('\n')) {
    const match = line.match(/"(GET|POST|PATCH|PUT|DELETE|HEAD) ([^? "]+)[^"]*" (\d+) (\d+)/);
    if (!match) continue;
    const key = `${match[1]} ${match[2].replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id')}`;
    requests.set(key, (requests.get(key) || 0) + 1);
    bytes += Number(match[4]);
  }
  // Realtime asks the database for changes about twice a second while anyone
  // is connected, whatever the action: counted once a day, not per action.
  const poll = statements.filter((row) => row.query.includes("wal->>") && row.query.includes('subs'));
  const own = statements.filter((row) => !poll.includes(row));
  const sum = (field) => own.reduce((total, row) => total + row[field], 0);
  const result = {
    name,
    api: [...requests.values()].reduce((total, count) => total + count, 0),
    ms: Math.round(sum('ms')),
    cpu: Math.round(cpu),
    // How long the person waited for the page's own data, where there is one.
    ...(typeof readyAt === 'number' ? { readyMs: readyAt - Date.parse(since) } : {}),
    seconds,
    pages: sum('pages'),
    wal: sum('wal'),
    bytes,
    poll: { calls: poll.reduce((n, row) => n + row.calls, 0), ms: poll.reduce((n, row) => n + row.ms, 0) },
    top: own.slice(0, 12).map((row) => ({ ...row, query: row.query.slice(0, 220) })),
    ...(recordCalls ? { calls: recorded.slice(firstCall).map((call) => ({ ...call, at: call.at - Date.parse(since) })) } : {}),
    requests: Object.fromEntries([...requests].sort((a, b) => b[1] - a[1])),
  };
  console.log(`${name.padEnd(34)} ${String(result.api).padStart(5)} calls ${String(result.ms).padStart(6)} ms in the database ${String(result.cpu).padStart(6)} ms of processor in ${seconds.toFixed(0)} s ${result.readyMs ? `ready in ${result.readyMs} ms ` : ''}${String(result.pages).padStart(8)} pages ${String(result.wal).padStart(8)} B written`);
  return result;
}

// Opens a page and waits for the answer its content comes from.
const openPage = (page, url, dataPath) => async () => {
  const answer = page.waitForResponse((res) => res.url().includes(dataPath), { timeout: 120_000 })
    .then((res) => Promise.race([res.finished(), sleep(30_000)]));
  await page.goto(url);
  await answer;
  return Date.now();
};

async function driveWalkthru(browser, { walkId }, onReady) {
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const page = await context.newPage();
  await page.goto(`${WALKTHRU_URL}/auth`);
  await page.locator('input[type=email]').fill(HEAVY);
  await page.locator('input[type=password]').fill(PASSWORD);
  await page.keyboard.press('Enter');
  await page.waitForURL(`${WALKTHRU_URL}/`, { timeout: 60_000 });
  await sleep(5000);
  onReady();
  const results = [];
  const fresh = await browser.newContext({ viewport: { width: 1400, height: 900 }, storageState: await context.storageState() });
  const freshPage = await fresh.newPage();
  results.push(await measure('walkthru: Home, new browser', openPage(freshPage, WALKTHRU_URL, '/api/_page-data/home'), 6000));
  if (process.env.EVAL_SHOTS) await freshPage.screenshot({ path: path.join(OUT, 'walkthru-home.png') });
  await fresh.close();
  results.push(await measure('walkthru: Home, again', openPage(page, WALKTHRU_URL, '/api/_page-data/home'), 5000));
  results.push(await measure('walkthru: open a walk', () => page.goto(`${WALKTHRU_URL}/walkthroughs/${walkId}`), 8000));
  if (process.env.EVAL_SHOTS) await page.screenshot({ path: path.join(OUT, 'walkthru-walk.png') });
  results.push(await measure('walkthru: walk left open, 60 s', () => {}, 15_000));
  await context.close();
  return results;
}

async function driveSurvey(browser, onReady) {
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const page = await context.newPage();
  await page.goto(SURVEY_URL, { waitUntil: 'domcontentloaded' });
  const dialog = page.getByRole('dialog', { name: 'Welcome back' });
  await dialog.getByLabel('Email').fill(HEAVY, { timeout: 60_000 });
  await dialog.getByLabel('Password').fill(PASSWORD);
  await dialog.getByRole('button', { name: 'Sign in', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await sleep(8000);
  onReady();
  const results = [];
  results.push(await measure('survey: open Home', openPage(page, SURVEY_URL, '/rest/v1/documents'), 9000));
  results.push(await measure('survey: Home left open, 60 s', () => {}, 15_000));
  results.push(await measure('survey: open a document', () => page.getByText('Drawing 1.pdf', { exact: true }).first().dblclick(), 10_000));
  if (process.env.EVAL_SHOTS) await page.screenshot({ path: path.join(OUT, 'survey-document.png') });
  results.push(await measure('survey: document left open, 60 s', () => {}, 15_000));
  await context.close();
  return results;
}

async function main() {
  const env = readEnv();
  fs.mkdirSync(OUT, { recursive: true });
  const seeded = await seed(env);
  const recorder = recordCalls ? await recordThrough(env.VITE_SUPABASE_URL) : null;
  if (recorder) env.VITE_SUPABASE_URL = recorder.url;
  const stop = await serve(env);
  const { chromium } = require('@playwright/test');
  const executablePath = process.env.PW_CHROMIUM_PATH || (fs.existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);
  const browser = await chromium.launch({
    executablePath,
    // No internet. (Playwright's own routing would also switch the browser cache off.)
    args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'],
  });
  const limitDatabase = (quota) => execFileSync('docker', ['update', '--cpu-period', '100000', '--cpu-quota', String(quota), DB], { stdio: 'ignore' });
  try {
    const actions = [];
    // Signing in is not part of the score, so the limit starts after it.
    const slowDown = () => { if (cpuLimit) limitDatabase(Math.round(cpuLimit * 100_000)); };
    if (only !== 'survey') actions.push(...await driveWalkthru(browser, seeded, slowDown));
    if (only !== 'walkthru') actions.push(...await driveSurvey(browser, slowDown));
    // Idle windows are timed for 15 s and counted as a minute.
    for (const action of actions) if (action.name.endsWith('60 s')) for (const key of ['api', 'ms', 'cpu', 'seconds', 'pages', 'wal', 'bytes']) action[key] *= 4;
    const score = scoreActions(actions);
    fs.writeFileSync(path.join(OUT, `${label}.json`), JSON.stringify({ label, at: new Date().toISOString(), actions, score }, null, 2));
    console.log('\nA busy day:', JSON.stringify(score));
  } finally {
    if (cpuLimit) limitDatabase(-1);
    await browser.close();
    stop();
    recorder?.close();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch((error) => { console.error(error); process.exit(1); });
