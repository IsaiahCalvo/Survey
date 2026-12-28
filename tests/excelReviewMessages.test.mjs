import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  reviewReasonMessage,
  REVIEW_REASON_MESSAGES,
  DEFAULT_REVIEW_MESSAGE,
  rowsNeedYourChoice,
  serverOutcomeReason,
} from '../src/services/excelReviewMessages.js';

test('reviewReasonMessage returns known plain-English tooltips', () => {
  assert.equal(
    reviewReasonMessage('duplicate-rowid'),
    REVIEW_REASON_MESSAGES['duplicate-rowid'],
  );
  assert.equal(reviewReasonMessage('conflict'), REVIEW_REASON_MESSAGES.conflict);
  assert.equal(reviewReasonMessage('candidate-delete'), REVIEW_REASON_MESSAGES['candidate-delete']);
});

test('reviewReasonMessage falls back for unknown reasons', () => {
  assert.equal(reviewReasonMessage('not-a-reason'), DEFAULT_REVIEW_MESSAGE);
  assert.equal(reviewReasonMessage(null), DEFAULT_REVIEW_MESSAGE);
});

test('a row the server held says why, from the opId it echoes', () => {
  assert.equal(serverOutcomeReason({ outcome: 'review', opId: 'del#m1:c1#marker-1' }), 'candidate-delete');
  assert.equal(serverOutcomeReason({ outcome: 'review', opId: 'm1:c1#3#duplicate-rowid' }), 'duplicate-rowid');
  assert.equal(serverOutcomeReason({ outcome: 'review', opId: 'm1:c1#3#match' }), 'review');
  assert.equal(serverOutcomeReason({ outcome: 'stale', opId: 'm1:c1#3#match' }), 'stale');
});

test('every reason the matcher holds a row for has its own words', () => {
  const matcher = readFileSync(new URL('../supabase/functions/_shared/matcher/rowImportMatcher.js', import.meta.url), 'utf8');
  const names = new Set([...matcher.matchAll(/reviewDecision\([^,]+, '([a-z-]+)'/g)].map((m) => m[1]));
  names.delete('rowid-key-unavailable'); // our side's key, nothing a person can act on
  assert.ok(names.size >= 5);
  for (const name of names) assert.notEqual(reviewReasonMessage(name), DEFAULT_REVIEW_MESSAGE, name);
});

test('the toast counts rows in words a person would use', () => {
  assert.equal(rowsNeedYourChoice(1), '1 row needs your choice.');
  assert.equal(rowsNeedYourChoice(2), '2 rows need your choice.');
});

// With the app's values the server holds a row changed on both sides as 'review',
// and no button can answer that. The client finds the conflict itself, with a choice.
test('the server sync leaves both-sides conflicts to the client, which offers the choice', () => {
  const viewer = readFileSync(new URL('../src/PDFViewer.jsx', import.meta.url), 'utf8');
  const start = viewer.indexOf('const submitArgs = {');
  assert.ok(start > 0);
  assert.doesNotMatch(viewer.slice(start, viewer.indexOf('};', start)), /^\s*appValuesByMarkerId:/m);
});
