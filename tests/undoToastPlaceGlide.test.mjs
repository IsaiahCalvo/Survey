/**
 * KAL-863: the Undo toast's place comes from CSS that follows the page (it
 * lifts 56px over an open phone sheet). It used to jump there in one frame;
 * watchFixedPlace draws it from where it was and eases it to the new place.
 *   - a move found after a page change glides from the old place (FLIP, a
 *     translateY under the toast's own translateX(-50%)), on --motion-toast;
 *   - a glide still running hands over from where it is drawn;
 *   - a window resize / phone turn only takes the new place;
 *   - reduced motion: no glide;
 *   - the Undo toast uses it while it is up.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { transformWithOxc } from 'vite';
import { MOTION_MS } from '../src/utils/motion.js';

// UndoToast.jsx is JSX: compile it to a temp module with its imports pointed
// at the real files (its CSS dropped), then take the watcher from it.
const require = createRequire(import.meta.url);
const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const toUrl = (p) => JSON.stringify(pathToFileURL(p).href);
async function loadUndoToast() {
  const file = path.join(repoRoot, 'src/components/collab/UndoToast.jsx');
  let source = (await readFile(file, 'utf8'))
    .replace("from 'react';", `from ${toUrl(require.resolve('react'))};`)
    .replace("from 'react-dom';", `from ${toUrl(require.resolve('react-dom'))};`)
    .replace("from '../../utils/motion.js';", `from ${toUrl(path.join(repoRoot, 'src/utils/motion.js'))};`)
    .replace("import './UndoToast.css';", '');
  source = (await transformWithOxc(source, file, { lang: 'jsx' })).code
    .replaceAll('"react/jsx-runtime"', toUrl(require.resolve('react/jsx-runtime')));
  const dir = await mkdtemp(path.join(tmpdir(), 'undo-toast-glide-'));
  const modulePath = path.join(dir, 'UndoToast.mjs');
  await writeFile(modulePath, source);
  try {
    return await import(pathToFileURL(modulePath).href);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
const { FIXED_PLACE_GLIDE_ID, watchFixedPlace } = await loadUndoToast();

function fakeWorld({ reduced = false, shownY = 0 } = {}) {
  const listeners = {};
  let frameCb = null;
  let observerCb = null;
  const anims = [];
  const el = {
    offsetTop: 500,
    animate(frames, opts) {
      const anim = { frames, opts, id: '', cancelled: false, cancel() { this.cancelled = true; } };
      anims.push(anim);
      return anim;
    },
    getAnimations() { return anims.filter((a) => !a.cancelled); },
  };
  const win = {
    matchMedia: () => ({ matches: reduced }),
    requestAnimationFrame(cb) { frameCb = cb; return 1; },
    cancelAnimationFrame() { frameCb = null; },
    addEventListener(type, cb) { listeners[type] = cb; },
    removeEventListener(type) { delete listeners[type]; },
    getComputedStyle: () => ({ transform: 'matrix(1, 0, 0, 1, -80, 0)' }),
    DOMMatrixReadOnly: class { constructor() { this.m42 = shownY; } },
    MutationObserver: class {
      constructor(cb) { observerCb = cb; }
      observe() {}
      disconnect() { observerCb = null; }
    },
    document: { body: {} },
  };
  return {
    el, win, anims,
    frame: () => frameCb?.(),
    mutate: () => observerCb?.(),
    resize: () => listeners.resize?.(),
    get watching() { return Boolean(frameCb || observerCb || listeners.resize); },
  };
}

test('a move after a page change glides from the old place on the toast time', () => {
  const w = fakeWorld();
  const stop = watchFixedPlace(w.el, { baseTransform: 'translateX(-50%)', win: w.win });
  w.el.offsetTop = 444; // lifted 56px over an open sheet
  w.mutate();
  assert.equal(w.anims.length, 1);
  const [anim] = w.anims;
  assert.equal(anim.id, FIXED_PLACE_GLIDE_ID);
  assert.deepEqual(anim.frames, [
    { transform: 'translateX(-50%) translateY(56px)' },
    { transform: 'translateX(-50%) translateY(0px)' },
  ]);
  assert.equal(anim.opts.duration, MOTION_MS.toast);
  assert.equal(anim.opts.easing, 'cubic-bezier(0.33, 1, 0.68, 1)');
  // Nothing moved since: the frame check starts nothing new.
  w.frame();
  assert.equal(w.anims.length, 1);
  stop();
  assert.equal(w.watching, false);
});

test('the frame check catches a move the page made without a DOM change', () => {
  const w = fakeWorld();
  watchFixedPlace(w.el, { win: w.win });
  w.el.offsetTop = 556;
  w.frame();
  assert.equal(w.anims.length, 1);
  assert.equal(w.anims[0].frames[0].transform, 'translateY(-56px)');
});

test('a glide still running hands over from where the toast is drawn', () => {
  const w = fakeWorld({ shownY: 20 });
  watchFixedPlace(w.el, { win: w.win });
  w.el.offsetTop = 444;
  w.mutate();
  w.el.offsetTop = 500; // the sheet closes while the toast is 20px short
  w.mutate();
  assert.equal(w.anims[0].cancelled, true);
  assert.equal(w.anims[1].frames[0].transform, 'translateY(-36px)');
});

test('a window resize only takes the new place', () => {
  const w = fakeWorld();
  watchFixedPlace(w.el, { win: w.win });
  w.resize();
  w.el.offsetTop = 220;
  w.frame();
  assert.equal(w.anims.length, 0);
  w.el.offsetTop = 164;
  w.mutate();
  assert.equal(w.anims.length, 1);
});

test('reduced motion: the toast takes its new place at once', () => {
  const w = fakeWorld({ reduced: true });
  watchFixedPlace(w.el, { win: w.win });
  w.el.offsetTop = 444;
  w.mutate();
  w.frame();
  assert.equal(w.anims.length, 0);
});

test('the Undo toast glides to its places while it is up', () => {
  const src = readFileSync(new URL('../src/components/collab/UndoToast.jsx', import.meta.url), 'utf8');
  assert.match(src, /watchFixedPlace\(nodeRef\.current, \{ baseTransform: 'translateX\(-50%\)' \}\)/);
  assert.match(src, /ref=\{nodeRef\}/);
  const css = readFileSync(new URL('../src/components/collab/UndoToast.css', import.meta.url), 'utf8');
  assert.match(css, /\.undo-toast \{[^}]*transform: translateX\(-50%\);/);
});
