// The box of a page that mixes with its PDF (utils/pageTint.js says why).
//
// UX: a highlight tints the words under it, on screen as in the exported PDF.
//
// It is a direct child of the page's own div, above the PDF and below the
// marks, and the multiply sits on the box itself: that is the one place every
// browser mixes with the page's canvas. The mark itself stays in the marks
// layer, unseen, so picking, moving and erasing work as before; the box shows
// it through <use>, which follows every change to it. The viewBox is the
// page, so zoom needs no code here.
import React, { useId } from 'react';
import { createPortal } from 'react-dom';
import '../styles/pageTint.css';

export function PageTintBox({ host, pageNumber, width, height, boxRef }) {
  if (!host) return null;
  return createPortal(
    <div data-page-tint={pageNumber} aria-hidden="true">
      <svg ref={boxRef} viewBox={`0 0 ${width} ${height}`} width="100%" height="100%" preserveAspectRatio="none" />
    </div>,
    host,
  );
}

/**
 * Paint that tints the page. `transform`, `hidden` and `layerId` are what the
 * mark's own wrapper gives it, because <use> does not copy its parents.
 */
export function PageTinted({ box, transform, hidden, layerId, children }) {
  const id = `tint-${useId().replace(/[^\w-]/g, '')}`;
  if (!box) return children;
  return (
    <>
      <g data-tint-source={id}><g id={id}>{children}</g></g>
      {createPortal(
        <g id={`${id}-copy`} data-mark-layer={layerId}>
          <g transform={transform} opacity={hidden ? 0 : undefined}><use href={`#${id}`} /></g>
        </g>,
        box,
      )}
    </>
  );
}

/** A picture with no mark behind it (a stroke being drawn), painted in the box when there is one. */
export const inPageTint = (box, element) => (box ? createPortal(element, box, element?.key) : element);
