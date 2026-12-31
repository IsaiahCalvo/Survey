// #2377: a cold launch on iOS showed ~2 s of blank screen between the native
// launch screen and the welcome card. index.html carries the same mark until
// React's first render takes the boot frame out of #root.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const html = readFileSync(resolve('index.html'), 'utf8');

test('the launch mark sits outside #root, so React never has to remove it', () => {
  assert.match(html, /<div id="root" data-viewer-scope><div class="boot-frame" aria-hidden="true"><\/div><\/div>\s*<div class="boot-mark" aria-hidden="true"><svg viewBox="957 957 818 818">/);
});

test('it shows on phone screens only while the boot frame is still in #root', () => {
  assert.match(html, /\.boot-mark \{ display: none; \}/);
  assert.match(html, /body:has\(#root > \.boot-frame:only-child\) \.boot-mark \{[\s\S]{0,200}position: fixed;/);
});

test('it matches the native launch image: same gold, same share of the screen', () => {
  assert.match(html, /<div class="boot-mark"[^>]*><svg[^>]*><g fill="none" stroke="#d8a84e"/);
  assert.match(html, /\.boot-mark svg \{\s*width: calc\(max\(100vw, 100vh\) \* 0\.2994\);/);
  // The native launch screen's own layout is pinned with its storyboard fix,
  // not here, so that fix can change how it draws the same mark.
});

// #2377 recheck (iOS sim): the native launch screen still dropped ~0.7 s
// before the web view painted. The splash plugin now holds it until the
// page's first painted frame, and index.html hides it then.
test('the phone apps hold the native launch screen until the page paints', () => {
  const pkg = JSON.parse(readFileSync(resolve('package.json'), 'utf8'));
  assert.ok(pkg.dependencies['@capacitor/splash-screen'], 'splash plugin is a dependency');
  const config = readFileSync(resolve('capacitor.config.ts'), 'utf8');
  assert.match(config, /SplashScreen: \{[\s\S]{0,200}launchShowDuration: 4000,[\s\S]{0,80}launchFadeOutDuration: 0,/);
  const swift = readFileSync(resolve('ios/App/CapApp-SPM/Package.swift'), 'utf8');
  assert.match(swift, /\.product\(name: "CapacitorSplashScreen", package: "CapacitorSplashScreen"\)/);
  const gradle = readFileSync(resolve('android/app/capacitor.build.gradle'), 'utf8');
  assert.match(gradle, /implementation project\(':capacitor-splash-screen'\)/);
});

test('index.html hides the native launch screen after two frames, on native only', () => {
  const at = html.indexOf("nativePromise('SplashScreen', 'hide'");
  assert.ok(at > 0, 'inline hide script exists');
  const start = html.lastIndexOf('<script>', at);
  const end = html.indexOf('</script>', at);
  const hide = [html.slice(start, end)];
  const body = hide[0];
  assert.match(body, /isNativePlatform\(\)\) return;/);
  assert.match(body, /requestAnimationFrame\(function \(\) \{\s*requestAnimationFrame/);
  // It runs after the mark is in the page, before the app bundle.
  assert.ok(html.indexOf('class="boot-mark"') < html.indexOf(hide[0]));
  assert.ok(html.indexOf(hide[0]) < html.indexOf('src="/src/entry.jsx"'));
});
