// The sizes of a document's pages in a small record: [width, height, how many
// in a row]. A tab that comes back after a reload lays its sheets out by them
// at once. By page 1's size alone, a set of mixed sheets showed another page
// for a moment before the right one.
const MAX_RUNS = 300;

/** The runs, or null when every page has page 1's size or there are too many. */
export function packPageSizes(sizes) {
  const runs = [];
  for (const size of Array.isArray(sizes) ? sizes : []) {
    const w = Math.round(Number(size?.w) * 100) / 100;
    const h = Math.round(Number(size?.h) * 100) / 100;
    if (!(w > 0 && h > 0)) return null;
    const last = runs.at(-1);
    if (last && last[0] === w && last[1] === h) last[2] += 1;
    else if (runs.length === MAX_RUNS) return null;
    else runs.push([w, h, 1]);
  }
  return runs.length > 1 ? runs : null;
}

/** A saved record that can be trusted, or null. */
export function cleanSizeRuns(runs) {
  if (!Array.isArray(runs) || runs.length < 2 || runs.length > MAX_RUNS) return null;
  const good = runs.every((run) => Array.isArray(run) && run.length === 3
    && run.every((n) => Number.isFinite(n) && n > 0) && Number.isInteger(run[2]));
  return good ? runs.map((run) => [...run]) : null;
}

/** One { w, h } per page, or null when the record is not for this many pages. */
export function unpackPageSizes(runs, pageCount) {
  const good = cleanSizeRuns(runs);
  if (!good || good.reduce((sum, run) => sum + run[2], 0) !== pageCount) return null;
  return good.flatMap(([w, h, count]) => Array.from({ length: count }, () => ({ w, h })));
}
