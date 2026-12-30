// "Select all, Text on this page" in a page's menu. The words of a page may not
// be there yet: a page drawn small carries none until they are asked for, and a
// scan's words are read first. It used to look once, two frames later, and then
// say the page had no text.

const WAIT_MS = 15000;

/**
 * Waits for the page's text layer, then selects it.
 * `layer()` the layer on the page now (or null), `without()` true once the page
 * is known to hold no text and no reading of it is under way, `wanted()` false
 * once the person picked something else.
 * Gives 'selected', 'none' or 'dropped'.
 */
export async function selectPageText({
  layer, without, wanted,
  frame = () => new Promise((resolve) => { requestAnimationFrame(resolve); }),
  now = () => performance.now(),
  select = (el) => window.getSelection()?.selectAllChildren(el),
}) {
  const end = now() + WAIT_MS;
  // Two frames first: the pick of Text Select has to reach the page.
  await frame();
  await frame();
  let last = 0;
  while (now() < end) {
    if (!wanted()) return 'dropped';
    const el = layer();
    if (el?.textContent?.trim()) { select(el); return 'selected'; }
    // Words just read reach the page a few frames after the news of them.
    if (without() && (last += 1) > 10) return 'none';
    await frame();
  }
  return 'none';
}
