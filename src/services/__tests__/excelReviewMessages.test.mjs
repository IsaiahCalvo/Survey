import { test } from 'node:test';
import assert from 'node:assert/strict';

import { heldRowReason, reviewReasonMessage, DEFAULT_REVIEW_MESSAGE, REVIEW_REASON_MESSAGES } from '../excelReviewMessages.js';

test('every known reason maps to a non-empty plain sentence', () => {
  for (const [reason, msg] of Object.entries(REVIEW_REASON_MESSAGES)) {
    assert.equal(reviewReasonMessage(reason), msg);
    assert.ok(msg.length > 0);
    // Plain English guard: no obvious codenames / camelCase tokens leak into the tooltip.
    assert.ok(!/[a-z][A-Z]/.test(msg), `message for "${reason}" looks like it contains camelCase`);
  }
});

test('candidate-delete explains the item is gone from the sheet', () => {
  assert.match(reviewReasonMessage('candidate-delete'), /no longer in the linked Excel sheet/i);
  assert.match(reviewReasonMessage('candidate-delete'), /Delete it here too, or push to Excel/); // both ways out (KAL-971)
});

test('duplicate reasons ask the user to pick the original', () => {
  assert.match(reviewReasonMessage('duplicate-rowid'), /which one is the original/i);
  assert.match(reviewReasonMessage('duplicate'), /which one is the original/i);
});

test('unknown reason falls back to the generic review sentence', () => {
  assert.equal(reviewReasonMessage('something-new'), DEFAULT_REVIEW_MESSAGE);
  assert.equal(reviewReasonMessage(undefined), DEFAULT_REVIEW_MESSAGE);
  assert.equal(reviewReasonMessage(null), DEFAULT_REVIEW_MESSAGE);
});

test('a row held over an entity the template does not have says so', () => {
  const entities = [{ id: 'e1', name: 'GC' }];
  const reason = (excelEntity, appEntity, from = 'review') => heldRowReason(from, { excelEntity, appEntity, entities });
  assert.equal(reason('Bob Electric', 'GC'), 'unknown-entity');
  assert.equal(reason('gc', undefined), 'unknown-entity'); // the server's check is exact
  assert.match(reviewReasonMessage('unknown-entity'), /the row wasn’t imported/);
  // Held for something else, or by a decision that already has its own words.
  assert.equal(reason('GC', ''), 'review');
  assert.equal(reason('', 'GC'), 'review');
  assert.equal(reason('Old Co', 'Old Co'), 'review');
  assert.equal(reason('Bob Electric', 'GC', 'duplicate'), 'duplicate');
});
