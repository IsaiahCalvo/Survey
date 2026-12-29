import test from 'node:test';
import assert from 'node:assert/strict';
import { noteSignOutAsked, signInEndedReason, SIGN_IN_ENDED_WORDS } from '../src/utils/signOutAsked.js';

test('the sign-in card says why it came only when the sign-in ended by itself', () => {
  assert.equal(signInEndedReason({ wasSignedIn: true, isAuthenticated: false }), SIGN_IN_ENDED_WORDS);
  // A first visit, and someone still signed in.
  assert.equal(signInEndedReason({ wasSignedIn: false, isAuthenticated: false }), '');
  assert.equal(signInEndedReason({ wasSignedIn: true, isAuthenticated: true }), '');
  // They pressed Sign out.
  noteSignOutAsked();
  assert.equal(signInEndedReason({ wasSignedIn: true, isAuthenticated: false }), '');
});
