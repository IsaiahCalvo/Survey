import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readAccountsRequest } from '../src/accounts/accountsRequest.js';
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

test('the sign-in page in a browser is told why, in the same words', () => {
  const handOff = readFileSync(new URL('../src/components/AccountsHandOff.jsx', import.meta.url), 'utf8');
  assert.match(handOff, /reason: ended \? 'expired' : ''/);
  assert.equal(readAccountsRequest({ pathname: '/', search: '?reason=expired' }).reason, SIGN_IN_ENDED_WORDS);
});
