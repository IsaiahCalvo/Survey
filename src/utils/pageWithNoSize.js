import { PDFName } from 'pdf-lib';

// A few programs leave out how big a page is. Every reader shows such a page
// as US Letter; pdf-lib stops at it, and Export PDF failed with the marks in it.
export function sizeEveryPage(doc) {
  for (const page of doc.getPages()) {
    if (!page.node.getInheritableAttribute(PDFName.of('MediaBox'))) page.setMediaBox(0, 0, 612, 792);
  }
  return doc;
}
