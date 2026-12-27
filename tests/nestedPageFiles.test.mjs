// The app page asks for its small files beside itself ("./boot-page.js"), since
// Electron opens it from file://. At /invite/<token> that is /invite/boot-page.js,
// so the site must answer with the real file, never with the page itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const { rewrites } = JSON.parse(read('vercel.json'));

const served = (path) => {
  for (const { source, destination } of rewrites) {
    if (!source.includes('(') || source.includes(':')) continue;
    const m = new RegExp(`^${source}$`).exec(path);
    if (m) return destination.replace(/\$(\d)/g, (_, i) => m[i]);
  }
  return null;
};

test('a deep page gets the files its head asks for', () => {
  const head = read('index.html').split('src/entry.jsx')[0];
  for (const file of ['boot-page.js', 'rail-paint.js', 'favicon.svg', 'favicon.ico', 'apple-touch-icon.png']) {
    assert.ok(head.includes(`"/${file}"`), `${file} is in the page head`);
    assert.equal(served(`/invite/${file}`), `/${file}`);
    assert.equal(served(`/oauth/consent/${file}`), `/${file}`);
  }
  assert.equal(served('/invite/abc123'), '/index.html');
});
