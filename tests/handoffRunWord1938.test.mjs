// Tester #1938: a Plot job file's Done screen said "Used for this walk only,
// not saved:" when a Category link failed to save. "Walk" is Walkthru's word;
// a job from Plot or Survey says "job", as the saved line already did.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dialog = fs.readFileSync(path.join(root, 'src/home/WalkthruHandoffDialog.jsx'), 'utf8');

function handoffRunWord(result) {
  const start = dialog.indexOf('export function handoffRunWord(result) {');
  assert.ok(start >= 0, 'handoffRunWord is exported');
  const end = dialog.indexOf('\n}\n', start);
  const body = dialog.slice(dialog.indexOf('{', start) + 1, end);
  return new Function('result', body)(result);
}

test('a Plot or Survey job is a job; a Walkthru walk, or no source, is a walk', () => {
  assert.equal(handoffRunWord({ source: 'Plot' }), 'job');
  assert.equal(handoffRunWord({ source: 'Survey' }), 'job');
  assert.equal(handoffRunWord({ source: 'Walkthru' }), 'walk');
  assert.equal(handoffRunWord({}), 'walk');
  assert.equal(handoffRunWord(null), 'walk');
});

test('the not-saved line and the saved line both use that word', () => {
  assert.match(dialog, /Used for this \{handoffRunWord\(result\)\} only, not saved:/);
  assert.doesNotMatch(dialog, /Used for this walk only/);
  assert.match(dialog, /saved for the next \$\{handoffRunWord\(result\)\}/);
});
