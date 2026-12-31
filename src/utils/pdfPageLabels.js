// The names a PDF gives its pages ("A-101", "iv"), which Bluebeam and Acrobat
// show in place of 1, 2, 3. The file keeps them by position, so a page that
// moves, goes or comes in shifts them onto the wrong sheets. Read them before
// the change, write them back after it, one for each page.
import { PDFArray, PDFDict, PDFHexString, PDFName, PDFNumber } from 'pdf-lib';
import { readPdfLibText } from './pdfLibValueReaders.js';

const KEY = PDFName.of('PageLabels');
const number = (value) => (value instanceof PDFNumber ? value.asNumber() : null);

/** One { style, prefix, number } for each page, or null when the file names none. */
export function readPageLabels(doc) {
  const starts = new Map();
  const seen = new Set();
  const walk = (node) => {
    if (!(node instanceof PDFDict) || seen.has(node)) return;
    seen.add(node);
    const nums = node.lookup(PDFName.of('Nums'));
    if (nums instanceof PDFArray) {
      for (let i = 0; i + 1 < nums.size(); i += 2) {
        const at = number(nums.lookup(i));
        const label = nums.lookup(i + 1);
        if (at !== null && label instanceof PDFDict) starts.set(at, label);
      }
    }
    const kids = node.lookup(PDFName.of('Kids'));
    if (kids instanceof PDFArray) for (let i = 0; i < kids.size(); i += 1) walk(kids.lookup(i));
  };
  try { walk(doc.catalog.lookup(KEY)); } catch { return null; }
  if (!starts.size) return null;
  let range = { style: 'D', prefix: '', number: 1 };
  return doc.getPageIndices().map((index) => {
    const label = starts.get(index);
    if (label) {
      const style = label.lookup(PDFName.of('S'));
      range = {
        style: style instanceof PDFName ? style.toString().slice(1) : null,
        prefix: readPdfLibText(label.lookup(PDFName.of('P'))) || '',
        number: number(label.lookup(PDFName.of('St'))) ?? 1,
      };
    }
    const own = { ...range };
    range.number += 1;
    return own;
  });
}

/** Names the pages. One left out (a new blank page) takes its place in the file. */
export function writePageLabels(doc, labels) {
  if (!labels) return;
  const nums = [];
  let last = null;
  doc.getPageIndices().forEach((index) => {
    const own = labels[index] || { style: 'D', prefix: '', number: index + 1 };
    const goesOn = last && last.style === own.style && last.prefix === own.prefix
      && (own.style === null || last.number + 1 === own.number);
    if (!goesOn) {
      nums.push(index, {
        ...(own.style ? { S: own.style, St: own.number } : {}),
        ...(own.prefix ? { P: PDFHexString.fromText(own.prefix) } : {}),
      });
    }
    last = own;
  });
  doc.catalog.set(KEY, doc.context.obj({ Nums: nums }));
}
