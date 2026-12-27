import { PDFDocument } from 'pdf-lib';
import { isOwnSentence } from './failureWords.js';
import { readVisio } from './visio/visio-read.ts';
import { drawVisioPage } from './visio/visio-page-import.ts';

function readDrawing(bytes, name) {
  try {
    return readVisio(bytes, name);
  } catch (error) {
    if (isOwnSentence(error?.message)) throw error;
    throw new Error('Survey can’t read that Visio drawing. Open it in Visio, save it again as .vsdx, and try that copy.', { cause: error });
  }
}

export async function visioToPdf(bytes, name) {
  const { pages, masters } = readDrawing(bytes, name);
  if (!pages.length) throw new Error('This Visio file has no drawing pages.');
  const pdf = await PDFDocument.create();
  for (const page of pages) await drawVisioPage(pdf, page, masters);
  return pdf.save();
}
