import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deepLinkRoute, installNativeDeepLinks } from '../src/mobile/nativeDeepLinks.js';

test('invite links map to the in-app invite route', () => {
  assert.equal(deepLinkRoute('https://surveytool.app/invite/abc123'), '/invite/abc123');
  assert.equal(deepLinkRoute('https://www.surveytool.app/invite/abc?mobile=1#x'), '/invite/abc?mobile=1#x');
});

test('other hosts, schemes and paths are ignored', () => {
  assert.equal(deepLinkRoute('https://evil.example/invite/abc'), null);
  assert.equal(deepLinkRoute('http://surveytool.app/invite/abc'), null);
  assert.equal(deepLinkRoute('https://surveytool.app/pricing'), null);
  assert.equal(deepLinkRoute('https://surveytool.app/invite/'), null);
  assert.equal(deepLinkRoute('not a url'), null);
});

test('links to a drawing and the site buttons open in the app; a bare link only brings it up', () => {
  assert.equal(deepLinkRoute('https://survey.kalvoe.com/?docId=d&comment=c'), '/?docId=d&comment=c');
  assert.equal(deepLinkRoute('https://survey.kalvoe.com/?signup=1'), '/?signup=1');
  assert.equal(deepLinkRoute('https://survey.kalvoe.com/mobile?docId=d'), '/mobile?docId=d');
  assert.equal(deepLinkRoute('https://survey.kalvoe.com/'), null);
  assert.equal(deepLinkRoute('https://survey.kalvoe.com/mobile'), null);
  assert.equal(deepLinkRoute('https://survey.kalvoe.com/mobiles?x=1'), null);
});

test('a sign-in that started in the browser is not taken into the app', () => {
  for (const end of ['?code=a', '?state=b&code=a', '#access_token=a&type=signup', '#error=access_denied&error_code=otp_expired']) {
    assert.equal(deepLinkRoute(`https://survey.kalvoe.com/${end}`), null, end);
  }
  assert.equal(deepLinkRoute('https://survey.kalvoe.com/reset-password?x=1'), null);
});

test('iPhone, Android and the app agree on which links open the app', () => {
  const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
  const { components } = JSON.parse(read('public/.well-known/apple-app-site-association')).applinks.details[0];
  const pages = components.filter((c) => !c.exclude).map((c) => c['/']);
  assert.deepEqual(pages, ['/', '/mobile', '/mobile/*', '/invite/*']);
  assert.ok(components.findIndex((c) => c['/'] === '/' && !c.exclude) > components.findLastIndex((c) => c.exclude), 'first match wins: what stays out comes first');
  const manifest = read('android/app/src/main/AndroidManifest.xml');
  for (const host of ['surveytool.app', 'survey.kalvoe.com']) {
    const listed = [...manifest.matchAll(new RegExp(`android:host="${host}" android:path(Prefix)?="([^"]+)"`, 'g'))].map(([, prefix, path]) => (prefix ? `${path}*` : path));
    assert.deepEqual(listed.sort(), [...pages].sort(), host);
  }
});

test('install is a no-op off native', () => {
  assert.equal(installNativeDeepLinks(null), false);
  assert.equal(installNativeDeepLinks({}), false);
});
