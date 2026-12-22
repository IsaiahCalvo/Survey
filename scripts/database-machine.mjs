#!/usr/bin/env node
// scripts/database-machine.mjs — how hard the live database's machine works.
//
//   node scripts/database-machine.mjs --minutes 5
//
// Reads Supabase's own machine counters once a minute and prints how much
// processor, memory, swap and disk was used, since the machine started and in
// each minute (KAL-980). It asks Supabase's management API, not the database.
// Needs SUPABASE_ACCESS_TOKEN and SUPABASE_PROJECT_ID. Prints numbers only.
import { fileURLToPath } from 'node:url';

export function parseMetrics(text) {
  const rows = [];
  for (const line of text.split('\n')) {
    const match = line.match(/^([a-zA-Z_:][\w:]*)(?:\{(.*)\})?\s+(\S+)/);
    if (!match) continue;
    const labels = Object.fromEntries([...(match[2] || '').matchAll(/(\w+)="([^"]*)"/g)].map((pair) => [pair[1], pair[2]]));
    rows.push({ name: match[1], labels, value: Number(match[3]) });
  }
  return rows;
}

const total = (rows, name, keep = () => true) =>
  rows.filter((row) => row.name === name && keep(row.labels)).reduce((sum, row) => sum + row.value, 0);

// Supabase machines keep the database on its own disk; partitions would count twice.
const wholeDisk = ({ device = '' }) => /^(nvme\d+n\d+|xvd[a-z]+|sd[a-z]+)$/.test(device);

export function readSample(text) {
  const rows = parseMetrics(text);
  const cpu = {};
  for (const row of rows) if (row.name === 'node_cpu_seconds_total') cpu[row.labels.mode] = (cpu[row.labels.mode] || 0) + row.value;
  return {
    processors: new Set(rows.filter((row) => row.name === 'node_cpu_seconds_total').map((row) => row.labels.cpu)).size,
    cpu,
    upSeconds: total(rows, 'node_time_seconds') - total(rows, 'node_boot_time_seconds'),
    load1: total(rows, 'node_load1'),
    memoryMB: total(rows, 'node_memory_MemTotal_bytes') / 1e6,
    availableMB: total(rows, 'node_memory_MemAvailable_bytes') / 1e6,
    anonMB: total(rows, 'node_memory_AnonPages_bytes') / 1e6,
    sharedMB: total(rows, 'node_memory_Shmem_bytes') / 1e6,
    swapCachedMB: total(rows, 'node_memory_SwapCached_bytes') / 1e6,
    swapUsedMB: (total(rows, 'node_memory_SwapTotal_bytes') - total(rows, 'node_memory_SwapFree_bytes')) / 1e6,
    swapPages: total(rows, 'node_vmstat_pswpin') + total(rows, 'node_vmstat_pswpout'),
    majorFaults: total(rows, 'node_vmstat_pgmajfault'),
    diskOps: total(rows, 'node_disk_reads_completed_total', wholeDisk) + total(rows, 'node_disk_writes_completed_total', wholeDisk),
    diskMB: (total(rows, 'node_disk_read_bytes_total', wholeDisk) + total(rows, 'node_disk_written_bytes_total', wholeDisk)) / 1e6,
  };
}

// Work done between two samples. `busy` and `held` are shares of one
// processor: held is time the host kept the processor back ("steal"), which is
// what a used-up burst allowance looks like from inside.
export function compareSamples(before, after) {
  const spent = (mode) => (after.cpu[mode] || 0) - (before.cpu[mode] || 0);
  const all = Object.keys(after.cpu).reduce((sum, mode) => sum + spent(mode), 0);
  const seconds = after.processors ? all / after.processors : 0;
  const per = (value) => (seconds > 0 ? value / seconds : 0);
  const busy = all - spent('idle') - spent('iowait') - spent('steal');
  return {
    seconds,
    busy: per(busy),
    waitingForDisk: per(spent('iowait')),
    held: per(spent('steal')),
    diskOpsPerSecond: per(after.diskOps - before.diskOps),
    diskMBPerSecond: per(after.diskMB - before.diskMB),
    swapPagesPerSecond: per(after.swapPages - before.swapPages),
    majorFaultsPerSecond: per(after.majorFaults - before.majorFaults),
  };
}

const EMPTY = { cpu: {}, diskOps: 0, diskMB: 0, swapPages: 0, majorFaults: 0 };

export function print(label, change, sample) {
  const share = (value) => `${(value * 100).toFixed(1)}%`;
  console.log([
    label.padEnd(12),
    `busy ${share(change.busy)} of one processor`,
    `held back ${share(change.held)}`,
    `waiting for disk ${share(change.waitingForDisk)}`,
    `disk ${change.diskOpsPerSecond.toFixed(1)} ops/s ${change.diskMBPerSecond.toFixed(2)} MB/s`,
    `swap ${change.swapPagesPerSecond.toFixed(1)} pages/s, ${sample.swapUsedMB.toFixed(0)} MB used`,
    `major faults ${change.majorFaultsPerSecond.toFixed(1)}/s`,
    `memory ${sample.availableMB.toFixed(0)} of ${sample.memoryMB.toFixed(0)} MB free, programs ${sample.anonMB.toFixed(0)} MB, shared ${sample.sharedMB.toFixed(0)} MB, swap kept in memory ${sample.swapCachedMB.toFixed(0)} MB`,
    `load ${sample.load1.toFixed(2)}`,
  ].join(' | '));
}

export async function fetchSample() {
  const { SUPABASE_ACCESS_TOKEN: token, SUPABASE_PROJECT_ID: ref } = process.env;
  if (!token || !ref) throw new Error('SUPABASE_ACCESS_TOKEN and SUPABASE_PROJECT_ID are needed');
  const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/analytics/metrics`, {
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`Supabase answered ${res.status} for the machine counters`);
  const sample = readSample(await res.text());
  if (!sample.processors) throw new Error('Supabase sent no processor counters');
  return sample;
}

async function main() {
  const at = process.argv.indexOf('--minutes');
  const minutes = at > 0 ? Number(process.argv[at + 1]) : 5;
  let last = await fetchSample();
  console.log(`${last.processors} processors, up ${(last.upSeconds / 3600).toFixed(1)} hours`);
  print('since start', compareSamples(EMPTY, last), last);
  for (let minute = 1; minute <= minutes; minute += 1) {
    await new Promise((resolve) => setTimeout(resolve, 60_000));
    try {
      const next = await fetchSample();
      print(new Date().toISOString().slice(11, 19), compareSamples(last, next), next);
      last = next;
    } catch (error) {
      console.log(`${new Date().toISOString().slice(11, 19)} no answer: ${error.message}`);
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch((error) => { console.error(error.message); process.exit(1); });
