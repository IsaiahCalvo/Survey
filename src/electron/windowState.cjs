// src/electron/windowState.cjs
//
// The main window opens where it was left: size, place, maximized, and the
// colour behind the page before it draws. Kept in userData/window-state.json.
// Pure apart from the injected fs, so it is tested without Electron
// (tests/electronWindowState.test.mjs).
const nodeFs = require('fs');

const DEFAULT_SIZE = { width: 1200, height: 800 };
// A window counts as reachable while this much of its top edge is on a screen.
const REACHABLE = { width: 120, height: 40 };

function readWindowState(file, { fsApi = nodeFs } = {}) {
  try {
    const saved = JSON.parse(fsApi.readFileSync(file, 'utf8'));
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  } catch {
    return {};
  }
}

function writeWindowState(file, state, { fsApi = nodeFs } = {}) {
  try { fsApi.writeFileSync(file, JSON.stringify(state)); } catch { /* opens at the normal size next time */ }
}

/** The smallest window, never more than the screen has (KAL-1056: a full HD
    laptop at 200% is 960 x 540, and a 700 px window hid its own foot). */
function smallestWindow(workAreas = [], { minWidth = 0, minHeight = 0 } = {}) {
  const widest = Math.max(0, ...workAreas.map((a) => a.width));
  const tallest = Math.max(0, ...workAreas.map((a) => a.height));
  return {
    minWidth: widest ? Math.min(minWidth, widest) : minWidth,
    minHeight: tallest ? Math.min(minHeight, tallest) : minHeight,
  };
}

/** The bounds to open with. A place that is on no screen now (a monitor taken away) is dropped. */
function openingBounds(saved, workAreas = [], { minWidth = 0, minHeight = 0 } = {}) {
  const b = saved?.bounds;
  if (!b || ![b.x, b.y, b.width, b.height].every(Number.isFinite)) {
    const first = workAreas[0];
    return first
      ? { width: Math.min(DEFAULT_SIZE.width, first.width), height: Math.min(DEFAULT_SIZE.height, first.height) }
      : { ...DEFAULT_SIZE };
  }
  const area = workAreas.find((a) => (
    Math.min(b.x + b.width, a.x + a.width) - Math.max(b.x, a.x) >= REACHABLE.width
    && b.y >= a.y - 1 && b.y + REACHABLE.height <= a.y + a.height
  ));
  const biggest = area || workAreas[0];
  const size = {
    width: Math.round(Math.max(minWidth, biggest ? Math.min(b.width, biggest.width) : b.width)),
    height: Math.round(Math.max(minHeight, biggest ? Math.min(b.height, biggest.height) : b.height)),
  };
  return area ? { x: Math.round(b.x), y: Math.round(b.y), ...size } : size;
}

module.exports = { openingBounds, smallestWindow, readWindowState, writeWindowState };
