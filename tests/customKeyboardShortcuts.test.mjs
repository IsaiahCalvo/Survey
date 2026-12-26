import test from 'node:test';
import assert from 'node:assert/strict';

test('custom shortcut saves only a valid unused chord; reset restores the default', async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const values = new Map();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) } });
  try {
    const { assignShortcut, shortcutBinding, resetShortcut, eventChord } = await import('../src/utils/customKeyboardShortcuts.js?unit');
    assert.equal(assignShortcut('a', 'p'), 'This key is already used by Pen.');
    assert.equal(assignShortcut('a', 'mod+w').includes('browser'), true);
    assert.equal(assignShortcut('a', 'b'), null);
    assert.equal(shortcutBinding('a'), 'b');
    assert.deepEqual(JSON.parse(values.get('survey:keyboard-shortcuts')), { a: 'b' });
    assert.equal(eventChord({ key: 'B', altKey: true, shiftKey: true }), 'alt+shift+b');
    assert.equal(eventChord({ key: 'Shift', shiftKey: true }), null);
    resetShortcut('a');
    assert.equal(shortcutBinding('a'), 'a');
    assert.deepEqual(JSON.parse(values.get('survey:keyboard-shortcuts')), {});
  } finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  }
});

test('every row that can be changed goes out as the key its own handler reads (S2, KAL-1001)', async () => {
  const { canAssignShortcut, chordKeyInit, eventChord } = await import('../src/utils/customKeyboardShortcuts.js?keys');
  const { documentedChords } = await import('../src/utils/keyboardShortcuts.js');
  const codes = {
    '=': 'Equal', '-': 'Minus', '[': 'BracketLeft', ']': 'BracketRight', '/': 'Slash', home: 'Home', end: 'End',
  };
  const shifted = { ']': '}', '[': '{' };
  const chords = documentedChords().filter(canAssignShortcut);
  assert.ok(chords.length > 45, `only ${chords.length} rows can be changed`);
  for (const chord of chords) {
    const parts = chord.split('+');
    const key = parts.pop();
    const init = chordKeyInit(chord);
    const code = codes[key] || (/^\d$/.test(key) ? `Digit${key}` : `Key${key.toUpperCase()}`);
    assert.equal(init.code, code, chord);
    const named = { home: 'Home', end: 'End' }[key];
    assert.equal(init.key, named || (parts.includes('shift') ? shifted[key] || key.toUpperCase() : key), chord);
    assert.deepEqual([init.shiftKey, init.altKey, init.ctrlKey, init.metaKey], [parts.includes('shift'), parts.includes('alt'), parts.includes('mod'), false], chord);
    assert.equal(chordKeyInit(chord, { mac: true }).metaKey, parts.includes('mod'), chord);
    // The key that goes out reads back as the same chord.
    if (!named) assert.equal(eventChord(init), chord, chord);
  }
});

test('Shift and Alt keys are read by their place, and keys a letter cannot replace stay as they are', async () => {
  const { canAssignShortcut, eventChord } = await import('../src/utils/customKeyboardShortcuts.js?place');
  assert.equal(eventChord({ key: '(', code: 'Digit9', shiftKey: true, ctrlKey: true }), 'mod+shift+9');
  assert.equal(eventChord({ key: 'Ω', code: 'KeyZ', altKey: true }), 'alt+z');
  for (const chord of ['mod+drag', 'mod+shift+drag', 'alt+drag', 'mod+scroll', 'shift+click', 'space', 'enter', 'arrowleft', 'mod+o', 'mod+shift+e', 'numbers', 'f3', 'shift+f3']) {
    assert.equal(canAssignShortcut(chord), false, chord);
  }
});

test('keys with no account or one document to show for it: the changed key still reaches the handler', async () => {
  const { chordKeyInit } = await import('../src/utils/customKeyboardShortcuts.js?reach');
  const { isPinToolKey } = await import('../src/utils/pagePins.js');
  const { tabStepForKey } = await import('../src/utils/tabKeys.js');
  const { versionStepForKey } = await import('../src/utils/drawboardKeys.js');
  assert.ok(isPinToolKey(chordKeyInit('n')) && isPinToolKey(chordKeyInit('shift+n')));
  assert.deepEqual([tabStepForKey(chordKeyInit('alt+shift+]')), tabStepForKey(chordKeyInit('alt+shift+['))], [1, -1]);
  assert.deepEqual([versionStepForKey(chordKeyInit('alt+o')), versionStepForKey(chordKeyInit('alt+u'))], [1, -1]);
});
