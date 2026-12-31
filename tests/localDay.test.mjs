import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';

const module = new URL('../src/utils/localDay.js', import.meta.url).href;
const dayIn = (zone, at) => execFileSync(process.execPath, ['--input-type=module', '-e', `import { localDay } from '${module}'; process.stdout.write(localDay(new Date('${at}')));`], { env: { ...process.env, TZ: zone } }).toString();

test('a file saved in the evening carries that evening’s date', () => {
  assert.equal(dayIn('America/New_York', '2026-12-31T01:30:00Z'), '2026-12-30');
  assert.equal(dayIn('Asia/Tokyo', '2026-12-30T16:00:00Z'), '2026-12-31');
});
