// The desktop window opens where it was left (src/electron/windowState.cjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import windowState from '../src/electron/windowState.cjs';

const { openingBounds, smallestWindow, readWindowState, writeWindowState } = windowState;
const SCREEN = { x: 0, y: 0, width: 1920, height: 1040 };
const MIN = { minWidth: 800, minHeight: 700 };

test('first start: the normal size, wherever the system puts it', () => {
  assert.deepEqual(openingBounds({}, [SCREEN], MIN), { width: 1200, height: 800 });
  assert.deepEqual(openingBounds({ bounds: { x: 'a' } }, [SCREEN], MIN), { width: 1200, height: 800 });
});

test('opens at the size and place it was left', () => {
  assert.deepEqual(openingBounds({ bounds: { x: 60, y: 40, width: 1400, height: 900 } }, [SCREEN], MIN), { x: 60, y: 40, width: 1400, height: 900 });
});

test('a place on a monitor that is gone keeps the size and drops the place', () => {
  assert.deepEqual(openingBounds({ bounds: { x: 2500, y: 40, width: 1400, height: 900 } }, [SCREEN], MIN), { width: 1400, height: 900 });
});

test('never bigger than the screen nor smaller than the layout allows', () => {
  assert.deepEqual(openingBounds({ bounds: { x: 0, y: 0, width: 3000, height: 2000 } }, [SCREEN], MIN), { x: 0, y: 0, width: 1920, height: 1040 });
  assert.deepEqual(openingBounds({ bounds: { x: 0, y: 0, width: 200, height: 200 } }, [SCREEN], MIN), { x: 0, y: 0, width: 800, height: 700 });
});

test('a missing or broken file is a first start', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'win-state-'));
  try {
    const file = path.join(dir, 'window-state.json');
    assert.deepEqual(readWindowState(file), {});
    writeFileSync(file, '{oops');
    assert.deepEqual(readWindowState(file), {});
    writeWindowState(file, { maximized: true });
    assert.deepEqual(readWindowState(file), { maximized: true });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a small screen gets a window its own size, never one that hides its foot (KAL-1056)', () => {
  const small = [{ x: 0, y: 0, width: 960, height: 500 }];
  assert.deepEqual(smallestWindow(small, MIN), { minWidth: 800, minHeight: 500 });
  assert.deepEqual(openingBounds({}, small, smallestWindow(small, MIN)), { width: 960, height: 500 });
  const kept = openingBounds({ bounds: { x: 0, y: 0, width: 1400, height: 900 } }, small, smallestWindow(small, MIN));
  assert.deepEqual(kept, { x: 0, y: 0, width: 960, height: 500 });
  assert.deepEqual(smallestWindow([...small, SCREEN], MIN), MIN);
  assert.deepEqual(smallestWindow([], MIN), MIN);
});
