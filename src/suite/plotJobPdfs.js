// A native .plt stores PDF underlays, while a Plot export contains the drawn
// sheets and devices. Copy only the original PDF pages actually used in the job.
import { dropLinksAway, keepLayers, keepOwnPictures, noteLayers } from '../../supabase/functions/_shared/suite/pdfOwnPictures.js';
import { plainPdfBytes } from '../utils/plainPdf.js';

const SHARED_FILE = 'plot-file:';
const PDF_HEADER = [37, 80, 68, 70, 45];

function isPdf(bytes) {
  return PDF_HEADER.every((byte, index) => bytes[index] === byte);
}

function pdfFile(bytes, name) {
  const base = String(name || 'Plot drawing').split(/[\\/]/).pop().replace(/\.(plt|pdf)$/i, '');
  return new File([bytes], `${base || 'Plot drawing'}.pdf`, { type: 'application/pdf' });
}

export async function readPlotJobDrawing(bytes, fileName) {
  if (isPdf(bytes)) return { files: [pdfFile(bytes, fileName)] };
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4) {
    return { packageBytes: bytes };
  }

  let job;
  try {
    job = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error('Survey could not read the Plot file. Open the job in Plot to export it.');
  }
  // Plot keeps its Sheets by Section.
  const sheets = Array.isArray(job?.sections) ? job.sections.flatMap((section) => section?.sheets || []) : job?.sheets;
  if (job?.kind !== 'plot.plt' || ![1, 2].includes(job.version) || !Array.isArray(sheets)) {
    throw new Error('This Plot file format needs to be exported from Plot first.');
  }

  const sources = new Map();
  for (const sheet of sheets) {
    const source = sheet?.viewport?.underlay?.source;
    if (source?.kind !== 'pdf' || !Number.isInteger(source.page) || source.page < 1) continue;
    const ref = source.bytesBase64;
    if (typeof ref !== 'string') throw new Error('A PDF is missing from this Plot file. Export the job from Plot.');
    const id = ref.startsWith(SHARED_FILE) ? ref.slice(SHARED_FILE.length) : null;
    const encoded = id ? job.files?.[id] : ref;
    if (typeof encoded !== 'string' || !encoded) throw new Error('A PDF is missing from this Plot file. Export the job from Plot.');
    if (!sources.has(encoded)) sources.set(encoded, { name: source.fileName, pages: new Set() });
    sources.get(encoded).pages.add(source.page - 1);
  }
  if (!sources.size) throw new Error('This job has no stored source PDFs. Open it in Plot to export the drawings.');

  const pdfLib = await import('pdf-lib');
  const { PDFDocument } = pdfLib;
  const files = [];
  for (const [encoded, { name, pages }] of sources) {
    try {
      const pdfBytes = Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0));
      const original = await PDFDocument.load(await plainPdfBytes(pdfBytes), { updateMetadata: false });
      const indices = [...pages].sort((a, b) => a - b);
      if (indices.length === original.getPageCount() && indices.at(-1) === indices.length - 1) {
        files.push(pdfFile(pdfBytes, name));
      } else {
        const used = await PDFDocument.create();
        const kept = indices.map((index) => original.getPage(index));
        for (const page of kept) {
          keepOwnPictures(pdfLib, original, page);
          dropLinksAway(pdfLib, original, page, kept);
        }
        noteLayers(pdfLib, original);
        for (const page of await used.copyPages(original, indices)) used.addPage(page);
        keepLayers(pdfLib, used);
        files.push(pdfFile(await used.save(), name));
      }
    } catch {
      throw new Error('A source PDF in this Plot job could not be read. Open it in Plot to export the drawings.');
    }
  }
  return { files };
}
