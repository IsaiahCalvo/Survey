/**
 * Turn an export kit plus a category's checklist into the sheet's header row
 * and the column mapping the Excel add-in sync reads ({ A: 'row_id', ... }).
 *
 * For the default kit this must match, cell for cell, what
 * handleExportSurveyToExcel in PDFViewer.jsx builds inline today
 * (tests/exportFormatsRegistry.test.mjs pins that).
 */
import { checklistItemKind, dateAnswerOf } from './kitShape.js';

export function buildSheetLayout(kit, checklistItems = []) {
  const headerRow = [];
  const columnMapping = {};
  const push = (header, field) => {
    // Same letter scheme as the inline export (A, B, ... single letters).
    columnMapping[String.fromCharCode(65 + headerRow.length)] = field;
    headerRow.push(header);
  };
  kit.columns.forEach((col) => {
    if (col.field === 'checklist') {
      checklistItems.forEach((item) => push(item.text || '', `checklist_${item.id}`));
    } else {
      push(col.header, col.field);
    }
  });
  // 1-based column number per field, plus the checklist block, for the
  // export's styling, validation and widths.
  const colOf = {};
  Object.entries(columnMapping).forEach(([letter, field]) => {
    if (!field.startsWith('checklist_')) colOf[field] = letter.charCodeAt(0) - 64;
  });
  const checklistAt = kit.columns.findIndex((c) => c.field === 'checklist');
  const firstChecklistCol = checklistAt + 1;
  const lastChecklistCol = firstChecklistCol + checklistItems.length - 1;
  return { headerRow, columnMapping, colOf, firstChecklistCol, lastChecklistCol };
}

// Number, score and count answers go in as real numbers (so SUM and friends
// work) and a date answer as a real date.
const NUMBER_KINDS = new Set(['number', 'score', 'count']);
const cellAnswer = (item, answer) => {
  if (answer == null || answer === '') return '';
  const kind = checklistItemKind(item);
  if (kind === 'date') {
    const day = dateAnswerOf(answer);
    return day ? new Date(`${day}T00:00:00Z`) : answer;
  }
  if (!NUMBER_KINDS.has(kind)) return answer;
  const n = Number(answer);
  return Number.isFinite(n) ? n : answer;
};

/** A cell read back from Excel as the text the app saves (10 -> "10", a date -> "2026-10-22"). */
export function excelCellAnswer(value) {
  // Excel keeps 15 digits: 0.1+0.2 is 0.3 there.
  if (typeof value === 'number') return String(Number(value.toPrecision(15)));
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (value instanceof Date) return dateAnswerOf(value) ?? value;
  if (!value || typeof value !== 'object') return value;
  // Words with more than one look, a link, or a formula someone put in.
  if (Array.isArray(value.richText)) return value.richText.map((run) => run?.text ?? '').join('');
  if ('text' in value) return excelCellAnswer(value.text);
  if ('formula' in value || 'sharedFormula' in value) return excelCellAnswer(value.result ?? null);
  return 'error' in value ? null : value;
}

/** What an ExcelJS cell holds. Its `value` leaves out a formula that came to 0 or FALSE. */
export function excelCellHolds(cell) {
  const own = cell?.isMerged ? cell.master : cell;
  return own?.result ?? cell?.value;
}

/** One data row in the kit's column order. `cells` holds a value per field. */
export function buildSheetRow(kit, checklistItems, cells, answers = {}) {
  const row = [];
  kit.columns.forEach((col) => {
    if (col.field === 'checklist') checklistItems.forEach((item) => row.push(cellAnswer(item, answers[item.id])));
    else row.push(cells[col.field]);
  });
  return row;
}

/**
 * Import reads system columns by their standard header text (Item, Entity,
 * Notes ...), here, in buildScopeImportPlans and in the excel-apply-changeset
 * function. A kit may rename them (Item -> Door), so map a sheet's header row
 * back to the standard names before anything reads it.
 */
export function toStandardHeaders(headerRow, kit, standardKit) {
  if (!Array.isArray(headerRow) || !kit || !standardKit || kit === standardKit) return headerRow;
  const standardOf = {};
  standardKit.columns.forEach((c) => { if (c.field !== 'checklist') standardOf[c.field] = c.header; });
  const rename = new Map();
  kit.columns.forEach((c) => {
    if (c.field !== 'checklist' && standardOf[c.field] && c.header !== standardOf[c.field]) rename.set(c.header, standardOf[c.field]);
  });
  if (!rename.size) return headerRow;
  const out = headerRow.map((h) => (typeof h === 'string' && rename.has(h.trim()) ? rename.get(h.trim()) : h));
  // Keep expandos such as sheetRowNumber that the import reads off row arrays.
  return Object.assign(out, Object.fromEntries(Object.entries(headerRow).filter(([k]) => !/^\d+$/.test(k))));
}
