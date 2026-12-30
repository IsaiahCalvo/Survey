// Reads what pdf.js leaves out of a PDF's marks (raw values, appearance
// streams) off the main thread: parsing a whole drawing set with pdf-lib held
// the first sheet back for half a second (KAL-1053).
import { readRawPdfAnnotations } from '../utils/pdfAnnotationImporter.js';

self.onmessage = async ({ data }) => {
  const { requestId, bytes } = data || {};
  try {
    self.postMessage({ requestId, result: await readRawPdfAnnotations(bytes) });
  } catch (error) {
    self.postMessage({ requestId, error: String(error?.message || error) });
  }
};
