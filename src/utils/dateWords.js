// A date in words. Date's own toLocaleDateString and toLocaleTimeString build a
// new formatter on every call, about 0.2 ms each: a Home list of 600 files
// stopped the page for a quarter of a second each time it was drawn (KAL-1054).
// This keeps one formatter per wording.
const made = new Map();
let madeAtOffset = null;

/** The same words as `date.toLocaleString(locale, options)` with a day or a time in `options`. */
export function dateWords(date, locale, options) {
  if (Number.isNaN(date.getTime())) return String(date);
  // Someone who travels with the app open: the clock's zone moved.
  const offset = new Date().getTimezoneOffset();
  if (offset !== madeAtOffset) {
    made.clear();
    madeAtOffset = offset;
  }
  const key = `${locale ?? ''}|${JSON.stringify(options)}`;
  let formatter = made.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, options);
    made.set(key, formatter);
  }
  return formatter.format(date);
}
