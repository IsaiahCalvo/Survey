// The "No scale set" chip rests 100 to 160px over the window's foot on a phone,
// where the picked mark's bar can stand too. The bar says when it is there, and
// how high the chip must go to clear it (marksHidden.css reads both).
const CHIP_REACH_PX = 170;
const GAP_PX = 8;

export function liftScaleChipOverBar(bar, top, windowHeight = window.innerHeight) {
  const over = top + bar.offsetHeight > windowHeight - CHIP_REACH_PX;
  bar.setAttribute('data-over-chip', over ? 'true' : 'false');
  if (over) document.documentElement.style.setProperty('--over-phone-bar', `${Math.round(windowHeight - top + GAP_PX)}px`);
}
