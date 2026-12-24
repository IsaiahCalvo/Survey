// KAL-1003: a message on screen never carries a server's or a program's own
// words. Screens go through failureWords (or a helper with its own words).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const root = new URL('../src/', import.meta.url);
const screens = readdirSync(root, { recursive: true })
  .map((f) => String(f).replaceAll('\\', '/'))
  .filter((f) => f.endsWith('.jsx') && !/prototype|DevTest|Preview|^contexts\//.test(f));

test('no screen shows an error’s own message', () => {
  const bad = [];
  for (const file of screens) {
    readFileSync(new URL(file, root), 'utf8').split('\n').forEach((line, i) => {
      if (/console\.|failureWords|failureReason/.test(line)) return;
      // setDashboardError(err.message) runs only for codes whose words are ours.
      if (/(?:showToast|set(?!Dashboard)\w*Error|setStatusMsg)\((?:String\()?(?:err|error|e)\??\.message/.test(line)
        || /\|\| 'Unknown error'/.test(line)) bad.push(`${file}:${i + 1} ${line.trim()}`);
    });
  }
  assert.deepEqual(bad, []);
});
