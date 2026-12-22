// KAL-971 walk: a placed Survey Marker leaves the last-used button alone, and
// a marker's note keeps the browser's own typing undo (#2449).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import React, { act, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { useFocusTrap } from '../src/hooks/useFocusTrap.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

for (const returnFocus of [true, false]) {
  test(`useFocusTrap returnFocus: ${returnFocus}`, async () => {
    const dom = new JSDOM('<button id="opener">Y</button><div id="root"></div>', { pretendToBeVisual: true, url: 'http://localhost/' });
    Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true });
    function Card() {
      const ref = useRef(null);
      useFocusTrap(ref, true, { autoFocus: false, returnFocus });
      return React.createElement('div', { ref }, React.createElement('input', { id: 'name' }));
    }
    const root = createRoot(document.getElementById('root'));
    document.getElementById('opener').focus();
    await act(async () => root.render(React.createElement(Card)));
    document.getElementById('name').focus();
    await act(async () => root.unmount());
    assert.equal(document.activeElement.id, returnFocus ? 'opener' : '');
    dom.window.close();
  });
}

test('the new-marker card does not hand focus back', () => {
  assert.match(read('src/components/SurveyMarkerPlacementDialog.jsx'), /autoFocus: false,\s*returnFocus: false,/);
});

test('the note field has no value prop: React would end the typing run on every key', () => {
  const field = read('src/components/SurveyMarkerNotes.jsx').match(/<textarea[\s\S]*?\/>/)[0];
  assert.doesNotMatch(field, /\n\s*value=/);
});
