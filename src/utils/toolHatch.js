// The hatch the next rectangles, ellipses and polygons take, kept on the device
// like the polyline's Curve (owner 2026-12-30, KAL-1064: hatch belongs in the
// shape tools' own drawer, not only on a shape already drawn).
import { useSyncExternalStore } from 'react';
import { isFeatureOn } from '../featureFlags.js';
import { HATCH_PATTERNS, applyHatch } from './hatchFill.js';

export const TOOL_HATCH_STORAGE_KEY = 'survey.toolHatch';
const isPattern = (id) => HATCH_PATTERNS.some((pattern) => pattern.id === id);

let current; // undefined = not read yet, null = no hatch
const listeners = new Set();

/** The picked pattern's id, or null for none. */
export function getToolHatch() {
  if (current === undefined) {
    let stored = null;
    try { stored = globalThis.localStorage?.getItem(TOOL_HATCH_STORAGE_KEY) ?? null; } catch { stored = null; }
    current = isPattern(stored) ? stored : null;
  }
  return current;
}

export function setToolHatch(pattern) {
  const next = isPattern(pattern) ? pattern : null;
  if (getToolHatch() === next) return;
  current = next;
  try {
    if (next) localStorage.setItem(TOOL_HATCH_STORAGE_KEY, next);
    else localStorage.removeItem(TOOL_HATCH_STORAGE_KEY);
  } catch { /* private mode */ }
  listeners.forEach((fn) => fn());
}

const subscribe = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export const useToolHatch = () => useSyncExternalStore(subscribe, getToolHatch, getToolHatch);

/** A shape just drawn, with the tool's hatch. Other marks come back as they are. */
export function withToolHatch(json) {
  const pattern = json && isFeatureOn('hatch-fill') ? getToolHatch() : null;
  return pattern ? applyHatch(json, pattern) : json;
}

export function resetToolHatchForTests() { current = undefined; }
