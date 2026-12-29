import test from 'node:test';
import assert from 'node:assert/strict';
import { attachAuthSessionBridge } from '../src/lib/collab/authSessionBridge.js';

test('KAL-1052: the open document hears of a sign-in made in any window', () => {
  let fire;
  const tokens = [];
  const heard = [];
  attachAuthSessionBridge({
    supabase: {
      auth: { onAuthStateChange: (fn) => { fire = fn; return { data: { subscription: { unsubscribe() {} } } }; } },
      realtime: { setAuth: (token) => tokens.push(token) },
    },
    onSignedOut: () => heard.push('out'),
    onSignedIn: () => heard.push('in'),
  });
  fire('INITIAL_SESSION', { access_token: 'a' });
  fire('SIGNED_OUT', null);
  fire('SIGNED_IN', { access_token: 'b' });
  fire('TOKEN_REFRESHED', { access_token: 'c' });
  fire('SIGNED_IN', null);
  assert.deepEqual(heard, ['out', 'in', 'in']);
  assert.deepEqual(tokens, ['c']);
});
