import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { JSDOM } from 'jsdom';
import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { transformWithOxc } from 'vite';

const require = createRequire(import.meta.url);
const repoRoot = fileURLToPath(new URL('..', import.meta.url));

async function loadPad() {
  const file = path.join(repoRoot, 'src/signature/SignaturePad.jsx');
  const source = (await readFile(file, 'utf8'))
    .replace("from 'react'", `from ${JSON.stringify(pathToFileURL(require.resolve('react')).href)}`)
    .replace("import { paintStrokes } from './signaturePicture.js';", 'const paintStrokes = () => {};');
  const { code } = await transformWithOxc(source, file, { lang: 'jsx' });
  const dir = await mkdtemp(path.join(tmpdir(), 'signature-pad-test-'));
  const out = path.join(dir, 'SignaturePad.mjs');
  await writeFile(out, code.replaceAll('"react/jsx-runtime"', JSON.stringify(pathToFileURL(require.resolve('react/jsx-runtime')).href)));
  return { Pad: (await import(pathToFileURL(out).href)).default, cleanup: () => rm(dir, { recursive: true, force: true }) };
}

test('a signature stroke ends where the finger lifts, and a tap stays a dot', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true, url: 'http://localhost/' });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.Node = dom.window.Node;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  dom.window.HTMLCanvasElement.prototype.getContext = () => ({ setTransform() {}, clearRect() {} });
  dom.window.HTMLElement.prototype.setPointerCapture = () => {};
  dom.window.HTMLElement.prototype.getBoundingClientRect = () => ({ left: 0, top: 0, width: 440, height: 160 });
  const { Pad, cleanup } = await loadPad();
  let strokes = [];
  function Host() {
    const [list, setList] = useState([]);
    strokes = list;
    return React.createElement(Pad, { strokes: list, setStrokes: setList, ink: '#000', lineWidth: 2 });
  }
  const root = createRoot(dom.window.document.getElementById('root'));
  await act(async () => root.render(React.createElement(Host)));
  const canvas = dom.window.document.querySelector('canvas');
  const send = (type, clientX, clientY) => act(async () => {
    const event = new dom.window.MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY });
    Object.defineProperty(event, 'pointerId', { value: 1 });
    canvas.dispatchEvent(event);
  });
  try {
    await send('pointerdown', 40, 80);
    await send('pointermove', 100, 80);
    await send('pointerup', 300, 80);
    await send('pointerdown', 350, 40);
    await send('pointerup', 350, 40);
    assert.deepEqual(strokes, [
      [{ x: 40, y: 80 }, { x: 100, y: 80 }, { x: 300, y: 80 }],
      [{ x: 350, y: 40 }],
    ]);
  } finally {
    await act(async () => root.unmount());
    await cleanup();
  }
});
