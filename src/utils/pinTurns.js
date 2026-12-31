// A page pin stays on its spot of the plan when its page is turned (KAL-1055).
//
// A pin's x and y are a spot on the page as it was turned when they were
// written: mark_comments.pin_turn (0, 90, 180 or 270). `turns` is the pages
// shown now, in order: { rot, width, height } (pageViewTurns). A pin with no
// turn yet, from an older app, was put where its page shows it the first time
// this window sees it: `seen` (Map) remembers that turn.

const quarter = (degrees) => ((degrees % 360) + 360) % 360;
const seenKey = ({ id, pin }) => `${id} ${pin.x} ${pin.y}`;
const writtenAt = (comment, seen) => comment.pin.turn ?? seen?.get(seenKey(comment)) ?? null;
const shownPage = (comment, turns) => turns?.[comment.pageNumber - 1] || null;

/** Remember how the page of each pin with no turn is turned now. `comments` are on the pages they show on. */
export function notePinTurns(comments, turns, seen) {
  for (const comment of comments || []) {
    const page = comment.pin && comment.pin.turn == null ? shownPage(comment, turns) : null;
    if (page && !seen.has(seenKey(comment))) seen.set(seenKey(comment), page.rot);
  }
}

/** Each pin with `turnBy`: how far its page was turned since x and y were written. */
export function turnPins(comments, turns, seen) {
  return (comments || []).map((comment) => {
    if (!comment.pin) return comment;
    const page = shownPage(comment, turns);
    const from = page ? writtenAt(comment, seen) : null;
    const turnBy = from == null ? 0 : quarter(page.rot - from);
    return turnBy === (comment.pin.turnBy || 0) ? comment : { ...comment, pin: { ...comment.pin, turnBy } };
  });
}

/** Where the pin is on its page as shown, whose size is `width` by `height`. */
export function pinSpot({ x, y, turnBy = 0 }, width, height) {
  if (turnBy === 90) return { x: width - y, y: x };
  if (turnBy === 180) return { x: width - x, y: height - y };
  if (turnBy === 270) return { x: y, y: height - x };
  return { x, y };
}

/**
 * What the database does not know yet, for set_pin_turns: { id: { turn, x, y, was } }.
 * An editor also brings x and y up to the page as it is turned now, for all that
 * reads only those (an older app, a copy for a new version).
 */
export function pinTurnChanges(comments, turns, seen, { canEdit = false } = {}) {
  const changes = {};
  for (const comment of comments || []) {
    const page = comment.pin && !comment.deletedAt ? shownPage(comment, turns) : null;
    const from = page ? writtenAt(comment, seen) : null;
    if (from == null) continue;
    const { x, y, turn = null, turnBy = 0 } = comment.pin;
    const was = { turn, x, y };
    if (turnBy && canEdit && page.width > 0 && page.height > 0) changes[comment.id] = { turn: page.rot, ...pinSpot(comment.pin, page.width, page.height), was };
    else if (turn == null) changes[comment.id] = { turn: from, x, y, was };
  }
  return changes;
}
