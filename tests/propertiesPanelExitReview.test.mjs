// KAL-863, review of #1990 (the properties panel's exit glide):
//   - a panel closed under the person (another person deleted the mark whose
//     note was being typed) stays on the page for its exit, inert. Its field
//     counts as gone from that moment: the rest of the word must not fire tool
//     shortcuts, and "Someone else deleted the mark you were editing." still
//     shows (r5b #21);
//   - a blur or pause-save in the leaving copy writes nothing;
//   - Edit subject / Edit note focus the live panel, never a leaving copy;
//   - Home and a phone layout take the panel and its dock away at once, and
//     only a pin or unpin in the viewer holds the viewers for the glide;
//   - reduced motion clears the docked panel's animation names too.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { transformWithOxc } from 'vite';

const require = createRequire(import.meta.url);
const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const reactUrl = pathToFileURL(require.resolve('react')).href;
const jsxRuntimeUrl = pathToFileURL(require.resolve('react/jsx-runtime')).href;
const motionUrl = pathToFileURL(path.join(repoRoot, 'src/utils/motion.js')).href;
const read = (p) => readFileSync(path.join(repoRoot, p), 'utf8');
const code = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');

const dom = new JSDOM('<!doctype html><body><div id="root"></div></body>', { pretendToBeVisual: true, url: 'http://localhost/' });
dom.window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { isOrphanTyping, isTypingTarget, noteTypingKey, forgetTypingField, typedFieldJustLeft } = await import('../src/utils/typingTarget.js');

async function loadMotionPresence() {
  const file = path.join(repoRoot, 'src/components/MotionPresence.jsx');
  let source = (await readFile(file, 'utf8'))
    .replace("from 'react';", `from ${JSON.stringify(reactUrl)};`)
    .replace("from '../utils/motion.js';", `from ${JSON.stringify(motionUrl)};`)
    .replace("from '../utils/safariFirstFrames.js';", `from ${JSON.stringify(pathToFileURL(path.join(repoRoot, 'src/utils/safariFirstFrames.js')).href)};`);
  const out = await transformWithOxc(source, file, { lang: 'jsx' });
  source = out.code.replaceAll('"react/jsx-runtime"', JSON.stringify(jsxRuntimeUrl));
  const dir = await mkdtemp(path.join(tmpdir(), 'motion-presence-test-'));
  const modulePath = path.join(dir, 'MotionPresence.mjs');
  await writeFile(modulePath, source);
  return { MotionPresence: (await import(pathToFileURL(modulePath).href)).default, cleanup: () => rm(dir, { recursive: true, force: true }) };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('a panel field leaving with the exit glide counts as gone at once (orphan typing + the deleted-mark toast)', async () => {
  const { MotionPresence, cleanup } = await loadMotionPresence();
  const root = createRoot(document.getElementById('root'));
  const panel = (open) => React.createElement(
    MotionPresence,
    { open, kind: 'panel', closingProps: { 'data-properties-panel': undefined } },
    open ? React.createElement('aside', { 'data-properties-panel': 'true' }, React.createElement('textarea', { 'data-props-note': true })) : null,
  );
  try {
    forgetTypingField();
    await act(() => root.render(panel(true)));
    const note = document.querySelector('[data-props-note]');
    const at = Date.now();
    noteTypingKey(note, at, { key: 'm' });
    assert.equal(typedFieldJustLeft(10000, at + 10), false, 'live panel: still typing in place');
    assert.equal(isOrphanTyping(document.body, at + 10), false);

    // The mark is deleted elsewhere: the panel closes, its copy plays the exit.
    await act(() => root.render(panel(false)));
    assert.equal(note.isConnected, true, 'the field is still on the page for the exit');
    assert.ok(note.closest('[inert]'), 'inside an inert copy');
    assert.equal(typedFieldJustLeft(10000, at + 20), true, 'the toast can say someone deleted it');
    assert.equal(isOrphanTyping(document.body, at + 20), true, 'keys reaching <body> are the rest of the word');
    assert.equal(isTypingTarget(document.body, at + 20), true);
    // A key during the exit keeps the guard up instead of forgetting the field.
    noteTypingKey(document.body, at + 30, { key: 'o' });
    assert.equal(isOrphanTyping(document.body, at + 40), true);

    await act(() => wait(200));
    assert.equal(note.isConnected, false, 'gone after the exit');
    assert.equal(isOrphanTyping(document.body, at + 50), true, 'and still guarded once unmounted');
  } finally {
    await act(() => root.unmount());
    forgetTypingField();
    await cleanup();
  }
});

test('typingTarget: a field inside a closing copy is gone; one inside a live panel is not', () => {
  const body = document.body;
  const field = (closingAncestor) => ({
    tagName: 'TEXTAREA',
    isConnected: true,
    closest: (selector) => (closingAncestor && selector.includes('[data-motion-state="closing"]') ? {} : null),
  });
  forgetTypingField();
  noteTypingKey(field(false), 1000);
  assert.equal(isOrphanTyping(body, 1100), false);
  assert.equal(typedFieldJustLeft(10000, 1100), false);

  forgetTypingField();
  noteTypingKey(field(true), 1000);
  assert.equal(isOrphanTyping(body, 1100), true);
  assert.equal(typedFieldJustLeft(10000, 1100), true);
  forgetTypingField();
});

const panelJsx = read('src/components/SelectionPropertiesPanel.jsx');

test('the leaving copy saves nothing: number, subject and note boxes check for it', () => {
  assert.match(panelJsx, /const inLeavingPanel = \(el\) => Boolean\(el\?\.closest\?\.\('\[inert\], \[data-motion-state="closing"\]'\)\);/);
  const uses = panelJsx.match(/if \(inLeavingPanel\(ref\.current\)\)/g) || [];
  assert.equal(uses.length, 3, 'NumberBox commit, SubjectBox commit, NoteBox save');
  // The note's pause-save runs through save(), so the guard covers it too.
  const save = panelJsx.slice(panelJsx.indexOf('  const save = () => {'), panelJsx.indexOf('  const commit = () => {', panelJsx.indexOf('  const save = () => {')));
  assert.match(save, /if \(inLeavingPanel\(ref\.current\)\) \{ editingRef\.current = false; return; \}/);
});

test('Edit subject / Edit note look only in the live panel', () => {
  const menu = read('src/hooks/useAnnotationContextMenu.jsx');
  const focus = menu.slice(menu.indexOf('const focusPanelBox'), menu.indexOf('const subjectItems'));
  assert.match(focus, /document\.querySelector\(`\[data-properties-panel="true"\] \$\{selector\}`\)/);
  assert.doesNotMatch(focus, /document\.querySelector\(selector\)/);
});

test('Home and a phone layout take the panel and its dock away at once', () => {
  assert.match(panelJsx, /if \(!enabled \|\| phone\) return null;\n\s*if \(!active \|\| \(!docked && !frame\)/);
  const host = read('src/components/PropertiesPanelDockHost.jsx');
  assert.match(host, /if \(!drawn \|\| !enabled\) return null;/);
  // Only a pin or unpin while the viewer stays up holds the viewers, and
  // never under reduced motion.
  assert.match(host, /if \(wasShown === shown \|\| !enabled \|\| !wasEnabled \|\| prefersReducedMotion\(\)\) return;\n\s*holdViewersForLayoutMotion\(\);/);
  assert.match(host, /\}, \[shown, enabled\]\);/);
});

test('reduced motion clears the docked panel animation names as well', () => {
  const css = code(read('src/components/SelectionPropertiesPanel.css'));
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.props-panel--glides\.props-panel--docked,\s*\.props-panel--glides\.props-panel--docked\[data-motion-state="closing"\] \{\s*animation: none;/);
});
