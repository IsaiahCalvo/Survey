// KAL-1053: a finger's tap left the hover look on the button (SUITE-RULES,
// Hover: "Never on touch"). The build keeps hover looks for a mouse.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const postcss = require('postcss');
const mouseHover = require('../postcss-mouse-hover.cjs');
const run = async (css) => (await postcss([mouseHover()]).process(css, { from: undefined })).css.replace(/\s+/g, '');

test('a hover look is for a mouse only', async () => {
  assert.equal(await run('.a:hover{background:red}'), '@media(hover:hover){.a:hover{background:red}}');
  assert.equal(await run('@media (max-width: 9px){.a:hover{color:red}}'), '@media(max-width:9px){@media(hover:hover){.a:hover{color:red}}}');
});

test('the other choices of the same rule stay for everyone, in the same place', async () => {
  assert.equal(await run('.b{color:red}.a:hover,.a:focus{color:blue}.c{color:red}'), '.b{color:red}.a:focus{color:blue}@media(hover:hover){.a:hover{color:blue}}.c{color:red}');
});

test('what a tap must still do stays: a button that shows, and :hover in brackets', async () => {
  for (const css of ['.photo:hover.remove{opacity:1}', '.a:is(:hover,:active){color:red}', '.a:not(:hover){color:red}', '@media(hover:hover){.a:hover{color:red}}', '@media(any-hover:hover){.a:hover{color:red}}', '.hover\\:x{color:red}']) {
    assert.equal(await run(css), css);
  }
});

test('the build runs it', () => {
  assert.ok(require('../postcss.config.cjs').plugins.some((plugin) => plugin.postcssPlugin === 'mouse-hover'));
});
