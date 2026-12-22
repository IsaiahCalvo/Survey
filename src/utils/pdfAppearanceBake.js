// Draws an annotation's or form field's own appearance stream (/AP /N) into
// the page, the way a PDF reader shows it. Shared by the Flatten tool
// (tools/ops.js) and by Flattened export and Print (pdfAnnotationsPdfLib.js).
import {
  PDFArray,
  PDFDict,
  PDFName,
  PDFNumber,
  PDFStream,
  concatTransformationMatrix,
  drawObject,
  popGraphicsState,
  pushGraphicsState,
} from 'pdf-lib';

const N = (name) => PDFName.of(name);
const num = (value) => (value instanceof PDFNumber ? value.asNumber() : 0);

/** The /AP /N stream (its ref when it has one) for the annotation's state, or null. */
export function normalAppearanceOf(annot, context) {
  const ap = context.lookup(annot.get(N('AP')));
  if (!(ap instanceof PDFDict)) return null;
  let normal = ap.get(N('N'));
  let resolved = context.lookup(normal);
  if (resolved instanceof PDFDict && !(resolved instanceof PDFStream)) {
    const state = context.lookup(annot.get(N('AS')));
    normal = state instanceof PDFName ? resolved.get(state) : undefined;
    resolved = context.lookup(normal);
  }
  return resolved instanceof PDFStream ? normal : null;
}

// Where an appearance stream lands on the page: its BBox, run through its own
// Matrix, is scaled onto the annotation's Rect (PDF 32000 12.5.5).
export function appearanceMatrix(stream, rect) {
  const bbox = stream.dict.lookup(N('BBox'), PDFArray)?.asArray().map(num) || [0, 0, 1, 1];
  const m = stream.dict.lookup(N('Matrix'))?.asArray?.().map(num) || [1, 0, 0, 1, 0, 0];
  const pts = [[bbox[0], bbox[1]], [bbox[2], bbox[1]], [bbox[0], bbox[3]], [bbox[2], bbox[3]]]
    .map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]);
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const [bx0, by0, bx1, by1] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  const [rx0, ry0, rx1, ry1] = [Math.min(rect[0], rect[2]), Math.min(rect[1], rect[3]), Math.max(rect[0], rect[2]), Math.max(rect[1], rect[3])];
  const sx = bx1 - bx0 ? (rx1 - rx0) / (bx1 - bx0) : 1;
  const sy = by1 - by0 ? (ry1 - ry0) / (by1 - by0) : 1;
  return [sx, 0, 0, sy, rx0 - bx0 * sx, ry0 - by0 * sy];
}

/** Draws the annotation's appearance on its page. False when it has none to draw. */
export function bakeNormalAppearance(page, annot, tag = 'Flat') {
  const { context } = page.node;
  const appearance = normalAppearanceOf(annot, context);
  const rect = context.lookup(annot.get(N('Rect')));
  if (!appearance || !(rect instanceof PDFArray)) return false;
  const stream = context.lookup(appearance);
  if (!stream.dict.get(N('Subtype'))) stream.dict.set(N('Subtype'), N('Form'));
  if (!stream.dict.get(N('Type'))) stream.dict.set(N('Type'), N('XObject'));
  const name = page.node.newXObject(tag, appearance);
  page.pushOperators(
    pushGraphicsState(),
    concatTransformationMatrix(...appearanceMatrix(stream, rect.asArray().map((value) => num(context.lookup(value))))),
    drawObject(name),
    popGraphicsState(),
  );
  return true;
}
