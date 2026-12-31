// Walkthru walk -> Survey Project, the run (KAL-594). The pure mapping lives in
// walkthruHandoff.js; this file reads the walk from the shared database and
// writes the result with Survey's own pieces, which the caller passes in so
// the steps are testable without a browser:
//
//   addPdfToProject(file, name, floor) -> document row   Survey's upload path (dedupes
//                                                 identical bytes, so sending a
//                                                 walk again reuses the document)
//   pageSizes(blob) -> (pageNumber) => {width, height, rotation} | null
//   openDoc(documentId) -> annotation doc handle  (openAnnotationDoc)
//   linkTemplate(documentId)                      (linkDocumentTemplates)
//   outlines(blob, nodes) -> Map(node -> polygon) tag outlines, for a job file
//                                                 (jobOutlines.js); optional
//
// Markers go into the document's live-editing doc, never document_annotations:
// those rows are only a mirror and are not read back. The full map (what the
// document already had plus the walk's markers) is written, so nothing the
// document already holds is removed.

import { dropLinksAway, keepLayers, keepOwnPictures, noteLayers } from './pdfOwnPictures.js';
import { shownPageSize } from './pdfShownBox.js';
import { floorCameFrom } from './jobPackage.js';
import { savesBehind } from './fewAtOnce.js';
import { WENT_ON_META, goneOn, withDevicesGone } from './wentOn.js';
import { isDrawing, isPicture, pictureToPdf } from './picturePage.js';
import {
  FILED_AS_META,
  PLOT_JOB_META,
  ARRIVED_IN_META,
  NO_PROJECT,
  SENT_AT_META,
  WALK_DEVICES_META,
  WALK_PAGES_META,
  PLAN_DRAWN_META,
  PLOT_WALK_PAGE_META,
  PLAN_FROM_META,
  SENT_TO_PLOT_META,
  SUITE_PAGE_LOCATIONS_META_KEY,
  buildPageLocationsMeta,
  buildWalkMarkers,
  copyKey,
  isWaitingMarker,
  leftOutHere,
  markerWords,
  walkMarkerIds,
  withWaitingFor,
} from './walkthruHandoff.js';
import {
  isStorageRefusal,
  pdfCacheInfoSize,
  pdfCacheStamp,
} from '../services/pdfCacheMetadata.js';
import {
  buildWalkthruPdfCacheKey,
  clearWalkthruPdfCache,
  deleteCachedPdf,
  getClientPdfCache,
  nonEmptyToken,
  readCachedPdf,
  writeCachedPdf,
} from './walkthruPdfCache.js';

export { buildWalkthruPdfCacheKey, clearWalkthruPdfCache };

const WALKTHRU_SCHEMA = 'walkthru';
const WALKTHRU_BUCKET = 'walkthrough-assets';
const WALKTHRU_DOWNLOAD_FETCH_PARAMS = { cache: 'no-store' };

function downloadWalkthruAsset(supabase, path) {
  return supabase.storage.from(WALKTHRU_BUCKET).download(path, {}, WALKTHRU_DOWNLOAD_FETCH_PARAMS);
}

/** A walk's photo (KAL-960), from the same bucket as its drawings. */
export function downloadWalkthruMedia(supabase, path) {
  return downloadWalkthruAsset(supabase, path);
}

function storageApiFor(supabase) {
  return typeof supabase?.storage?.from === 'function'
    ? supabase.storage.from(WALKTHRU_BUCKET)
    : null;
}

function canDirectFetchStorage(api) {
  return Boolean(api && typeof api.fetch === 'function' && typeof api.url === 'string');
}

function storageObjectPath(path) {
  return `${WALKTHRU_BUCKET}/${String(path || '').replace(/^\/+/, '')}`;
}

function extractHttpValidator(headers, blobSize, { requireEtag = false } = {}) {
  if (!headers || typeof headers.get !== 'function' || !(blobSize > 0)) return null;
  const etag = nonEmptyToken(headers.get('etag'));
  const lastModified = nonEmptyToken(headers.get('last-modified'));
  const rawLen = headers.get('content-length');
  const hasLen = rawLen != null && String(rawLen).trim() !== '';
  const headerLen = hasLen ? Number(rawLen) : NaN;
  if (hasLen && (!Number.isFinite(headerLen) || headerLen !== blobSize)) return null;
  if (etag) {
    return { kind: 'etag', etag, lastModified: lastModified ?? null, size: blobSize };
  }
  if (!requireEtag && lastModified && hasLen && headerLen === blobSize) {
    return { kind: 'lm', etag: null, lastModified, size: blobSize };
  }
  return null;
}

function matchesHttpValidator(headers, expected) {
  if (!headers || typeof headers.get !== 'function' || !expected) return false;
  const rawLen = headers.get('content-length');
  const hasLen = rawLen != null && String(rawLen).trim() !== '';
  const headerLen = hasLen ? Number(rawLen) : NaN;
  if (hasLen && (!Number.isFinite(headerLen) || headerLen !== expected.size)) return false;
  if (expected.kind === 'etag') {
    const etag = nonEmptyToken(headers.get('etag'));
    if (!etag || etag !== expected.etag) return false;
    if (expected.lastModified) {
      const lm = nonEmptyToken(headers.get('last-modified'));
      if (lm && lm !== expected.lastModified) return false;
    }
    return true;
  }
  if (expected.kind === 'lm') {
    const lm = nonEmptyToken(headers.get('last-modified'));
    return Boolean(lm && lm === expected.lastModified && hasLen && headerLen === expected.size);
  }
  return false;
}

async function fetchWalkthruObjectInfo(api, path) {
  if (!canDirectFetchStorage(api)) return { data: null, error: null };
  const objectPath = storageObjectPath(path);
  try {
    const response = await api.fetch(`${api.url}/object/info/${objectPath}`, {
      method: 'GET',
      headers: api.headers,
      cache: 'no-store',
    });
    if (!response?.ok) {
      let message = `HTTP ${response?.status || 0}`;
      try {
        const body = await response?.json?.();
        message = body?.message || message;
      } catch { /* no JSON body */ }
      return { data: null, error: { status: response?.status || 0, message } };
    }
    const data = await response.json();
    return { data, error: null };
  } catch (error) {
    return { data: null, error };
  }
}

async function headWalkthruObject(api, path) {
  if (!canDirectFetchStorage(api)) return { headers: null, error: null };
  const objectPath = storageObjectPath(path);
  try {
    const response = await api.fetch(`${api.url}/object/${objectPath}`, {
      method: 'HEAD',
      headers: api.headers,
      cache: 'no-store',
    });
    if (!response?.ok) {
      return {
        headers: null,
        error: { status: response?.status || 0, message: `HTTP ${response?.status || 0}` },
      };
    }
    return { headers: response.headers || null, error: null };
  } catch (error) {
    return { headers: null, error };
  }
}

async function verifyCachedEntry(api, path, cached, clientCache) {
  if (!cached || !canDirectFetchStorage(api)) return false;
  if (cached.validatorKind === 'info' && cached.infoStamp) {
    const infoRes = await fetchWalkthruObjectInfo(api, path);
    if (infoRes.error) {
      if (isStorageRefusal(infoRes.error)) deleteCachedPdf(clientCache, path);
      return false;
    }
    const freshStamp = pdfCacheStamp(infoRes.data);
    const freshSize = pdfCacheInfoSize(infoRes.data);
    if (freshStamp && freshStamp === cached.infoStamp && freshSize === cached.size) {
      return true;
    }
    deleteCachedPdf(clientCache, path);
    return false;
  }
  if (cached.validatorKind === 'http' && cached.httpValidator) {
    const headRes = await headWalkthruObject(api, path);
    if (headRes.error) {
      if (isStorageRefusal(headRes.error)) deleteCachedPdf(clientCache, path);
      return false;
    }
    if (matchesHttpValidator(headRes.headers, cached.httpValidator)) {
      return true;
    }
    deleteCachedPdf(clientCache, path);
    return false;
  }
  return false;
}

async function fetchWalkthruPdfDirect(api, path, { wantInfoStamp = false } = {}) {
  const objectPath = storageObjectPath(path);
  try {
    // Bracket the byte download with storage metadata reads BEFORE and AFTER
    // the GET so a concurrent overwrite (even of the exact same byte length
    // with no readable ETag) can never pair old bytes with new metadata.
    let beforeStamp = null;
    let beforeSize = NaN;
    if (wantInfoStamp) {
      const beforeInfoRes = await fetchWalkthruObjectInfo(api, path);
      if (!beforeInfoRes.error) {
        beforeStamp = pdfCacheStamp(beforeInfoRes.data);
        beforeSize = pdfCacheInfoSize(beforeInfoRes.data);
      }
    }

    const response = await api.fetch(`${api.url}/object/${objectPath}`, {
      method: 'GET',
      headers: api.headers,
      cache: 'no-store',
    });
    if (!response?.ok) {
      let message = `HTTP ${response?.status || 0}`;
      try {
        const body = await response?.json?.();
        message = body?.message || message;
      } catch { /* no JSON body */ }
      return { data: null, error: { status: response?.status || 0, message }, validator: null };
    }
    const blob = await response.blob();
    const size = Number(blob?.size) || 0;

    if (beforeStamp) {
      const afterInfoRes = await fetchWalkthruObjectInfo(api, path);
      const afterStamp = !afterInfoRes.error ? pdfCacheStamp(afterInfoRes.data) : null;
      const afterSize = !afterInfoRes.error ? pdfCacheInfoSize(afterInfoRes.data) : NaN;
      const stable = Boolean(
        afterStamp
        && afterStamp === beforeStamp
        && beforeSize === size
        && afterSize === size
        && size > 0,
      );
      if (stable) {
        return {
          data: blob,
          error: null,
          validator: { validatorKind: 'info', infoStamp: afterStamp, httpValidator: null },
        };
      }
      // Metadata changed (or could not be confirmed) while downloading:
      // refetch fresh bytes and do NOT cache this copy.
      const refetch = await api.fetch(`${api.url}/object/${objectPath}`, {
        method: 'GET',
        headers: api.headers,
        cache: 'no-store',
      });
      if (!refetch?.ok) {
        let message = `HTTP ${refetch?.status || 0}`;
        try {
          const body = await refetch?.json?.();
          message = body?.message || message;
        } catch { /* no JSON body */ }
        return { data: null, error: { status: refetch?.status || 0, message }, validator: null };
      }
      const freshBlob = await refetch.blob();
      return { data: freshBlob, error: null, validator: null };
    }

    let validator = null;
    if (size > 0) {
      const strongHttp = extractHttpValidator(response.headers, size, { requireEtag: true });
      if (strongHttp) {
        validator = { validatorKind: 'http', infoStamp: null, httpValidator: strongHttp };
      } else {
        const lmHttp = extractHttpValidator(response.headers, size, { requireEtag: false });
        if (lmHttp) {
          validator = { validatorKind: 'http', infoStamp: null, httpValidator: lmHttp };
        }
      }
    }
    return { data: blob, error: null, validator };
  } catch (error) {
    return { data: null, error, validator: null };
  }
}

/**
 * Fetch a Walkthru PDF with live storage revalidation before reusing any cached
 * bytes. Cached bytes are served ONLY when both the DB version token (id,
 * version, updated_at) and a live storage validator (/object/info/ stamp or
 * HEAD ETag/Last-Modified+Content-Length) match exactly. Any mismatch, error,
 * or missing validator falls back to a fresh GET with cache: 'no-store'.
 */
async function readWalkthruPdfVerified({
  supabase,
  asset,
  floor,
  clientCache,
  allowCache = true,
  hasCustomDownload = false,
  downloadAsset = null,
}) {
  const path = nonEmptyToken(asset?.storage_path);
  if (!path) return { data: null, error: { message: 'no file' }, cachedEntry: null, validator: null, dbKey: null };
  if (hasCustomDownload) {
    try {
      const res = await downloadAsset(path);
      return { data: res?.data ?? null, error: res?.error ?? null, cachedEntry: null, validator: null, dbKey: null };
    } catch (error) {
      return { data: null, error, cachedEntry: null, validator: null, dbKey: null };
    }
  }

  const api = storageApiFor(supabase);
  const direct = canDirectFetchStorage(api);
  const versionedDbKey = buildWalkthruPdfCacheKey(asset, floor);
  const assetId = nonEmptyToken(asset?.id ?? floor?.active_asset_id);
  const dbKey = versionedDbKey || (assetId ? `${path}::id=${assetId}` : null);

  if (allowCache && clientCache && direct && dbKey) {
    const cached = readCachedPdf(clientCache, path);
    if (cached) {
      if (cached.dbKey === dbKey) {
        const stillCurrent = await verifyCachedEntry(api, path, cached, clientCache);
        if (stillCurrent) {
          return { data: cached.blob, error: null, cachedEntry: cached, validator: null, dbKey };
        }
      } else {
        deleteCachedPdf(clientCache, path);
      }
    }
  }

  if (direct) {
    const fetched = await fetchWalkthruPdfDirect(api, path, {
      wantInfoStamp: Boolean(allowCache && clientCache && versionedDbKey),
    });
    return {
      data: fetched.data,
      error: fetched.error,
      cachedEntry: null,
      validator: fetched.validator,
      dbKey: allowCache && dbKey ? dbKey : null,
    };
  }

  try {
    const res = await downloadWalkthruAsset(supabase, path);
    return { data: res?.data ?? null, error: res?.error ?? null, cachedEntry: null, validator: null, dbKey: null };
  } catch (error) {
    return { data: null, error, cachedEntry: null, validator: null, dbKey: null };
  }
}

function toPdfBlob(raw, bytes) {
  if (typeof Blob === 'function' && raw instanceof Blob) return raw;
  if (typeof Blob === 'function' && bytes) return new Blob([bytes], { type: 'application/pdf' });
  if (raw && typeof raw.arrayBuffer === 'function') return raw;
  if (bytes) {
    return {
      arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      size: bytes.byteLength,
    };
  }
  return null;
}

async function countPdfPagesFromBlob(raw, getPdfLib) {
  try {
    const bytes = await toUint8Array(raw);
    if (!bytes || !bytes.byteLength) return { bytes: null, count: null };
    const { PDFDocument } = await getPdfLib();
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
    const parsed = doc.getPageCount();
    return { bytes, count: Number.isInteger(parsed) && parsed > 0 ? parsed : null };
  } catch {
    return { bytes: null, count: null };
  }
}

function walkthru(supabase) {
  return typeof supabase?.schema === 'function' ? supabase.schema(WALKTHRU_SCHEMA) : null;
}

async function rows(query, what) {
  const { data, error } = await query;
  if (error) throw new Error(`Could not read the walk's ${what}: ${error.message || error}`);
  return data || [];
}

// The database gives at most 1,000 rows an answer and says nothing of the rest, so a long list is read in parts.
const PART = 1000;
const inParts = (makeQuery) => (async () => {
  const list = [];
  for (;;) {
    const { data, error } = await makeQuery().order('id').range(list.length, list.length + PART - 1);
    if (error) return { data: null, error };
    list.push(...(data || []));
    if ((data || []).length < PART) return { data: list, error: null };
  }
})();

async function optionalRows(makeQuery, onRead = null) {
  try {
    const query = makeQuery();
    if (!query || typeof query.then !== 'function') return [];
    const { data, error } = await query;
    if (error) return [];
    if (Array.isArray(data)) onRead?.();
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

/**
 * The walks this person can open in Walkthru, newest first. A walk in
 * Walkthru's Archive (archived_at set) is left out, as Walkthru's own Home
 * leaves it out (#2486).
 */
export async function listWalks(supabase, { limit = 50 } = {}) {
  const db = walkthru(supabase);
  if (!db) return [];
  return rows(
    db.from('walkthroughs').select('id, name, address, updated_at')
      .is('deleted_at', null).is('archived_at', null)
      .order('updated_at', { ascending: false }).limit(limit),
    'list',
  );
}

async function toUint8Array(blob) {
  if (!blob) return null;
  if (blob instanceof Uint8Array) return blob;
  if (ArrayBuffer.isView(blob)) return new Uint8Array(blob.buffer, blob.byteOffset, blob.byteLength);
  if (blob instanceof ArrayBuffer) return new Uint8Array(blob);
  if (typeof blob.arrayBuffer === 'function') return new Uint8Array(await blob.arrayBuffer());
  return null;
}

/**
 * A device copied in Walkthru keeps the shared id of the one it was made from. Walkthru's own job file gives each copy
 * its own node id for one (resolveUniqueSuiteIds in walk-package.ts), and so must a walk read straight from Walkthru:
 * Plot gets the file, and its job would bring every copy in a second time (KAL-1055). The first one made keeps the id,
 * also when it stays behind: deleted (`gone`), on a hidden page, or with no Category now.
 * In a duplicated walk a node goes by the one it is a copy of (`firstOf`), made when that one was (`madeAt`).
 * @returns {string[]} the names of the deleted ones
 */
export function nameNodeCopies({ nodes, gone = [], floors = [], pageOrder = null, firstOf = new Map(), madeAt = new Map() }) {
  const hidden = new Set((Array.isArray(pageOrder) ? pageOrder : []).filter((entry) => entry?.hidden === true).map((entry) => `${entry.floorId}:${entry.pageIndex}`));
  const place = new Map(floors.map((floor, at) => [floor.id, at]));
  const travels = (node) => !node.deleted_at && node.node_type_id != null && !hidden.has(`${node.floor_id}:${node.page_index ?? 0}`);
  const made = (node) => madeAt.get(firstOf.get(node.id)) || node.created_at || '';
  const goneNames = [];
  const groups = new Map();
  for (const node of [...nodes, ...gone]) {
    // A page copied inside the duplicated walk keeps the column, but its nodes are new devices with an id of their own.
    if (firstOf.get(node.id) && node.suite_device_id !== node.id) node.copied_from = firstOf.get(node.id);
    if (node.suite_device_id) groups.set(node.suite_device_id, [...(groups.get(node.suite_device_id) || []), node]);
  }
  for (const [shared, all] of groups) {
    // Cut and pasted, a device is a new node made after the old one went: it is still that device.
    const group = all.filter((node) => !node.deleted_at || all.some((other) => !other.deleted_at && Date.parse(made(other)) <= Date.parse(node.deleted_at)));
    if (group.length < 2) {
      if (group[0]?.deleted_at) goneNames.push(shared);
      continue;
    }
    const taken = new Set();
    const list = group.map((node) => {
      const own = node.copied_from && !taken.has(node.copied_from) ? node.copied_from : node.id;
      taken.add(own);
      return { node, own, rank: [own === shared ? 0 : 1, made(node), node.page_index > 1_000_000 ? 1 : 0, travels(node) ? 0 : 1, place.get(node.floor_id) ?? 0, node.page_index ?? 0, own] };
    });
    const [first] = list.sort((a, b) => {
      const at = a.rank.findIndex((value, i) => value !== b.rank[i]);
      return at < 0 ? 0 : a.rank[at] < b.rank[at] ? -1 : 1;
    });
    for (const { node, own } of list) {
      if (node.deleted_at) goneNames.push(node === first.node ? shared : own);
      else if (node !== first.node && travels(node)) node.suite_device_id = own;
    }
  }
  return goneNames;
}

// Walkthru's own rule for a closet's name (closet-names.ts there, KAL-1010).
const CLOSET_NAME = /^(?:(?:mdf|idf)(?:\s?\/\s?(?:mdf|idf))?(?: (?:room|closet))?|(?:it|network|data|telecom|server) (?:room|closet))(?:[\s#-]*(?:\d{1,3}[a-z]?|[a-z])(?:[.-]\d{1,3}[a-z]?)?)?$/i;
/** The IT closets of a walk: Nodes with a closet's name and no Category. Survey has none, and says they stay behind. */
export const walkClosets = (nodes) => nodes.filter((node) => node.node_type_id == null && CLOSET_NAME.test(String(node.title || '').trim().replace(/\s+/g, ' '))).length;

/**
 * One walk: its floors with their current PDF, its nodes, Categories, notes,
 * media assets (photos/videos/node audio), walk recordings and page locations.
 * A PDF or a photo of a plan travels; a floor with any other file is reported, not sent.
 * Reads each PDF floor's real page count from storage when available so the
 * preview count matches the imported PDFs even for drawings without saved
 * page_order, devices, or places (#1907).
 */
export async function readWalk(supabase, walkthroughId, options = {}) {
  const db = walkthru(supabase);
  if (!db) throw new Error('This copy of Survey cannot read Walkthru walks.');
  let mediaRead = false; // a list that could not be read is not an empty one
  const [walks, floors, nodes, notes, mediaAssets, audioRecordings, pageLocations] = await Promise.all([
    // All of it: a database from before `copied_from` has no such column to name.
    rows(db.from('walkthroughs').select('*').eq('id', walkthroughId).limit(1), 'name'),
    rows(db.from('floors').select('id, name, level_index, active_asset_id, client_id, updated_at')
      .eq('walkthrough_id', walkthroughId).is('deleted_at', null).order('level_index'), 'floors'),
    rows(inParts(() => db.from('nodes').select('id, floor_id, page_index, x_pct, y_pct, node_type_id, title, suite_device_id, building, wing, floor_label, location, created_at')
      .eq('walkthrough_id', walkthroughId).is('deleted_at', null)), 'nodes'),
    optionalRows(() => inParts(() => db.from('notes').select('id, node_id, floor_id, text, updated_at')
      .eq('walkthrough_id', walkthroughId).is('deleted_at', null).order('updated_at', { ascending: true }))),
    optionalRows(() => inParts(() => db.from('media_assets').select('id, client_id, kind, node_id, floor_id, storage_path, captured_at_ms, duration_ms, created_at')
      .eq('walkthrough_id', walkthroughId).is('deleted_at', null).order('captured_at_ms', { ascending: true })), () => { mediaRead = true; }),
    optionalRows(() => db.from('audio_recordings').select('id, duration_ms, storage_path, started_at')
      .eq('walkthrough_id', walkthroughId).is('deleted_at', null).order('started_at', { ascending: false })),
    optionalRows(() => db.from('page_locations').select('floor_id, page_index, building, wing, floor_label')
      .eq('walkthrough_id', walkthroughId)),
  ]);
  if (!walks[0]) throw new Error('That walk was not found, or you cannot open it.');
  const walkNodes = (id, columns, only = (query) => query) => inParts(() => only(db.from('nodes').select(columns).eq('walkthrough_id', id)));
  // A device named after another node may be a copy of one that is gone.
  const named = Boolean(walks[0].copied_from) || nodes.some((node) => node.suite_device_id && node.suite_device_id !== node.id);
  const [firstFloors, firstNodes, goneHere, everyFirst] = await Promise.all([
    walks[0].copied_from ? optionalRows(() => db.from('floors').select('id, copied_from').eq('walkthrough_id', walkthroughId).not('copied_from', 'is', null)) : [],
    walks[0].copied_from ? optionalRows(() => walkNodes(walkthroughId, 'id, copied_from', (query) => query.not('copied_from', 'is', null))) : [],
    named ? optionalRows(() => walkNodes(walkthroughId, 'id, suite_device_id, created_at, deleted_at', (query) => query.not('deleted_at', 'is', null))) : [],
    named && walks[0].copied_from ? optionalRows(() => walkNodes(walks[0].copied_from, 'id, suite_device_id, created_at, deleted_at')) : [],
  ]);
  for (const { id, copied_from: from } of firstFloors) Object.assign(floors.find((floor) => floor.id === id) || {}, { copied_from: from });
  const firstOf = new Map(firstNodes.map((n) => [n.id, n.copied_from]));
  const copied = new Set(firstOf.values());
  const goneNames = nameNodeCopies({
    nodes, floors, pageOrder: walks[0].page_order, firstOf, madeAt: new Map(everyFirst.map((n) => [n.id, n.created_at])),
    // Those deleted here, and those the first walk lost before it was duplicated.
    gone: [...goneHere, ...everyFirst.filter((n) => n.deleted_at && !copied.has(n.id))],
  });
  const assetIds = floors.map((f) => f.active_asset_id).filter(Boolean);
  const typeIds = [...new Set(nodes.map((n) => n.node_type_id).filter(Boolean))];
  const [assets, nodeTypes] = await Promise.all([
    assetIds.length
      ? rows(db.from('floor_assets').select('id, format, storage_path, original_filename, version').in('id', assetIds), 'drawings')
      : [],
    typeIds.length
      ? rows(db.from('node_types').select('*').in('id', typeIds), 'Categories')
      : [],
  ]);

  const walkPageOrder = Array.isArray(walks[0].page_order) ? walks[0].page_order : [];
  const assetById = new Map(assets.map((a) => [a.id, a]));
  const hasCustomDownload = typeof options?.download === 'function';
  const downloadAsset = hasCustomDownload
    ? options.download
    : (typeof supabase?.storage?.from === 'function'
        ? (path) => downloadWalkthruAsset(supabase, path)
        : null);
  const loadPdfLib = typeof options?.loadPdfLib === 'function'
    ? options.loadPdfLib
    : () => import('pdf-lib');
  const clientCache = hasCustomDownload ? null : getClientPdfCache(supabase);

  // Skip downloading a PDF only when a real page_count is already known on the
  // floor/asset row (so partial saved page_order entries never hide unlisted
  // trailing source pages from the preview, #1907). Otherwise read the PDF
  // (reusing storage-revalidated in-memory bytes when available, and counting
  // pages from cached bytes if the cache entry lacked a count).
  const pendingDownloads = new Map();
  for (const floor of floors) {
    const asset = assetById.get(floor.active_asset_id);
    if (!asset?.id || !asset?.storage_path) continue;
    if (String(asset.format || '').toLowerCase() !== 'pdf') continue;
    const existingCount = Number(floor.page_count ?? floor.pageCount ?? asset.page_count ?? asset.pageCount);
    if (Number.isInteger(existingCount) && existingCount > 0) continue;
    const dedupeKey = `${asset.storage_path}::${asset.id}`;
    if (!pendingDownloads.has(dedupeKey)) {
      pendingDownloads.set(dedupeKey, { asset, floor });
    }
  }

  // A plan that is a photo is one page.
  const pageCountByAssetId = new Map(assets.filter(isPicture).map((asset) => [asset.id, 1]));
  if (downloadAsset && pendingDownloads.size > 0) {
    let pdfLibPromise = null;
    const getPdfLib = () => {
      if (!pdfLibPromise) pdfLibPromise = loadPdfLib();
      return pdfLibPromise;
    };
    await Promise.all([...pendingDownloads.values()].map(async ({ asset, floor }) => {
      try {
        const res = await readWalkthruPdfVerified({
          supabase,
          asset,
          floor,
          clientCache,
          allowCache: true,
          hasCustomDownload,
          downloadAsset,
        });
        if (res.cachedEntry) {
          if (Number.isInteger(res.cachedEntry.pageCount) && res.cachedEntry.pageCount > 0) {
            pageCountByAssetId.set(asset.id, res.cachedEntry.pageCount);
            return;
          }
          const { count } = await countPdfPagesFromBlob(res.cachedEntry.blob, getPdfLib);
          if (count != null) {
            res.cachedEntry.pageCount = count;
            pageCountByAssetId.set(asset.id, count);
          }
          return;
        }
        if (res.error) return;
        const raw = res.data ?? null;
        const { bytes, count } = await countPdfPagesFromBlob(raw, getPdfLib);
        if (count != null) {
          pageCountByAssetId.set(asset.id, count);
          const blob = toPdfBlob(raw, bytes);
          if (clientCache && res.validator && res.dbKey && blob) {
            writeCachedPdf(clientCache, asset.storage_path, {
              blob,
              pageCount: count,
              size: bytes.byteLength,
              dbKey: res.dbKey,
              ...res.validator,
            });
          }
        }
      } catch {
        // Best-effort: leave page_count unset if storage or PDF parsing fails.
      }
    }));
  }

  return {
    walk: { id: walks[0].id, name: walks[0].name, page_order: walks[0].page_order, ...(walks[0].copied_from ? { copiedFrom: walks[0].copied_from, gone: goneNames } : {}) },
    pageOrder: walkPageOrder,
    nodeTypes,
    notes,
    mediaAssets,
    mediaRead,
    audioRecordings,
    pageLocations,
    ...(walkClosets(nodes) ? { extras: { closets: walkClosets(nodes) } } : {}),
    floors: floors.map((floor) => {
      const rawAsset = assetById.get(floor.active_asset_id) || null;
      const pdfPageCount = rawAsset ? (pageCountByAssetId.get(rawAsset.id) ?? null) : null;
      const asset = rawAsset && pdfPageCount != null
        ? { ...rawAsset, page_count: pdfPageCount }
        : rawAsset;
      return {
        ...floor,
        ...(pdfPageCount != null ? { page_count: pdfPageCount } : {}),
        ...(pdfPageCount === 1 && floorCameFrom(floor.client_id) ? { cameFrom: floorCameFrom(floor.client_id) } : {}),
        asset,
        nodes: nodes.filter((n) => n.floor_id === floor.id),
        pageLocations: pageLocations.filter((loc) => loc.floor_id === floor.id),
      };
    }),
  };
}

/** The walk's own id for a page of a floor's plan, by its number in the PDF that goes out. `pageIndexes`: see applyWalkFloorPageOrder. */
export const walkPageId = (floor, page, pageIndexes) => (floor.nativeIds ? floor.nativeIds[page - 1] : `${floor.copied_from || floor.id}:${pageIndexes ? pageIndexes[page - 1] : page - 1}`);

/**
 * The walk's own id for each page of a drawing here, by its page number here. It is the id Walkthru's job file
 * gives the page, so Plot knows a page it has from the same walk (KAL-1055).
 */
function walkPagesOf(floor, part, pageIndexes) {
  const count = floor.nativeIds?.length || pageIndexes?.length || (isPicture(floor.asset) ? 1 : Number(floor.page_count ?? floor.asset?.page_count) || 0);
  const pages = part.pages || Array.from({ length: count }, (_, index) => [index + 1, index + 1]);
  const ids = pages.map(([from, to]) => [to, walkPageId(floor, from, pageIndexes)]).filter(([, id]) => id);
  return ids.length ? Object.fromEntries(ids) : null;
}

/** The file name a walk's (or job's) drawing takes in the Project. */
export function pdfName(walkName, floor, floorCount) {
  const base = String(walkName || 'Walkthru walk').trim();
  // Survey's own job file names a drawing by its file, which it keeps.
  if (/\.pdf$/i.test(floor?.name || '')) return floor.name;
  const name = floorCount > 1 && floor.name && floor.name !== base ? `${base} - ${floor.name}` : base;
  return /\.pdf$/i.test(name) ? name : `${name}.pdf`;
}

function parsePageIndex(value) {
  if (value == null || value === '') return null;
  const idx = Number(value);
  return Number.isInteger(idx) && idx >= 0 ? idx : null;
}

/**
 * The turn (/Rotate) saved in the PDF for each page of a live walk. Walkthru
 * saves a Node counted from the page with no turn, as Survey reads it, but a
 * drawn mark from the page as it shows. On a sheet saved sideways the marks
 * would land in the wrong place without it (KAL-1000).
 */
async function savedTurns({ blob, floorId, assetId, pageOrder, plainPdf = async (bytes) => bytes, loadPdfLib = () => import('pdf-lib') }) {
  let turns = [];
  try {
    const { PDFDocument } = await loadPdfLib();
    const doc = await PDFDocument.load(await plainPdf(new Uint8Array(await blob.arrayBuffer())), { ignoreEncryption: true, updateMetadata: false });
    turns = doc.getPages().map((page) => page.getRotation()?.angle || 0);
  } catch {
    // A PDF that can't be read here is taken as saved upright.
  }
  const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
  const added = (Array.isArray(pageOrder) ? pageOrder : []).filter((entry) => entry && same(entry.floorId, floorId)
    && (!assetId || !entry.assetId || same(entry.assetId, assetId)));
  return (pageIndex) => {
    if (pageIndex < turns.length) return turns[pageIndex] || 0;
    const entry = added.find((each) => parsePageIndex(each.pageIndex) === pageIndex);
    return entry && entry.blank !== true && Number.isInteger(entry.sourcePageIndex) ? turns[entry.sourcePageIndex] || 0 : 0;
  };
}

/**
 * Apply Walkthru's per-floor page order (`walkthroughs.page_order`) — blank
 * pages, hidden pages, reorders, copies, and page rotations — to the floor's
 * PDF before Survey imports it, remapping each node's `page_index` and
 * `pageLocations` to its 0-based index in the assembled PDF (#1755, #1875,
 * #1906, #1907). Hidden pages' locations are dropped so they cannot collide
 * with shifted visible pages. Returns `{ blob, nodes, pageLocations }`, and
 * `pageIndexes`, the walk's index of each page, when the pages changed;
 * unchanged when the floor's page order matches the original PDF.
 */
export async function applyWalkFloorPageOrder({
  blob,
  floorId,
  assetId = null,
  pageOrder = null,
  nodes = [],
  pageLocations = [],
  // Takes the lock off a PDF its maker locked against changes: its pages copy scrambled with it on.
  plainPdf = async (bytes) => bytes,
  loadPdfLib = () => import('pdf-lib'),
}) {
  const rawOrder = Array.isArray(pageOrder) ? pageOrder : [];
  if (!rawOrder.length || !floorId) return { blob, nodes, pageLocations };
  const normFloor = String(floorId).toLowerCase();
  const normAsset = assetId ? String(assetId).toLowerCase() : null;
  const floorEntries = rawOrder.filter((entry) => (
    entry
    && typeof entry === 'object'
    && String(entry.floorId || '').toLowerCase() === normFloor
    && (!normAsset || !entry.assetId || String(entry.assetId).toLowerCase() === normAsset)
  ));
  if (!floorEntries.length) return { blob, nodes, pageLocations };

  const hiddenPageIndices = new Set();
  for (const entry of floorEntries) {
    if (entry.hidden === true) {
      const idx = parsePageIndex(entry.pageIndex);
      if (idx !== null) hiddenPageIndices.add(idx);
    }
  }
  const hasVisibleBlank = floorEntries.some((entry) => entry.blank === true && entry.hidden !== true);
  const hasHiddenSource = floorEntries.some((entry) => entry.hidden === true && entry.blank !== true);
  const hasPageRotation = floorEntries.some((entry) => entry.hidden !== true && (((Number(entry.rotation) || 0) % 360) !== 0));
  const visibleSourceEntries = floorEntries.filter((entry) => entry.hidden !== true && entry.blank !== true);
  const hasReorderOrCopy = visibleSourceEntries.some((entry, pos) => {
    const idx = parsePageIndex(entry.pageIndex);
    const srcIdx = Number.isInteger(entry.sourcePageIndex) ? entry.sourcePageIndex : idx;
    return idx === null || idx !== pos || srcIdx !== pos;
  });
  const needsPdfRebuild = hasVisibleBlank || hasHiddenSource || hasPageRotation || hasReorderOrCopy;
  if (!needsPdfRebuild) {
    if (!hiddenPageIndices.size) return { blob, nodes, pageLocations };
    const filteredNodes = (nodes || []).map((node) => {
      if (!node || typeof node !== 'object') return node;
      const idx = parsePageIndex(node.page_index);
      return idx !== null && hiddenPageIndices.has(idx) ? { ...node, page_index: null } : node;
    });
    const filteredLocations = (pageLocations || []).filter((loc) => {
      if (!loc || typeof loc !== 'object') return false;
      const idx = parsePageIndex(loc.page_index ?? loc.pageIndex);
      return idx !== null && !hiddenPageIndices.has(idx);
    });
    return { blob, nodes: filteredNodes, pageLocations: filteredLocations };
  }

  const pdfLib = await loadPdfLib();
  const { PDFDocument, degrees } = pdfLib;
  const srcBytes = await plainPdf(new Uint8Array(await blob.arrayBuffer()));
  const srcDoc = await PDFDocument.load(srcBytes, { ignoreEncryption: true });
  const sourceCount = srcDoc.getPageCount();
  if (sourceCount <= 0) return { blob, nodes, pageLocations };

  const listedSource = new Set();
  const hiddenSource = new Set();
  const plan = [];
  for (const entry of floorEntries) {
    const idx = parsePageIndex(entry.pageIndex);
    if (idx === null) continue;
    if (entry.hidden === true) {
      if (entry.blank !== true && idx < sourceCount) hiddenSource.add(idx);
      continue;
    }
    if (entry.blank === true) {
      const srcIdx = Number.isInteger(entry.sourcePageIndex) ? entry.sourcePageIndex : 0;
      plan.push({
        kind: 'blank',
        pageIndex: idx,
        sourcePageIndex: Math.min(Math.max(0, srcIdx), sourceCount - 1),
        widthPt: Number(entry.widthPt) > 0 ? Number(entry.widthPt) : null,
        heightPt: Number(entry.heightPt) > 0 ? Number(entry.heightPt) : null,
        rotation: Number(entry.rotation) || 0,
      });
    } else {
      const srcIdx = Number.isInteger(entry.sourcePageIndex) ? entry.sourcePageIndex : idx;
      if (srcIdx < 0 || srcIdx >= sourceCount) continue;
      if (idx < sourceCount) listedSource.add(idx);
      plan.push({
        kind: 'source',
        pageIndex: idx,
        sourcePageIndex: srcIdx,
        rotation: Number(entry.rotation) || 0,
      });
    }
  }
  for (let i = 0; i < sourceCount; i += 1) {
    if (!listedSource.has(i) && !hiddenSource.has(i)) {
      plan.push({ kind: 'source', pageIndex: i, sourcePageIndex: i, rotation: 0 });
    }
  }
  if (!plan.length) return { blob, nodes, pageLocations };

  // No creation or change dates: the same walk must give the same bytes each
  // send, so the document dedupe (content_sha256) reuses the first copy (#2316).
  const outDoc = await PDFDocument.create({ updateMetadata: false });
  // All pages in one copy: page by page, what they share went in once a page.
  const wanted = [...new Set(plan.filter((item) => item.kind === 'source').map((item) => item.sourcePageIndex))];
  const kept = wanted.map((index) => srcDoc.getPage(index));
  for (const page of kept) {
    keepOwnPictures(pdfLib, srcDoc, page);
    dropLinksAway(pdfLib, srcDoc, page, kept);
  }
  noteLayers(pdfLib, srcDoc);
  const ready = new Map((await outDoc.copyPages(srcDoc, wanted)).map((page, at) => [wanted[at], page]));
  const pageIndexMap = new Map();
  for (const item of plan) {
    let addedPage;
    if (item.kind === 'blank') {
      let width = item.widthPt;
      let height = item.heightPt;
      if (!(width > 0 && height > 0)) {
        // As Walkthru shows it: the size of the page it was added next to.
        const size = shownPageSize(srcDoc.getPage(item.sourcePageIndex));
        width = size.width || 612;
        height = size.height || 792;
      }
      addedPage = outDoc.addPage([width, height]);
    } else {
      const copied = ready.get(item.sourcePageIndex) ?? (await outDoc.copyPages(srcDoc, [item.sourcePageIndex]))[0];
      ready.delete(item.sourcePageIndex);
      addedPage = outDoc.addPage(copied);
    }
    if (item.rotation && typeof degrees === 'function') {
      const baseRot = addedPage.getRotation?.()?.angle || 0;
      addedPage.setRotation(degrees((baseRot + item.rotation) % 360));
    }
    pageIndexMap.set(item.pageIndex, outDoc.getPageCount() - 1);
  }

  keepLayers(pdfLib, outDoc);
  const outBytes = await outDoc.save();
  const outBlob = typeof Blob === 'function'
    ? new Blob([outBytes], { type: 'application/pdf' })
    : { arrayBuffer: async () => outBytes.buffer.slice(outBytes.byteOffset, outBytes.byteOffset + outBytes.byteLength), size: outBytes.byteLength };
  const remappedNodes = (nodes || []).map((node) => {
    if (!node || typeof node !== 'object') return node;
    const idx = parsePageIndex(node.page_index);
    if (idx === null) return node;
    const mapped = pageIndexMap.get(idx);
    return mapped === undefined ? { ...node, page_index: null } : { ...node, page_index: mapped };
  });
  const remappedPageLocations = [];
  for (const loc of pageLocations || []) {
    if (!loc || typeof loc !== 'object') continue;
    const idx = parsePageIndex(loc.page_index ?? loc.pageIndex);
    if (idx === null) continue;
    const mapped = pageIndexMap.get(idx);
    if (mapped === undefined) continue;
    remappedPageLocations.push({
      ...loc,
      page_index: mapped,
      ...(Object.prototype.hasOwnProperty.call(loc, 'pageIndex') ? { pageIndex: mapped } : {}),
    });
  }
  return { blob: outBlob, nodes: remappedNodes, pageLocations: remappedPageLocations, pageIndexes: [...pageIndexMap].sort((a, b) => a[1] - b[1]).map(([index]) => index) };
}

/**
 * The file for one drawing of a walk or job. Two of them can be the very same PDF: a copied page, or the plan every
 * floor of a building has. A Project keeps one document for the same bytes, so the second would land on the first with
 * all its devices (KAL-1055). It gets a note after its last line, always the same one for the second, the third.
 * @param {Map<string, string>} taken  hash -> the document another drawing of this walk or job already is
 */
async function fileOfItsOwn(blob, taken, documentId) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  for (let copy = 1; ; copy += 1) {
    const note = copy > 1 ? new TextEncoder().encode(`\n%KalVoe copy ${copy}\n`) : new Uint8Array();
    const out = new Uint8Array(bytes.length + note.length);
    out.set(bytes);
    out.set(note, bytes.length);
    const sha = [...new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', out))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    if (!taken.has(sha) || taken.get(sha) === documentId) return { blob: copy > 1 ? new Blob([out], { type: 'application/pdf' }) : blob, sha };
  }
}

async function refreshWalkAssets(supabase, walk) {
  const db = walkthru(supabase);
  const walkthroughId = walk?.walk?.id;
  if (!db || !walkthroughId) return null;
  const [freshWalks, freshFloors] = await Promise.all([
    optionalRows(() => db.from('walkthroughs')
      .select('id, page_order')
      .eq('id', walkthroughId)
      .limit(1)),
    optionalRows(() => db.from('floors')
      .select('id, active_asset_id, updated_at')
      .eq('walkthrough_id', walkthroughId)
      .is('deleted_at', null)),
  ]);
  if (!freshWalks.length && !freshFloors.length) return null;
  const floorById = new Map(freshFloors.map((f) => [f.id, f]));
  const floorAssetIdByFloorId = new Map(freshFloors.map((f) => [f.id, f.active_asset_id]));
  const assetIds = [...new Set(freshFloors.map((f) => f.active_asset_id).filter(Boolean))];
  const freshAssets = assetIds.length
    ? await optionalRows(() => db.from('floor_assets')
        .select('id, format, storage_path, original_filename, version')
        .in('id', assetIds))
    : [];
  const assetById = new Map(freshAssets.map((a) => [a.id, a]));
  const pageOrder = Array.isArray(freshWalks[0]?.page_order) ? freshWalks[0].page_order : null;
  return { floorById, floorAssetIdByFloorId, assetById, pageOrder };
}

/**
 * The job's devices this file got, by shared id: [Tag, page, ...the job's own ids for it]. There are several of those
 * when it was copied on one page. One that was here before stays listed while the job has it, so a device deleted in
 * Survey is known from one that never came in (KAL-1055).
 */
function jobDevices({ before, nodes, markers, jobIds, jobNodes }) {
  const here = new Set(Object.values(markers || {}).map((marker) => marker?.suiteId));
  const devices = {};
  for (const [suiteId, [tag, page, ...ids]] of Object.entries(before || {})) {
    const still = ids.filter((id) => jobNodes.has(id));
    if (jobIds.has(suiteId) && (still.length || !ids.length)) devices[suiteId] = [tag, page, ...still];
  }
  for (const node of nodes) {
    const suiteId = node?.suite_device_id;
    if (!suiteId || !here.has(suiteId)) continue;
    const ids = new Set([...(devices[suiteId] || []).slice(2), ...(node.id ? [String(node.id)] : [])]);
    devices[suiteId] = [node.title || '', node.origin_page_id || '', ...ids];
  }
  return Object.keys(devices).length ? { devices } : {};
}

const noteWords = (marker) => (typeof marker?.note === 'string' ? marker.note : marker?.note?.text || '');
const noteMedia = (marker) => (Array.isArray(marker?.note?.media) ? marker.note.media : []);

/** True when somebody filled in something on this marker that the other one does not have. */
export function hasMoreThan(marker, other) {
  const base = marker?.suiteWalkBaseline || {};
  const answered = Object.entries(marker?.checklistResponses || {}).some(([id, { selection } = {}]) => selection != null
    && selection !== other?.checklistResponses?.[id]?.selection && selection !== base.answers?.[id]);
  const noted = noteWords(marker) && noteWords(marker) !== noteWords(other) && noteWords(marker) !== (base.note || '');
  const has = new Set(noteMedia(other).map((item) => item?.id));
  return Boolean(answered || noted || noteMedia(marker).some((item) => !item?.sourceId && !has.has(item?.id)));
}

/**
 * A device on its new sheet, with what somebody filled in on the old one since: `before` is the old one as it was when its
 * answers were taken along, so what differs from it is newer. Without `before` only what the new one lacks comes in.
 */
export function withMoreFrom(marker, old, before = null) {
  const checklistResponses = { ...marker.checklistResponses };
  for (const [id, answer] of Object.entries(old.checklistResponses || {})) {
    const newer = before && JSON.stringify(answer) !== JSON.stringify(before.checklistResponses?.[id]);
    if (newer || (answer?.selection != null && checklistResponses[id]?.selection == null)) checklistResponses[id] = answer;
  }
  const words = noteWords(old);
  const newWords = before ? words !== noteWords(before) : words && !noteWords(marker);
  const has = new Set([...noteMedia(marker), ...noteMedia(before)].map((item) => item?.id));
  const media = noteMedia(old).filter((item) => !item?.sourceId && !has.has(item?.id));
  const note = newWords && typeof marker.note !== 'object' && !media.length ? words : newWords || media.length
    ? { ...(typeof marker.note === 'object' ? marker.note : {}), text: newWords ? words : noteWords(marker), ...(media.length || noteMedia(marker).length ? { media: [...noteMedia(marker), ...media] } : {}) }
    : marker.note;
  return { ...marker, checklistResponses, ...(note === undefined ? {} : { note }) };
}

/** Drawings filled in at the same time. Each is a whole document in memory, so few. */
const DRAWINGS_AT_ONCE = 4;

/**
 * Send one walk into one Survey Project.
 * @returns {Promise<{documents: Array<{floorId:string, documentId:string, added:number, updated:number}>,
 *   added:number, updated:number, defaultNodes:number, unplaced:number,
 *   notInModule:Array<{nodeTypeId:string,name:string,count:number}>, skippedFloors:Array<{floorId:string,name:string,reason:string}>}>}
 */
export async function sendWalkToProject({ openDoc, ...input }) {
  const saves = savesBehind(DRAWINGS_AT_ONCE);
  try {
    // A drawing that is still being saved opens once it is.
    return await sendDrawings({ ...input, saves, openNow: openDoc, openDoc: async (id) => { await saves.of(id); return openDoc(id); } });
  } finally {
    await saves.all();
  }
}

async function sendDrawings({
  saves, openNow, supabase, walk, template, moduleId, categoryFor, entityId = null,
  addPdfToProject, pageSizes, openDoc, linkTemplate = null, newId, outlines = null,
  onProgress = null,
  // The Project these drawings go in, kept on each one.
  projectId = null,
  download = null,
  importMarkups = null,
  // linkPages({drawings, openDoc, jobId}): a link to a page that is in another file here goes to that file (pageLinks.js).
  linkPages = null,
  // movePlan({handle, plotPages, pageSize, jobId}): what is on the file here follows the plan to its spot on Plot's sheet (planMove.js).
  movePlan = null,
  // takePage({floor, handle, documentId, plotPages, pageSize}): the same for a page of a many-page walk file, which goes to its sheet's own file.
  takePage = null,
  // drawnMarks({floor, blob, nodes, turnOf, pagesOf}): a live walk's drawing with its
  // redactions cut out, and the marks drawn on it (walkDrawnMarks.js).
  drawnMarks = null,
  // fillForm({assetId, blob}): the drawing with what people typed into its form boxes (walkFormAnswers.js).
  fillForm = null,
  // Which file and page in the Project each drawing already is (walkSheets.js).
  place = null,
  // Devices with no Category in the Template come in and wait for one.
  keepWaiting = false,
  // attachMedia({documentId, markers, wentToPlot}) puts a job file's photos, videos and voice notes on their markers.
  attachMedia = null,
  // Categories that are in no Template any more: their devices wait again.
  goneCategories = null,
  // Categories this person can't see: their devices are left as they are, and counted as waiting.
  unseenCategories = null,
  // Shared ids of the walk's or job's devices that were deleted here (walkSheets.js deletedJobDevices): they stay out.
  deletedHere = null,
  // Where each of its devices is now, by shared id (walkSheets.js deviceHomes): one that
  // went to another sheet takes its answers, photos and notes along.
  homes = null,
  // The version this send put in a drawing's place, else the id itself.
  newestOf = (id) => id,
  // renameDocument(document, name): a drawing the walk only has another name for now. True once it has it.
  renameDocument = null,
  // The files its other drawings already are here, by the hash of their bytes (walkSheets.js bytesTaken).
  taken = null,
  // The Categories that only got a new name since it last came (categoryChange.js categoryRenames).
  renames = null,
  plainPdf = undefined,
  now = new Date().toISOString(),
}) {
  const hasCustomDownload = typeof download === 'function';
  const downloadAsset = hasCustomDownload
    ? download
    : (path) => downloadWalkthruAsset(supabase, path);
  const clientCache = hasCustomDownload ? null : getClientPdfCache(supabase);
  const jobIds = new Set((walk?.floors || []).flatMap((floor) => (floor?.nodes || []).map((node) => node?.suite_device_id)));
  const jobNodes = new Set((walk?.floors || []).flatMap((floor) => (floor?.nodes || []).map((node) => String(node?.id ?? ''))));
  const totals = {
    documents: [], added: 0, updated: 0, defaultNodes: 0, unplaced: 0, marks: 0, marksChanged: 0, markIds: [], scales: 0, answersLeft: 0, unchanged: 0, otherCategory: [],
    notInModule: [], skippedFloors: [],
    ...(keepWaiting ? { waiting: 0 } : {}),
  };
  const missing = new Map();
  const takenBytes = new Map(taken || []);
  const floors = walk.floors || [];
  const timesIn = new Map();
  for (const node of homes?.size ? floors.flatMap((floor) => floor?.nodes || []) : []) timesIn.set(node?.suite_device_id, (timesIn.get(node?.suite_device_id) || 0) + 1);
  // Where a device is: the marker it made, else, when it is in the job once, the only one with its shared id.
  const homeOf = (node) => {
    const suiteId = node?.suite_device_id;
    const own = [homes?.get(copyKey(suiteId, node?.id)), homes?.get(suiteId)].find((home) => home && node?.id && home.marker.suiteWalkBaseline?.from === node.id);
    return own || (timesIn.get(suiteId) === 1 ? homes?.get(suiteId) : null) || null;
  };
  const isHome = (home, marker) => marker?.suiteId === home.marker.suiteId
    && (!home.marker.suiteWalkBaseline?.from || !marker.suiteWalkBaseline?.from || marker.suiteWalkBaseline.from === home.marker.suiteWalkBaseline.from);
  // Devices now on another sheet: where they were, and which file holds that drawing now.
  const movedFrom = new Set();
  const deletedNow = new Set();
  // A send that was cut off can leave a device on both sheets: which drawings of this send have each marker, and where the job has it now (KAL-1055).
  const markerIn = new Map();
  const landedIn = new Map();
  const nowIn = (index, key, documentId, marker) => index.set(key, new Map([...(index.get(key) || []), [documentId, marker]]));
  // Which file and page each page of the job is now, and the links that go to another one.
  const pageHomes = new Map();
  const renumbered = new Map();
  const awayLinks = [];
  const leftIn = new Map();
  const refreshed = await refreshWalkAssets(supabase, walk);
  const walkPageOrder = refreshed?.pageOrder
    ?? (Array.isArray(walk.pageOrder)
      ? walk.pageOrder
      : (Array.isArray(walk.walk?.page_order) ? walk.walk.page_order : []));
  const walkNotes = Array.isArray(walk.notes) ? walk.notes : [];
  const walkMediaAssets = Array.isArray(walk.mediaAssets ?? walk.media_assets)
    ? (walk.mediaAssets ?? walk.media_assets)
    : [];
  const walkPageLocations = Array.isArray(walk.pageLocations) ? walk.pageLocations : [];
  let firstDownloadError = null;
  const countSkippedNodes = (floor) => {
    // Its Category nodes are still counted, so the totals add up.
    for (const node of floor.nodes || []) {
      if (node.node_type_id == null) totals.defaultNodes += 1;
      else totals.unplaced += 1;
    }
  };

  const totalFloors = floors.length;
  let processedFloors = 0;
  for (let floor of floors) {
    saves.check();
    processedFloors += 1;
    const refreshedFloor = refreshed?.floorById?.get(floor.id) || null;
    const refreshedAssetId = refreshedFloor ? refreshedFloor.active_asset_id : undefined;
    const hasConfirmedAsset = Boolean(
      refreshedFloor
      && refreshedAssetId != null
      && refreshed.assetById.has(refreshedAssetId),
    );
    const asset = hasConfirmedAsset
      ? refreshed.assetById.get(refreshedAssetId)
      : (refreshedAssetId === null ? null : floor.asset);
    if (!isDrawing(asset)) {
      totals.skippedFloors.push({ floorId: floor.id, name: floor.name, reason: asset ? 'not a PDF' : 'no drawing' });
      countSkippedNodes(floor);
      continue;
    }

    // Reuse cached bytes ONLY after refreshWalkAssets confirmed the current DB
    // asset metadata AND a live storage revalidation (/object/info/ or HEAD)
    // confirmed the stored object at this path has not changed.
    const fetched = await readWalkthruPdfVerified({
      supabase,
      asset,
      floor: refreshedFloor || floor,
      clientCache,
      allowCache: hasConfirmedAsset,
      hasCustomDownload,
      downloadAsset,
    });
    let blob = fetched.data ?? null;
    const downloadError = fetched.error ?? null;
    if (!downloadError && blob && !fetched.cachedEntry && clientCache && hasConfirmedAsset && fetched.validator && fetched.dbKey) {
      writeCachedPdf(clientCache, asset.storage_path, {
        blob,
        pageCount: null,
        size: Number(blob?.size ?? blob?.byteLength) || 0,
        dbKey: fetched.dbKey,
        ...fetched.validator,
      });
    }
    if (downloadError || !blob) {
      const detail = downloadError?.message || (typeof downloadError === 'string' && downloadError) || 'no file';
      if (!firstDownloadError) firstDownloadError = new Error(`Could not download "${floor.name}": ${detail}`);
      totals.skippedFloors.push({ floorId: floor.id, name: floor.name, reason: `could not download: ${detail}` });
      countSkippedNodes(floor);
      continue;
    }
    if (isPicture(asset)) blob = await pictureToPdf(blob, asset.format);
    if (!blob) {
      totals.skippedFloors.push({ floorId: floor.id, name: floor.name, reason: 'not a PDF' });
      countSkippedNodes(floor);
      continue;
    }
    const rawFloorLocations = Array.isArray(floor.pageLocations)
      ? floor.pageLocations
      : walkPageLocations.filter((loc) => loc?.floor_id === floor.id);
    const assetId = asset.id ?? floor.active_asset_id ?? null;
    if (fillForm && !hasCustomDownload) blob = await fillForm({ assetId, blob });
    const marks = (!hasCustomDownload && drawnMarks?.rowsOf(floor.id)) || [];
    const ordered = await applyWalkFloorPageOrder({
      blob,
      floorId: floor.id,
      assetId,
      pageOrder: walkPageOrder,
      nodes: marks.length ? [...(floor.nodes || []), ...marks] : floor.nodes,
      pageLocations: rawFloorLocations,
      plainPdf,
    });
    const isMark = (row) => row?.stroke !== undefined;
    const prepared = { ...ordered, nodes: ordered.nodes.filter((row) => !isMark(row)) };
    if (marks.length) {
      const turnOf = await savedTurns({ blob, floorId: floor.id, assetId, pageOrder: walkPageOrder, plainPdf });
      const drawn = await drawnMarks.place({
        floorId: floor.id, blob: ordered.blob, rows: ordered.nodes.filter(isMark), before: marks, turnOf,
      });
      prepared.blob = drawn.blob;
      floor = { ...floor, markups: drawn.markups };
      for (const [page, pageNumber] of drawn.pageNumbers || []) renumbered.set(page, { floorId: floor.id, pageNumber });
    }
    const whole = {
      name: pdfName(walk.walk?.name, floor, floors.length),
      blob: prepared.blob, nodes: prepared.nodes || [], pageLocations: prepared.pageLocations || [],
    };
    const parts = place ? await place({ floor, ...whole, pageIndexes: ordered.pageIndexes }) : [whole];
    for (const part of parts) {
      const markups = part.markups || floor.markups;
      // The walk's own list too: a mark left to Plot's sheet is not put on it, and is still in the walk.
      for (const { mark } of [...(floor.markups || []), ...(markups || [])]) if (mark?.id) totals.markIds.push(mark.id);
      const { name, nodes: floorNodes, pageLocations: floorPageLocations } = part;
      const { blob: floorBlob, sha } = part.same ? { blob: part.blob, sha: part.document.content_sha256 } : await fileOfItsOwn(part.blob, takenBytes, part.document?.id);
      const pageLocationsMeta = buildPageLocationsMeta(floorPageLocations);
      const hasPageLocations = Object.keys(pageLocationsMeta).length > 0;
      const file = typeof File === 'function' ? new File([floorBlob], name, { type: 'application/pdf' }) : floorBlob;
      const hasNodes = floorNodes.length > 0;
      const hasMarkups = Boolean(importMarkups && markups?.length);
      const plotPages = walk.walk?.id && Array.isArray(floor.plotPages) ? floor.plotPages : [];
      const ofWalk = (!walk.source || walk.source === 'Walkthru') && walk.walk?.id && !plotPages.length && !part.document?.plotJob && floor.cameFrom?.app !== 'survey' ? walkPagesOf(floor, part, ordered.pageIndexes) : null;
      const pageSize = hasNodes || hasMarkups || plotPages.length ? await pageSizes(floorBlob) : null;
      let outlineFor = null;
      if (hasNodes && outlines) {
        try {
          const found = await outlines(floorBlob, floorNodes);
          if (found?.size) outlineFor = (node) => found.get(node) || null;
        } catch (outlineError) {
          // No outlines: the devices land as dots.
          console.warn('[suite] could not read tag outlines', outlineError);
        }
      }
      // Nothing new is drawn, but the walk calls it something else. Where it can't be renamed, it keeps saying the name it came with, or it would look like a name the crew gave it.
      const newName = part.same && part.document.filedAs && part.filedAs && part.filedAs !== part.document.filedAs ? part.filedAs : null;
      const oldName = newName && !await renameDocument?.(part.document, newName);
      const doc = part.same ? part.document : await addPdfToProject(file, name, floor, part.document || null, saves.of);
      if (!doc?.id) throw new Error(`Could not add "${name}".`);
      if (sha) takenBytes.set(sha, doc.id);
      pageHomes.set(floor.id, [...(pageHomes.get(floor.id) || []), { documentId: doc.id, pages: part.pages ? new Map(part.pages) : null }]);
      if (linkPages && hasMarkups) awayLinks.push(...markups.filter(({ mark, linkPage }) => mark?.link?.pageId && !linkPage).map((markup) => ({ documentId: doc.id, ...markup })));

      // A drawing that was here may still say a place its page no longer has.
      const maySayPlace = Boolean(part.document && floorPageLocations?.length);
      const landed = { floorId: floor.id, documentId: doc.id, added: 0, updated: 0 };
      totals.documents.push(landed);
      // Goes on while the next drawing is uploaded. Nothing in it counts on the drawings before it.
      const fill = async () => {
        if (hasNodes || hasPageLocations || maySayPlace || hasMarkups || plotPages.length || homes?.size || ofWalk) {
          const handle = await openNow(doc.id);
          let offThePage = null;
          try {
            let addedCount = 0;
            let updatedCount = 0;
            const jobHere = handle.getMeta?.(PLOT_JOB_META) || null;
            if (plotPages.length) movePlan?.({ handle, plotPages, pageSize, jobId: walk.walk.id });
            if (plotPages.length && takePage) offThePage = await takePage({ floor, handle, documentId: doc.id, plotPages, pageSize });
            if (homes?.size) {
              for (const [key, marker] of Object.entries(handle.getSurveyMarkers() || {})) {
                if (marker?.suiteId) nowIn(markerIn, key, doc.id, marker);
                const home = marker?.suiteId ? homes.get(copyKey(marker.suiteId, marker.suiteWalkBaseline?.from)) || homes.get(marker.suiteId) : null;
                if (home && isHome(home, marker)) leftIn.set(home, [...(leftIn.get(home) || []), doc.id]);
              }
            }
            if (hasNodes) {
              const markerIds = await walkMarkerIds(doc.id, floorNodes);
              const stored = handle.getSurveyMarkers() || {};
              const came = {};
              // Somebody deleted it here after this send began.
              const lost = new Set(floorNodes.filter((node) => {
                const home = homes?.size ? homeOf(node) : null;
                return home && newestOf(home.documentId) === doc.id && !Object.values(stored).some((marker) => isHome(home, marker));
              }));
              for (const node of lost) deletedNow.add(node);
              for (const node of part.keepSpots || !homes?.size ? [] : floorNodes) {
                const home = homeOf(node);
                if (!home || lost.has(node) || Object.values(stored).some((marker) => isHome(home, marker))) continue;
                movedFrom.add(home);
                came[home.key] = { ...home.marker, bounds: null, pageNumber: null };
              }
              const existing = withWaitingFor({ ...stored, ...came }, goneCategories);
              const out = buildWalkMarkers({
                nodes: floorNodes.filter((node) => !lost.has(node) && !(deletedHere?.size && leftOutHere(deletedHere, node?.suite_device_id, node?.id))), nodeTypes: walk.nodeTypes, template, moduleId, categoryFor,
                pageSize: part.keepSpots ? null : pageSize, existingMarkers: existing, newId, markerIds, entityId, now, outlineFor,
                notes: walkNotes,
                mediaAssets: walkMediaAssets,
                jobId: walk.walk?.id || null,
                pageLocations: floorPageLocations,
                keepWaiting,
                fromWalkApp: walk.source !== 'Plot',
                plotDevices: jobHere?.devices || null,
                renames,
                walkCameAt: handle.getMeta?.(SENT_AT_META) || null,
                thisWalk: walk.source !== 'Plot' && walk.walk?.id ? { id: walk.walk.id, at: walk.sentAt || new Date().toISOString() } : null,
                toldPlot: walk.source === 'Plot' ? handle.getMeta?.(SENT_TO_PLOT_META)?.[walk.walk?.id]?.told?.devices || null : null,
                newToJob: (suiteId) => plotPages.length > 0 && (!jobHere || Boolean(jobHere.devices && !jobHere.devices[suiteId])),
              });
              if (attachMedia) await attachMedia({ documentId: doc.id, markers: out.markers, wentToPlot: walk.source === 'Plot' ? handle.getMeta?.(SENT_TO_PLOT_META)?.[walk.walk?.id]?.photos || null : null });
              const next = { ...existing, ...out.markers };
              for (const key of out.doubles) delete next[key];
              handle.applySurveyMarkers(next);
              for (const [key, marker] of Object.entries(out.markers)) nowIn(landedIn, key, doc.id, marker);
              addedCount = out.added;
              updatedCount = out.updated;
              if (keepWaiting) totals.waiting += Object.values(out.markers)
                .filter((marker) => isWaitingMarker(marker) || unseenCategories?.has(marker.categoryId)).length;
              totals.added += out.added;
              totals.updated += out.updated;
              totals.defaultNodes += out.defaultNodes;
              totals.unplaced += out.unplaced;
              totals.answersLeft += out.answersLeft;
              totals.otherCategory.push(...out.otherCategory);
              totals.unchanged += Object.entries(out.markers).filter(([key, marker]) => stored[key] && markerWords(marker) === markerWords(stored[key])).length;
              for (const m of out.notInModule) {
                const entry = missing.get(m.nodeTypeId) || { ...m, count: 0 };
                entry.count += m.count;
                missing.set(m.nodeTypeId, entry);
              }
            }
            if (hasMarkups) {
              const brought = await importMarkups({ handle, floor: { ...floor, markups }, pageSize, jobId: walk.walk.id, newId, walkIds: [...(walk.walk.walkIds || []), walk.walk.copiedFrom].filter(Boolean) });
              totals.marks += brought?.marks || 0;
              totals.marksChanged += brought?.changed || 0;
              totals.scales += brought?.scales || 0;
            }
            const filedAs = oldName ? null : part.filedAs || (plotPages.length || !part.document ? name : null);
            if (filedAs && typeof handle.setMeta === 'function' && handle.getMeta?.(FILED_AS_META) !== filedAs) handle.setMeta(FILED_AS_META, filedAs);
            if (plotPages.length && typeof handle.setMeta === 'function') {
              const before = handle.getMeta?.(PLOT_JOB_META);
              handle.setMeta(PLOT_JOB_META, {
                jobId: walk.walk.id,
                name: walk.walk.name || '',
                pages: plotPages.map((page) => ({ ...page, page: pageSize(page.pageNumber) })).filter((page) => page.page),
                ...jobDevices({ before: before?.jobId === walk.walk.id ? before.devices : null, nodes: floorNodes, markers: handle.getSurveyMarkers?.(), jobIds, jobNodes }),
              });
            }
            if (hasNodes && !plotPages.length && walk.walk?.id && typeof handle.setMeta === 'function') {
              const before = handle.getMeta?.(WALK_DEVICES_META);
              const { devices } = jobDevices({ before: before?.[walk.walk.id], nodes: floorNodes, markers: handle.getSurveyMarkers?.(), jobIds, jobNodes });
              if (devices) handle.setMeta(WALK_DEVICES_META, { ...before, [walk.walk.id]: devices });
            }
            if (ofWalk && typeof handle.setMeta === 'function') {
              const { [walk.walk.id]: before, ...others } = handle.getMeta?.(WALK_PAGES_META) || {};
              if (JSON.stringify(before) !== JSON.stringify(ofWalk)) handle.setMeta(WALK_PAGES_META, { ...others, [walk.walk.id]: ofWalk });
            }
            // A walk read straight from Walkthru is as it is now.
            if (walk.walk?.id && typeof handle.setMeta === 'function') handle.setMeta(SENT_AT_META, { ...handle.getMeta?.(SENT_AT_META), [walk.walk.id]: walk.sentAt || new Date().toISOString() });
            // Not when the crew's own plan stays on top (`lastSent`): the last one that came is still the older one.
            if (typeof handle.setMeta === 'function' && !part.keepPlan && !doc.keepPlan && handle.getMeta?.(PLAN_FROM_META) !== doc.id) handle.setMeta(PLAN_FROM_META, doc.id);
            for (const [key, now] of plotPages.length && typeof handle.setMeta === 'function' ? [[PLAN_DRAWN_META, floor.drawn], [PLOT_WALK_PAGE_META, floor.walkPage]] : []) {
              if ((handle.getMeta?.(key) || null) !== (now || null)) handle.setMeta(key, now || null);
            }
            const arrivedIn = projectId || NO_PROJECT;
            if (typeof handle.setMeta === 'function' && handle.getMeta?.(ARRIVED_IN_META) !== arrivedIn) handle.setMeta(ARRIVED_IN_META, arrivedIn);
            const saidPages = (floorPageLocations || []).map((row) => String(Number(row?.page_index ?? row?.pageIndex) + 1));
            const prevMeta = typeof handle.getMeta === 'function' ? handle.getMeta(SUITE_PAGE_LOCATIONS_META_KEY) : null;
            const hadPlaces = prevMeta && typeof prevMeta === 'object' && !Array.isArray(prevMeta);
            if ((hasPageLocations || (hadPlaces && saidPages.some((page) => prevMeta[page]))) && typeof handle.setMeta === 'function') {
              const mergedMeta = { ...(hadPlaces ? prevMeta : {}), ...pageLocationsMeta };
              // A page whose place was taken off there has none here either.
              for (const page of saidPages) if (!pageLocationsMeta[page]) delete mergedMeta[page];
              handle.setMeta(SUITE_PAGE_LOCATIONS_META_KEY, mergedMeta);
            }
            if (typeof handle.drain === 'function') await handle.drain();
            if (typeof handle.flushSnapshot === 'function') await handle.flushSnapshot();
            const leave = offThePage;
            offThePage = null;
            await leave?.();
            Object.assign(landed, { added: addedCount, updated: updatedCount });
          } finally {
            await offThePage?.close?.();
            if (typeof handle.destroy === 'function') await handle.destroy();
          }
        }
        if (linkTemplate && (await linkTemplate(doc.id)) === false) totals.templateNotLinked = true;
      };
      if (plotPages.length && takePage && takePage.opens?.(floor) !== false) {
        // It takes its page off the walk's own file, which other saves can be busy with.
        await saves.all();
        await fill();
      } else {
        await saves.add(doc.id, fill);
      }
    }
    if (typeof onProgress === 'function') onProgress({ done: processedFloors, total: totalFloors });
  }

  await saves.all();
  saves.check();
  // Which one was first does not depend on which was done first.
  const orderOf = new Map(totals.documents.map(({ documentId }, at) => [documentId, at]));
  for (const ids of leftIn.values()) ids.sort((a, b) => orderOf.get(a) - orderOf.get(b));

  const linksIn = new Map();
  for (const { documentId, mark, linkTo } of awayLinks) {
    const target = linkTo || renumbered.get(mark.link.pageId);
    const home = pageHomes.get(target?.floorId)?.find(({ pages }) => !pages || pages.has(target.pageNumber));
    if (!home) continue;
    const to = { documentId: home.documentId, pageNumber: home.pages ? home.pages.get(target.pageNumber) : target.pageNumber };
    linksIn.set(documentId, [...(linksIn.get(documentId) || []), { mark, to }]);
  }
  if (linksIn.size) await linkPages({ drawings: [...linksIn].map(([documentId, links]) => ({ documentId, links })), openDoc, jobId: walk.walk?.id });

  // Off the sheet it was on, now that it is on the other one. What the crew filled in there while this ran goes along.
  const leaving = new Map();
  const leaves = (documentId, isGone, before = null) => leaving.set(documentId, [...(leaving.get(documentId) || []), { isGone, before }]);
  const leftBehind = new Map(); // drawing -> the devices that were on it when this send began
  for (const home of movedFrom) {
    const documentId = leftIn.get(home)?.[0] || newestOf(home.documentId);
    leaves(documentId, (key, marker) => isHome(home, marker), home.marker);
    leftBehind.set(documentId, [...(leftBehind.get(documentId) || []), home]);
  }
  for (const [id, landed] of landedIn) {
    for (const documentId of markerIn.get(id)?.keys() || []) if (!landed.has(documentId)) leaves(documentId, (key) => key === id);
  }
  const closing = async (handle) => {
    try {
      await handle.drain?.();
      await handle.flushSnapshot?.();
    } finally {
      await handle.destroy?.();
    }
  };
  // Deleted on its old drawing while this ran, so it goes from the new one too, unless somebody did something on it there.
  const deletedMeanwhile = async (keys) => {
    for (const to of new Set(keys.flatMap((key) => [...(landedIn.get(key)?.keys() || [])]))) {
      const next = await openDoc(to);
      try {
        const markers = next.getSurveyMarkers() || {};
        const off = keys.filter((key) => markers[key] && landedIn.get(key)?.has(to) && markerWords(markers[key]) === markerWords(landedIn.get(key).get(to)));
        if (off.length) next.applySurveyMarkers(Object.fromEntries(Object.entries(markers).filter(([key]) => !off.includes(key))));
        for (const key of off) deletedNow.add({ title: markers[key].name });
      } finally {
        await closing(next);
      }
    }
  };
  for (const [documentId, gone] of leaving) {
    const handle = await openDoc(documentId);
    try {
      const keysHere = leftBehind.has(documentId) && handle.getSurveyMarkerKeys ? new Set(handle.getSurveyMarkerKeys()) : null;
      if (keysHere) await deletedMeanwhile(leftBehind.get(documentId).map((home) => home.key).filter((key) => !keysHere.has(key)));
      const off = Object.entries(handle.getSurveyMarkers() || {}).flatMap(([key, marker]) => {
        const why = gone.find(({ isGone }) => isGone(key, marker));
        return why ? [{ key, marker, before: why.before, to: [...(landedIn.get(key)?.keys() || [])][0] || null }] : [];
      });
      const going = new Map();
      const landed = new Map(); // as it is on its new drawing
      for (const to of new Set(off.map((one) => one.to))) {
        const here = off.filter((one) => one.to === to);
        const more = to ? here.filter(({ key, marker, before }) => markerWords(withMoreFrom(landedIn.get(key).get(to), marker, before)) !== markerWords(landedIn.get(key).get(to))) : [];
        const there = {};
        if (more.length) {
          const next = await openDoc(to);
          try {
            const markers = next.getSurveyMarkers() || {};
            for (const { key, marker, before } of more) if (markers[key]) there[key] = withMoreFrom(markers[key], marker, before);
            next.applySurveyMarkers({ ...markers, ...there });
          } finally {
            await closing(next);
          }
        }
        for (const { key, marker, before } of here) if (!to || before || !hasMoreThan(marker, there[key] || landedIn.get(key).get(to))) going.set(key, { words: markerWords(marker), to });
        for (const { key } of to ? here : []) landed.set(key, there[key] || landedIn.get(key).get(to));
      }
      // One somebody changed again in the meantime stays: the next send takes it along.
      const markers = handle.getSurveyMarkers() || {};
      const stays = ([key, marker]) => !going.has(key) || going.get(key).words !== markerWords(marker);
      // One that is on another drawing now stays behind out of sight, for what somebody with no internet still fills in on it here.
      const behind = Object.entries(markers).filter((one) => !stays(one) && going.get(one[0]).to && handle.getMarkersGoneOn);
      handle.applySurveyMarkers({
        ...Object.fromEntries(Object.entries(markers).filter(stays)),
        ...Object.fromEntries(behind.map(([key, marker]) => [key, goneOn(marker, { documentId: going.get(key).to })])),
      });
      if (behind.length) handle.setMeta(WENT_ON_META, withDevicesGone(handle.getMeta(WENT_ON_META), new Date().toISOString(), behind.map(([key]) => [key, going.get(key).to, landed.get(key)])));
    } finally {
      await closing(handle);
    }
  }

  await takePage?.done?.();

  if (totals.documents.length === 0 && firstDownloadError) {
    throw firstDownloadError;
  }

  totals.notInModule = [...missing.values()];
  totals.deletedHere = [...new Set([...floors.flatMap((floor) => floor.nodes || []).filter((node) => leftOutHere(deletedHere, node?.suite_device_id, node?.id)), ...deletedNow])].map((node) => node.title || 'No Tag');
  return totals;
}

/** Page sizes of a PDF as pdf.js shows them at scale 1 (rotation applied). */
export async function readPdfPageSizes(blob, loadPdfjs) {
  const pdfjsLib = await loadPdfjs();
  const data = new Uint8Array(await blob.arrayBuffer());
  const task = pdfjsLib.getDocument({ data, isEvalSupported: false, verbosity: pdfjsLib.VerbosityLevel.ERRORS });
  const sizes = new Map();
  try {
    const pdf = await task.promise;
    for (let n = 1; n <= pdf.numPages; n += 1) {
      const page = await pdf.getPage(n);
      const viewport = page.getViewport({ scale: 1 });
      sizes.set(n, { width: viewport.width, height: viewport.height, rotation: page.rotate || 0 });
    }
  } finally {
    try { await task.destroy(); } catch { /* the sizes are already read */ }
  }
  return (pageNumber) => sizes.get(pageNumber) || null;
}
