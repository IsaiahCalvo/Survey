import type { Cell, Color, Fill, Worksheet } from "exceljs";
import { excelCellValue } from "./excel-cell-words.ts";
import { columnOf, type TableLook } from "./excel-tables.ts";

type Rule = {
  type: string; operator?: string; priority?: number; text?: string; formulae?: unknown[];
  style?: { fill?: Fill; font?: { bold?: boolean; color?: Partial<Color> } };
};
type Plain = number | string | boolean;

const plainOf = (cell: Cell): Plain | null => {
  const value = excelCellValue(cell);
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.getTime() / 86_400_000 + 25_569;
  if (typeof value === "number" || typeof value === "boolean") return value;
  // Words with two looks and links are words too.
  return typeof value === "string" ? value.toLowerCase() : cell.text.toLowerCase();
};
/** A value written in a rule: 5, "Y" or TRUE. A rule that counts or looks at other cells gives nothing. */
const writtenValue = (formula: unknown): Plain | undefined => {
  const text = String(formula ?? "").trim();
  if (/^"(?:[^"]|"")*"$/.test(text)) return text.slice(1, -1).replace(/""/g, "\"").toLowerCase();
  if (/^(true|false)$/i.test(text)) return /^true$/i.test(text);
  return text && Number.isFinite(Number(text)) ? Number(text) : undefined;
};
/** Excel puts numbers before words, and words before TRUE and FALSE. An empty cell is 0 beside a number, no words beside words. */
const order = (value: Plain | null, beside: Plain) => {
  const own = value ?? (typeof beside === "number" ? 0 : typeof beside === "string" ? "" : false);
  const kind = (each: Plain) => ["number", "string", "boolean"].indexOf(typeof each);
  return kind(own) - kind(beside) || (own < beside ? -1 : own > beside ? 1 : 0);
};
const HOLDS: Partial<Record<string, (value: Plain | null, first: Plain, second?: Plain) => boolean>> = {
  equal: (value, first) => order(value, first) === 0,
  notEqual: (value, first) => order(value, first) !== 0,
  greaterThan: (value, first) => order(value, first) > 0,
  greaterThanOrEqual: (value, first) => order(value, first) >= 0,
  lessThan: (value, first) => order(value, first) < 0,
  lessThanOrEqual: (value, first) => order(value, first) <= 0,
  between: (value, first, second) => second !== undefined && order(value, first) >= 0 && order(value, second) <= 0,
  notBetween: (value, first, second) => second !== undefined && (order(value, first) < 0 || order(value, second) > 0),
};

/** What a rule asks of a cell, or null for a rule that is worked out from other cells. */
function askOf(rule: Rule, sheet: Worksheet): ((cell: Cell) => boolean) | null {
  if (rule.type === "cellIs") {
    const [first, second] = (rule.formulae ?? []).map(writtenValue);
    const holds = HOLDS[rule.operator ?? ""];
    return holds && first !== undefined ? (cell) => holds(plainOf(cell), first, second) : null;
  }
  const formula = String(rule.formulae?.[0] ?? "");
  if (rule.type === "containsText" && (rule.operator ?? "containsText") === "containsText") {
    const part = (rule.text ?? /SEARCH\("((?:[^"]|"")+)"/i.exec(formula)?.[1]?.replace(/""/g, "\""))?.toLowerCase();
    return part ? (cell) => String(plainOf(cell) ?? "").includes(part) : null;
  }
  // The rule Survey writes for two items with one name.
  const [, letters] = /^COUNTIF\(\$?([A-Z]+):\$?\1, ?\$?\1\$?\d+\)>1$/i.exec(formula) ?? [];
  if (rule.type !== "expression" || !letters) return null;
  const times = new Map<Plain, number>();
  sheet.getColumn(columnOf(letters.toUpperCase())).eachCell((cell) => {
    const value = plainOf(cell);
    if (value !== null) times.set(value, (times.get(value) ?? 0) + 1);
  });
  return (cell) => (times.get(plainOf(cell) ?? "") ?? 0) > 1;
}

/** The colours a sheet's rules give its cells (Excel's "Conditional formatting"): a Y in green, an N in red. */
export function ruleLooks(sheet: Worksheet): (cell: Cell) => TableLook | null {
  const kept = (sheet as unknown as { conditionalFormattings?: { ref: string; rules: Rule[] }[] }).conditionalFormattings ?? [];
  const rules = kept.flatMap(({ ref, rules: each }) => {
    const areas = ref.replace(/\$/g, "").split(/[\s,]+/).flatMap((part) => {
      const [, left, top, right = left, bottom = top] = /^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/.exec(part) ?? [];
      return left && right ? [{ left: columnOf(left), right: columnOf(right), top: Number(top), bottom: Number(bottom) }] : [];
    });
    return each.flatMap((rule) => {
      const { fill, font } = rule.style ?? {};
      // A rule's plain fill keeps its colour where a cell's fill keeps its second one.
      const painted = fill?.type === "pattern" ? fill.bgColor ?? fill.fgColor : undefined;
      const asks = painted || font?.color || font?.bold ? askOf(rule, sheet) : null;
      return asks ? [{ areas, asks, order: rule.priority ?? 0, look: { fill: painted, ink: font?.color, bold: font?.bold === true } }] : [];
    });
  }).sort((one, two) => one.order - two.order);
  if (!rules.length) return () => null;
  return (cell) => {
    const value = excelCellValue(cell);
    // An error answers to no rule.
    if (value && typeof value === "object" && "error" in value) return null;
    const { row, col } = cell.fullAddress;
    const hold = rules.filter(({ areas, asks }) => areas.some((area) => row >= area.top && row <= area.bottom && col >= area.left && col <= area.right) && asks(cell));
    if (!hold.length) return null;
    // The first rule that says something about a part of the look has the word on it.
    const fill = hold.find(({ look }) => look.fill)?.look.fill;
    const ink = hold.find(({ look }) => look.ink)?.look.ink;
    return { ...(fill ? { fill } : {}), ...(ink ? { ink } : {}), bold: hold.some(({ look }) => look.bold) };
  };
}
