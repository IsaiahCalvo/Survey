import test from 'node:test';
import assert from 'node:assert/strict';
import { isAvailable, requestPermission, start, errorCode } from '../src/mobile/nativeSpeech.js';

test('outside the native app native speech reports unavailable', async () => {
  assert.equal(await isAvailable(), false);
  assert.equal(await requestPermission(), 'denied');
  const codes = [];
  await assert.rejects(start({ onError: (c) => codes.push(c) }), { code: 'unavailable' });
  assert.deepEqual(codes, ['unavailable']);
});

test('plugin errors map to the codes hands-free acts on', () => {
  assert.equal(errorCode(new Error('Missing permission')), 'not-allowed');
  assert.equal(errorCode('Speech recognition not available'), 'unavailable');
  assert.equal(errorCode('Language not supported'), 'language-not-supported');
  assert.equal(errorCode("Didn't understand, please try again."), 'no-speech');
  assert.equal(errorCode('Something odd'), 'error');
});

test('in the phone app the real speech plugin answers instead of hanging', async () => {
  // A Capacitor plugin answers to "then" too, so awaiting one bare never ends:
  // the mic button did nothing on a phone.
  const before = globalThis.window;
  globalThis.window = { Capacitor: { isNativePlatform: () => true } };
  let timer;
  try {
    const answer = await Promise.race([
      Promise.all([isAvailable(), requestPermission()]),
      new Promise((resolve) => { timer = setTimeout(resolve, 3000, 'hung'); }),
    ]);
    assert.notEqual(answer, 'hung');
    assert.equal(typeof answer[0], 'boolean');
    assert.ok(['granted', 'denied'].includes(answer[1]));
  } finally {
    clearTimeout(timer);
    globalThis.window = before;
  }
});
