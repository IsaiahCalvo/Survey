// #2377: a cold launch on iOS showed ~2 s of blank screen between the native
// launch screen and the welcome card. index.html carries the same mark until
// React's first render takes the boot frame out of #root.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const html = readFileSync(resolve('index.html'), 'utf8');

test('the launch mark sits outside #root, so React never has to remove it', () => {
  assert.match(html, /<div id="root"><div class="boot-frame" aria-hidden="true"><\/div><\/div>\s*<div class="boot-mark" aria-hidden="true"><svg viewBox="957 957 818 818">/);
});

test('it shows on phone screens only while the boot frame is still in #root', () => {
  assert.match(html, /\.boot-mark \{ display: none; \}/);
  assert.match(html, /body:has\(#root > \.boot-frame:only-child\) \.boot-mark \{[\s\S]{0,200}position: fixed;/);
});

test('it matches the native launch image: same gold, same share of the screen', () => {
  assert.match(html, /<div class="boot-mark"[^>]*><svg[^>]*><g fill="none" stroke="#d8a84e"/);
  assert.match(html, /\.boot-mark svg \{\s*width: calc\(max\(100vw, 100vh\) \* 0\.2994\);/);
  const ios = readFileSync(resolve('ios/App/App/Base.lproj/LaunchScreen.storyboard'), 'utf8');
  assert.match(ios, /contentMode="scaleAspectFill"/);
});
