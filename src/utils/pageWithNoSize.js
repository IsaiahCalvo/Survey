import { PDFArray, PDFName, PDFNumber } from 'pdf-lib';

const named = (page, name) => page.doc.context.lookup(page.node.getInheritableAttribute(PDFName.of(name)));

function hasRoom(page, name) {
  const box = named(page, name);
  const at = box instanceof PDFArray ? box.asArray().map((one) => page.doc.context.lookup(one)) : [];
  if (at.length !== 4 || !at.every((one) => one instanceof PDFNumber)) return false;
  const [x1, y1, x2, y2] = at.map((one) => one.asNumber());
  return x1 !== x2 && y1 !== y2;
}

// A few programs leave out how big a page is, or write a size with no room in
// it. Every reader shows such a page as US Letter; pdf-lib stops at it, and
// Export PDF failed with the marks in it. A crop with no room and a turn that
// is no quarter turn count for nothing, as on the screen.
export function sizeEveryPage(doc) {
  for (const page of doc.getPages()) {
    if (!hasRoom(page, 'MediaBox')) page.setMediaBox(0, 0, 612, 792);
    if (named(page, 'CropBox') && !hasRoom(page, 'CropBox')) page.node.set(PDFName.of('CropBox'), page.node.MediaBox());
    const turn = named(page, 'Rotate');
    if (turn && !(turn instanceof PDFNumber && turn.asNumber() % 90 === 0)) page.node.set(PDFName.of('Rotate'), PDFNumber.of(0));
  }
  return doc;
}
