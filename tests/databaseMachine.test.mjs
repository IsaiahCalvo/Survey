import test from 'node:test';
import assert from 'node:assert/strict';
import { compareSamples, readSample } from '../scripts/database-machine.mjs';

const metrics = ({ idle, user, steal, iowait, reads, bytes }) => `
# HELP node_cpu_seconds_total Seconds the CPUs spent in each mode.
node_cpu_seconds_total{cpu="0",mode="idle",service_type="db"} ${idle}
node_cpu_seconds_total{cpu="1",mode="idle",service_type="db"} ${idle}
node_cpu_seconds_total{cpu="0",mode="user",service_type="db"} ${user}
node_cpu_seconds_total{cpu="0",mode="steal",service_type="db"} ${steal}
node_cpu_seconds_total{cpu="1",mode="iowait",service_type="db"} ${iowait}
node_disk_reads_completed_total{device="nvme0n1"} ${reads}
node_disk_reads_completed_total{device="nvme0n1p1"} ${reads}
node_disk_read_bytes_total{device="nvme0n1"} ${bytes}
node_memory_MemTotal_bytes 1e+09
node_memory_MemAvailable_bytes 2.5e+08
node_memory_SwapTotal_bytes 1e+09
node_memory_SwapFree_bytes 4e+08
`;

test('machine counters turn into shares of one processor over the time between them', () => {
  const before = readSample(metrics({ idle: 100, user: 50, steal: 0, iowait: 0, reads: 1000, bytes: 0 }));
  const after = readSample(metrics({ idle: 130, user: 62, steal: 36, iowait: 12, reads: 1600, bytes: 6e7 }));
  const change = compareSamples(before, after);
  assert.equal(before.processors, 2);
  assert.equal(change.seconds, 60);
  assert.equal(change.busy, 0.2);
  assert.equal(change.held, 0.6);
  assert.equal(change.waitingForDisk, 0.2);
  assert.equal(change.diskOpsPerSecond, 10, 'a partition is not counted beside its disk');
  assert.equal(change.diskMBPerSecond, 1);
  assert.equal(after.availableMB, 250);
  assert.equal(after.swapUsedMB, 600);
});
