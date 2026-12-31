import type { Cell, Workbook, Worksheet } from "exceljs";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { type WordsSample, anyScriptWords } from "../anyScriptWords.ts";
import { linePieces } from "../linePieces.js";
import { excelColours } from "./excel-colours.ts";
import { ruleLooks } from "./excel-rules.ts";
import { tableLooks } from "./excel-tables.ts";
import { excelCellValue, excelCellWords } from "./excel-cell-words.ts";

const LEFT = 26;
const TOP = 566;
const WIDTH = 740;
const HEIGHT = 540;
const SIZE = 8;
const LINE = 10;
const PAD = 3;
/** A column narrower than this would break most words. */
const NARROWEST = 30;

type Placed = { cell: Cell; words: string[]; bold: boolean; size: number };

/** Words broken to a width, long words too, so nothing is cut away. */
function broken(text: string, widthOf: (words: string) => number, width: number): string[] {
  const fits = (words: string) => widthOf(words) <= width;
  const lines: string[] = [];
  let line = "";
  for (const piece of linePieces(text)) {
    if (fits((line + piece).trimEnd())) { line += piece; continue; }
    if (line) lines.push(line.trimEnd());
    line = "";
    for (const letter of piece) {
      if (line && letter !== " " && !fits(line + letter)) { lines.push(line); line = ""; }
      line += letter;
    }
  }
  return line ? [...lines, line.trimEnd()] : lines;
}

/** Runs of columns that fit across one page. */
function acrossPages(widths: { column: number; width: number }[]) {
  const pages: { column: number; width: number }[][] = [];
  let left = 0;
  for (const next of widths) {
    if (!pages.length || left + next.width > WIDTH) { pages.push([]); left = 0; }
    pages.at(-1)!.push(next);
    left += next.width;
  }
  return pages;
}

/**
 * The last row and column to draw. Many workbooks say they go on to row
 * 1,048,576, for a style somebody once gave a whole column: Survey stood still
 * on every one of those rows. What has words counts, and colour or a border close to it.
 */
function reachOf(sheet: Worksheet) {
  const reach = { row: 0, column: 0 };
  sheet.eachRow((row) => row.eachCell((cell, column) => {
    if (cell.master.value === null || cell.master.value === undefined) return;
    reach.row = row.number;
    reach.column = Math.max(reach.column, column);
  }));
  const near = { row: Math.min(sheet.rowCount, reach.row + 40), column: Math.min(sheet.columnCount, reach.column + 20) };
  sheet.eachRow((row) => {
    if (row.number > near.row) return;
    row.eachCell({ includeEmpty: true }, (cell, column) => {
      if (column > near.column || !(fillOf(cell.master) || Object.values(cell.master.border ?? {}).some(Boolean))) return;
      reach.row = Math.max(reach.row, row.number);
      reach.column = Math.max(reach.column, column);
    });
  });
  return reach;
}

function shownColumns(sheet: Worksheet, last: number) {
  const columns: { column: number; width: number }[] = [];
  for (let column = 1; column <= last; column++) {
    const { hidden, width } = sheet.getColumn(column);
    if (!hidden) columns.push({ column, width: Math.min(WIDTH, Math.max(NARROWEST, (width ?? 8.43) * 5.25 + 4)) });
  }
  const all = columns.reduce((sum, { width }) => sum + width, 0);
  // A sheet a little wider than the page is drawn a little smaller, on one page.
  if (all > WIDTH && all <= WIDTH * 1.4) return columns.map((each) => ({ ...each, width: (each.width * WIDTH) / all }));
  return columns;
}

/** The solid colour behind a cell. Its `bgColor` is only the second colour of a pattern. */
const fillOf = (cell: Cell) => {
  const fill = cell.fill;
  return fill?.type === "pattern" && fill.pattern === "solid" ? fill.fgColor : undefined;
};

/**
 * A workbook's sheets as PDF pages to look at and mark, as Excel shows them.
 * Walkthru draws its sheets with a copy of this file.
 */
export async function excelPages(workbook: Workbook, maxPages: number): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const colourOf = excelColours(workbook);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdf.embedFont(StandardFonts.HelveticaBold);
  const plain = (text: string) => text.replace(/\s+/g, " ").trim();
  const texts: WordsSample[] = [];
  const looks = new Map(workbook.worksheets.filter((sheet) => sheet.state === "visible").map((sheet) => {
    const tableLook = tableLooks(sheet), ruled = ruleLooks(sheet);
    const lookOf = (cell: Cell) => tableLook(cell.fullAddress.row, cell.fullAddress.col);
    return [sheet, { lookOf, ruled, isBold: (cell: Cell) => [cell.font, lookOf(cell), ruled(cell)].some((look) => look?.bold) }];
  }));
  for (const [sheet, { isBold }] of looks) {
    texts.push(sheet.name);
    sheet.eachRow((row) => row.eachCell((cell) => {
      texts.push({ text: plain(excelCellWords(cell)), cut: isBold(cell) ? "Bold" : "Regular" });
    }));
  }
  const inAnyScript = await anyScriptWords(pdf, texts, font);
  const tooLong = () => { throw new Error(`This workbook needs more than ${maxPages} pages. Choose a smaller workbook.`); };
  const addPage = () => {
    if (pdf.getPageCount() >= maxPages) tooLong();
    return pdf.addPage([792, 612]);
  };

  for (const [sheet, { lookOf, ruled, isBold }] of looks) {
    const reach = reachOf(sheet);
    if (!reach.row) continue;
    const columns = shownColumns(sheet, reach.column);
    const widthOf = new Map(columns.map(({ column, width }) => [column, width]));
    const rows: number[] = [];
    for (let row = 1; row <= reach.row; row++) if (!sheet.getRow(row).hidden) rows.push(row);
    // Known before a line is measured, so a huge sheet says so at once.
    if (Math.ceil(rows.length / Math.floor(HEIGHT / 15)) > maxPages) tooLong();

    /** The room a cell has: its own column, or all the columns it is merged over. */
    const roomOf = (cell: Cell) => {
      let room = widthOf.get(cell.fullAddress.col) ?? 0;
      for (let column = cell.fullAddress.col + 1; column <= reach.column; column++) {
        const next = sheet.getCell(cell.fullAddress.row, column);
        if (!next.isMerged || next.master !== cell) break;
        room += widthOf.get(column) ?? 0;
      }
      return room;
    };
    const place = (cell: Cell): Placed | null => {
      if (cell.isMerged && cell.master !== cell) return null;
      const text = plain(excelCellWords(cell));
      const bold = isBold(cell);
      const room = roomOf(cell) - PAD * 2;
      return text && room > 0 ? { cell, bold, size: SIZE, words: broken(text, (line) => inAnyScript.widthOf(line, bold ? boldFont : font, SIZE), room) } : null;
    };

    // The same row is as high on every page across, so the pages line up.
    const heights = rows.map((row) => {
      let lines = 1;
      for (const { column } of columns) lines = Math.max(lines, place(sheet.getCell(row, column))?.words.length ?? 1);
      return Math.min(HEIGHT, Math.max(15, lines * LINE + 5));
    });

    for (let first = 0; first < rows.length;) {
      let last = first;
      let used = 0;
      while (last < rows.length && used + heights[last]! <= HEIGHT) used += heights[last++]!;
      for (const across of acrossPages(columns)) {
        const page = addPage();
        inAnyScript.draw(page, `${plain(sheet.name)} · rows ${rows[first]}–${rows[last - 1]}`, { x: LEFT, y: 580, font, size: 12, color: rgb(0, 0, 0) });
        let y = TOP;
        for (let index = first; index < last; index++) {
          const height = heights[index]!;
          y -= height;
          let x = LEFT;
          across.forEach(({ column, width }, at) => {
            const cell = sheet.getCell(rows[index]!, column);
            const hides = (other: number, down: number) => {
              const from = sheet.getCell(rows[down]!, across[other]!.column);
              return cell.isMerged && from.isMerged && from.master === cell.master;
            };
            // A merged cell is one box, drawn from its first corner on this page.
            const covered = (at > 0 && hides(at - 1, index)) || (index > first && hides(at, index - 1));
            if (!covered) {
              let wide = width;
              let high = height;
              for (let next = at + 1; next < across.length && hides(next, index); next++) wide += across[next]!.width;
              for (let next = index + 1; next < last && hides(at, next); next++) high += heights[next]!;
              const fill = colourOf(ruled(cell.master)?.fill ?? fillOf(cell.master) ?? lookOf(cell.master)?.fill);
              page.drawRectangle({ x, y: y + height - high, width: wide, height: high, borderWidth: 0.35, borderColor: rgb(0.7, 0.7, 0.7), ...(fill ? { color: fill } : {}) });
            }
            x += width;
          });
          x = LEFT;
          for (const { column, width } of across) {
            const placed = place(sheet.getCell(rows[index]!, column));
            if (placed) {
              const { cell, words, size } = placed;
              const face = placed.bold ? boldFont : font;
              const room = roomOf(cell);
              const side = cell.alignment?.horizontal?.replace("general", "");
              const value = excelCellValue(cell);
              // Excel puts numbers, dates and words read from the right (Hebrew, Arabic) at the right.
              const toRight = side === "right" || (!side && (typeof value === "number" || value instanceof Date || /^[\u0590-\u08ff\ufb1d-\ufefc]/.test(words[0]!)));
              // Excel writes the plain black of its theme on every cell, so that is no choice of the person's.
              const own = cell.font?.color?.theme === 1 ? undefined : cell.font?.color;
              const ink = colourOf(ruled(cell)?.ink ?? own ?? lookOf(cell)?.ink ?? cell.font?.color);
              words.slice(0, Math.floor((height - 5) / LINE) || 1).forEach((line, at) => {
                const spare = room - inAnyScript.widthOf(line, face, size) - PAD;
                inAnyScript.draw(page, line, {
                  x: x + (toRight ? spare : side === "center" ? (spare + PAD) / 2 : PAD),
                  y: y + height - LINE * (at + 1) - 0.5,
                  size, font: face, color: ink ?? rgb(0, 0, 0),
                });
              });
            }
            x += width;
          }
        }
      }
      first = last;
    }
  }
  if (!pdf.getPageCount()) throw new Error("The workbook has no cells to import.");
  return pdf.save();
}
