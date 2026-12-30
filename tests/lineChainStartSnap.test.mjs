import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startsNextLine } from '../src/utils/toolPressRouting.js';
import { resolveDrawSnap, drawSnapEventOptions } from '../src/utils/drawSnap.js';

test('a pen / touch line start 2.3,1.9 CSS px off another line end snaps onto it (#1130)', () => {
  const inv = 612 / 326; // page units per CSS px at fit width on a 390 px phone
  const end = { x: 240 * inv, y: 560 * inv };
  const press = { x: end.x + 2.3 * inv, y: end.y + 1.9 * inv };
  for (const pointerType of ['pen', 'touch']) {
    const r = resolveDrawSnap(null, press, { ...drawSnapEventOptions({ pointerType }, inv), candidates: [end] });
    assert.deepEqual(r.point, end, pointerType);
    assert.ok(r.endpoint, `${pointerType} shows the ring`);
  }
});

test('with Line / Arrow armed, a pen / finger press on the selected line end starts the next line (mouse keeps the grabber)', () => {
  const src = readFileSync(new URL('../src/components/SVGAnnotationLayer.jsx', import.meta.url), 'utf8');
  assert.match(src, /const lineToolChainsFromEnd = \(e, handleId\) => \(handleId === 'p1' \|\| handleId === 'p2'\)\s*\n\s*&& \(activeTool === 'line' \|\| activeTool === 'arrow'\)\s*\n\s*&& \(e\.pointerType === 'pen' \|\| e\.pointerType === 'touch'\);/);
  // The pad and both end dots fall through to the layer's creation handler.
  assert.equal((src.match(/if \(lineToolChainsFromEnd\(e, (handleId|'p1'|'p2')\)\) return;/g) || []).length, 3);
  // The start of a new line goes through the snap.
  assert.match(src, /const start = \(tool === 'line' \|\| tool === 'arrow'\) \? resolveCreationSnap\(null, point, e\) : point;/);
  const walk = readFileSync(new URL('../.github/native-flows/android-snap.sh', import.meta.url), 'utf8');
  assert.match(walk, /BY=\$\(\(\$2 \+ TOP \+ 5\)\)/);
  assert.match(walk, /Line A moved when line B started on its end/);
});

test('the grab of a picked mark leaves that press to the tool (KAL-1018)', () => {
  const grip = (name, value) => ({ closest: (selector) => (selector.includes(value ? `[${name}="${value}"]` : `[${name}]`) ? {} : null) });
  const dot = grip('data-line-grabber');
  const pad = grip('data-handle-hit-pad', 'p2');
  for (const tool of ['line', 'arrow']) {
    for (const pointerType of ['pen', 'touch']) {
      assert.equal(startsNextLine({ pointerType }, dot, tool), true, `${tool} ${pointerType} dot`);
      assert.equal(startsNextLine({ pointerType }, pad, tool), true, `${tool} ${pointerType} pad`);
    }
    assert.equal(startsNextLine({ pointerType: 'mouse' }, dot, tool), false);
  }
  assert.equal(startsNextLine({ pointerType: 'touch' }, dot, 'rect'), false);
  assert.equal(startsNextLine({ pointerType: 'touch' }, grip('data-handle-hit-pad', 'midpoint'), 'line'), false);
  assert.equal(startsNextLine({ pointerType: 'touch' }, grip('data-box-move-grip'), 'line'), false);
  const layer = readFileSync(new URL('../src/components/SVGAnnotationLayer.jsx', import.meta.url), 'utf8');
  assert.match(layer, /leavesToTool: \(event, grip\) => startsNextLine\(event, grip, activeTool\)/);
  const hook = readFileSync(new URL('../src/hooks/useSelectionGrabHandoff.js', import.meta.url), 'utf8');
  assert.match(hook, /if \(info && latestRef\.current\.leavesToTool\?\.\(event, info\.el\)\) info = null;/);
});
