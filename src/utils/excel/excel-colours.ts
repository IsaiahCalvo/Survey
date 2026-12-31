import type { Color, Workbook } from "exceljs";
import { rgb } from "pdf-lib";

/** Excel's own palette, as files with numbered colours use it (8 to 63). */
const NUMBERED = ("000000ffffffff000000ff000000ffffff00ff00ff00ffff800000008000000080808000800080008080c0c0c0808080"
  + "9999ff993366ffffccccffff660066ff80800066ccccccff000080ff00ffffff0000ffff8000808000000080800000ff"
  + "00ccffccffffccffccffff9999ccffff99cccc99ffffcc993366ff33cccc99cc00ffcc00ff9900ff6600666699969696"
  + "003366339966003300333300993300993366333399333333").match(/.{6}/g)!;
/** Where Excel's theme colours stand in a file's theme: light first, though the file writes dark first. */
const THEME = ["lt1", "dk1", "lt2", "dk2", "accent1", "accent2", "accent3", "accent4", "accent5", "accent6", "hlink", "folHlink"];
const OFFICE = ["ffffff", "000000", "eeece1", "1f497d", "4f81bd", "c0504d", "9bbb59", "8064a2", "4bacc6", "f79646", "0000ff", "800080"];

/** A part of a colour made lighter (0 to 1) or darker (-1 to 0), its hue kept. */
function tinted(parts: number[], tint: number) {
  const middle = (Math.max(...parts) + Math.min(...parts)) / 2;
  const moved = tint > 0 ? middle + (1 - middle) * tint : middle * (1 + tint);
  const strength = (light: number) => 1 - Math.abs(2 * light - 1);
  const kept = strength(middle) ? strength(moved) / strength(middle) : 0;
  return parts.map((part) => Math.min(1, Math.max(0, moved + (part - middle) * kept)));
}

/** Reads the colours of one workbook's cells: written out, from its theme, or by number. */
export function excelColours(workbook: Workbook) {
  // ExcelJS keeps the theme as the file has it.
  const themes = (workbook as unknown as { _themes?: Record<string, string> })._themes;
  const xml = Object.values(themes ?? {})[0] ?? "";
  const theme = THEME.map((name, at) => {
    const part = new RegExp(`<a:${name}>([\\s\\S]*?)</a:${name}>`).exec(xml)?.[1] ?? "";
    return /(?:lastClr|srgbClr val)="([0-9a-f]{6})"/i.exec(part)?.[1] ?? OFFICE[at]!;
  });
  return (colour?: Partial<Color> & { tint?: number; indexed?: number }) => {
    if (!colour) return null;
    const hex = colour.argb?.slice(-6)
      ?? (colour.theme !== undefined ? theme[colour.theme] : colour.indexed !== undefined ? NUMBERED[colour.indexed < 8 ? colour.indexed : colour.indexed - 8] : undefined);
    if (!hex || !/^[0-9a-f]{6}$/i.test(hex)) return null;
    const parts = [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);
    const [red, green, blue] = colour.tint ? tinted(parts, colour.tint) : parts;
    return rgb(red!, green!, blue!);
  };
}
