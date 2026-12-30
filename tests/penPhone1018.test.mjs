// KAL-1018: a phone with a pen (Galaxy Ultra) tells the browser it has a pen
// and no finger. Rules for a finger also ask whether anything hovers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync, readdirSync } from 'node:fs';

const require = createRequire(import.meta.url);
const postcss = require('postcss');
const penPhone = require('../postcss-pen-phone.cjs');
const run = async (media) => (await postcss([penPhone()]).process(`@media ${media}{a{b:c}}`, { from: undefined })).css.replace(/^@media |\{a\{b:c\}\}$/g, '');

test('a size for a finger is also the size where nothing hovers', async () => {
  assert.equal(await run('(pointer: coarse)'), '(pointer: coarse), (hover: none)');
  assert.equal(await run('(pointer:coarse)'), '(pointer:coarse), (hover: none)');
  assert.equal(await run('(max-width: 700px), (pointer: coarse)'), '(max-width: 700px), (pointer: coarse), (hover: none)');
  assert.equal(await run('(min-width: 768px) and (pointer: coarse)'), '(min-width: 768px) and (pointer: coarse), (min-width: 768px) and (hover: none)');
  assert.equal(await run('(hover: none) and (pointer: coarse)'), '(hover: none) and (pointer: coarse), (hover: none)');
  assert.equal(await run('screen and (not (pointer: coarse))'), 'screen and (not (pointer: coarse)) and (not (hover: none))');
});

test('the phone layout\'s own rule and rules for a mouse stay as written', async () => {
  const { PHONE_LAYOUT_MEDIA, DESKTOP_LAYOUT_MEDIA } = await import('../src/utils/layoutMode.js');
  for (const media of [PHONE_LAYOUT_MEDIA, DESKTOP_LAYOUT_MEDIA, '(hover: hover) and (pointer: fine)', '(hover: hover)', 'print']) {
    assert.equal(await run(media), media);
  }
});

test('the build runs it', () => {
  assert.ok(require('../postcss.config.cjs').plugins.some((plugin) => plugin.postcssPlugin === 'pen-phone'));
});

test('no code asks for a finger alone', () => {
  const src = new URL('../src/', import.meta.url);
  const bare = readdirSync(src, { recursive: true })
    .filter((name) => /\.jsx?$/.test(name))
    .filter((name) => /matchMedia\??\.?\((['"])\(pointer: ?coarse\)\1\)/.test(readFileSync(new URL(name, src), 'utf8')));
  assert.deepEqual(bare, []);
});
