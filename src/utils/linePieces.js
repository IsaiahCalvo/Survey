/**
 * Where a browser may end a line inside a run of words, so words print on the lines the desk shows them on: after a
 * space, and also after the hyphen of "wall-mounted", round a long dash, after "?" or "…", before a bracket that
 * follows a sign, and between any two Chinese, Japanese or Korean letters. Read off Chrome pair by pair
 * (tests/linePieces.test.mjs holds the list), since a page only split at spaces put "wall-" on the wrong line.
 *
 * Survey holds the source. Plot (src/vendor/survey-feel/) and Walkthru (its copy of this viewer) carry it byte for byte.
 */

/** Letters that stand as a word of their own: Han, kana, Hangul, full-width letters and emoji. */
const EAST = /[\u2e80-\u2fdf\u3003-\u3007\u3012\u3013\u3020-\u309a\u309f\u30a1-\u30fa\u30fc\u30ff-\ua4cf\uac00-\ud7a3\uf900-\ufaff\uff02\uff03\uff06\uff07\uff0a\uff0b\uff0d\uff0f-\uff19\uff1c-\uff1e\uff20-\uff3a\uff3c\uff3e-\uff5a\uff5c\uff5e\uff66-\uff9d\u{1f000}-\u{3fffd}]/u;
const EAST_OPEN = /[\u3008\u300a\u300c\u300e\u3010\u3014\u3016\u3018\u301a\u301d\uff08\uff3b\uff5b\uff5f\uff62]/;
/** Closing marks and small signs that never start a line. */
const EAST_CLOSE = /[\u3001\u3002\u3005\u3009\u300b\u300d\u300f\u3011\u3015\u3017\u3019\u301b-\u301f\u303b\u303c\u309b-\u309e\u30a0\u30fb\u30fd\u30fe\uff01\uff09\uff0c\uff0e\uff1a\uff1b\uff1f\uff3d\uff5d\uff60\uff61\uff63-\uff65\uff9e\uff9f]/;
const OPEN = /[([{<]/;
/** Money and degree signs, which hold on to the number beside them. */
const BEFORE_NUMBER = /[±\uffe5\u20ac\u00a3\u00a5]/;
const AFTER_NUMBER = /[°\u2032\u2033\u2030\uff05]/;
const QUOTE = /[\u2018\u2019\u201c\u201d\u00ab\u00bb\u201e]/;
const NEVER_FIRST = /[!"'),./:;?\]}|\u2013\u2026-]/;
const THAI = /[\u0e00-\u0e7f]/;
const HANGS_ON = /[\p{M}\p{Default_Ignorable_Code_Point}\u{1f3fb}-\u{1f3ff}]/u;
/** A flag is two of these: they stay together. */
const FLAG_HALF = /[\u{1f1e6}-\u{1f1ff}]/u;
/** Nothing here ends a line but its spaces: the usual line, answered without a look at each pair. */
const PLAIN = /^[\w ,.'"/:&@%#=*|]*$/;

function breaksBetween(before, a, b) {
  if (HANGS_ON.test(b) || QUOTE.test(a) || QUOTE.test(b) || EAST_CLOSE.test(b) || EAST_OPEN.test(a) || (OPEN.test(a) && a !== "<")) return false;
  if (NEVER_FIRST.test(b)) return (a === "-" && /["'|-]/.test(b)) || (a === "?" && b === "-");
  const east = EAST.test(b) || EAST_OPEN.test(b);
  const foreign = b > "\u00a0";
  if (a === "-") {
    if (/\d/.test(b)) return /[A-Za-z0-9]/.test(before);
    return b !== "$" && (!/[\s-]/.test(before) || !foreign || east || /[—°]/.test(b));
  }
  if (a === "?" || a === "…" || EAST_CLOSE.test(a)) return true;
  if (a === "\u2010") return true;
  if (a === "\u2013") return /\S/.test(before) || east || /[$%([{+\\°±—]/.test(b) || /\d/.test(b);
  if (a === "—") return b !== "—";
  if (EAST.test(a)) return !/[%\uff05°\u2032\u2033]/.test(b);
  if (b === "—") return a !== "\"" && a !== "'";
  if (/[!}|]/.test(a)) return OPEN.test(b) || foreign;
  if (a === "/") return foreign;
  if (a === "\"" ) return OPEN.test(b);
  if (/[$+\\]/.test(a)) return (a !== "$" && OPEN.test(b)) || EAST_OPEN.test(b) || BEFORE_NUMBER.test(b) || AFTER_NUMBER.test(b);
  if (/[%),.:;\]]/.test(a)) return OPEN.test(b) || east || BEFORE_NUMBER.test(b) || AFTER_NUMBER.test(b);
  if (/[#&*=>~]/.test(a)) return OPEN.test(b) || east;
  if (AFTER_NUMBER.test(a) || BEFORE_NUMBER.test(a)) {
    return /[$%([{+\\]/.test(b) || BEFORE_NUMBER.test(b) || AFTER_NUMBER.test(b) || EAST_OPEN.test(b) || (AFTER_NUMBER.test(a) && east);
  }
  return a !== "'" && east;
}

let thaiWords = null;
/** Where the Thai words of a line start: Thai has no spaces between them. */
function thaiStarts(line) {
  if (!THAI.test(line) || typeof Intl === "undefined" || !Intl.Segmenter) return null;
  thaiWords ??= new Intl.Segmenter("th", { granularity: "word" });
  return new Set(Array.from(thaiWords.segment(line), (part) => part.index));
}

/** One line's words as the pieces a line may be made of, each with the spaces after it. */
export function linePieces(line) {
  const words = line.match(/[^ \t]*[ \t]|[^ \t]+$/g) ?? [""];
  if (PLAIN.test(line)) return words;
  const out = [];
  let start = 0;
  let at = 0;
  let before = "";
  let last = "";
  let joined = false;
  let half = false;
  const thai = thaiStarts(line);
  for (const ch of line) {
    const spaced = /[ \t]/.test(last) && !/[ \t]/.test(ch);
    const inside = !joined && !(half && FLAG_HALF.test(ch)) && last !== "" && !/[ \t]/.test(last) && !/[ \t]/.test(ch)
      && (breaksBetween(before, last, ch) || (thai !== null && THAI.test(last) && THAI.test(ch) && !HANGS_ON.test(ch) && thai.has(at)));
    if (spaced || inside) {
      out.push(line.slice(start, at));
      start = at;
    }
    joined = ch === "\u200d";
    half = !half && FLAG_HALF.test(ch);
    if (!HANGS_ON.test(ch)) {
      before = last;
      last = ch;
    }
    at += ch.length;
  }
  out.push(line.slice(start));
  return out;
}
