// A button that works for a while keeps its width and shows a ring over its
// words; it never swaps them for longer ones (suite rules, "Saving", KAL-1053).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const SRC = new URL('../src/', import.meta.url).pathname;
// The sign-in windows are full-width buttons; Send says "Sending…" by the suite rules.
const LEFT = /AuthModal|ResetPasswordPage|ReSignInModal|\/accounts\/|SuiteSendDialog/;
const files = readdirSync(SRC, { recursive: true }).filter((f) => f.endsWith('.jsx') && !LEFT.test(`/${f}`));

test('no button swaps its words for "…ing…" while it works', () => {
  const swaps = [];
  for (const file of files) {
    const source = readFileSync(join(SRC, file), 'utf8');
    for (const [button] of source.matchAll(/<button\b[\s\S]{0,1200}?<\/button>/g)) {
      const swap = button.replace(/(?:doing|aria-label)=\{[^}]*\}/g, '').match(/\? (?:\(?<>.{0,90})?['"]?([A-Z][a-z]+ing(?: [a-z ]+)?(?:…|\.\.\.))/);
      if (swap) swaps.push(`${file}: ${swap[1]}`);
    }
  }
  assert.deepEqual(swaps, []);
});
