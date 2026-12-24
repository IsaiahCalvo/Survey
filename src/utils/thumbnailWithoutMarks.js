// A page thumbnail's image leaves the PDF's own marks out: once a file is
// opened they are Survey marks (utils/pdfAnnotationImporter.js), and
// sidebar/PageMarksOverlay.jsx draws them over the image as they are now. Drawn
// in both, a moved mark showed twice and a deleted one stayed.

// pdf.js OPS (they never change number between versions).
const OP_DEPENDENCY = 1;
const OP_BEGIN_ANNOTATION = 80;
const OP_END_ANNOTATION = 81;
// Filled form fields are not Survey marks, so the image keeps them.
const KEPT_SUBTYPES = new Set(['Widget']);

/**
 * pdf.js's `operationsFilter` for a thumbnail of `page`: every drawing step
 * but those of the file's own marks. Undefined when the page has none.
 */
export async function thumbnailOperationsFilter(page) {
  const markIds = new Set((await page.getAnnotations({ intent: 'display' }))
    .filter((annotation) => !KEPT_SUBTYPES.has(annotation?.subtype))
    .map((annotation) => annotation.id));
  if (markIds.size === 0) return undefined;
  const { fnArray, argsArray } = await page.getOperatorList({ intent: 'display' });
  const skipped = new Uint8Array(fnArray.length);
  let inMark = false;
  for (let i = 0; i < fnArray.length; i += 1) {
    if (fnArray[i] === OP_BEGIN_ANNOTATION) inMark = markIds.has(argsArray[i]?.[0]);
    // Fonts and images a mark asks for may serve the page too.
    if (inMark && fnArray[i] !== OP_DEPENDENCY) skipped[i] = 1;
    if (fnArray[i] === OP_END_ANNOTATION) inMark = false;
  }
  return (index) => !skipped[index];
}

/**
 * Whether a drawing worker, which can draw a page with all of its annotations
 * or with none, can draw this page's thumbnail: true (with), false (without),
 * or null when some must be left out (thumbnailOperationsFilter).
 */
export async function thumbnailAnnotationsForWorker(page) {
  const kinds = (await page.getAnnotations({ intent: 'display' })).map((annotation) => KEPT_SUBTYPES.has(annotation?.subtype));
  if (!kinds.includes(true)) return false;
  return kinds.includes(false) ? null : true;
}
