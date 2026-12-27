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

/** The bounds to open with. A place that is on no screen now (a monitor taken away) is dropped. */
function openingBounds(saved, workAreas = [], { minWidth = 0, minHeight = 0 } = {}) {
  const b = saved?.bounds;
  if (!b || ![b.x, b.y, b.width, b.height].every(Number.isFinite)) return { ...DEFAULT_SIZE };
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

module.exports = { openingBounds, readWindowState, writeWindowState };
