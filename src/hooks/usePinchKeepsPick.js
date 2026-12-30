import { useEffect, useRef } from 'react';

const samePick = (a, b) => {
  if (a === b) return true;
  const left = a instanceof Set ? a : new Set(a || []);
  const right = b instanceof Set ? b : new Set(b || []);
  return left.size === right.size && [...left].every((id) => right.has(id));
};

/**
 * Two fingers zoom the page and change nothing else.
 *
 * The first finger lands a moment before the second, so on a mark it picks the
 * mark at once, as a tap should. When the second finger turns the press into a
 * pinch, what was picked before the first finger landed comes back.
 *
 * @param {Array<{ value: Set|Array, set: (value: Set) => void }>} picks what
 *   this page has picked, one entry for each kind of thing.
 */
export default function usePinchKeepsPick(picks) {
  const picksRef = useRef(picks);
  picksRef.current = picks;
  useEffect(() => {
    let before = null;
    const onDown = (event) => {
      if (event.pointerType === 'touch' && event.isPrimary) before = picksRef.current.map((pick) => pick.value);
    };
    const onPinch = () => {
      const kept = before;
      before = null;
      kept?.forEach((value, index) => {
        const pick = picksRef.current[index];
        if (pick && !samePick(value, pick.value)) pick.set?.(new Set(value || []));
      });
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('survey-pdfjs-pinch-start', onPinch);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('survey-pdfjs-pinch-start', onPinch);
    };
  }, []);
}
