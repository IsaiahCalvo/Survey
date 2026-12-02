import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { MOTION_MS, prefersReducedMotion } from '../utils/motion.js';
import './Expander.css';

/**
 * A section that folds open in place (owner 2026-10-28, from the 21st.dev
 * "activity dropdown" he picked): the space under its header grows to fit
 * what is inside (--motion-collapse), and the rows inside rise in one after
 * another. Folding shut runs the same way back, then the content leaves the
 * page. Folded content is inert, so Tab never lands in it.
 *
 * Rows that should rise in one after another carry data-expander-row and a
 * --expander-row index (style={{ '--expander-row': index }}).
 */
export default function Expander({ open, className = '', children }) {
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(open);
  const ref = useRef(null);

  // Worked out during render, so the render that opens already draws the
  // folded section and the render that closes already starts folding.
  if (open && !mounted) setMounted(true);
  if (!open && shown) setShown(false);

  // Opening: the folded style must be on screen before data-open lands, or
  // there is nothing to grow from. It used to wait two frames, but on a busy
  // page (the phone Templates editor) React rendered "mounted" and "shown"
  // together and the section appeared in one frame. Reading the style here
  // makes the folded state the transition's start, still before the paint.
  useLayoutEffect(() => {
    if (!open || shown) return;
    const el = ref.current;
    if (el && typeof getComputedStyle === 'function') void getComputedStyle(el).gridTemplateRows;
    setShown(true);
  }, [open, shown]);

  useEffect(() => {
    if (open) return undefined;
    const wait = prefersReducedMotion() ? 0 : MOTION_MS.collapse;
    const timer = setTimeout(() => setMounted(false), wait);
    return () => clearTimeout(timer);
  }, [open]);

  if (!mounted) return null;
  return (
    <div ref={ref} className={`expander${className ? ` ${className}` : ''}`} data-open={shown ? '' : undefined} inert={!shown}>
      <div className="expander__inner">{children}</div>
    </div>
  );
}
