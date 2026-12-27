// Which way the words under a text mark read. A highlight, underline, squiggle
// or strike-through is saved as quads in page space: corners 1-2 run along the
// top of the words, 3-4 along the bottom. On a turned page, and for words drawn
// up the side of an upright one, the corners have to turn with the words, or
// the underline is a stub across the end of the line (90 and 270 degrees) or
// sits over the words (180).
//
// Turns are clockwise quarter turns. The maths turns round the page's corner,
// not its middle, so no page size is needed: turn there, work as if the line
// were level, and turn back.
const PLAIN = 0;
const clean = (value) => (value === 0 ? 0 : value); // no -0 in saved marks

export const quarterTurn = (degrees) => {
  const snapped = Math.round((Number(degrees) || 0) / 90) * 90;
  return ((snapped % 360) + 360) % 360;
};

export function turnPoint(x, y, turn) {
  if (turn === 90) return { x: clean(-y), y: x };
  if (turn === 180) return { x: clean(-x), y: clean(-y) };
  if (turn === 270) return { x: y, y: clean(-x) };
  return { x, y };
}

/** A { left, top, right, bottom } box, turned. Other fields are kept. */
export function turnBox(box, turn) {
  if (!turn) return box;
  const a = turnPoint(Number(box.left), Number(box.top), turn);
  const b = turnPoint(Number(box.right), Number(box.bottom), turn);
  return {
    ...box,
    left: Math.min(a.x, b.x),
    right: Math.max(a.x, b.x),
    top: Math.min(a.y, b.y),
    bottom: Math.max(a.y, b.y),
  };
}

/** A quad with every corner turned; the corners keep their numbers. */
export function turnQuad(quad, turn) {
  if (!turn) return quad;
  const next = { ...quad };
  for (const n of [1, 2, 3, 4]) {
    const p = turnPoint(Number(quad[`x${n}`]), Number(quad[`y${n}`]), turn);
    next[`x${n}`] = p.x;
    next[`y${n}`] = p.y;
  }
  return next;
}

export const boxQuad = ({ left, right, top, bottom }) => ({
  x1: left, y1: top, x2: right, y2: top, x3: left, y3: bottom, x4: right, y4: bottom,
});

/** A quad's box on the page, whichever way its words read. */
export function quadPageBox(quad) {
  const xs = [quad?.x1, quad?.x2, quad?.x3, quad?.x4].map(Number);
  const ys = [quad?.y1, quad?.y2, quad?.y3, quad?.y4].map(Number);
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
}

/** The way a saved quad's words read, from its own corners. */
export function quadTurn(quad) {
  const dx = Number(quad?.x2) - Number(quad?.x1);
  const dy = Number(quad?.y2) - Number(quad?.y1);
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || (dx === 0 && dy === 0)) return PLAIN;
  if (Math.abs(dx) >= Math.abs(dy)) return dx > 0 ? PLAIN : 180;
  return dy > 0 ? 90 : 270;
}

/** A level box quad with its corners numbered for words that read at `turn`. */
export function orientBoxQuad(quad, turn) {
  if (!turn) return quad;
  return turnQuad(boxQuad(turnBox(quadPageBox(quad), quarterTurn(-turn))), turn);
}

/** The turn of the text run that covers most of a quad; 0 when none is turned. */
export function turnFromRuns(quad, runs) {
  if (!runs?.some((run) => run.turn)) return PLAIN;
  const box = quadPageBox(quad);
  let best = PLAIN;
  let most = 0;
  for (const run of runs) {
    const shared = Math.max(0, Math.min(box.right, run.right) - Math.max(box.left, run.left))
      * Math.max(0, Math.min(box.bottom, run.bottom) - Math.max(box.top, run.top));
    if (shared > most) { most = shared; best = run.turn || PLAIN; }
  }
  return best;
}
