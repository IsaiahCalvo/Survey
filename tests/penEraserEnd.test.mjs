// KAL-968: Drawboard's pen eraser end, and More on the phone pick bar by default.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { copyPointerDown, isEraserPress, isPenEraserEnd, penFlipStep } from '../src/utils/penEraserEnd.js';
import { FEATURE_FLAGS } from '../src/featureFlags.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const tip = { pointerType: 'pen', button: 0, buttons: 1 };
const eraserEnd = { pointerType: 'pen', button: 5, buttons: 32 };

test("the pen's eraser end is button 5, or bit 32 while it touches", () => {
  assert.equal(isPenEraserEnd(eraserEnd), true);
  assert.equal(isPenEraserEnd({ pointerType: 'pen', button: -1, buttons: 32 }), true);
  assert.equal(isPenEraserEnd(tip), false);
  assert.equal(isPenEraserEnd({ pointerType: 'mouse', button: 5, buttons: 32 }), false, 'a mouse button 5 is not an eraser');
  assert.equal(isEraserPress(eraserEnd), true);
  assert.equal(isEraserPress({ pointerType: 'mouse', button: 0 }), true);
  assert.equal(isEraserPress({ pointerType: 'mouse', button: 2 }), false, 'a right click never erases');
});

test('flip to erase: the eraser end picks the Eraser, the tip puts the tool back', () => {
  assert.deepEqual(penFlipStep({ event: eraserEnd, activeTool: 'pen', flippedFrom: null }), { tool: 'eraser', flippedFrom: 'pen' });
  assert.deepEqual(penFlipStep({ event: eraserEnd, activeTool: 'select', flippedFrom: null }), { tool: 'eraser', flippedFrom: 'select' });
  assert.equal(penFlipStep({ event: eraserEnd, activeTool: 'eraser', flippedFrom: 'pen' }), null, 'already erasing');
  assert.deepEqual(penFlipStep({ event: tip, activeTool: 'eraser', flippedFrom: 'pen' }), { tool: 'pen', flippedFrom: null });
  assert.equal(penFlipStep({ event: tip, activeTool: 'eraser', flippedFrom: null }), null, 'an Eraser picked by hand stays');
  assert.equal(penFlipStep({ event: tip, activeTool: 'pen', flippedFrom: null }), null);
  assert.equal(penFlipStep({ event: { pointerType: 'mouse', button: 0 }, activeTool: 'eraser', flippedFrom: 'pen' }), null, 'a mouse never switches');
  assert.equal(penFlipStep({ event: { pointerType: 'touch', button: 0 }, activeTool: 'eraser', flippedFrom: 'pen' }), null, 'a finger never switches');
});

test('the press is handed on whole to the new tool', () => {
  class FakePointerEvent { constructor(type, init) { this.type = type; Object.assign(this, init); } }
  const again = copyPointerDown({ ...eraserEnd, clientX: 40, clientY: 60, pointerId: 7, pressure: 0.5, isPrimary: true }, FakePointerEvent);
  assert.equal(again.type, 'pointerdown');
  assert.equal(again.button, 5);
  assert.equal(again.buttons, 32);
  assert.equal(again.pointerId, 7);
  assert.equal(again.clientX, 40);
  assert.equal(again.bubbles, true);
});

test('the eraser takes the eraser end, and the viewer flips the pen', () => {
  assert.match(read('src/components/FabricEraserCanvas.jsx'), /if \(!isEraserPress\(event\) \|\| spaceHeldRef\.current\) return;/);
  assert.match(read('src/PDFViewer.jsx'), /usePenEraserFlip\(\{ enabled: true, activeTool, setActiveTool: setActiveToolLogged \}\)/);
  const hook = read('src/hooks/usePenEraserFlip.js');
  assert.match(hook, /addEventListener\('pointerdown', onPointerDown, true\)/, 'runs before the page sees the press');
  assert.match(hook, /data-readonly/, 'a read-only document keeps its tool');
});

test("More on the phone pick bar is on by default (Drawboard's bar has it)", () => {
  assert.equal(FEATURE_FLAGS['phone-mark-more'].stage, 'rollout');
  assert.equal(FEATURE_FLAGS['phone-mark-more'].defaultOn, true);
});
