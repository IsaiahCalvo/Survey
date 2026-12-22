import { useEffect, useRef } from 'react';
import { flushSync } from 'react-dom';
import { copyPointerDown, penFlipStep } from '../utils/penEraserEnd.js';

// Flip the pen to erase (Drawboard): the pen's eraser end on the page picks
// the Eraser and erases with that same stroke; the tip on the page again puts
// the tool it came from back and draws with that stroke. The switch happens
// before the press reaches the page, and the press is handed on to the
// surface the new tool puts under the pen, so no stroke is lost.
export function usePenEraserFlip({ enabled, activeTool, setActiveTool, pageSelector = '.survey-pdfjs-viewer' }) {
  const toolRef = useRef(activeTool);
  const setToolRef = useRef(setActiveTool);
  const flippedFromRef = useRef(null);
  toolRef.current = activeTool;
  setToolRef.current = setActiveTool;

  // Picking a tool by hand ends the flip.
  useEffect(() => {
    if (activeTool !== 'eraser') flippedFromRef.current = null;
  }, [activeTool]);

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return undefined;
    const handedOn = new WeakSet();
    const onPointerDown = (event) => {
      if (handedOn.has(event)) return;
      const target = event.target;
      if (!(target instanceof Element) || !target.closest(pageSelector)) return;
      // A document you can't change keeps its tool.
      if (document.body?.getAttribute('data-readonly') === 'true') return;
      const step = penFlipStep({ event, activeTool: toolRef.current, flippedFrom: flippedFromRef.current });
      if (!step) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      flippedFromRef.current = step.flippedFrom;
      flushSync(() => setToolRef.current(step.tool, { source: 'pen-eraser-end' }));
      toolRef.current = step.tool;
      const under = document.elementFromPoint(event.clientX, event.clientY);
      if (!under || !under.closest(pageSelector)) return;
      const again = copyPointerDown(event);
      handedOn.add(again);
      under.dispatchEvent(again);
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => window.removeEventListener('pointerdown', onPointerDown, true);
  }, [enabled, pageSelector]);
}
