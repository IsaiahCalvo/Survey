import test from 'node:test';
import assert from 'node:assert/strict';
import { isKnownAppPath } from '../src/utils/knownAppPath.js';

const at = (href) => new URL(href);

test('#2595 the app keeps its own addresses', () => {
  for (const path of ['/', '/index.html', '/mobile', '/mobile/', '/teams', '/teams/tab', '/invite/abc', '/?docId=1', '/#x']) {
    assert.equal(isKnownAppPath(at(`https://survey.kalvoe.com${path}`)), true, path);
  }
  assert.equal(isKnownAppPath(at('file:///Applications/Survey.app/dist/index.html')), true, 'the desktop app opens a file');
  assert.equal(isKnownAppPath(at('capacitor://localhost/anything')), true, 'the phone shell');
});

test('#2595 a wrong address is not Home', () => {
  for (const path of ['/nope', '/projects/12', '/invite', '/teamsters', '/index.htm']) {
    assert.equal(isKnownAppPath(at(`https://survey.kalvoe.com${path}`)), false, path);
  }
});

test('#2595 a sign-in coming back always reaches the app', () => {
  assert.equal(isKnownAppPath(at('https://survey.kalvoe.com/auth/callback?code=1&state=2')), true);
  assert.equal(isKnownAppPath(at('https://survey.kalvoe.com/old#access_token=1')), true);
  assert.equal(isKnownAppPath(at('https://survey.kalvoe.com/old?barcode=1')), false);
});
