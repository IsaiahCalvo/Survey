#!/usr/bin/env node
// evals/db/machine.mjs — can a database machine of a given size carry the load?
//
//   node evals/db/run.mjs --label recorded --record     # once: keep the apps' calls
//   node evals/db/machine.mjs --cpu 0.1 --rate 790 --minutes 3
//
//
//   --cpu 0.2        processors the machine may use. 0.1 and 0.2 are what AWS
//                    lists as the steady rate of its smallest two burst
//                    machines (t4g.nano, t4g.micro); 2 is either while it may
//                    still burst.
//   --memory 300     megabytes the three containers share. The live machine
//                    has 426 in all, and its system and side programs take
//                    part of that. Past the limit they swap, as they do there.
//   --disk 250       disk calls a second, once Supabase's burst is used up
//                    (Nano 250 with 5 MB/s, Micro 500 with 11 MB/s).
//   --set jit=on,work_mem=4MB   Postgres settings on top of LIVE_SETTINGS.
//   --rest-pool 4    how many connections the data API may hold (10 if left out).
//
// Plays the recorded calls back at a steady rate a minute against the local
// stack, with the database, its API and sign-in sharing one budget, as they
// share one machine on hosted Supabase. Needs root and Docker on cgroup v1, as
// in the cloud containers, and swap for --memory.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { DB, MACHINE, machineMs, readEnv, sql } from './run.mjs';
import { openPlayer, readRecording, sleep } from './play.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const flag = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const cpu = Number(flag('cpu', '2'));
const rate = Number(flag('rate', '790'));
const warm = Number(flag('warm', '1')); // minutes
const minutes = Number(flag('minutes', '3'));
const memoryMB = Number(flag('memory', '0'));
const diskCalls = Number(flag('disk', '0'));
const CGROUP = '/sys/fs/cgroup';
// What Supabase gives the 0.5 GB machine, read from the live one on 2026-12-22.
// The local image differs: with its jit on, each connection loads a big library.
const LIVE_SETTINGS = {
  shared_buffers: '224MB', effective_cache_size: '384MB', work_mem: '2184kB', maintenance_work_mem: '32MB', wal_buffers: '3936kB',
  max_connections: '60', max_worker_processes: '6', max_parallel_workers: '2', max_parallel_workers_per_gather: '1', jit: 'off',
};
const BESIDE = ['realtime', 'storage', 'kong'].map((name) => `supabase_${name}_survey-e2e`);
const PARENT = '/db-eval-machine';
const group = (kind) => `${CGROUP}/${kind}${PARENT}`;
const read = (file) => fs.readFileSync(file, 'utf8').trim();
const field = (file, name) => Number(read(file).match(new RegExp(`^${name} (\\d+)`, 'm'))?.[1] || 0);

const write = (file, value) => fs.writeFileSync(file, String(value));

function docker(method, route, body) {
  return new Promise((resolve, reject) => {
    http.request({ socketPath: '/var/run/docker.sock', method, path: route, headers: { 'content-type': 'application/json' } }, (res) => {
      let text = '';
      res.on('data', (chunk) => { text += chunk; }).on('end', () => (res.statusCode < 400
        ? resolve(text ? JSON.parse(text) : null) : reject(new Error(`docker ${method} ${route}: ${text}`))));
    }).on('error', reject).end(body && JSON.stringify(body));
  });
}

// The same container again (its data lives in a volume), inside the group the
// machine's limits are set on. A running one can't bring its memory along.
async function startInGroup(name, env) {
  const { Id, Config, HostConfig, NetworkSettings } = await docker('GET', `/containers/${name}/json`);
  const keep = Config.Env.filter((entry) => !Object.keys(env).includes(entry.split('=')[0]));
  const networks = Object.fromEntries(Object.entries(NetworkSettings.Networks).map(([net, { Aliases }]) => [net, { Aliases }]));
  await docker('POST', `/containers/${Id}/stop?t=30`).catch(() => {});
  await docker('DELETE', `/containers/${Id}`);
  const made = await docker('POST', `/containers/create?name=${name}`, {
    ...Config, Env: [...keep, ...Object.entries(env).map(([key, value]) => `${key}=${value}`)],
    HostConfig: { ...HostConfig, CgroupParent: PARENT }, NetworkingConfig: { EndpointsConfig: networks },
  });
  await docker('POST', `/containers/${made.Id}/start`);
  return made.Id;
}

async function startMachine() {
  if (!fs.existsSync(`${CGROUP}/cpu/cgroup.procs`)) throw new Error('needs cgroup v1 (/sys/fs/cgroup/cpu)');
  if (memoryMB && read('/proc/swaps').split('\n').length < 2) throw new Error('--memory needs swap: fallocate, mkswap and swapon a file first');
  const settings = { ...LIVE_SETTINGS, ...Object.fromEntries(flag('set', '').split(',').filter(Boolean).map((pair) => pair.split('='))) };
  sql(Object.entries(settings).map(([key, value]) => `alter system set ${key} = '${value}';`).join('\n'));
  const ids = [];
  for (const name of MACHINE) {
    ids.push(await startInGroup(name, name.includes('_rest_') ? { PGRST_DB_POOL: flag('rest-pool', '10') } : {}));
    if (name === DB) for (let i = 0; i < 60 && !ready(); i += 1) await sleep(1000);
  }
  // The gateway and the services beside the machine look up the new addresses.
  for (const name of BESIDE) await docker('POST', `/containers/${name}/restart?t=5`);
  return ids;
}

const ready = () => { try { sql('select 1'); return true; } catch { return false; } };

function limitMachine(ids) {
  write(`${group('cpu')}/cpu.cfs_period_us`, 100_000);
  write(`${group('cpu')}/cpu.cfs_quota_us`, Math.round(cpu * 100_000));
  if (memoryMB) write(`${group('memory')}/memory.limit_in_bytes`, memoryMB * 1e6);
  if (!diskCalls) return;
  const { dev } = fs.statSync('/var/lib/docker');
  const device = `${(dev >> 8) & 0xfff}:${dev & 0xff}`;
  for (const id of ids) {
    for (const way of ['read', 'write']) {
      write(`${group('blkio')}/${id}/blkio.throttle.${way}_iops_device`, `${device} ${diskCalls}`);
      write(`${group('blkio')}/${id}/blkio.throttle.${way}_bps_device`, `${device} ${diskCalls * 21_000}`);
    }
  }
}

function lift(ids) {
  write(`${group('cpu')}/cpu.cfs_quota_us`, -1);
  write(`${group('memory')}/memory.limit_in_bytes`, -1);
  const { dev } = fs.statSync('/var/lib/docker');
  for (const id of ids) for (const way of ['read', 'write']) for (const unit of ['iops', 'bps']) {
    write(`${group('blkio')}/${id}/blkio.throttle.${way}_${unit}_device`, `${(dev >> 8) & 0xfff}:${dev & 0xff} 0`);
  }
}

const memoryNow = () => {
  const stat = `${group('memory')}/memory.stat`;
  return Object.fromEntries(['rss', 'shmem', 'swap'].map((name) => [`${name}MB`, Math.round(field(stat, `total_${name}`) / 1e6)]));
};
// Reads and writes on the disk the containers live on, whoever made them.
const diskCount = () => {
  const { dev } = fs.statSync('/var/lib/docker');
  const row = read('/proc/diskstats').split('\n').map((line) => line.trim().split(/\s+/)).find(([major, minor]) => Number(major) === ((dev >> 8) & 0xfff) && Number(minor) === (dev & 0xff));
  return Number(row[3]) + Number(row[7]);
};
const vmstat = (name) => field('/proc/vmstat', name);

async function main() {
  const env = readEnv();
  const actions = readRecording(path.join(ROOT, '.e2e/db-evals', `${flag('calls', 'recorded')}.json`));
  const machine = await startMachine();
  for (let i = 0; i < 60; i += 1) {
    const up = await Promise.all(['/rest/v1/', '/auth/v1/health', '/storage/v1/status'].map((at) => fetch(env.VITE_SUPABASE_URL + at, { headers: { apikey: env.VITE_SUPABASE_ANON_KEY } }).then((res) => res.status < 500, () => false)));
    if (up.every(Boolean)) break;
    await sleep(1000);
  }
  const player = await openPlayer({
    url: env.VITE_SUPABASE_URL, keys: { anon: env.VITE_SUPABASE_ANON_KEY, service: env.SUPABASE_SERVICE_ROLE_KEY }, actions, seed: Number(flag('seed', '1')), listen: flag('listen', 'notes'),
  });

  limitMachine(machine);
  try {
    // Squeezing the memory pushes everything out to swap at once. That minute is
    // not a busy hour, so it doesn't count.
    if (warm) { await player.play(rate, warm); await sleep(5000); }
    const cpuBefore = await machineMs();
    const cpuStat = `${group('cpu')}/cpu.stat`;
    const heldBefore = field(cpuStat, 'nr_throttled');
    const periodsBefore = field(cpuStat, 'nr_periods');
    const diskBefore = diskCount();
    const swappedBefore = vmstat('pswpin') + vmstat('pswpout');
    const { seconds, answered, ...score } = await player.play(rate, minutes);
    const cpuUsed = ((await machineMs()) - cpuBefore) / 1000;
    const periods = field(cpuStat, 'nr_periods') - periodsBefore;
    const held = field(cpuStat, 'nr_throttled') - heldBefore;
    console.log(JSON.stringify({
      cpu, memoryMB, diskCalls, answered, ...score,
      processorsUsed: Number((cpuUsed / seconds).toFixed(3)), processorMsPerCall: Number(((cpuUsed * 1000) / Math.max(1, answered)).toFixed(1)),
      diskCallsPerSecond: Math.round((diskCount() - diskBefore) / seconds),
      swapPagesPerSecond: Math.round((vmstat('pswpin') + vmstat('pswpout') - swappedBefore) / seconds), ...memoryNow(),
      heldBackShare: periods ? Number((held / periods).toFixed(2)) : 0,
    }));
  } finally {
    lift(machine);
    await player.close();
  }
  process.exit(0);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch((error) => { console.error(error); process.exit(1); });
