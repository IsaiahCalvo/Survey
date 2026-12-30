// Cut parts of a page out of a PDF for good, before the file leaves an app
// (KAL-1000: a walk sent to another app). The words and drawing under each box
// are taken out of the file, not covered.
//
// Walkthru carries this file byte for byte.
import { applyPermanentPdfRedactions } from './permanentPdfRedaction.js';
import { keepTagInSight } from './pdfPagePresentation.js';

/** A file may give a box's corners in either order; pdf-lib then reads a width below 0. */
const upright = ({ x, y, width, height }) => ({
  x: Math.min(x, x + width), y: Math.min(y, y + height), width: Math.abs(width), height: Math.abs(height),
});

/**
 * @param {Uint8Array} pdf
 * @param {Array<{pageNumber:number, boxes:Array<{x:number,y:number,width:number,height:number}>}>} pages
 *   boxes as fractions of the page with no turn (/Rotate), from its top left
 * @returns {Promise<Uint8Array>} throws when a box can't be cut: never send the file then
 */
export async function cutRedactions(pdf, pages, { createEngine } = {}) {
  const { PDFArray, PDFDict, PDFDocument, PDFName } = await import('pdf-lib');
  const doc = await PDFDocument.load(pdf, { updateMetadata: false });
  const sheets = doc.getPages();
  // PDFium cuts every box it finds. Boxes that came with the file are only plans.
  for (const page of sheets) {
    const annots = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
    for (let at = (annots?.size() ?? 0) - 1; at >= 0; at -= 1) {
      const dict = annots.lookup(at);
      if (dict instanceof PDFDict && dict.lookup(PDFName.of('Subtype')) === PDFName.of('Redact')) annots.remove(at);
    }
  }
  const annotationsByPage = {};
  for (const { pageNumber, boxes } of pages) {
    const page = sheets[pageNumber - 1];
    if (!page) throw new Error(`Page ${pageNumber} has redactions but is not in the file.`);
    if (!boxes.length) continue;
    // The part of the page that shows, as pdf.js reads it.
    const [media, crop] = [page.getMediaBox(), page.getCropBox()].map(upright);
    const left = Math.max(media.x, crop.x);
    const bottom = Math.max(media.y, crop.y);
    const right = Math.min(media.x + media.width, crop.x + crop.width);
    const top = Math.min(media.y + media.height, crop.y + crop.height);
    const view = right > left && top > bottom ? { left, bottom, right, top }
      : { left: media.x, bottom: media.y, right: media.x + media.width, top: media.y + media.height };
    const quads = boxes.map(({ x, y, width, height }) => {
      const [w, h] = [view.right - view.left, view.top - view.bottom];
      const x1 = view.left + x * w;
      const x2 = view.left + (x + width) * w;
      const y1 = view.top - (y + height) * h;
      const y2 = view.top - y * h;
      if (![x1, x2, y1, y2].every(Number.isFinite) || x2 <= x1 || y2 <= y1) throw new Error('A redaction has no size.');
      return [x1, y1, x2, y2];
    });
    for (const [x1, y1, x2, y2] of quads) {
      page.node.addAnnot(doc.context.register(doc.context.obj({
        Type: 'Annot', Subtype: 'Redact', F: 4, IC: [0, 0, 0],
        Rect: [x1, y1, x2, y2], QuadPoints: [x1, y2, x2, y2, x1, y1, x2, y1],
      })));
    }
    annotationsByPage[pageNumber] = { objects: [{ data: { type: 'text-markup', markupType: 'redact', quads } }] };
  }
  if (!Object.keys(annotationsByPage).length) return pdf;
  return applyPermanentPdfRedactions({
    annotatedPdfBytes: await doc.save({ addDefaultPage: false, ...keepTagInSight(doc) }),
    annotationsByPage,
    ...(createEngine ? { createEngine } : {}),
  });
}
