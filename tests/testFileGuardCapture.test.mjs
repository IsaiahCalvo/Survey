// 2026-12-10 — `node scripts/run-node-tests.mjs --jobs=N` runs files side by
// side and prints each one's output whole. That rests on the guard's
// `capture` option: the file's own output comes back as `output` instead of
// going straight to the terminal, and the exit code is unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runGuardedTestFile } from '../scripts/test-file-guard.mjs';

function probe(body) {
  const dir = mkdtempSync(join(tmpdir(), 'guard-capture-'));
  const file = join(dir, 'probe.test.mjs');
  writeFileSync(file, `import test from 'node:test';\n${body}\n`);
  return { file, done: () => rmSync(dir, { recursive: true, force: true }) };
}

test('captured output comes back whole, with the same exit code', async () => {
  const pass = probe(`test('fine and loud', () => { console.log('hello from the probe'); });`);
  try {
    const result = await runGuardedTestFile(pass.file, { capture: true });
    assert.equal(result.exitCode, 0);
    assert.equal(result.killed, false);
    assert.match(result.output, /hello from the probe/);
    assert.match(result.output, /(#|ℹ) pass 1/);
  } finally { pass.done(); }

  const fail = probe(`test('broken', () => { throw new Error('captured failure'); });`);
  try {
    const result = await runGuardedTestFile(fail.file, { capture: true });
    assert.equal(result.exitCode, 1);
    assert.match(result.output, /captured failure/);
  } finally { fail.done(); }
});

test('without capture the result has no output field', async () => {
  const pass = probe(`test('fine', () => {});`);
  try {
    assert.deepEqual(await runGuardedTestFile(pass.file, { stdio: 'ignore' }), { exitCode: 0, killed: false });
  } finally { pass.done(); }
});
