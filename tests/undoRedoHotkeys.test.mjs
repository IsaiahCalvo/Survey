import test from 'node:test';
import assert from 'node:assert/strict';

import {
  isUndoKeyEvent,
  isUndoRedoBlocked,
  isRedoKeyEvent,
} from '../src/utils/undoRedoHotkeys.js';

const key = (partial) => ({
  key: '',
  code: '',
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...partial,
});

test('isUndoKeyEvent accepts Cmd/Ctrl+Z without Shift', () => {
  assert.equal(isUndoKeyEvent(key({ metaKey: true, key: 'z' })), true);
  assert.equal(isUndoKeyEvent(key({ ctrlKey: true, code: 'KeyZ' })), true);
  assert.equal(isUndoKeyEvent(key({ ctrlKey: true, key: 'z', shiftKey: true })), false);
  assert.equal(isUndoKeyEvent(key({ ctrlKey: true, key: 'z', altKey: true })), false);
  assert.equal(isUndoKeyEvent(null), false);
});

test('isRedoKeyEvent accepts Shift+Z and Y variants', () => {
  assert.equal(isRedoKeyEvent(key({ metaKey: true, key: 'z', shiftKey: true })), true);
  assert.equal(isRedoKeyEvent(key({ ctrlKey: true, code: 'KeyZ', shiftKey: true })), true);
  assert.equal(isRedoKeyEvent(key({ metaKey: true, key: 'y' })), true);
  assert.equal(isRedoKeyEvent(key({ ctrlKey: true, code: 'KeyY' })), true);
  assert.equal(isRedoKeyEvent(key({ ctrlKey: true, key: 'y', altKey: true })), false);
});

test('a slider or a tick box leaves Cmd+Z to the page; a typed-in field keeps it', () => {
  const doc = (activeElement) => ({ activeElement });
  for (const type of ['range', 'checkbox', 'radio']) assert.equal(isUndoRedoBlocked(doc({ tagName: 'INPUT', type })), false, type);
  for (const type of ['text', 'number', 'search']) assert.equal(isUndoRedoBlocked(doc({ tagName: 'INPUT', type })), true, type);
  assert.equal(isUndoRedoBlocked(doc({ tagName: 'TEXTAREA' })), true);
});
