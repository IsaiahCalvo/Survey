// The left rail foot's glide: the pure parts (RailFootFlip.jsx draws it).

// The left panel's slide (styles.css .left-rail__panel).
export const RAIL_FOOT_FLIP_MS = 200;
export const RAIL_FOOT_FLIP_EASE = 'cubic-bezier(0.4, 0, 0.2, 1)';

export const measureRailFlipBoxes = (root) => {
  const boxes = new Map();
  if (!root?.querySelectorAll) return boxes;
  root.querySelectorAll('[data-rail-flip]').forEach((node) => {
    const rect = node.getBoundingClientRect();
    if (rect.width > 0 || rect.height > 0) boxes.set(node.getAttribute('data-rail-flip'), rect);
  });
  return boxes;
};

/** The keyframes that carry a thing from its old box to its new one (pure). */
export function railFootFlipFrames(from, to, { fromTop = false } = {}) {
  if (!from || !to) return null;
  // The faces when somebody comes or goes: your picture is the first one, so
  // the group is carried by its top edge and never fades.
  if (fromTop) {
    const up = Math.round((from.top - to.top) * 10) / 10;
    return Math.abs(up) < 0.5 ? null : [{ transform: `translate(0px, ${up}px)` }, { transform: 'translate(0px, 0px)' }];
  }
  // Centre to centre: a thing that changes shape keeps its middle on the path.
  const dx = (from.left + from.width / 2) - (to.left + to.width / 2);
  const dy = (from.top + from.height / 2) - (to.top + to.height / 2);
  const reshaped = Math.abs(from.width - to.width) > Math.max(6, to.width * 0.3)
    || Math.abs(from.height - to.height) > Math.max(6, to.height * 0.3);
  if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && !reshaped) return null;
  const start = { transform: `translate(${Math.round(dx * 10) / 10}px, ${Math.round(dy * 10) / 10}px)` };
  const end = { transform: 'translate(0px, 0px)' };
  if (reshaped) {
    start.opacity = 0;
    end.opacity = 1;
  }
  return [start, end];
}

/**
 * Never start a flip left of `minLeft` (the window's edge): the sync dot
 * growing into the pill started 45 px off screen, centre to centre (Codex,
 * Dec 3). It starts unseen (opacity 0), so only its path changes. Returns the
 * frames, with the first one's x moved in when it would start off the edge.
 */
export function keepFlipStartOnScreen(frames, to, minLeft = 0) {
  if (!frames || !to) return frames;
  const m = /^translate\((-?[\d.]+)px, (-?[\d.]+)px\)$/.exec(frames[0]?.transform || '');
  if (!m) return frames;
  const dx = Number(m[1]);
  if (to.left + dx >= minLeft) return frames;
  const kept = Math.round((minLeft - to.left) * 10) / 10;
  return [{ ...frames[0], transform: `translate(${kept}px, ${m[2]}px)` }, ...frames.slice(1)];
}
