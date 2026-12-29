// Writes a one-page PDF with one line of text on it.
// Usage: node make-plan-pdf.mjs <file> <text>
import { writeFile } from 'node:fs/promises';
import { PDFDocument, StandardFonts } from 'pdf-lib';

const [, , file, text] = process.argv;
const pdf = await PDFDocument.create();
const page = pdf.addPage([612, 792]);
page.drawText(text, { x: 60, y: 640, size: 36, font: await pdf.embedFont(StandardFonts.Helvetica) });
await writeFile(file, await pdf.save());
