import type { Color, Worksheet } from "exceljs";

type Tinted = Partial<Color> & { tint?: number };
/** What a table's look gives a cell that has no look of its own. */
export type TableLook = { fill?: Tinted; ink?: Tinted; bold: boolean };
type Table = {
  tableRef?: string; headerRow?: boolean; totalsRow?: boolean;
  style?: { theme?: string; showRowStripes?: boolean; showFirstColumn?: boolean; showLastColumn?: boolean };
};

const WHITE: Tinted = { theme: 0 };
const BLACK: Tinted = { theme: 1 };
const grey = (tint: number): Tinted => ({ theme: 0, tint });

/** The three parts of one of Excel's own table looks. Each look comes in black and in the theme's six accents. */
function partsOf(name = "") {
  const [, kind, number] = /^TableStyle(Light|Medium)(\d+)$/.exec(name) ?? [];
  const at = Number(number) - 1;
  if (!kind || at < 0 || at > 27) return null;
  const accent = at % 7;
  const full: Tinted = accent ? { theme: 3 + accent } : BLACK;
  const light = accent ? { ...full, tint: 0.8 } : grey(-0.15);
  const middle = accent ? { ...full, tint: 0.6 } : grey(-0.35);
  const strong: TableLook = { fill: full, ink: WHITE, bold: true };
  if (kind === "Light") {
    if (at < 7) {
      const ink = accent ? { ...full, tint: -0.25 } : BLACK;
      return { head: { ink, bold: true }, total: { ink, bold: true }, band: { fill: light, ink, bold: false }, rest: { ink, bold: false } };
    }
    if (at < 14) return { head: strong, total: { bold: true }, band: { bold: false }, rest: { bold: false } };
    return at < 21 ? { head: { bold: true }, total: { bold: true }, band: { fill: light, bold: false }, rest: { bold: false } } : null;
  }
  if (at < 7) return { head: strong, total: { bold: true }, band: { fill: light, bold: false }, rest: { bold: false } };
  if (at < 14) return { head: strong, total: strong, band: { fill: middle, bold: false }, rest: { fill: light, bold: false } };
  if (at < 21) return { head: strong, total: { bold: true }, band: { fill: grey(-0.15), bold: false }, rest: { bold: false } };
  return { head: { fill: light, bold: true }, total: { fill: light, bold: true }, band: { fill: middle, bold: false }, rest: { fill: light, bold: false } };
}

export const columnOf = (letters: string) => [...letters].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0);

/**
 * The look Excel's "Format as Table" gives a sheet's cells. The file only names
 * the look; Excel paints it. Its darkest looks (Dark 1 to 11) are left plain.
 */
export function tableLooks(sheet: Worksheet): (row: number, column: number) => TableLook | null {
  // ExcelJS reads the tables, and its own type leaves out where they stand.
  const tables = (sheet.getTables() as unknown as { model?: Table }[]).flatMap((table) => {
    const { tableRef, headerRow = true, totalsRow, style } = table.model ?? (table as Table);
    const [, left, top, right, bottom] = /^\$?([A-Z]+)\$?(\d+):\$?([A-Z]+)\$?(\d+)$/.exec(tableRef ?? "") ?? [];
    const parts = partsOf(style?.theme);
    if (!parts || !left || !right) return [];
    const area = { left: columnOf(left), right: columnOf(right), top: Number(top), bottom: Number(bottom) };
    // Excel counts its bands over the rows that show.
    const banded = new Set<number>();
    if (style?.showRowStripes) {
      let band = true;
      const last = Math.min(area.bottom, sheet.rowCount) - (totalsRow ? 1 : 0);
      for (let row = area.top + (headerRow ? 1 : 0); row <= last; row++) {
        if (sheet.findRow(row)?.hidden) continue;
        if (band) banded.add(row);
        band = !band;
      }
    }
    return [{ ...area, parts, banded, headerRow, totalsRow, style }];
  });
  return (row, column) => {
    const table = tables.find((each) => row >= each.top && row <= each.bottom && column >= each.left && column <= each.right);
    if (!table) return null;
    if (table.headerRow && row === table.top) return table.parts.head;
    if (table.totalsRow && row === table.bottom) return table.parts.total;
    const look: TableLook = table.banded.has(row) ? table.parts.band : table.parts.rest;
    const edge = (table.style?.showFirstColumn && column === table.left) || (table.style?.showLastColumn && column === table.right);
    return edge ? { ...look, bold: true } : look;
  };
}
