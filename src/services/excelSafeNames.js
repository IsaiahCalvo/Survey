// Names the user typed, made safe for Export data: Excel (and ExcelJS) refuse
// the whole workbook over one bad tab name or an unescaped quote in a formula.

import { baseSheetNameFor } from './excelSheetMap.js';

/**
 * createSheetName(category, module) -> "Door - Final": at most 31 characters,
 * no characters Excel bans, no ' at either end, and never the same as another
 * tab, whatever its capitals ("Door" and "door" are one name to Excel).
 */
export function sheetNamer(reserved = []) {
  const taken = new Set(reserved.map((n) => n.toLowerCase()));
  return (categoryName, moduleName) => {
    // Cut like baseSheetNameFor, so an import that has only the tab's name to go on still finds it.
    const cleaned = baseSheetNameFor(categoryName, moduleName).replace(/^'+|'+$/g, '') || 'Sheet';
    let candidate = cleaned;
    for (let counter = 2; taken.has(candidate.toLowerCase()); counter += 1) {
      const suffix = ` (${counter})`;
      candidate = `${cleaned.substring(0, 31 - suffix.length)}${suffix}`;
    }
    taken.add(candidate.toLowerCase());
    return candidate;
  };
}

/** A name as text inside an Excel formula: a " is written twice. */
export const excelText = (value) => `"${String(value).replace(/"/g, '""')}"`;

/**
 * The drop-down list of these names, or null when Excel can't hold it: a list
 * is split at every comma, and is 255 characters at most.
 */
export function excelNameList(names) {
  if (!names.length || names.some((n) => n.includes(','))) return null;
  const list = excelText(names.join(','));
  return list.length <= 255 ? list : null;
}
