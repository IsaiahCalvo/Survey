// KAL-1018: a finger's press shows as it lands. Every ":active" look answers to
// the data-press mark (src/utils/glyphOnlyButtons.js) through the style step.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const postcss = require('postcss');
const fingerPress = require('../postcss-finger-press.cjs');
const run = async (css) => (await postcss([fingerPress()]).process(css, { from: undefined })).css;

test('a pressed look answers to the finger mark too, at the same weight', async () => {
  assert.equal(await run('.a:active{color:red}'), '.a:is(:active, [data-press]){color:red}');
  assert.equal(await run('.a:not(:active):hover{color:red}'), '.a:not(:is(:active, [data-press])):hover{color:red}');
});

test('class names and other rules stay as written', async () => {
  for (const css of ['.active\\:bg{color:red}', '.is-active{color:red}', ':active-view-transition{color:red}']) {
    assert.equal(await run(css), css);
  }
});

test('the build runs it', () => {
  assert.equal(require('../postcss.config.cjs').plugins[0].postcssPlugin, 'finger-press');
});

test('the phone dock shows a press, and no tap flashes the browser\'s own colour', () => {
  const dock = readFileSync(new URL('../src/mobile/mobilePdfViewer.css', import.meta.url), 'utf8');
  const states = readFileSync(new URL('../src/styles/states.css', import.meta.url), 'utf8');
  assert.match(dock, /\.mobile-pdf-dock__center:not\(:disabled\):active \{\s*background: var\(--pressed\)/);
  assert.match(states, /^html \{ -webkit-tap-highlight-color: transparent; \}/m);
});
