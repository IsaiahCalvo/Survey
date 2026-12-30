/**
 * Some of a document's shared values are kept by page number: each page's
 * measuring scale (measureScales) and its building, wing and floor
 * (suitePageLocations). When the page list changes (utils/pageRecords.js) they
 * go with their pages, or page 2's scale would measure page 3 (KAL-1055).
 */
import { MEASURE_SCALES_META_KEY } from './measure/measureScale.js';
import { SUITE_PAGE_LOCATIONS_META_KEY } from '../suite/waitingDevices.js';

const nameOf = (record) => record.sheetId || (record.blank ? null : `src:${record.src}`);

/**
 * `byPage` ({ [page number]: value }) after the pages went from `before` to
 * `after`. A copy of a page takes its page's value. `parked` (a Map) keeps the
 * values of pages taken out, so Undo brings them back.
 */
export function keyedAfterPageChange(byPage, before, after, parked = new Map()) {
  const byName = new Map();
  const bySource = new Map();
  before.forEach((record, index) => {
    const value = byPage?.[index + 1];
    const name = nameOf(record);
    if (value == null) return;
    if (name) { byName.set(name, value); parked.set(name, value); }
    if (!record.blank && !bySource.has(record.src)) bySource.set(record.src, value);
  });
  const known = new Set(before.map(nameOf));
  const next = {};
  after.forEach((record, index) => {
    const name = nameOf(record);
    const value = known.has(name) ? byName.get(name) : parked.get(name) ?? (record.blank ? null : bySource.get(record.src));
    if (value != null) next[index + 1] = value;
  });
  return next;
}

const PARTS = [
  [MEASURE_SCALES_META_KEY, (value) => value?.pages, (value, pages) => ({ ...value, pages })],
  [SUITE_PAGE_LOCATIONS_META_KEY, (value) => value, (_value, pages) => pages],
];

/** Every value kept by page number follows its pages. `getMeta` and `setMeta` are the document's. */
export function movePageKeyedMeta({ getMeta, setMeta, before, after, parked = new Map() }) {
  for (const [key, read, write] of PARTS) {
    const value = getMeta(key);
    const byPage = read(value) || {};
    if (!parked.has(key)) parked.set(key, new Map());
    const next = keyedAfterPageChange(byPage, before, after, parked.get(key));
    if (JSON.stringify(next) !== JSON.stringify(byPage)) setMeta(key, write(value, next));
  }
}
