const TRANSIENT_HISTORY_KEYS = new Set([
  '_originalHasControls',
  '_originalHasBorders',
  '_lastLeft',
  '_lastTop',
  '_dragSessionId',
  'hasBorders',
  'hasControls',
  'lockMovementX',
  'lockMovementY',
  'lockScalingFlip',
  'perPixelTargetFind',
  'targetFindTolerance',
  'hoverCursor',
  'moveCursor',
  'selectable',
  'evented',
  'dirty',
  'cacheKey',
  'isMoving',
]);

const isPlain = (value) => {
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};

/**
 * Takes the canvas-only fields off a page of marks. A part with nothing to
 * take off comes back as the SAME object, not a copy: a save then keeps every
 * mark it did not change, and nothing after it (history, the store, drawing)
 * has to compare or draw that mark again. On a sheet with 1,500 marks a copy
 * of each one cost about a quarter of a second per stroke (KAL-1053).
 */
export function normalizeCanvasJsonForHistory(value) {
  const walk = (node) => {
    if (!node || typeof node !== 'object') return node;
    if (Array.isArray(node)) {
      let copy = null;
      for (let index = 0; index < node.length; index += 1) {
        const child = node[index];
        if (!child || typeof child !== 'object') continue;
        const next = walk(child);
        if (next === child) continue;
        if (!copy) copy = node.slice();
        copy[index] = next;
      }
      return copy || node;
    }

    let copy = isPlain(node) ? null : {};
    const keys = Object.keys(node);
    if (copy) keys.forEach((key) => { copy[key] = node[key]; });
    for (const key of keys) {
      if (TRANSIENT_HISTORY_KEYS.has(key)) {
        copy = copy || { ...node };
        delete copy[key];
        continue;
      }
      const child = node[key];
      if (!child || typeof child !== 'object') continue;
      const next = walk(child);
      if (next === child) continue;
      copy = copy || { ...node };
      copy[key] = next;
    }

    if ((node.partType === 'knee' || node.partType === 'arrowTip') && node.opacity !== 0) {
      copy = copy || { ...node };
      copy.opacity = 0;
    }

    return copy || node;
  };

  return walk(value);
}
