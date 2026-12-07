import ExcelJS from 'exceljs';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { safeUnzip } from './visio/safe-unzip.ts';

const ROWS_PER_PAGE = 36;
const COLS_PER_PAGE = 8;
const PAGE_LIMIT = 250;
const CELL_WIDTH = 90;
const CELL_HEIGHT = 14;

export async function workbookToPdf(data) {
  // Check compressed and expanded sizes before ExcelJS parses the package.
  safeUnzip(data);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(data);
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const glyphs = new Set(font.getCharacterSet());
  const safeText = (value) => [...String(value).replace(/[\r\n\t]/g, ' ')]
    .map((letter) => glyphs.has(letter.codePointAt(0)) ? letter : '?').join('');
  const gridColor = rgb(0.8, 0.8, 0.8);

  for (const sheet of workbook.worksheets.filter(({ state }) => state === 'visible')) {
    const rowCount = Math.max(1, sheet.rowCount);
    const colCount = Math.max(1, sheet.columnCount);
    if (pdf.getPageCount() + Math.ceil(rowCount / ROWS_PER_PAGE) * Math.ceil(colCount / COLS_PER_PAGE) > PAGE_LIMIT) {
      throw new Error(`The workbook would need more than ${PAGE_LIMIT} PDF pages.`);
    }
    for (let top = 1; top <= rowCount; top += ROWS_PER_PAGE) {
      for (let left = 1; left <= colCount; left += COLS_PER_PAGE) {
        const page = pdf.addPage([792, 612]);
        const bottom = Math.min(rowCount, top + ROWS_PER_PAGE - 1);
        const right = Math.min(colCount, left + COLS_PER_PAGE - 1);
        page.drawText(safeText(`${sheet.name} · Rows ${top}–${bottom} · Columns ${left}–${right}`), { x: 36, y: 576, size: 14, font });
        for (let row = top; row <= bottom; row += 1) {
          for (let col = left; col <= right; col += 1) {
            const x = 36 + (col - left) * CELL_WIDTH;
            const y = 544 - (row - top) * CELL_HEIGHT;
            const cell = sheet.getCell(row, col);
            page.drawRectangle({ x, y, width: CELL_WIDTH, height: CELL_HEIGHT, borderWidth: 0.5, borderColor: gridColor });
            const text = safeText(cell.isMerged && cell.master !== cell ? '' : cell.text);
            if (!text) continue;
            const width = font.widthOfTextAtSize(text, 9);
            const size = Math.min(9, 9 * (CELL_WIDTH - 6) / width);
            page.drawText(text, { x: x + 3, y: y + 3, size, font });
          }
        }
      }
    }
  }
  if (!pdf.getPageCount()) throw new Error('This workbook has no visible worksheets.');
  return pdf.save();
}
