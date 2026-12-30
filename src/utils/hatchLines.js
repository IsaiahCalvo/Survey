// KAL-1064: where a hatch's lines go. Survey holds the source; Walkthru carries
// it byte for byte, so a hatch looks the same in both.
//
// Owner 2026-12-30: "make sure it fits in there perfectly, intentionally, not
// just like the shape I put over and it masked it out". So the lines are laid
// out from the shape itself, as CAD tools do with a pattern set to the shape:
// the clear space between a line and the border is the space between two
// lines, and every line stops at the outline. The gap stretches or shrinks a
// little from `spacing` to come out even.

/** Each pattern's lines, in degrees. */
export const HATCH_ANGLES = Object.freeze({
  diagonal: [-45],
  'back-diagonal': [45],
  crosshatch: [-45, 45],
  horizontal: [0],
  vertical: [90],
  grid: [0, 90],
});
export const HATCH_MAX_LINES = 1500; // per direction, so a page-size shape stays cheap

/** How many even gaps go across `span`, keeping lines off the sides inside it. */
function gapCount(span, spacing, sides) {
  const wanted = Math.min(HATCH_MAX_LINES, Math.max(2, Math.round(span / spacing)));
  if (sides.length === 0) return wanted;
  // How far the nearest line stays from a side that runs along with the lines
  // (the inner corner of an L), in gaps.
  const room = (count) => Math.min(...sides.map((at) => {
    const place = (at / span) * count;
    return Math.abs(place - Math.round(place));
  }));
  let best = wanted;
  for (const count of [wanted + 1, wanted - 1, wanted + 2]) {
    if (room(best) >= 0.3) break;
    if (count > 1 && room(count) > room(best)) best = count;
  }
  return best;
}

/**
 * The lines at `angles` inside the closed `outline`: [{ x1, y1, x2, y2 }].
 * `turn` (degrees) turns them with the shape. `border` is the outline's own
 * thickness and `line` a hatch line's. `solid` counts an outline that crosses
 * itself as one filled shape (a cloud's bumps do, where two meet).
 */
export function hatchLines(outline, angles, { turn = 0, spacing = 6, border = 0, line = 0.75, solid = false } = {}) {
  if (!Array.isArray(outline) || outline.length < 3 || !(spacing > 0)) return [];
  const cx = outline.reduce((sum, p) => sum + p.x, 0) / outline.length;
  const cy = outline.reduce((sum, p) => sum + p.y, 0) / outline.length;
  const out = [];
  for (const base of angles || []) {
    const r = ((base + turn) * Math.PI) / 180;
    const d = { x: Math.cos(r), y: Math.sin(r) };
    const across = outline.map((p) => (p.y - cy) * d.x - (p.x - cx) * d.y);
    const next = (i) => (i + 1) % outline.length;
    let min = Infinity;
    let max = -Infinity;
    for (const at of across) {
      if (at < min) min = at;
      if (at > max) max = at;
    }
    // From the border's inner edge, half a line back: the first line's near
    // side then stands one clear gap in, as every other line does.
    const lo = min + border / 2 - line / 2;
    const span = max - border / 2 + line / 2 - lo;
    if (!(span > line * 4)) continue;
    const sides = outline.length > 24 ? [] : across
      .filter((at, i) => Math.abs(at - across[next(i)]) < 0.05 && at - lo > spacing * 0.2 && lo + span - at > spacing * 0.2)
      .map((at) => at - lo);
    const count = gapCount(span, spacing, sides);
    for (let k = 1; k < count; k += 1) {
      const t = lo + (span * k) / count;
      const hits = [];
      for (let i = 0; i < outline.length; i += 1) {
        const na = across[i] - t;
        const nb = across[next(i)] - t;
        // Half-open, so a line through a corner counts it once.
        if ((na < 0) === (nb < 0)) continue;
        const a = outline[i];
        const b = outline[next(i)];
        const u = na / (na - nb);
        const x = a.x + (b.x - a.x) * u;
        const y = a.y + (b.y - a.y) * u;
        hits.push({ x, y, along: x * d.x + y * d.y, way: na < 0 ? 1 : -1 });
      }
      hits.sort((p, q) => p.along - q.along);
      let start = null;
      let wound = 0;
      for (const hit of hits) {
        wound = solid ? wound + hit.way : 1 - wound;
        if (start === null) {
          if (wound !== 0) start = hit;
        } else if (wound === 0) {
          if (hit.along - start.along >= 0.01) out.push({ x1: start.x, y1: start.y, x2: hit.x, y2: hit.y });
          start = null;
        }
      }
    }
  }
  return out;
}

/** The hatch icons: a pattern's lines in the 24px icon box, as path data. */
export function hatchIconLines(pattern) {
  // The box HATCH_BOX draws: 4 to 20, corners of 2.
  const box = [];
  for (const [x, y, from] of [[18, 18, 0], [6, 18, 90], [6, 6, 180], [18, 6, 270]]) {
    for (let step = 0; step <= 6; step += 1) {
      const a = ((from + step * 15) * Math.PI) / 180;
      box.push({ x: x + Math.cos(a) * 2, y: y + Math.sin(a) * 2 });
    }
  }
  const at = (value) => String(Math.round(value * 100) / 100);
  return hatchLines(box, HATCH_ANGLES[pattern], { spacing: 5, border: 1.5, line: 1.5 })
    .map((s) => `M${at(s.x1)} ${at(s.y1)}L${at(s.x2)} ${at(s.y2)}`);
}
