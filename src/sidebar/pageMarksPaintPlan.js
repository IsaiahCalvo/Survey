// Canvas size and paint options for a page thumbnail's marks (#1687, #1924).

import { selectPageMarkup } from '../services/thumbnailRender.js';
import { deriveCalloutsFromByPage } from '../utils/calloutAnnotationBridge.js';

const MAX_DPR = 2;

/**
 * Select the regular-view marks and callouts for a page thumbnail. Callouts
 * live inside `pageAnnotations.objects` (`data.type === 'callout'`); deriving
 * their normalized records lets `paintAnnotationCanvas` draw callout boxes,
 * text, and leader lines instead of skipping their slots (#1924).
 */
export function selectPageThumbnailMarkup(pageAnnotations, pageNumber) {
  const page = Number(pageNumber);
  const resolvedPage = Number.isFinite(page) ? page : pageNumber;
  const callouts = pageAnnotations
    ? deriveCalloutsFromByPage({ [resolvedPage]: pageAnnotations })
    : [];
  return selectPageMarkup(pageAnnotations, callouts, resolvedPage);
}

/** Canvas size and paint options for a page's marks in a box `boxWidth` CSS px wide. */
export function pageMarksPaintPlan({ pageWidth, pageHeight, boxWidth, dpr = 1, markup }) {
  const objects = markup?.objects || [];
  const callouts = markup?.callouts || [];
  if (!(pageWidth > 0) || !(pageHeight > 0) || !(boxWidth > 0)) return null;
  if (objects.length === 0 && callouts.length === 0) return null;
  const ratio = Math.min(Math.max(dpr || 1, 1), MAX_DPR);
  const width = Math.max(1, Math.round(boxWidth * ratio));
  const height = Math.max(1, Math.round(width * (pageHeight / pageWidth)));
  const drawScale = width / pageWidth;
  return {
    width,
    height,
    options: {
      canvasWidth: width,
      canvasHeight: height,
      drawScale,
      drawScaleY: height / pageHeight,
      displayScale: drawScale,
      pageWidth,
      pageHeight,
      objects,
      callouts,
    },
  };
}
