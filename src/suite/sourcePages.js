/**
 * A crew can turn, move, copy, add or take out pages of a drawing in Survey
 * (utils/pageRecords.js). The stored PDF stays as it was; the marks and Survey
 * Markers are kept as the pages look now. Walkthru and Plot know only the
 * stored PDF. So every hand-off opens a drawing through here: it reads and
 * writes marks and markers as they sit on the stored PDF's own pages, and they
 * go back onto the pages as the crew left them (KAL-1055).
 *
 * A drawing that started here is different: it goes out as it looks, and the
 * other app knows the pages it got. `suite.sentPages` keeps that list, and the
 * hand-offs then read and write on those pages.
 *
 * What sits on a page the crew made (a blank one, a second copy of a page) has
 * no page in the other apps. It stays where it is, and `ownPages()` counts it.
 */
import { PAGE_RECORDS_META_KEY, normalizePageRecords, pageRecordsFitBase, pageRecordsValue } from '../utils/pageRecords.js';
import { remapPageFields } from '../utils/pageAnnotationReindex.js';
import { turnPageMarks } from '../utils/pageTurnMarks.js';
import { MEASURE_SCALES_META_KEY } from '../utils/measure/measureScale.js';
import { SENT_PAGES_META } from '../utils/sentPages.js';
import { SUITE_PAGE_LOCATIONS_META_KEY } from './waitingDevices.js';

const PLOT_JOB_META = 'suite.plotJob';
const WALK_PAGES_META = 'suite.walkPages';
const JOB_MARKUPS_META = 'suite.jobMarkups';
const WALK_DEVICES_META = 'suite.walkDevices';
const FROM_OUTSIDE = [WALK_DEVICES_META, JOB_MARKUPS_META, WALK_PAGES_META];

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

const identity = (record) => record.sheetId || `page ${record.src}`;
const turnOf = (rot) => ((rot % 360) + 360) % 360;

/**
 * The page list as the app that got `sent` counts it: page 1 is the first page
 * it got. A page it never got is the crew's own.
 */
function pagesSinceSent(pages, sent) {
  const at = new Map(sent.map((record, index) => [identity(record), index]));
  const first = new Map();
  sent.forEach((record, index) => { if (record.src && !first.has(record.src)) first.set(record.src, index); });
  return pages.map((record) => {
    const same = at.get(identity(record));
    const index = same ?? (record.blank ? undefined : first.get(record.src));
    if (index === undefined) return { src: null, rot: record.rot, blank: record.blank || { width: 0, height: 0 }, sheetId: record.sheetId || `page:${record.src}` };
    return { src: index + 1, rot: turnOf(record.rot - sent[index].rot), blank: null, ...(same === undefined ? { sheetId: record.sheetId || `page:${record.src}` } : {}) };
  });
}
const sentPagesOf = (sent, sha) => (sent?.sha && sent.sha === sha && Array.isArray(sent.pages) ? sent.pages : null);
/** Page sizes of the file that went, from those of the stored PDF. */
const sentSizes = (sent, sizes) => (page) => {
  const record = sent[page - 1];
  const size = record && (record.blank || sizes(record.src));
  return size ? sideways(size, record.rot) : null;
};

/**
 * A drawing another app made, or whose file another app changed, goes out on
 * its own pages, so that app knows them. One that started here goes as it looks.
 */
export function pagesAreFromOutside(handle) {
  if (handle.getMeta(PLOT_JOB_META)) return true;
  if (handle.getMeta(SENT_PAGES_META)?.sha) return false;
  return FROM_OUTSIDE.some((key) => Object.keys(handle.getMeta(key) || {}).length > 0);
}

/** What to keep of the pages a job took along: { sha, pages }. `pages` is null when they were the stored PDF's own. */
export function sentPagesValue(records, sha) {
  const list = pageRecordsFitBase(records, sha) ? normalizePageRecords(records) : null;
  return { sha, pages: list && !isAsStored(list.pages) ? list.pages : null };
}

/**
 * What a page is called in a job file: its number in the stored PDF, or its own
 * id when the crew made it. So it keeps its name when pages move, and a second
 * send finds it. `sent` is null for a drawing on its stored pages.
 */
export function pageNameOf(sent, pageNumber) {
  const record = sent?.pages?.[pageNumber - 1];
  if (!record) return String(pageNumber);
  return String(record.sheetId || record.src || `added-${pageNumber}`).replaceAll(':', '.');
}
/** The page that has this name in the file that went, or null. */
export function pageNamed(sent, name) {
  if (!sent?.pages) return Number(name) >= 1 ? Number(name) : null;
  const index = sent.pages.findIndex((_record, at) => pageNameOf(sent, at + 1) === String(name));
  return index < 0 ? null : index + 1;
}

/**
 * What the walk a drawing came from calls its pages and marks, for a job file: Plot may have the same walk, and then
 * these are pages and marks it knows (KAL-1055). Null for a drawing no walk made.
 * @param {(key: string) => any} getMeta
 * @returns {{ jobId: string, pages: Map<number, string>, marks: Map<string, object>, tags: Map<string, string> } | null} by page as shown, the list's entry by mark id, and each device's Tag in the walk
 */
export function namesInWalk(getMeta) {
  const byWalk = Object.entries(getMeta(WALK_PAGES_META) || {});
  if (!byWalk.length || getMeta(PLOT_JOB_META)) return null;
  const [jobId, ids] = byWalk[byWalk.length - 1];
  const list = normalizePageRecords(getMeta(PAGE_RECORDS_META_KEY));
  const places = list && placesOf(list.pages);
  const pages = new Map(Object.entries(ids || {}).flatMap(([src, nativeId]) => {
    const shown = places ? places.get(Number(src))?.shown : Number(src);
    return shown && nativeId ? [[shown, String(nativeId)]] : [];
  }));
  const marks = new Map((getMeta(JOB_MARKUPS_META) || []).filter((entry) => entry.jobId === jobId && entry.id && entry.sourceId).map((entry) => [String(entry.id), entry]));
  const tags = new Map(Object.entries(getMeta(WALK_DEVICES_META)?.[jobId] || {}).map(([suiteId, [tag]]) => [suiteId, tag || '']));
  return pages.size ? { jobId, pages, marks, tags } : null;
}

/**
 * Where the page that a job file calls "<document id>:<page name>" is now: the drawing or its newer version, and the page.
 * "walkthru:<page>" is a walk's own page: the drawing that walk made here, if Plot hasn't taken it over.
 * @param {Array<{id:string, earlierIds?:string[], sentPages?:object, walkPages?:object, plotJob?:object}>} files
 */
export function pageSentAs(nativeId, files) {
  const [, ofWalk] = /^walkthru:(.+)$/.exec(String(nativeId || '')) || [];
  if (ofWalk) {
    for (const file of files) {
      const page = !file.plotJob && Object.values(file.walkPages || {}).flatMap((ids) => Object.entries(ids || {})).find(([, id]) => id === ofWalk);
      if (page) return { file, pageNumber: Number(page[0]) };
    }
    return null;
  }
  const at = String(nativeId || '').lastIndexOf(':');
  if (at < 1) return null;
  const docId = nativeId.slice(0, at);
  const file = files.find(({ id, earlierIds }) => id === docId || earlierIds?.includes(docId));
  const pageNumber = file && pageNamed(file.sentPages, nativeId.slice(at + 1));
  return pageNumber ? { file, pageNumber } : null;
}

/** The file that went out: the stored PDF with its pages as they looked then. Other bytes stay as they are. */
export async function asItWent(blob, { sha, pages }) {
  const { pagesAsShown } = await import('../home/projectExportRun.js');
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const went = await pagesAsShown(pageRecordsValue({ writer: 'suite', sha, path: null, pages, rev: sha, parent: null }), bytes);
  return went === bytes ? blob : new Blob([went], { type: 'application/pdf' });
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
export function pageRecordsForNewFile(value, { fromSha, sha, path = null, oldSize: storedSize, newSize, sent = null }) {
  const stored = countOf(storedSize);
  const now = countOf(newSize);
  const list = pageRecordsFitBase(value, fromSha, stored) ? normalizePageRecords(value) : null;
  if (!list || !sha || !(now > 0)) return null;
  // The new file has the pages that went out, as they looked then.
  const went = sentPagesOf(sent, fromSha);
  const oldSize = went ? sentSizes(went, storedSize) : storedSize;
  const was = went ? went.length : stored;
  const seen = !went ? list.pages : pagesSinceSent(list.pages, went).map((record, index) => (
    record.blank && !record.blank.width ? { ...record, blank: storedSize(list.pages[index].src) } : record));
  const pages = seen.map((record) => {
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
      const went = list && sentPagesOf(handle.getMeta(SENT_PAGES_META), list.base.sha);
      if (!list || (went ? isAsStored(pagesSinceSent(list.pages, went)) : isAsStored(list.pages))) return handle;
      const { data: row, error } = await supabase.from('documents').select('id, name, file_path, content_sha256').eq('id', documentId).maybeSingle();
      if (error) throw error;
      // A list made for other bytes shows nothing in the viewer, so it counts for nothing here.
      if (!row || !pageRecordsFitBase(value, row.content_sha256)) return handle;
      if (went) {
        const seen = pagesSinceSent(list.pages, went);
        const sizes = seen.some((record) => !record.blank && record.rot) ? sentSizes(went, await pageSizesOf(row)) : null;
        return onSourcePages(handle, value, seen, sizes, { pages: list.pages, went });
      }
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

/** `listed`: the list as it is kept, when `records` counts the pages that went out. */
function onSourcePages(handle, value, records, sizes, { pages: listed = records, went = null } = {}) {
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
      listed = [...listed, went?.[src - 1] || { src, rot: 0, blank: null }];
      last = pageRecordsValue({ writer: 'suite', sha: last.base.sha, path: last.base.path, pages: listed, rev: globalThis.crypto.randomUUID(), parent: last.rev || null });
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
    /** A spot on a page as shown, as the other app has it: the same shape as a marker. Null on a page made here. */
    spotToSource(marker) {
      const src = sourceOf().get(marker.pageNumber);
      return src == null ? null : markerToSource(marker, src, places.get(src));
    },
    /** The other way. Null when the page is off the drawing here. */
    spotToShown(marker) {
      const place = places.get(marker.pageNumber);
      return place ? markerToShown(marker, marker.pageNumber, place) : null;
    },
    getMeta(key) {
      // Read through here the pages are the ones the other app has.
      if (key === PAGE_RECORDS_META_KEY) return null;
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
    ...(handle.getMarkersGoneOn ? { getMarkersGoneOn() { return this.getSurveyMarkers(handle.getMarkersGoneOn()); } } : {}),
    getSurveyMarkers(markers = handle.getSurveyMarkers()) {
      const sources = sourceOf();
      return Object.fromEntries(Object.entries(markers || {}).flatMap(([id, marker]) => {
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
  return stayedWords(sum, app, `${sum.pages === 1 ? 'a page' : 'pages'} added in Survey`);
}

/** "2 marks didn't go to Plot: they are on ..." */
export function stayedWords(sum, app, where) {
  const what = [sum.markers && many(sum.markers, 'device'), sum.marks && many(sum.marks, 'mark')].filter(Boolean).join(' and ');
  if (!what) return '';
  return `${what} didn’t go to ${app}: ${sum.markers + sum.marks === 1 ? 'it is' : 'they are'} on ${where}.`;
}
