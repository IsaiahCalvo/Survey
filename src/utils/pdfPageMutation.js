import { LineCapStyle, PDFArray, PDFDict, PDFDocument, PDFName, degrees, rgb } from 'pdf-lib';
import { normalizePresentationPdf } from './pdfPagePresentation.js';
import { keepLayers, noteLayers } from '../../supabase/functions/_shared/suite/pdfOwnPictures.js';
import { readPageLabels, writePageLabels } from './pdfPageLabels.js';
import { shownPageSize } from '../../supabase/functions/_shared/suite/pdfShownBox.js';
import { blankPageReferencePage } from './blankPageSize.js';
import { drawPaperOnPdfPage, pagePaperMarks } from './blankPagePaper.js';

// A new blank page's paper template (Nightly 'page-templates').
const drawPaper = (page, paper, box) => drawPaperOnPdfPage(page, pagePaperMarks(paper, box), { rgb, LineCapStyle });

const pageNumber = (value, count, label) => {
  const page = Number(value);
  if (!Number.isInteger(page) || page < 1 || page > count) {
    throw new RangeError(`${label} must be between 1 and ${count}`);
  }
  return page;
};

// An insertion slot: 0 = before page 1, n = after page n.
const slotNumber = (value, count, label) => {
  const slot = Number(value);
  if (!Number.isInteger(slot) || slot < 0 || slot > count) {
    throw new RangeError(`${label} must be between 0 and ${count}`);
  }
  return slot;
};

function reorderPages(pdf, from, to) {
  if (from === to) return;
  // Move the existing page-tree leaf instead of copying every page into a new
  // tree. The page's indirect reference is the identity used by AcroForm
  // widgets, named destinations, outlines, and internal GoTo annotations.
  // Reusing that same PDFPage keeps every inbound reference valid.
  const moved = pdf.getPage(from - 1);
  pdf.removePage(from - 1);
  pdf.insertPage(to - 1, moved);
}

// What Survey reads out of a page as marks (SUPPORTED_SUBTYPES in
// pdfAnnotationImporter.js). A link stays: twice in one spot it is still one link.
const MARK_SUBTYPES = new Set(['Ink', 'Highlight', 'FreeText', 'Square', 'Circle', 'Line', 'PolyLine', 'Polygon', 'Text', 'Underline', 'StrikeOut', 'Squiggly', 'Redact', 'Caret', 'Stamp'].map((name) => `/${name}`));
const HIDDEN_OR_NO_VIEW = 2 | 32; // Survey shows no mark for these, so they stay the file's

// A page duplicated in Survey: its marks are new ones of Survey's own
// (pageAnnotationReindex.js), so the file's copies go, or each goes out twice.
function takeMarksOffCopy(pdf, page) {
  const annots = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
  if (!annots) return;
  const refs = annots.asArray();
  const dictOf = (ref) => { const dict = pdf.context.lookup(ref); return dict instanceof PDFDict ? dict : null; };
  const gone = new Set(refs.filter((ref) => {
    const dict = dictOf(ref);
    const flags = Number(dict?.lookup(PDFName.of('F'))?.asNumber?.() || 0);
    return dict && MARK_SUBTYPES.has(String(dict.lookup(PDFName.of('Subtype')))) && !(flags & HIDDEN_OR_NO_VIEW);
  }));
  if (!gone.size) return;
  page.node.set(PDFName.of('Annots'), pdf.context.obj(refs.filter((ref) => !gone.has(ref)
    && !(String(dictOf(ref)?.lookup(PDFName.of('Subtype'))) === '/Popup' && gone.has(dictOf(ref).get(PDFName.of('Parent')))))));
}

const PARTS = { PDFArray, PDFDict, PDFName };

/** One page of `from` for `pdf`. The layers its maker switched off stay off. */
async function pageCopy(pdf, from, index) {
  noteLayers(PARTS, from);
  const [copied] = await pdf.copyPages(from, [index]);
  keepLayers(PARTS, pdf);
  return copied;
}

async function applyOperation(pdf, operation) {
  const count = pdf.getPageCount();
  const type = operation?.type;
  // The file's own page names, moved with their pages (pdfPageLabels.js).
  const labels = readPageLabels(pdf);

  if (type === 'delete') {
    if (count <= 1) throw new Error('A PDF must keep at least one page.');
    pdf.removePage(pageNumber(operation.page, count, 'page') - 1);
    labels?.splice(Number(operation.page) - 1, 1);
  } else if (type === 'insert') {
    // Sized like the page above it as shown (utils/blankPageSize.js).
    const afterPage = slotNumber(operation.afterPage, count, 'afterPage');
    const reference = pdf.getPage(blankPageReferencePage(afterPage, count) - 1);
    const { width, height } = operation.size || shownPageSize(reference);
    const page = pdf.insertPage(afterPage, [width, height]);
    drawPaper(page, operation.paper, { width, height });
    labels?.splice(afterPage, 0, null);
  } else if (type === 'restore') {
    // Undo of a delete (utils/pageOperationHistory.js): the removed page goes
    // back as it was shown. `entry` is its page-view entry
    // (pageViewEntry): a blank page, or page `entry.src` of the document as
    // first opened (`baseBytes`) turned a further `entry.rot` degrees.
    const afterPage = slotNumber(operation.afterPage, count, 'afterPage');
    const entry = operation.entry || {};
    const extra = Number(entry.rot || 0);
    if (entry.blank) {
      const page = pdf.insertPage(afterPage, [entry.blank.width, entry.blank.height]);
      drawPaper(page, entry.blank.paper, entry.blank);
      page.setRotation(degrees(((extra % 360) + 360) % 360));
      labels?.splice(afterPage, 0, null);
    } else {
      if (!operation.baseBytes) throw new Error('restore needs the document as first opened');
      const baseSource = await normalizePresentationPdf(operation.baseBytes);
      const base = await PDFDocument.load(baseSource.bytes);
      const copied = await pageCopy(pdf, base, Number(entry.src) - 1);
      copied.setRotation(degrees((((copied.getRotation().angle + extra) % 360) + 360) % 360));
      pdf.insertPage(afterPage, copied);
      if (entry.copy) takeMarksOffCopy(pdf, copied);
      labels?.splice(afterPage, 0, readPageLabels(base)?.[Number(entry.src) - 1] || null);
    }
  } else if (type === 'duplicate' || type === 'copy') {
    const source = pageNumber(operation.page ?? operation.source, count, 'source');
    const afterPage = slotNumber(operation.afterPage ?? operation.page ?? operation.target, count, 'afterPage');
    const copied = await pageCopy(pdf, pdf, source - 1);
    pdf.insertPage(afterPage, copied);
    takeMarksOffCopy(pdf, copied);
    labels?.splice(afterPage, 0, labels[source - 1]);
  } else if (type === 'copy-only') {
    // The page it was duplicated from is gone, so this one is the page itself.
    takeMarksOffCopy(pdf, pdf.getPage(pageNumber(operation.page, count, 'page') - 1));
  } else if (type === 'move' || type === 'reorder') {
    const from = pageNumber(operation.from, count, 'from');
    const to = pageNumber(operation.to, count, 'to');
    reorderPages(pdf, from, to);
    if (labels) labels.splice(to - 1, 0, ...labels.splice(from - 1, 1));
  } else if (type === 'rotate') {
    const page = pdf.getPage(pageNumber(operation.page, count, 'page') - 1);
    const delta = Number(operation.delta ?? 90);
    if (!Number.isFinite(delta) || delta % 90 !== 0) throw new Error('rotation delta must be a multiple of 90');
    page.setRotation(degrees((page.getRotation().angle + delta + 360) % 360));
  } else {
    throw new Error(`Unsupported PDF page mutation: ${type}`);
  }
  if (pdf.getPageCount() !== count || type === 'move' || type === 'reorder') writePageLabels(pdf, labels);
}

async function mutateOnce(inputBytes, operation) {
  const source = await normalizePresentationPdf(inputBytes);
  const pdf = await PDFDocument.load(source.bytes);
  await applyOperation(pdf, operation);
  return pdf.save();
}

export async function mutatePdfPages(inputBytes, operation) {
  return mutateOnce(inputBytes, operation);
}

// Several page operations, in order, for ONE upload (usePageOperations
// coalesces quick successive taps). Each operation still gets its own
// load + save: pdf-lib mis-orders pages when several removePage/insertPage
// calls run on one loaded document (tests/pageViewDocument.test.mjs, seed 18:
// delete, move, rotate, delete, copy, move put page 3 where page 4 belonged).
export async function mutatePdfPagesBatch(inputBytes, operations) {
  let bytes = inputBytes;
  for (const operation of operations || []) {
    bytes = await mutateOnce(bytes, operation);
  }
  return bytes;
}
