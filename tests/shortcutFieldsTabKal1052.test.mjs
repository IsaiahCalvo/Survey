// KAL-1052: going through the Keyboard shortcuts window with Tab started a
// change on every row, and the next Tab was refused in red as a bad shortcut.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const jsx = readFileSync(new URL('../src/components/KeyboardShortcutsOverlay.jsx', import.meta.url), 'utf8');
const field = jsx.slice(jsx.indexOf('className="shortcut-key-field"'), jsx.indexOf('className="shortcut-key-fixed"'));

test('focus alone does not start a change; a press or Enter does', () => {
  assert.doesNotMatch(field, /onFocus=/);
  assert.match(field, /onClick=\{\(\) => \{ setEditingChord\(/);
  assert.match(field, /event\.key !== 'Enter' && event\.key !== ' '\) return;/);
});

test('Tab goes on to the next key and is never read as the new shortcut', () => {
  const keys = field.slice(field.indexOf('onKeyDown='));
  assert.ok(keys.indexOf("event.key === 'Tab') return;") > 0);
  assert.ok(keys.indexOf("event.key === 'Tab') return;") < keys.indexOf('eventChord(event)'));
});
