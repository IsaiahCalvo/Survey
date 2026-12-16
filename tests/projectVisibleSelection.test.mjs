import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { useVisibleProjectSelection } from '../src/home/useVisibleProjectSelection.js';

const source = readFileSync(new URL('../src/home/ProjectsFolderTree.jsx', import.meta.url), 'utf8');

test('filtering drops hidden picks immediately and clearing the search cannot restore them', async (t) => {
  const dom = new JSDOM('<div id="root"></div>');
  const previous = [globalThis.window, globalThis.document, globalThis.IS_REACT_ACT_ENVIRONMENT];
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot(document.getElementById('root'));
  t.after(async () => {
    await act(() => root.unmount());
    dom.window.close();
    [globalThis.window, globalThis.document, globalThis.IS_REACT_ACT_ENVIRONMENT] = previous;
  });

  const renders = [];
  function Picker({ rows }) {
    const [picks, setPicks] = useState(() => new Set(['alpha', 'beta']));
    const selection = useVisibleProjectSelection(rows, picks, setPicks);
    renders.push([...selection]);
    return null;
  }
  const show = async (...ids) => {
    renders.length = 0;
    await act(() => root.render(React.createElement(Picker, { rows: ids.map(id => ({ id })) })));
    return renders.slice();
  };
  assert.deepEqual(await show('alpha', 'beta'), [['alpha', 'beta']]);
  assert.deepEqual(await show('beta', 'alpha'), [['alpha', 'beta']]);
  const filtered = await show('beta');
  assert.ok(filtered.length);
  filtered.forEach(picks => assert.deepEqual(picks, ['beta']));
  assert.deepEqual(await show('alpha', 'beta'), [['beta']]);
  await show('closed');
  assert.deepEqual(await show('alpha', 'beta'), [[]]);
});

test('project and file actions on phone and desktop use the visible picks', () => {
  assert.match(source, /const selProj = useVisibleProjectSelection\(filtered, projectPicks, setSelProj\)/);
  assert.match(source, /const selCount = selProj.size/);
  for (const verb of ['deleteProjects', 'duplicateProjects']) {
    assert.equal(source.split(verb + '([...selProj])').length - 1, 2);
  }
  assert.match(source, /const selFiles = useVisibleProjectSelection\(\s*isPhoneLayout\(\) && mobileDrillProject \? mobileDrillFiles : openFiles/);
});

test('file Share never falls back to inviting someone to the project', () => {
  assert.equal(source.match(/onShare=\{onShareDocument \? \(\) => onShareDocument\(selectedFiles\) : undefined\}/g)?.length, 2);
  assert.doesNotMatch(source, /onShareDocument\(\[f\]\) : .*onShare\(/);
  assert.match(source, /share: files.length > 1 \? 'Share one document at a time' : reason/);
});

test('Get link uses the same owner restriction as project Share and Add member', () => {
  assert.match(source, /label: 'Get link to project', reason: ownerOnly/);
});
