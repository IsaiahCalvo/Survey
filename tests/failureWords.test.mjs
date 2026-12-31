import test from 'node:test';
import assert from 'node:assert/strict';
import { failureReason, failureWords, isOwnSentence } from '../src/utils/failureWords.js';

const say = (err, opts) => failureWords('Couldn’t rename the project', err, { isOnline: true, ...opts });

test('a dropped connection says so, and says offline when the device is offline', () => {
  for (const words of ['Failed to fetch', 'Load failed', 'NetworkError when attempting to fetch resource.', 'TypeError: Failed to fetch']) {
    assert.equal(say(new TypeError(words)), 'Couldn’t rename the project. We can’t reach the server. Check your connection and try again.');
    assert.equal(say(new TypeError(words), { isOnline: false }), 'Couldn’t rename the project. You’re offline. Connect and try again.');
  }
});

test('a server fault takes the blame', () => {
  for (const err of [{ status: 503, message: '' }, { code: '57014', message: 'canceling statement due to statement timeout' }, { message: 'Internal Server Error' }, { message: 'Edge Function returned a non-2xx status code', context: { status: 502 } }]) {
    assert.equal(say(err), 'Couldn’t rename the project. The problem is on our side, not yours. Try again in a minute.');
  }
});

test('sign-in, permission and too many tries each have their own words', () => {
  assert.match(say({ message: 'JWT expired', code: 'PGRST301' }), /sign-in has ended/);
  assert.match(say({ message: 'new row violates row-level security policy for table "projects"', code: '42501' }), /don’t have permission/);
  assert.match(say({ message: 'Too Many Requests', status: 429 }), /too many tries/);
});

test('raw server words never show; a code to quote does', () => {
  const words = say({ message: 'duplicate key value violates unique constraint "projects_pkey"', code: '23505' });
  assert.equal(words, 'Couldn’t rename the project. Try again. If it keeps failing, tell us code 23505.');
  for (const message of ['Unexpected token < in JSON at position 0', "Cannot read properties of undefined (reading 'id')", 'edge_invoke_failed', 'load failed', '', undefined, 'Unknown error', '{"a":1}']) {
    const shown = say({ message });
    if (message && message !== 'Unknown error') assert.ok(!shown.includes(message), shown);
    assert.match(shown, /Try again|try again/);
    assert.doesNotMatch(shown, /undefined|null|Unknown/);
  }
});

test('our own sentence stands alone, or follows what failed when asked', () => {
  const own = new Error('Only the project owner can delete it.');
  assert.equal(say(own), 'Only the project owner can delete it.');
  assert.equal(say(own, { alwaysSay: true }), 'Couldn’t rename the project. Only the project owner can delete it.');
  assert.equal(say('That name is taken'), 'That name is taken');
  assert.equal(failureReason('That name is taken'), 'That name is taken.');
  assert.ok(!isOwnSentence('save failed'));
});

test('"Try again" is never said twice', () => {
  assert.equal(failureWords('Could not save that setting. Try again.', {}), 'Could not save that setting. Try again.');
  assert.equal(failureWords('Failed to sign in. Please try again.', {}), 'Failed to sign in. Try again.');
});

test('a file name with an underscore or quotes does not hide our own sentence', () => {
  for (const ours of [
    'We could not open site_plan.pdf. It is locked.',
    '"Smith_HS.pdf" is over the 25 MB limit.',
    'Floor_2_v3.pdf has no pages.',
  ]) assert.equal(isOwnSentence(ours), true, ours);
  assert.equal(isOwnSentence('Edge call edge_invoke_failed'), false);
  assert.equal(isOwnSentence('"some raw body"'), false);
});

test('a sentence of ours that opens with a small-letter name still shows', () => {
  for (const ours of [
    'gmail.com is a public mail service, so no company can claim it.',
    'pat@example.com is already invited. Press Resend invite to email them again.',
    'site plan.pdf already exists in this job folder. Pick another name.',
  ]) assert.equal(say({ message: ours, code: '22023' }), ours);
  for (const raw of [
    'documents.file_path is immutable (set once at upload)',
    'annotation snapshot write is not permitted',
    'kal309: insufficient role — editor or owner required',
    'document_id must be a document id.',
    'The string did not match the expected pattern.',
    'The operation was aborted.',
    'signal is aborted without reason',
  ]) assert.equal(isOwnSentence(raw), false, raw);
});

test('a company web filter that answers in the server’s place is named, never a missing permission (KAL-1053)', () => {
  const blocked = 'Your network may be blocking this. Try again, or use another connection.';
  for (const err of [{ status: 403, message: 'HTTP 403 error' }, { status: 403, message: 'Forbidden' }, { status: 403, message: '<html>Blocked</html>' },
    { message: 'Unexpected token \'<\', "<html>" is not valid JSON' }]) assert.equal(failureReason(err, { isOnline: true }), blocked, err.message);
  assert.equal(failureReason({ status: 403, message: 'new row violates row-level security policy' }, { isOnline: true }), 'You don’t have permission to do this.');
  assert.match(failureReason({ status: 502, message: '<html>Bad gateway</html>' }, { isOnline: true }), /on our side/);
  assert.match(failureReason({ status: 429, message: 'HTTP 429 error' }, { isOnline: true }), /too many tries/);
});
