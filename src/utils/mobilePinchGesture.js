export function resolvePinchCommitCursor(gesture) {
  return {
    x: Number.isFinite(gesture?.currentCursorX) ? gesture.currentCursorX : gesture?.originCursorX,
    y: Number.isFinite(gesture?.currentCursorY) ? gesture.currentCursorY : gesture?.originCursorY,
  };
}

// What a finger lifting from a phone pinch does (iOS UIScrollView):
// - fingers still on the glass: the pinch goes on with them (`rebase`), so a
//   finger left behind keeps moving the page and a finger landing again
//   picks the zoom back up. Nothing commits yet.
// - the last finger lifts: the zoom commits once, and the page glides on if
//   the fingers were still moving (`glide`).
// 'pinch-release' (fingers left after a pinch, ignored) is no longer
// entered; it only winds down if an older gesture is still in it.
export function resolvePinchEndTransition(mode, remainingTouchCount) {
  const remaining = Math.max(0, Number(remainingTouchCount) || 0);
  if (mode === 'pinch') {
    return remaining > 0
      ? { commit: false, rebase: true, glide: false, nextMode: 'pinch' }
      : { commit: true, rebase: false, glide: true, nextMode: null };
  }
  if (mode === 'pinch-release') {
    return { commit: false, rebase: false, glide: false, nextMode: remaining > 0 ? 'pinch-release' : null };
  }
  return { commit: false, rebase: false, glide: false, nextMode: mode || null };
}
