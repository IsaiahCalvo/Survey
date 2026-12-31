// KAL-1065: a `var(--name)` nobody defines paints nothing, with no error.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SRC = join(ROOT, 'src');
// Named by a library at run time: Radix, and pdf.js, which sets --comb-width on a comb field.
const FROM_ELSEWHERE = /^--(radix-|comb-width$)/;

test('every colour and size name that is used has a value', () => {
  // The free tools' pages (src/tools) take theirs from the public site's shell.
  const files = readdirSync(SRC, { recursive: true }).filter((f) => /\.(css|jsx?)$/.test(f)).map((f) => join(SRC, f));
  const defined = new Set();
  const used = new Map();
  for (const file of [...files, join(ROOT, 'index.html'), join(ROOT, 'public/kal-voe/static/site-shell.css'), join(ROOT, 'tools/index.html')]) {
    const text = readFileSync(file, 'utf8');
    for (const [, name] of text.matchAll(/(--[\w-]+)["'\]]*\s*:/g)) defined.add(name);
    for (const [, name] of text.matchAll(/setProperty\(\s*["'`](--[\w-]+)/g)) defined.add(name);
    const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    for (const [, name] of code.matchAll(/var\((--[\w-]+)\s*\)/g)) used.set(name, file.slice(ROOT.length));
  }
  const missing = [...used].filter(([name]) => !defined.has(name) && !FROM_ELSEWHERE.test(name)).map(([name, file]) => `${name} in ${file}`);
  assert.deepEqual(missing, []);
});
