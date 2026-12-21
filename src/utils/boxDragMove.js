/**
 * boxDragMove.js — "drag inside a picked mark to move it" (Nightly beta flag
 * 'box-drag-move', Drawboard PDF Pro trial audit 2026-11-10, R3-F gap #1).
 *
 * UX:
 *   - Desktop (mouse / pen): once a mark is PICKED, a press-drag anywhere
 *     inside its selection box moves it — the empty inside of an unfilled
 *     rectangle, ellipse or polygon, or between a pen mark's strokes — not
 *     only on its 2 pt outline. The box is a transparent move zone drawn UNDER
 *     every mark, so a press on another (unpicked) mark inside the box still
 *     picks that mark, and the picked mark's grabbers stay on top. A drag on
 *     an unpicked mark keeps today's rule (it only picks; a drag from bare
 *     page box-selects). Locked marks never move. Shift and a finger press
 *     pass through to the page as before.
 *   - Phone (a finger): a move grip sits under the selection box; dragging
 *     it with a finger moves the pick. Owner, 2026-12-20: the first grip (a
 *     36 px disc with hand-drawn blue arrows) "does not look native to the
 *     app". It is now the rotate grabber's twin: the same 20 px white disc,
 *     1 px blue ring, soft shadow and black 14 px glyph (Lucide `move`), the
 *     same 36 px from the box, below it where rotate sits above. The corner
 *     grabbers stay as they are. The quick bar keeps clear of it.
 *
 * Pure helpers only; the Node test runner imports this file directly.
 */

export const BOX_DRAG_MOVE_FLAG = 'box-drag-move';

/**
 * The phone move grip, in screen pixels, sized as the rotate grabber
 * (selectionHandleVisibility: rotationR 10, rotationIconSize 14, and
 * ROTATION_OFFSET_PX 36 from the box).
 */
export const BOX_MOVE_GRIP_PX = 20;
export const BOX_MOVE_GRIP_ICON_PX = 14;
// The phone layout's rotate grabber is larger (selectionHandleVisibility:
// phone rotationR 12, rotationIconSize 15), and the grip stays its twin.
export const BOX_MOVE_GRIP_PHONE_PX = 24;
export const BOX_MOVE_GRIP_PHONE_ICON_PX = 15;
// Centre of the grip below the box's lowest point.
export const BOX_MOVE_GRIP_OFFSET_PX = 36;
// Its invisible catch area: as far as it can reach without crossing a
// bottom-edge grabber's own pad, as the rotate grabber's pad is held to its
// offset. Never smaller than the disc you can see.
export const BOX_MOVE_GRIP_HIT_PX = 36;

/**
 * Which affordance the pick gets for the pointer in use: a finger gets the
 * grip, a mouse or pen gets the move zone.
 */
export function boxDragMoveKind(inputKind) {
  return inputKind === 'touch' ? 'grip' : 'zone';
}

/**
 * Where the phone move grip goes, in page units: centred under the move
 * zone's lowest point (over its highest point with `above`) (a turned box is measured by its turned corners).
 *
 * `zone` is resolveModifierMoveZone's result ({ left, top, width, height,
 * angle, cx, cy }); `inverseScale` is page units per screen pixel.
 * `handleScale` is the grabbers' own scale (getHandleZoomScale: capped when
 * zoomed far out), so the disc and glyph shrink with the rotate grabber; the
 * offset keeps `inverseScale`, as the rotate grabber's does, and so does the
 * catch area, so a finger still finds it.
 * Returns { cx, cy, r, icon, hit, anchorY } or null: `r` the disc's radius,
 * `icon` the glyph's side, `hit` the catch area's side.
 */
export function boxMoveGripPlacement(zone, {
  inverseScale = 1,
  handleScale = inverseScale,
  sizePx = BOX_MOVE_GRIP_PX,
  iconPx = BOX_MOVE_GRIP_ICON_PX,
  offsetPx = BOX_MOVE_GRIP_OFFSET_PX,
  hitPx = BOX_MOVE_GRIP_HIT_PX,
  // KAL-968: in the phone layout the rotate grabber sits below the box (as on
  // Drawboard's phone), so the grip takes its old place above the box.
  above = false,
} = {}) {
  if (!zone) return null;
  const left = Number(zone.left);
  const top = Number(zone.top);
  const width = Number(zone.width);
  const height = Number(zone.height);
  if (![left, top, width, height].every(Number.isFinite)) return null;
  const scaleOr1 = (n) => (Number(n) > 0 && Number.isFinite(Number(n)) ? Number(n) : 1);
  const inv = scaleOr1(inverseScale);
  const k = scaleOr1(handleScale);
  const cx = Number.isFinite(Number(zone.cx)) ? Number(zone.cx) : left + width / 2;
  const cy = Number.isFinite(Number(zone.cy)) ? Number(zone.cy) : top + height / 2;
  const rad = ((Number(zone.angle) || 0) * Math.PI) / 180;
  // Lowest point of the (possibly turned) box: half its turned height below
  // the centre.
  const halfDrop = (Math.abs(Math.sin(rad)) * width + Math.abs(Math.cos(rad)) * height) / 2;
  const anchorY = above ? cy - halfDrop : cy + halfDrop;
  return {
    cx,
    anchorY,
    cy: anchorY + (above ? -1 : 1) * offsetPx * inv,
    r: (sizePx / 2) * k,
    icon: iconPx * k,
    hit: Math.max(hitPx, sizePx) * inv,
  };
}
