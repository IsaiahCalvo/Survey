/* Today as YYYY-MM-DD in the device's own time zone. Due dates are plain
   dates, not moments, and a file saved this evening carries this evening's
   date, not Greenwich's. */
export function localDay(now = new Date()) {
  const d = now instanceof Date ? now : new Date(now);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
