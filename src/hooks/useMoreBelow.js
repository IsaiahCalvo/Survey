import { useLayoutEffect } from 'react';

/** Marks a menu that scrolls with `data-more-below` while rows sit past its foot, for a fade there. */
export function useMoreBelow(ref, open) {
  useLayoutEffect(() => {
    const box = open ? ref.current : null;
    if (!box) return undefined;
    const mark = () => {
      const more = box.scrollTop + box.clientHeight < box.scrollHeight - 1;
      if (more) box.setAttribute('data-more-below', 'true');
      else box.removeAttribute('data-more-below');
    };
    mark();
    box.addEventListener('scroll', mark, { passive: true });
    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(mark) : null;
    resize?.observe(box);
    return () => {
      box.removeEventListener('scroll', mark);
      resize?.disconnect();
    };
  }, [ref, open]);
}
