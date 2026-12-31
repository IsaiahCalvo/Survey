import type { Cell } from "exceljs";

/**
 * For ExcelJS, when only a workbook's words are read. It fails on tables written by other programs, and never
 * ends on a drop-down list put on whole columns.
 */
export const WORDS_ONLY = { ignoreNodes: ["tableParts", "dataValidations", "conditionalFormatting"] };

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const KEPT = 0xe000;
/** Stands before hours, minutes or seconds that count on past a day: [h]. */
const ALL_OF_IT = "\uF000";
const two = (value: number) => String(value).padStart(2, "0");

/** A number format with its words, colors and spacing marks taken out of the way. */
function parts(format: string): { code: string; words: string[] } {
  const words: string[] = [];
  // Each kept word stands as one letter no format uses.
  const keep = (word: string) => String.fromCharCode(KEPT + words.push(word) - 1);
  const code = format
    .replace(/\[\$([^\]-]*)[^\]]*\]/g, (_, sign: string) => keep(sign))
    .replace(/\[(h+|m+|s+)\]/gi, `${ALL_OF_IT}$1`)
    .replace(/\[[^\]]*\]/g, "")
    .replace(/"([^"]*)"/g, (_, word: string) => keep(word))
    .replace(/\\(.)/g, (_, letter: string) => keep(letter))
    .replace(/_./g, " ")
    .replace(/\*./g, "");
  return { code, words };
}
const putBack = (text: string, words: string[]) => text.replace(/[\uE000-\uE0FF]/g, (letter) => words[letter.charCodeAt(0) - KEPT] ?? "");

const DAY_ZERO = Date.UTC(1899, 11, 30);
/** The ".00" after the seconds. */
const partOfSecond = (date: Date, token: string) => {
  const places = token.split(".")[1]?.length ?? 0;
  return places ? `.${String(date.getUTCMilliseconds()).padStart(3, "0").padEnd(places, "0").slice(0, places)}` : "";
};

function dateWords(date: Date, format: string): string {
  const { code, words } = parts(format.split(";")[0]!);
  const half = /am\/pm|a\/p/i.test(code);
  const hour = date.getUTCHours();
  let afterHour = false;
  const text = code.replace(/am\/pm|a\/p|y+|d+|\uF000?(?:h+|m+|s+(?:\.0+)?)/gi, (token, at: number) => {
    if (token[0] === ALL_OF_IT) {
      const unit = token[1]!.toLowerCase();
      afterHour = unit === "h";
      const passed = Math.floor((date.getTime() - DAY_ZERO) / (unit === "h" ? 3600000 : unit === "m" ? 60000 : 1000));
      return String(passed).padStart(token.replace(/\..*/, "").length - 1, "0") + partOfSecond(date, token);
    }
    const letter = token[0]!.toLowerCase();
    if (letter === "a") return hour < 12 ? "AM" : "PM";
    // "m" is minutes right after hours or right before seconds, else months.
    const minutes = letter === "m" && (afterHour || /^[^a-z\uE000-\uE0FF]*s/i.test(code.slice(at + token.length)));
    afterHour = letter === "h";
    const long = token.replace(/\..*/, "").length;
    if (letter === "y") return long > 2 ? String(date.getUTCFullYear()) : two(date.getUTCFullYear() % 100);
    if (minutes) return long > 1 ? two(date.getUTCMinutes()) : String(date.getUTCMinutes());
    if (letter === "m") {
      const month = date.getUTCMonth();
      if (long > 2) return long === 3 ? MONTHS[month]!.slice(0, 3) : MONTHS[month]!;
      return long === 2 ? two(month + 1) : String(month + 1);
    }
    if (letter === "d") {
      if (long > 2) return long === 3 ? DAYS[date.getUTCDay()]!.slice(0, 3) : DAYS[date.getUTCDay()]!;
      return long === 2 ? two(date.getUTCDate()) : String(date.getUTCDate());
    }
    const value = letter === "h" ? (half ? hour % 12 || 12 : hour) : date.getUTCSeconds();
    return (long > 1 ? two(value) : String(value)) + partOfSecond(date, token);
  });
  return putBack(text, words).trim();
}

function numberWords(value: number, format: string): string {
  const sections = format.split(";");
  const section = value < 0 && sections[1] ? sections[1] : value === 0 && sections[2] ? sections[2] : sections[0]!;
  const { code, words } = parts(section);
  // "?" alone only holds a digit's room open.
  const digits = /[#0]/.test(code) ? /[#0?][#0?,]*(\.[#0?]*)?/.exec(code) : null;
  // A fraction or a power of ten: the number itself is clearer than a guess.
  if (/\/|e[+-]/i.test(code)) return String(value);
  if (!digits) return /^\s*general\s*$/i.test(code) || !code.trim() ? plain(value) : putBack(code.replaceAll("?", ""), words).trim();
  const places = digits[1] ? digits[1].length - 1 : 0;
  const least = digits[1] ? (digits[1].match(/0/g) ?? []).length : 0;
  const amount = Math.abs(value) * (code.includes("%") ? 100 : 1);
  const whole = digits[0].split(".")[0]!;
  const number = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: least,
    maximumFractionDigits: places,
    minimumIntegerDigits: Math.max(1, (whole.match(/0/g) ?? []).length),
    useGrouping: /[#0?],[#0?]/.test(whole),
  }).format(amount);
  const text = code.slice(0, digits.index) + number + code.slice(digits.index + digits[0].length);
  return (value < 0 && !sections[1] ? "-" : "") + putBack(text, words).trim();
}

/** Excel shows about 11 digits when a cell has no format. */
const plain = (value: number) => String(Number(value.toPrecision(11)));

/** A cell's value, or what its formula came to. */
export function excelCellValue(cell: Cell) {
  // ExcelJS leaves a formula's answer out of `value` when it is 0 or FALSE.
  const own = cell.isMerged ? cell.master : cell;
  const value = own.result ?? cell.value;
  return value && typeof value === "object" && "formula" in value ? undefined : value;
}

/** What Excel shows in a cell. */
export function excelCellWords(cell: Cell): string {
  const shown = excelCellValue(cell);
  // A merged box with nothing in it: ExcelJS stops at its `text`.
  if (shown === null || shown === undefined) return "";
  const format = cell.numFmt || "General";
  if (shown instanceof Date) return dateWords(shown, /[ymdhs]/i.test(format) ? format : "m/d/yyyy");
  if (typeof shown === "number") return /^general$/i.test(format) ? plain(shown) : numberWords(shown, format);
  if (typeof shown === "boolean") return shown ? "TRUE" : "FALSE";
  if (shown && typeof shown === "object" && "error" in shown) return String(shown.error);
  return cell.text;
}
