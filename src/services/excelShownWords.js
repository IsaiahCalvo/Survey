import { excelCellHolds } from './exportFormats/sheetLayout.js';
import { itemKind } from './answerSets.js';
import { excelCellWords } from '../utils/excel/excel-cell-words.ts';

const WORDS = ['Item', 'Entity', 'Notes'];
const WORD_ANSWERS = ['choice', 'text', 'many'];

/**
 * Excel turns 50%, 2:30 PM, $1,200 or 1/2 typed in a note into a number or a
 * date with a look. The person sees the look, so a column of words takes what
 * Excel shows, as the sync with OneDrive does. An answer that must be a
 * number or a date keeps its value. Changes `jsonData` in place.
 */
export function takeShownWords({ worksheet, jsonData, headerRow = [], checklistItems = [] }) {
  const kinds = new Map(checklistItems.map((item) => [item?.text, itemKind(item)]));
  const columns = headerRow.flatMap((header, at) => (
    WORDS.includes(header) || WORD_ANSWERS.includes(kinds.get(header)) ? [at + 1] : []));
  jsonData.slice(1).forEach((rowData) => {
    const row = worksheet.getRow(rowData.sheetRowNumber);
    columns.forEach((column) => {
      const cell = row.getCell(column);
      const held = excelCellHolds(cell);
      if (typeof held !== 'number' && !(held instanceof Date)) return;
      if (!cell.numFmt || cell.numFmt === 'General') return;
      rowData[column - 1] = excelCellWords(cell).trim() || rowData[column - 1];
    });
  });
}
