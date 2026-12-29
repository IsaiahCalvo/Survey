// "Marks hidden" notice (Nightly flag 'hide-marks'), with Show.
// #1969: on desktop it stood over the sheet picker (sheet-set-view) and took
// the click. It now stands 8px above whatever sits along the bottom of the
// page area, measured like the toast stack does (ToastHost.jsx). Phones keep
// their CSS placement (marksHidden.css).
import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { setMarksHidden } from '../utils/marksHidden.js';
import { MARKS_HIDDEN_BOTTOM_CHROME, MARKS_HIDDEN_PHONE_QUERY, marksHiddenChipBottom } from '../utils/marksHiddenPlacement.js';

/** A notice over the foot of the page, clear of the bars there. */
export function PageFootChip({ children, ...rest }) {
  const [bottom, setBottom] = useState(null);
  const frameRef = useRef(0);
  const chipRef = useRef(null);

  // KAL-1044: where the chip's top edge stands, so the Undo toast stops 12px
  // above it (UndoToast.css, ToastHost.css) and never covers its button.
  const tellHeight = () => {
    const chip = chipRef.current;
    if (chip) document.documentElement.style.setProperty('--page-foot-chip-top', `${window.innerHeight - chip.offsetTop}px`);
  };
  useLayoutEffect(tellHeight);
  useLayoutEffect(() => {
    document.documentElement.setAttribute('data-page-foot-chip', '');
    return () => {
      document.documentElement.removeAttribute('data-page-foot-chip');
      document.documentElement.style.removeProperty('--page-foot-chip-top');
    };
  }, []);

  useLayoutEffect(() => {
    const phone = typeof window.matchMedia === 'function' && window.matchMedia(MARKS_HIDDEN_PHONE_QUERY).matches;
    const measure = () => {
      frameRef.current = 0;
      tellHeight();
      if (phone) return;
      const rects = [];
      MARKS_HIDDEN_BOTTOM_CHROME.forEach((selector) => {
        document.querySelectorAll(selector).forEach((el) => {
          const style = window.getComputedStyle(el);
          if (style.visibility === 'hidden' || style.display === 'none') return;
          rects.push(el.getBoundingClientRect());
        });
      });
      const next = marksHiddenChipBottom(rects, window.innerHeight);
      setBottom((prev) => (prev === next ? prev : next));
    };
    const schedule = () => {
      if (!frameRef.current) frameRef.current = window.requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener('resize', schedule);
    // The sheet bar can come and go while marks stay hidden (Single sheet).
    const observer = typeof MutationObserver === 'function' ? new MutationObserver(schedule) : null;
    observer?.observe(document.body, { childList: true, subtree: true });
    return () => {
      window.removeEventListener('resize', schedule);
      observer?.disconnect();
      if (frameRef.current) window.cancelAnimationFrame(frameRef.current);
      frameRef.current = 0;
    };
  }, []);

  return createPortal(
    <div ref={chipRef} className="marks-hidden-chip" role="status" {...rest} style={bottom != null ? { bottom } : undefined}>
      {children}
    </div>,
    document.body,
  );
}

export default function MarksHiddenChip() {
  return (
    <PageFootChip data-marks-hidden-chip="">
      <span>Marks hidden</span>
      <button type="button" onClick={() => setMarksHidden(false)}>Show</button>
    </PageFootChip>
  );
}
