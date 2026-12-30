/**
 * A crew can turn, move, copy, add or take out pages of a drawing in Survey
 * (utils/pageRecords.js). The stored PDF stays as it was; the marks and Survey
 * Markers are kept as the pages look now. Walkthru and Plot know only the
 * stored PDF. So every hand-off opens a drawing through here: it reads and
 * writes marks and markers as they sit on the stored PDF's own pages, and they
 * go back onto the pages as the crew left them (KAL-1055).
 *
 * What sits on a page the crew made (a blank one, a second copy of a page) has
 * no page in the other apps. It stays where it is, and `ownPages()` counts it.
 */
import { PAGE_RECORDS_META_KEY, normalizePageRecords, pageRecordsFitBase, pageRecordsValue } from '../utils/pageRecords.js';
import { remapPageFields } from '../utils/pageAnnotationReindex.js';
import { turnPageMarks } from '../utils/pageTurnMarks.js';
import { MEASURE_SCALES_META_KEY } from '../utils/measure/measureScale.js';
import { SUITE_PAGE_LOCATIONS_META_KEY } from './waitingDevices.js';

const plain = (record) => !record.blank && !record.rot;
const isAsStored = (pages) => pages.every((record, index) => plain(record) && record.src === index + 1);
const pageOf = (marker) => Number(marker?.pageNumber ?? marker?.pageId ?? marker?.page) || null;
const sideways = (size, rot) => (rot % 180 ? { width: size.height, height: size.width } : { width: size.width, height: size.height });

/** Which shown page stands for each page of the PDF: the page itself, else its first copy. */
function placesOf(pages) {
  const places = new Map();
  pages.forEach((record, index) => {
    if (record.blank) return;
    const had = places.get(record.src);
    if (!had || (had.copy && !record.sheetId)) places.set(record.src, { shown: index + 1, rot: record.rot, copy: Boolean(record.sheetId) });
  });
  return places;
}

const countOf = (sizeOf) => {
  let count = 0;
  while (sizeOf(count + 1)) count += 1;
  return count;
};

const sameSize = (a, b) => Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5;

/**
 * The page list for the same drawing's new file: `oldSize` and `newSize` give a
 * page's size in the old and the new file. Pages the new file adds go last. A page
 * it no longer has becomes a blank one of its size, so what is on it stays in sight.
 * `turnedFrom` keeps the old size of a turned page that changes size: its marks
 * still sit where that size put them, until openOnSourcePages lays them again.
 */
export function pageRecordsForNewFile(value, { fromSha, sha, path = null, oldSize, newSize }) {
  const was = countOf(oldSize);
  const now = countOf(newSize);
  const list = pageRecordsFitBase(value, fromSha, was) ? normalizePageRecords(value) : null;
  if (!list || !sha || !(now > 0)) return null;
  const pages = list.pages.map((record) => {
    if (record.blank || record.src <= now) return record;
    const { width, height } = oldSize(record.src);
    return { src: null, rot: record.rot, blank: { width, height }, sheetId: record.sheetId || `gone:${record.src}` };
  });
  for (let src = was + 1; src <= now; src += 1) pages.push({ src, rot: 0, blank: null });
  const turnedFrom = Object.fromEntries(pages.filter((record) => !record.blank && record.rot && record.src <= was)
    .filter(({ src }) => !sameSize(oldSize(src), newSize(src))).map(({ src }) => [src, { width: oldSize(src).width, height: oldSize(src).height }]));
  return { ...value, base: { sha, path }, pages, ...(Object.keys(turnedFrom).length ? { turnedFrom } : {}) };
}

/**
 * `openDoc` for the hand-offs. `pageSizesOf(row)` gives (page number) => size of
 * the stored PDF's pages; it is asked only when a page is turned.
 */
export function openOnSourcePages(openDoc, { supabase, pageSizesOf }) {
  return async (documentId) => {
    const handle = await openDoc(documentId);
    try {
      const value = handle.getMeta(PAGE_RECORDS_META_KEY);
      const list = normalizePageRecords(value);
      if (!list || isAsStored(list.pages)) return handle;
      const { data: row, error } = await supabase.from('documents').select('id, name, file_path, content_sha256').eq('id', documentId).maybeSingle();
      if (error) throw error;
      // A list made for other bytes shows nothing in the viewer, so it counts for nothing here.
      if (!row || !pageRecordsFitBase(value, row.content_sha256)) return handle;
      const sizes = list.pages.some((record) => !record.blank && record.rot) ? await pageSizesOf(row) : null;
      if (value.turnedFrom && sizes) {
        const before = onSourcePages(handle, value, list.pages, (src) => value.turnedFrom[src] || sizes(src));
        const after = onSourcePages(handle, value, list.pages, sizes);
        after.applyByPage(before.getByPage(), { onlyPages: Object.keys(value.turnedFrom) });
        after.applySurveyMarkers(before.getSurveyMarkers());
        const { turnedFrom: _done, ...rest } = value;
        handle.setMeta(PAGE_RECORDS_META_KEY, rest);
        await handle.drain?.();
        await handle.flushSnapshot?.();
        return onSourcePages(handle, rest, list.pages, sizes);
      }
      return onSourcePages(handle, value, list.pages, sizes);
    } catch (error) {
      await handle.destroy?.();
      throw error;
    }
  };
}

function onSourcePages(handle, value, records, sizes) {
  let pages = records;
  let places = placesOf(pages);
  let last = value;
  // What was handed out, and how it is kept: what comes back the same stays the same, to the last digit.
  const kept = new Map();
  const keyOf = (src, thing) => `${src} ${JSON.stringify(thing)}`;

  const turn = (state, page, rot, src, back) => {
    if (!rot) return state;
    const size = sizes?.(src);
    if (!size) throw new Error(`Page ${src} of this drawing couldn’t be read.`);
    return turnPageMarks(state, page, back ? -rot : rot, back ? sideways(size, rot) : size);
  };
  const objectToSource = (object, src, { shown, rot }) => {
    const [turned] = turn({ annotationsByPage: { [shown]: { objects: [object] } } }, shown, rot, src, true).annotationsByPage[shown].objects;
    return remapPageFields(turned, () => src);
  };
  const objectToShown = (object, src, { shown, rot }) => {
    const [turned] = turn({ annotationsByPage: { [src]: { objects: [object] } } }, src, rot, src, false).annotationsByPage[src].objects;
    return remapPageFields(turned, () => shown);
  };
  const markerToSource = (marker, src, { shown, rot }) => remapPageFields(turn({ surveyMarkers: { one: marker } }, shown, rot, src, true).surveyMarkers.one, () => src);
  const markerToShown = (marker, src, { shown, rot }) => remapPageFields(turn({ surveyMarkers: { one: marker } }, src, rot, src, false).surveyMarkers.one, () => shown);

  /** Something new for a page the crew took out: that page comes back, last. */
  const placeFor = (src) => {
    if (!places.has(src)) {
      pages = [...pages, { src, rot: 0, blank: null }];
      last = pageRecordsValue({ writer: 'suite', sha: last.base.sha, path: last.base.path, pages, rev: globalThis.crypto.randomUUID(), parent: last.rev || null });
      handle.setMeta(PAGE_RECORDS_META_KEY, last);
      places = placesOf(pages);
    }
    return places.get(src);
  };
  const sourceOf = () => new Map([...places].map(([src, place]) => [place.shown, src]));

  // Kept by the number of the page as shown, like the marks (utils/pageKeyedMeta.js).
  const pagesToSource = (byPage) => {
    const sources = sourceOf();
    return Object.fromEntries(Object.entries(byPage || {}).flatMap(([shown, one]) => (sources.has(Number(shown)) ? [[sources.get(Number(shown)), one]] : [])));
  };
  const pagesToShown = (byPage, now) => {
    const sources = sourceOf();
    const held = Object.entries(now || {}).filter(([shown]) => !sources.has(Number(shown)));
    return Object.fromEntries([...held, ...Object.entries(byPage || {}).flatMap(([src, one]) => (places.has(Number(src)) ? [[places.get(Number(src)).shown, one]] : []))]);
  };

  return Object.assign(Object.create(handle), {
    getMeta(key) {
      const held = handle.getMeta(key);
      if (key === SUITE_PAGE_LOCATIONS_META_KEY) return held && pagesToSource(held);
      return key === MEASURE_SCALES_META_KEY && held?.pages ? { ...held, pages: pagesToSource(held.pages) } : held;
    },
    setMeta(key, next) {
      const now = handle.getMeta(key);
      if (key === SUITE_PAGE_LOCATIONS_META_KEY) return handle.setMeta(key, pagesToShown(next, now));
      return handle.setMeta(key, key === MEASURE_SCALES_META_KEY && next?.pages ? { ...next, pages: pagesToShown(next.pages, now?.pages) } : next);
    },
    getByPage() {
      const byPage = handle.getByPage() || {};
      const out = {};
      for (const [src, place] of places) {
        const page = byPage[place.shown];
        if (!page) continue;
        out[src] = {
          ...page,
          objects: (page.objects || []).map((object) => {
            const there = objectToSource(object, src, place);
            kept.set(keyOf(src, there), object);
            return there;
          }),
        };
      }
      return out;
    },
    applyByPage(byPage, { onlyPages, ...opts } = {}) {
      const next = { ...(handle.getByPage() || {}) };
      const touched = [];
      for (const key of onlyPages || new Set([...Object.keys(byPage || {}), ...[...places.keys()].map(String)])) {
        const src = Number(key);
        const page = byPage?.[key];
        if (!page?.objects?.length && !places.has(src)) continue;
        const place = placeFor(src);
        if (page) next[place.shown] = { ...page, objects: (page.objects || []).map((object) => kept.get(keyOf(src, object)) || objectToShown(object, src, place)) };
        else delete next[place.shown];
        touched.push(String(place.shown));
      }
      return handle.applyByPage(next, { ...opts, ...(onlyPages ? { onlyPages: touched } : {}) });
    },
    getSurveyMarkers() {
      const sources = sourceOf();
      return Object.fromEntries(Object.entries(handle.getSurveyMarkers() || {}).flatMap(([id, marker]) => {
        const page = pageOf(marker);
        if (page == null) return [[id, marker]];
        const src = sources.get(page);
        if (!src) return [];
        const there = markerToSource(marker, src, places.get(src));
        kept.set(keyOf(src, there), marker);
        return [[id, there]];
      }));
    },
    applySurveyMarkers(markers, opts) {
      const sources = sourceOf();
      const held = Object.entries(handle.getSurveyMarkers() || {}).filter(([, marker]) => pageOf(marker) != null && !sources.has(pageOf(marker)));
      const next = Object.fromEntries(held);
      for (const [id, marker] of Object.entries(markers || {})) {
        const src = pageOf(marker);
        if (src == null) { next[id] = marker; continue; }
        next[id] = kept.get(keyOf(src, marker)) || markerToShown(marker, src, placeFor(src));
      }
      return handle.applySurveyMarkers(next, opts);
    },
    /** What the crew put on pages the other apps don't have: { pages, marks, markers }. A copied page counts only what is new on it. */
    ownPages() {
      const sources = sourceOf();
      const byPage = handle.getByPage() || {};
      const live = Object.values(handle.getSurveyMarkers() || {}).filter((marker) => pageOf(marker) != null && !marker.deleted && !marker.deletedAt);
      const looks = (object) => [object?.type, object?.left, object?.top, object?.width, object?.height].join(' ');
      const own = new Set();
      let marks = 0;
      let markers = 0;
      pages.forEach((record, index) => {
        const shown = index + 1;
        if (sources.has(shown)) return;
        const first = record.blank ? null : places.get(record.src)?.shown;
        const seen = new Set((first && byPage[first]?.objects || []).map(looks));
        const known = new Set(first ? live.filter((marker) => pageOf(marker) === first).map((marker) => marker.suiteId).filter(Boolean) : []);
        const added = (byPage[shown]?.objects || []).filter((object) => !seen.has(looks(object))).length;
        const found = live.filter((marker) => pageOf(marker) === shown && !known.has(marker.suiteId)).length;
        if (added || found) own.add(shown);
        marks += added;
        markers += found;
      });
      return { pages: own.size, marks, markers };
    },
  });
}

const many = (count, one) => `${count} ${one}${count === 1 ? '' : 's'}`;

/** What stayed behind because its page was made in Survey, in words; '' when nothing did. */
export function ownPagesWords(documents, app = 'Plot') {
  const sum = { pages: 0, marks: 0, markers: 0 };
  for (const { ownPages } of documents) for (const key of Object.keys(sum)) sum[key] += ownPages?.[key] || 0;
  const what = [sum.markers && many(sum.markers, 'device'), sum.marks && many(sum.marks, 'mark')].filter(Boolean).join(' and ');
  if (!what) return '';
  return `${what} didn’t go to ${app}: ${sum.markers + sum.marks === 1 ? 'it is' : 'they are'} on ${sum.pages === 1 ? 'a page' : 'pages'} added in Survey.`;
}
