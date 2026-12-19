// #2275: a sideways-scrolling row fades at each edge only while there is
// more to scroll that way. The fade is recomputed on scroll, on resize (a
// phone turned sideways) and when its chips change (one goes away), so a
// row that now fits never keeps a stale fade. CSS reads the two marks:
// [data-fade-start] and [data-fade-end] on an element with [data-edge-fade].
import { useLayoutEffect } from 'react';

export function edgeFadeState(el) {
  const max = el.scrollWidth - el.clientWidth;
  return { start: max > 1 && el.scrollLeft > 1, end: max > 1 && el.scrollLeft < max - 1 };
}

function apply(el) {
  const { start, end } = edgeFadeState(el);
  el.toggleAttribute('data-fade-start', start);
  el.toggleAttribute('data-fade-end', end);
}

export function useEdgeFade(ref, enabled = true) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!enabled || !el) return undefined;
    const update = () => apply(el);
    update();
    el.addEventListener('scroll', update, { passive: true });
    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null;
    resize?.observe(el);
    const content = typeof MutationObserver === 'function' ? new MutationObserver(update) : null;
    content?.observe(el, { childList: true, subtree: true, characterData: true });
    return () => {
      el.removeEventListener('scroll', update);
      resize?.disconnect();
      content?.disconnect();
      el.removeAttribute('data-fade-start');
      el.removeAttribute('data-fade-end');
    };
  }, [ref, enabled]);
}
