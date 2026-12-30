// Upload review's "One document per page" (Nightly flag 'upload-review'):
// one page of a picked PDF as its own PDF file. pdf-lib loads only when a
// split upload runs.
import { dropLinksAway, keepLayers, keepOwnPictures, noteLayers } from '../../supabase/functions/_shared/suite/pdfOwnPictures.js';

const loaded = new WeakMap(); // File -> Promise<PDFDocument>, one parse per file

async function sourceOf(file) {
  if (!loaded.has(file)) {
    loaded.set(file, (async () => {
      const { PDFDocument } = await import('pdf-lib');
      const { plainPdfBytes } = await import('../utils/plainPdf.js');
      const bytes = await plainPdfBytes(await file.arrayBuffer());
      return PDFDocument.load(bytes, { updateMetadata: false });
    })());
  }
  return loaded.get(file);
}

/** Page `page` (1-based) of `file` as a new File called `name`. */
export async function pdfPageFile(file, page, name) {
  const pdfLib = await import('pdf-lib');
  const source = await sourceOf(file);
  keepOwnPictures(pdfLib, source, source.getPage(page - 1));
  dropLinksAway(pdfLib, source, source.getPage(page - 1));
  noteLayers(pdfLib, source);
  const out = await pdfLib.PDFDocument.create();
  const [copied] = await out.copyPages(source, [page - 1]);
  out.addPage(copied);
  keepLayers(pdfLib, out);
  const bytes = await out.save({ useObjectStreams: true });
  const next = new File([bytes], name, { type: 'application/pdf', lastModified: file.lastModified || Date.now() });
  if (file.user_id) next.user_id = file.user_id;
  return next;
}
