/*
 * Where a Callout's line bends (KAL-1069).
 *
 * Drawboard's way, measured from the films on its help pages: a short leg
 * leaves the middle of the side of the box that faces the tip, straight out,
 * then one straight line runs to the tip.
 *
 * Nobody stores "the app put this bend here". The bend says so itself: while
 * it sits exactly where this file would put it, it follows the box and the
 * tip. Once a person drags it somewhere else, it stays where they put it.
 *
 * Survey holds the source; Walkthru and Plot carry this file byte for byte,
 * so it imports nothing. A box is { x, y, width, height } as it is drawn.
 * `unit` is one PDF point in the caller's units.
 */

/** The leg out of the box, in points. */
export const CALLOUT_LEG = 18;
/** Room kept between the bend and a close tip, in points: two handles wide. */
const TIP_ROOM = 11;
/** A bend this close to its own spot still counts as there, in points. */
const SAME_SPOT = 0.6;

/** The leg is never less than this share of how far along the side the tip is. */
const ALONG_SHARE = 1 / 3;

/** The bend for this box and tip, or null when the tip is in the box. */
export function calloutBend(box, tip, unit = 1) {
  const right = box.x + box.width;
  const bottom = box.y + box.height;
  const gapX = Math.max(box.x - tip.x, tip.x - right, 0);
  const gapY = Math.max(box.y - tip.y, tip.y - bottom, 0);
  const gap = Math.max(gapX, gapY);
  if (!(gap > 0)) return null;
  const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const sideways = gapX >= gapY;
  // Beside a corner the tip is close to the side but far along it. A leg cut
  // short there would run the line along the box's own edge.
  const along = sideways ? Math.abs(tip.y - middle.y) : Math.abs(tip.x - middle.x);
  const leg = Math.min(
    CALLOUT_LEG * unit,
    Math.max(gap / 2, gap - TIP_ROOM * unit, along * ALONG_SHARE),
  );
  if (sideways) return { x: tip.x < box.x ? box.x - leg : right + leg, y: middle.y };
  return { x: middle.x, y: tip.y < box.y ? box.y - leg : bottom + leg };
}

/** True while the bend sits where the app puts it, so it follows the box. */
export function bendFollowsBox(box, tip, knee, unit = 1) {
  const own = knee ? calloutBend(box, tip, unit) : null;
  return !!own && Math.hypot(own.x - knee.x, own.y - knee.y) <= SAME_SPOT * unit;
}

/**
 * The bend after the box or the tip changed: worked out again if it was the
 * app's own, else the same bend.
 */
export function bendAfterChange(before, after, unit = 1) {
  const { box, tip, knee } = before;
  if (!bendFollowsBox(box, tip, knee, unit)) return knee;
  return calloutBend(after.box, after.tip, unit) || knee;
}
