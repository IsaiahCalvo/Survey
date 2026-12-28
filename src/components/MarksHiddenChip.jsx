// "Marks hidden" notice (Nightly flag 'hide-marks'), with Show.
// #1969: on desktop it stood over the sheet picker (sheet-set-view) and took
// the click. It now stands 8px above whatever sits along the bottom of the
// page area, measured like the toast stack does (ToastHost.jsx). Phones keep
// their CSS placement (marksHidden.css).
import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { setMarksHidden } from '../utils/marksHidden.js';
import { MARKS_HIDDEN_BOTTOM_CHROME, MARKS_HIDDEN_PHONE_QUERY, marksHiddenChipBottom } from '../utils/marksHiddenPlacement.js';

export default function MarksHiddenChip() {
  const [bottom, setBottom] = useState(null);
  const frameRef = useRef(0);

  useLayoutEffect(() => {
    const phone = typeof window.matchMedia === 'function' && window.matchMedia(MARKS_HIDDEN_PHONE_QUERY).matches;
    if (phone) return undefined;
    const measure = () => {
      frameRef.current = 0;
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
    <div className="marks-hidden-chip" role="status" data-marks-hidden-chip="" style={bottom != null ? { bottom } : undefined}>
      <span>Marks hidden</span>
      <button type="button" onClick={() => setMarksHidden(false)}>Show</button>
    </div>,
    document.body,
  );
}
