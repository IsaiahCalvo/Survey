import { PDFArray, PDFDict, PDFName, PDFNumber } from 'pdf-lib';

const UNIT = PDFName.of('UserUnit');
const BOXES = ['MediaBox', 'CropBox', 'BleedBox', 'TrimBox', 'ArtBox'].map((name) => PDFName.of(name));

const scaled = (context, array, by) => context.obj(array.asArray().map((value) => {
  const number = context.lookup(value);
  return number instanceof PDFNumber ? number.asNumber() * by : value;
}));

const scalePage = (page, by) => {
  const { node, doc: { context } } = page;
  // Its own copy of each box: one box can stand for every page of the file.
  const boxes = BOXES.map((name) => [name, context.lookup(node.getInheritableAttribute(name) ?? node.get(name))]);
  for (const [name, box] of boxes) if (box instanceof PDFArray) node.set(name, scaled(context, box, by));
  page.scaleContent(by, by);
  page.scaleAnnotations(by, by);
};

const annotsOf = (page) => {
  const { context } = page.doc;
  return (page.node.Annots()?.asArray() || []).map((ref) => context.lookup(ref)).filter((annot) => annot instanceof PDFDict);
};

/**
 * A very large sheet can say one unit of its page is more than a point (its
 * /UserUnit), and the viewer shows it that much larger. Marks are kept in the
 * viewer's points, so the page is made that size while they are written on it.
 * Gives back the step that puts every page as it was, with its marks.
 */
export function openAtShownSize(pdfDoc) {
  const large = pdfDoc.getPages().map((page) => ({ page, unit: page.doc.context.lookup(page.node.get(UNIT)) }))
    .filter(({ unit }) => unit instanceof PDFNumber && unit.asNumber() > 0 && unit.asNumber() !== 1)
    .map(({ page, unit }) => ({ page, by: unit.asNumber() }));
  if (!large.length) return () => {};
  const before = new Set(pdfDoc.getPages().flatMap(annotsOf));
  for (const { page, by } of large) {
    scalePage(page, by);
    page.node.delete(UNIT);
  }
  return () => {
    const { context } = pdfDoc;
    const byPage = new Map(large.map(({ page, by }) => [page.ref, by]));
    // A new link names a spot on its page in the size the page had here.
    for (const annot of pdfDoc.getPages().flatMap(annotsOf).filter((one) => !before.has(one))) {
      const action = annot.lookup(PDFName.of('A'));
      const spot = [annot.lookup(PDFName.of('Dest')), action instanceof PDFDict ? action.lookup(PDFName.of('D')) : null].find((value) => value instanceof PDFArray);
      const by = spot && byPage.get(spot.get(0));
      if (!by || spot.get(1) !== PDFName.of('XYZ')) continue;
      for (const at of [2, 3]) {
        const number = context.lookup(spot.get(at));
        if (number instanceof PDFNumber) spot.set(at, PDFNumber.of(number.asNumber() / by));
      }
    }
    for (const { page, by } of large) {
      scalePage(page, 1 / by);
      page.node.set(UNIT, PDFNumber.of(by));
    }
  };
}
