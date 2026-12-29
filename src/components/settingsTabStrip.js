// #1943: the phone Settings tab strip scrolls sideways. Keep the chosen tab
// fully in view, clear of the 36px edge fade (AccountSettings.css), by moving
// the strip only as far as it needs. Changes the strip's scrollLeft and returns
// the new value (null when nothing moved).
export const TAB_STRIP_FADE_PX = 36;

export function tabStripScrollLeft({ scrollLeft, clientWidth, scrollWidth }, { offsetLeft, offsetWidth }, fade = TAB_STRIP_FADE_PX) {
  const max = Math.max(0, scrollWidth - clientWidth);
  const left = offsetLeft - fade;
  const right = offsetLeft + offsetWidth + fade - clientWidth;
  let next = scrollLeft;
  if (left < scrollLeft) next = left;
  else if (right > scrollLeft) next = right;
  next = Math.min(max, Math.max(0, next));
  return next === scrollLeft ? null : next;
}

// `glide`: a tab the person just picked slides into view; without it (Settings
// opening on a section) the strip starts there.
export function scrollTabIntoStrip(strip, tab, fade = TAB_STRIP_FADE_PX, { glide = false } = {}) {
  // The tab's left edge in the strip's scrolled content, from the two boxes.
  const stripBox = strip.getBoundingClientRect();
  const tabBox = tab.getBoundingClientRect();
  const offsetLeft = tabBox.left - stripBox.left + strip.scrollLeft;
  const next = tabStripScrollLeft(strip, { offsetLeft, offsetWidth: tabBox.width }, fade);
  if (next === null) return next;
  const still = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  if (glide && !still && strip.scrollTo) strip.scrollTo({ left: next, behavior: 'smooth' });
  else strip.scrollLeft = next;
  return next;
}
