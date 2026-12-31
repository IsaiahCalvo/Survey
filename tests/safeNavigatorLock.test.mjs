import test from 'node:test';
import assert from 'node:assert/strict';

import { NavigatorLockAcquireTimeoutError } from '@supabase/auth-js';

import {
  AUTH_LOCK_ACQUIRE_TIMEOUT_MS,
  createSafeNavigatorLock,
} from '../src/utils/safeNavigatorLock.js';

test('createSafeNavigatorLock bypasses locks when unavailable', async () => {
  let ran = false;
  const lock = createSafeNavigatorLock(null, {});
  const result = await lock('auth', 5000, () => {
    ran = true;
    return 'ok';
  });
  assert.equal(result, 'ok');
  assert.equal(ran, true);
});

test('createSafeNavigatorLock caps acquire timeout and delegates', async () => {
  const calls = [];
  const impl = (name, timeout, cb) => {
    calls.push({ name, timeout });
    return cb();
  };
  const lock = createSafeNavigatorLock(impl, {
    locks: { request() {} },
  });
  await lock('auth', AUTH_LOCK_ACQUIRE_TIMEOUT_MS + 1000, () => 'done');
  assert.deepEqual(calls, [{
    name: 'auth',
    timeout: AUTH_LOCK_ACQUIRE_TIMEOUT_MS,
  }]);
});

test('createSafeNavigatorLock preserves shorter timeouts', async () => {
  const calls = [];
  const impl = (name, timeout, cb) => {
    calls.push(timeout);
    return cb();
  };
  const lock = createSafeNavigatorLock(impl, {
    locks: { request() {} },
  });
  await lock('auth', 500, () => true);
  assert.deepEqual(calls, [500]);
});

test('a lock wanted only if free never throws inside the browser callback', async () => {
  // Firefox reports a throw in there as an error nobody caught (KAL-1053).
  let inside = null;
  const locksWith = (held) => ({ locks: { request: (name, options, fn) => {
    assert.deepEqual([name, options.ifAvailable], ['auth', true]);
    inside = fn(held);
    return inside;
  } } });
  const never = () => { throw new Error('auth-js\'s own lock is not used'); };

  await assert.rejects(createSafeNavigatorLock(never, locksWith(null))('auth', 0, () => 'ran'), NavigatorLockAcquireTimeoutError);
  await inside;
  assert.equal(await createSafeNavigatorLock(never, locksWith({}))('auth', 0, async () => 'ran'), 'ran');
  await assert.rejects(createSafeNavigatorLock(never, locksWith({}))('auth', 0, async () => { throw new Error('refused'); }), /refused/);
  await inside;
});

test('a browser that refuses every lock still lets the sign-in go on, once', async () => {
  const refused = () => Promise.reject(new DOMException('The request was denied.', 'SecurityError'));
  const navigatorObject = { locks: { request: refused } };
  let ran = 0;
  const run = async () => { ran += 1; return 'in'; };
  const lock = createSafeNavigatorLock(refused, navigatorObject);
  assert.equal(await lock('auth', 5000, run), 'in');
  assert.equal(await lock('auth', 0, run), 'in');
  assert.equal(ran, 2);
  // An error of the work itself is not the browser's no: it isn't run again.
  let tries = 0;
  const failing = createSafeNavigatorLock((name, wait, callback) => callback(), navigatorObject);
  await assert.rejects(failing('auth', 5000, async () => { tries += 1; throw new DOMException('no', 'SecurityError'); }), /no/);
  assert.equal(tries, 1);
});
