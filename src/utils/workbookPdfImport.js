import ExcelJS from 'exceljs';
import { WORDS_ONLY } from './excel/excel-cell-words.ts';
import { excelPages } from './excel/excel-pages.ts';
import { ArchiveLimitError, safeUnzip } from './visio/safe-unzip.ts';

const PAGE_LIMIT = 250;

export async function workbookToPdf(data) {
  const workbook = new ExcelJS.Workbook();
  try {
    // Check compressed and expanded sizes before ExcelJS parses the package.
    safeUnzip(data);
    await workbook.xlsx.load(data, WORDS_ONLY);
  } catch (error) {
    if (error instanceof ArchiveLimitError) throw error;
    throw new Error('Survey can’t read that workbook. Open it in Excel, save it again, and try that copy.', { cause: error });
  }
  return excelPages(workbook, PAGE_LIMIT);
}
