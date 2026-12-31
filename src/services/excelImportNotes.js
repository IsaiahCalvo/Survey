// src/services/excelImportNotes.js
//
// What an Excel import could not read, or kept although it looks wrong, in plain words
// (KAL-971). Every one of these used to end in "Excel sync complete." with nothing else
// said, and the next push then rebuilt the workbook without them:
//   - a column with answers but no header,
//   - a second column with the same header,
//   - a row with no Item name, in a survey kept only on this computer,
//   - a survey sheet that belongs to no category (a copy, say),
//   - an answer its line does not take ("Maybe" on a Y / N / N/A line),
//   - a Building, Wing, Floor or Location typed over the one on the drawing.
// Pure: PDFViewer collects the notes while it reads the sheets and shows them once.

import { itemKind, sameAnswer, typedAnswer, APP_ONLY_KINDS } from './answerSets.js';
import { toStandardHeaders } from './exportFormats/sheetLayout.js';
import { matchSheetToCategory } from './excelSheetMap.js';
import { parseRowIdToken } from './rowIdToken.js';

const text = (value) => String(value ?? '').trim();
const scopeOf = (moduleId, categoryId) => `${moduleId}:${categoryId}`;

/** 0 → A, 25 → Z, 26 → AA: the letter Excel shows over a column. */
export const columnLetter = (index) => {
  let letter = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) letter = String.fromCharCode(65 + ((n - 1) % 26)) + letter;
  return letter;
};

/** The one survey scope every Row ID on a sheet names, or null (none, or mixed). */
const rowIdScopeOf = (worksheet) => {
  const scopes = new Set();
  worksheet.eachRow((row) => row.eachCell((cell) => {
    if (typeof cell.value !== 'string' || !cell.value.startsWith('v1.')) return;
    const parsed = parseRowIdToken(cell.value);
    if (parsed.ok) scopes.add(parsed.scopeId);
  }));
  return scopes.size === 1 ? [...scopes][0] : null;
};

/**
 * Sheets renamed in Excel: their name matches nothing, but every Row ID on them names the
 * same category. Only a certain match counts: that category has no other sheet, and no
 * second renamed sheet claims it (a copied sheet carries the same Row IDs).
 *
 * @returns {Map<string, {category, moduleId, moduleName, exportedSheetName:string|null}>}
 */
export const matchRenamedSheets = ({ worksheets = [], modules = [], sheetMap = null } = {}) => {
  const taken = new Set();
  const claims = new Map(); // scope → [sheet names]
  for (const worksheet of worksheets) {
    const match = matchSheetToCategory({ sheetName: worksheet.name, modules, sheetMap });
    if (match) { taken.add(scopeOf(match.moduleId, match.category.id)); continue; }
    const scope = rowIdScopeOf(worksheet);
    if (scope) claims.set(scope, [...(claims.get(scope) || []), worksheet.name]);
  }
  const out = new Map();
  for (const mod of modules || []) {
    for (const category of mod?.categories || []) {
      const scope = scopeOf(mod.id, category.id);
      const names = claims.get(scope);
      if (taken.has(scope) || names?.length !== 1) continue;
      const exported = [...(sheetMap || [])].find(([, ids]) => scopeOf(ids.moduleId, ids.categoryId) === scope);
      out.set(names[0], { category, moduleId: mod.id, moduleName: mod.name, exportedSheetName: exported?.[0] ?? null });
    }
  }
  return out;
};

/**
 * The note for a sheet that matched no category, or null when it is not a survey sheet
 * (the user's own notes or sums). A sheet the app itself exported for a category that has
 * since left the template does not hold a push: the push is what removes it.
 */
export const unmatchedSheetNote = ({ sheetName, jsonData = [], sheetMap = null }) => {
  const header = (jsonData[0] || []).map(text);
  const isSurveySheet = header.includes('Item') && (header.includes('Row ID') || header.includes('Changed By'));
  const hasRows = jsonData.slice(1).some((row) => row.some((value) => text(value)));
  if (!isSurveySheet || !hasRows) return null;
  return {
    key: `sheet|${sheetName}`,
    text: `The sheet “${sheetName}” matches no category in this template, so it wasn’t read.`,
    holdsPush: !sheetMap?.has?.(sheetName),
  };
};

/**
 * Columns nothing reads: values under no header, and a second column with a header the
 * sheet already has. The first of two is the one that is read; the later header is
 * blanked in place so no reader takes it. Only a column that would lose something is
 * named: a copy with the same values loses nothing.
 */
export const unreadColumnNotes = ({ sheetName, headerRow = [], jsonData = [] }) => {
  const notes = [];
  const rows = jsonData.slice(1);
  const firstAt = new Map();
  const width = Math.max(headerRow.length, ...rows.map((row) => row.length));
  for (let index = 0; index < width; index += 1) {
    const header = text(headerRow[index]);
    if (!header) {
      if (rows.some((row) => text(row[index]))) {
        notes.push({
          key: `blank|${sheetName}|${index}`,
          text: `Column ${columnLetter(index)} on “${sheetName}” has no header, so it wasn’t read.`,
          holdsPush: true,
        });
      }
      continue;
    }
    if (!firstAt.has(header)) { firstAt.set(header, index); continue; }
    const first = firstAt.get(header);
    headerRow[index] = '';
    if (rows.some((row) => text(row[index]) && text(row[index]) !== text(row[first]))) {
      notes.push({
        key: `twice|${sheetName}|${header}|${index}`,
        text: `“${sheetName}” has two “${header}” columns. Only column ${columnLetter(first)} was read, not ${columnLetter(index)}.`,
        holdsPush: true,
      });
    }
  }
  return notes;
};

/**
 * Sheets whose Row ID column someone deleted. A cloud survey's import knows a row by it, so
 * it reads nothing there; a survey on this computer matches rows by name and does not need it.
 */
export const lostRowIdNotes = (worksheets = []) => worksheets
  .filter(({ headerRow = [], jsonData = [] }) => !headerRow.includes('Row ID')
    && jsonData.slice(1).some((row) => row.some((value) => text(value))))
  .map(({ sheetName }) => ({
    key: `rowid|${sheetName}`,
    text: `The “Row ID” column is gone from “${sheetName}”, so that sheet wasn’t read. Put the column back.`,
    holdsPush: true,
  }));

/**
 * Rows with values but no Item name. A cloud survey's import keeps them as unnamed
 * items; a survey on this computer only matches rows by name and skips them.
 */
export const namelessRowNotes = ({ sheetName, headerRow = [], jsonData = [] }) => {
  const itemAt = headerRow.indexOf('Item');
  const system = ['Row ID', 'Changed By', 'Changed Date'];
  return jsonData.slice(1).flatMap((row, at) => {
    if (itemAt !== -1 && text(row[itemAt])) return [];
    if (!row.some((value, index) => text(headerRow[index]) && !system.includes(headerRow[index]) && text(value))) return [];
    const number = row.sheetRowNumber || at + 2;
    return [{
      key: `nameless|${sheetName}|${number}`,
      text: `Row ${number} on “${sheetName}” has no Item name, so it wasn’t read.`,
      holdsPush: true,
    }];
  });
};

const takesAnswer = (item, answerSet, value) => {
  const kind = itemKind(item);
  if (APP_ONLY_KINDS.includes(kind)) return true;
  if (kind === 'choice') return (answerSet || []).some((a) => sameAnswer(a.value, value));
  return typedAnswer(item, value) !== null;
};

/**
 * New answers in the sheet that their line does not take. They are kept as typed, but no
 * button lights up for them, so say so. An answer the app already holds is not news.
 */
export const oddAnswerNotes = ({ sheetName, headerRow = [], jsonData = [], checklistItems = [], answerSet, markers = {} }) => {
  const notes = [];
  const rowIdAt = headerRow.indexOf('Row ID');
  const itemAt = headerRow.indexOf('Item');
  const columns = headerRow
    .map((header, index) => ({ index, item: checklistItems.find((c) => c.text === text(header)) }))
    .filter((column) => column.item);
  jsonData.slice(1).forEach((row, at) => {
    const token = parseRowIdToken(rowIdAt === -1 ? null : row[rowIdAt]);
    const held = token.ok ? markers?.[token.markerId]?.checklistResponses : null;
    for (const { index, item } of columns) {
      const value = text(row[index]);
      if (!value || takesAnswer(item, answerSet, value) || sameAnswer(held?.[item.id]?.selection, value)) continue;
      const row_ = (itemAt === -1 ? '' : text(row[itemAt])) || `row ${row.sheetRowNumber || at + 2} of ${sheetName}`;
      notes.push({
        key: `answer|${token.ok ? token.markerId : `${sheetName}|${row_}`}|${item.id}|${value}`,
        odd: { value, item: item.text, row: row_ },
      });
    }
  });
  return notes;
};

/**
 * Building, Wing, Floor and Location belong to the drawing, so a sheet's import never reads
 * them and the next push writes Survey's back over what was typed. Say so for each row whose
 * place in Excel is not the one Survey holds.
 * @param {{ sheetName:string, named:string[], headerRow:string[], jsonData:Array, markers:object }} args
 *   `named` is the header row as the sheet has it, `headerRow` the same row once
 *   blankPlaceHeaders has emptied its place columns.
 */
export const changedPlaceNotes = ({ sheetName, named = [], headerRow = [], jsonData = [], markers = {} }) => {
  const columns = named
    .map((header, index) => ({ index, label: text(header).replace(/ \(device\)$/, '') }))
    .filter(({ index, label }) => label && !text(headerRow[index]));
  const rowIdAt = headerRow.indexOf('Row ID');
  if (!columns.length || rowIdAt === -1) return [];
  return jsonData.slice(1).flatMap((row) => {
    const token = parseRowIdToken(row[rowIdAt]);
    const marker = token.ok ? markers?.[token.markerId] : null;
    if (!marker) return [];
    return columns.flatMap(({ index, label }) => {
      const typed = text(row[index]);
      if (!typed || typed === text(marker[label.toLowerCase()])) return [];
      return [{
        key: `place|${token.markerId}|${label}|${typed}`,
        place: { typed, label, row: text(marker.name) || text(row[headerRow.indexOf('Item')]) || `a row of ${sheetName}` },
      }];
    });
  });
};

const joinUnread = (notes) => {
  const shown = notes.slice(0, 2).map((note) => note.text).join(' ');
  const more = notes.length - 2;
  return more > 0 ? `${shown} ${more} more ${more === 1 ? 'part wasn’t' : 'parts weren’t'} read.` : shown;
};

/**
 * One message for the notes not told yet; adds them to `told` so a second save of the
 * same file is quiet. Returns '' when there is nothing new.
 * @param {Array} notes
 * @param {Set<string>} told
 */
export const importNotesMessage = (notes = [], told = new Set()) => {
  const fresh = notes.filter((note) => !told.has(note.key));
  fresh.forEach((note) => told.add(note.key));
  const parts = [];
  const unread = fresh.filter((note) => note.text);
  if (unread.length) parts.push(joinUnread(unread));
  const odd = fresh.filter((note) => note.odd).map((note) => note.odd);
  if (odd.length === 1) {
    parts.push(`“${odd[0].value}” on ${odd[0].row} doesn’t fit the line “${odd[0].item}”. It was kept as typed.`);
  } else if (odd.length > 1) {
    parts.push(`${odd.length} answers from Excel don’t fit their line, such as “${odd[0].value}” on ${odd[0].row}. They were kept as typed.`);
  }
  const places = fresh.filter((note) => note.place).map((note) => note.place);
  if (places.length) {
    const [first] = places;
    const more = places.length > 1 ? ` and ${places.length - 1} more` : '';
    parts.push(`${first.label} “${first.typed}” on ${first.row}${more} wasn’t read: a place is set on the drawing, not in Excel.`);
  }
  return parts.join(' ');
};

/** Why a push must wait, or '': going ahead would rebuild the workbook without these parts. */
export const pushHoldMessage = (notes = []) => {
  const holding = notes.filter((note) => note.holdsPush);
  if (!holding.length) return '';
  return `${joinUnread(holding)} Nothing was pushed. Fix that in Excel and save, then push again.`;
};

/**
 * The sheet's header row, by its standard names. A title someone put above it in Excel is
 * dropped from `jsonData` first: read as the header, it made every line of the template
 * look removed. Only a row that holds the survey's own columns counts as the header.
 */
export const takeHeaderRow = (jsonData, kit, standardKit) => {
  const headers = jsonData.slice(0, 10).map((row) => toStandardHeaders(row, kit, standardKit));
  const at = headers.findIndex((row) => row.includes('Item') && (row.includes('Row ID') || row.includes('Changed By')));
  if (at > 0) jsonData.splice(0, at);
  return headers[Math.max(at, 0)];
};
