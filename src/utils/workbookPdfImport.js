import ExcelJS from 'exceljs';
import { WORDS_ONLY } from './excel/excel-cell-words.ts';
import { excelPages } from './excel/excel-pages.ts';
import { loadWorkbook } from './excel/loadWorkbook.js';
import { ArchiveLimitError, safeUnzip } from './visio/safe-unzip.ts';

const PAGE_LIMIT = 250;

export async function workbookToPdf(data) {
  let workbook;
  try {
    // Check compressed and expanded sizes before ExcelJS parses the package.
    safeUnzip(data);
    workbook = await loadWorkbook(ExcelJS, data, WORDS_ONLY);
  } catch (error) {
    if (error instanceof ArchiveLimitError) throw error;
    // Excel keeps a locked workbook, and the old .xls kind, in another wrapper.
    if (data[0] === 0xd0 && data[1] === 0xcf) throw new Error('That workbook has a password or is the old .xls kind. Save it from Excel as .xlsx with no password, and try that copy.', { cause: error });
    throw new Error('Survey can’t read that workbook. Open it in Excel, save it again, and try that copy.', { cause: error });
  }
  return excelPages(workbook, PAGE_LIMIT);
}
