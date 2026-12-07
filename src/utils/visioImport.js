import { PDFDocument } from 'pdf-lib';
import { readVisio } from './visio/visio-read.ts';
import { drawVisioPage } from './visio/visio-page-import.ts';

export async function visioToPdf(bytes, name) {
  const { pages, masters } = readVisio(bytes, name);
  if (!pages.length) throw new Error('This Visio file has no drawing pages.');
  const pdf = await PDFDocument.create();
  for (const page of pages) await drawVisioPage(pdf, page, masters);
  return pdf.save();
}
