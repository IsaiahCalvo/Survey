// Walkthru walk -> Survey Project, the run (KAL-594). The pure mapping lives in
// walkthruHandoff.js; this file reads the walk from the shared database and
// writes the result with Survey's own pieces, which the caller passes in so
// the steps are testable without a browser:
//
//   addPdfToProject(file, name) -> document row   Survey's upload path (dedupes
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

import {
  SUITE_PAGE_LOCATIONS_META_KEY,
  buildPageLocationsMeta,
  buildWalkMarkers,
} from './walkthruHandoff.js';

const WALKTHRU_SCHEMA = 'walkthru';
const WALKTHRU_BUCKET = 'walkthrough-assets';
const SESSION_PDF_CACHE_MAX_ENTRIES = 20;
const SESSION_PDF_CACHE_MAX_BYTES = 100 * 1024 * 1024;
const sessionPdfCacheByClient = new WeakMap();
const walkPrefetchedPdfByWalk = new WeakMap();

function pdfAssetCacheKey(asset) {
  const path = typeof asset?.storage_path === 'string' ? asset.storage_path.trim() : '';
  if (!path) return null;
  const version = asset?.id ?? asset?.version ?? asset?.updated_at ?? '';
  return `${path}::${String(version)}`;
}

function getClientPdfCache(supabase) {
  if (!supabase || typeof supabase !== 'object') return null;
  let cache = sessionPdfCacheByClient.get(supabase);
  if (!cache) {
    cache = new Map();
    sessionPdfCacheByClient.set(supabase, cache);
  }
  return cache;
}

function readCachedPdf(cache, key) {
  if (!cache || !key || !cache.has(key)) return null;
  const entry = cache.get(key);
  cache.delete(key);
  cache.set(key, entry);
  return entry;
}

function writeCachedPdf(cache, key, entry) {
  if (!cache || !key || !entry?.blob) return;
  const size = Number(entry.size) || Number(entry.blob?.size) || 0;
  if (size > SESSION_PDF_CACHE_MAX_BYTES) return;
  if (cache.has(key)) cache.delete(key);
  cache.set(key, { ...entry, size });
  let totalBytes = 0;
  for (const item of cache.values()) totalBytes += item.size || 0;
  for (const [oldKey, item] of cache) {
    if (cache.size <= SESSION_PDF_CACHE_MAX_ENTRIES && totalBytes <= SESSION_PDF_CACHE_MAX_BYTES) break;
    cache.delete(oldKey);
    totalBytes -= item.size || 0;
  }
}

function floorHasSavedPageOrder(rawOrder, floor, asset) {
  if (!Array.isArray(rawOrder) || !rawOrder.length || !floor?.id) return false;
  const normFloor = String(floor.id).toLowerCase();
  const rawAsset = asset?.id ?? floor.active_asset_id ?? null;
  const normAsset = rawAsset != null && String(rawAsset).trim() !== ''
    ? String(rawAsset).toLowerCase()
    : null;
  return rawOrder.some((entry) => (
    entry
    && typeof entry === 'object'
    && String(entry.floorId || '').toLowerCase() === normFloor
    && (!normAsset || !entry.assetId || String(entry.assetId).toLowerCase() === normAsset)
  ));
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

function walkthru(supabase) {
  return typeof supabase?.schema === 'function' ? supabase.schema(WALKTHRU_SCHEMA) : null;
}

async function rows(query, what) {
  const { data, error } = await query;
  if (error) throw new Error(`Could not read the walk's ${what}: ${error.message || error}`);
  return data || [];
}

async function optionalRows(makeQuery) {
  try {
    const query = makeQuery();
    if (!query || typeof query.then !== 'function') return [];
    const { data, error } = await query;
    if (error) return [];
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

/** The walks this person can open in Walkthru, newest first. */
export async function listWalks(supabase, { limit = 50 } = {}) {
  const db = walkthru(supabase);
  if (!db) return [];
  return rows(
    db.from('walkthroughs').select('id, name, address, updated_at')
      .is('deleted_at', null).order('updated_at', { ascending: false }).limit(limit),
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
 * One walk: its floors with their current PDF, its nodes, Categories, notes,
 * media assets (photos/videos/node audio), walk recordings and page locations.
 * Only PDFs travel; an image floor is reported, not sent.
 * Reads each PDF floor's real page count from storage when available so the
 * preview count matches the imported PDFs even for drawings without saved
 * page_order, devices, or places (#1907).
 */
export async function readWalk(supabase, walkthroughId, options = {}) {
  const db = walkthru(supabase);
  if (!db) throw new Error('This copy of Survey cannot read Walkthru walks.');
  const [walks, floors, nodes, notes, mediaAssets, audioRecordings, pageLocations] = await Promise.all([
    rows(db.from('walkthroughs').select('id, name, page_order').eq('id', walkthroughId).limit(1), 'name'),
    rows(db.from('floors').select('id, name, level_index, active_asset_id')
      .eq('walkthrough_id', walkthroughId).is('deleted_at', null).order('level_index'), 'floors'),
    rows(db.from('nodes').select('id, floor_id, page_index, x_pct, y_pct, node_type_id, title, suite_device_id, building, wing, floor_label, location')
      .eq('walkthrough_id', walkthroughId).is('deleted_at', null), 'nodes'),
    optionalRows(() => db.from('notes').select('id, node_id, floor_id, text, updated_at')
      .eq('walkthrough_id', walkthroughId).is('deleted_at', null).order('updated_at', { ascending: true })),
    optionalRows(() => db.from('media_assets').select('id, kind, node_id, floor_id, storage_path, captured_at_ms, duration_ms, created_at')
      .eq('walkthrough_id', walkthroughId).is('deleted_at', null).order('captured_at_ms', { ascending: true })),
    optionalRows(() => db.from('audio_recordings').select('id, duration_ms, storage_path, started_at')
      .eq('walkthrough_id', walkthroughId).is('deleted_at', null).order('started_at', { ascending: false })),
    optionalRows(() => db.from('page_locations').select('floor_id, page_index, building, wing, floor_label')
      .eq('walkthrough_id', walkthroughId)),
  ]);
  if (!walks[0]) throw new Error('That walk was not found, or you cannot open it.');
  const assetIds = floors.map((f) => f.active_asset_id).filter(Boolean);
  const typeIds = [...new Set(nodes.map((n) => n.node_type_id).filter(Boolean))];
  const [assets, nodeTypes] = await Promise.all([
    assetIds.length
      ? rows(db.from('floor_assets').select('id, format, storage_path, original_filename').in('id', assetIds), 'drawings')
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
        ? (path) => supabase.storage.from(WALKTHRU_BUCKET).download(path)
        : null);
  const loadPdfLib = typeof options?.loadPdfLib === 'function'
    ? options.loadPdfLib
    : () => import('pdf-lib');
  const clientCache = hasCustomDownload ? null : getClientPdfCache(supabase);
  const walkPrefetched = new Map();

  // Only download a PDF during preview when the floor has no saved page_order
  // (floors with saved page data already determine their visible page count).
  // Cache downloaded bytes in memory so Add walk reuses them without a second fetch.
  const assetsNeedingPageCount = new Map();
  for (const floor of floors) {
    const asset = assetById.get(floor.active_asset_id);
    if (!asset?.id || !asset?.storage_path) continue;
    if (String(asset.format || '').toLowerCase() !== 'pdf') continue;
    const existingCount = Number(floor.page_count ?? floor.pageCount ?? asset.page_count);
    if (Number.isInteger(existingCount) && existingCount > 0) continue;
    if (floorHasSavedPageOrder(walkPageOrder, floor, asset)) continue;
    assetsNeedingPageCount.set(asset.id, asset);
  }

  const pageCountByAssetId = new Map();
  if (downloadAsset && assetsNeedingPageCount.size > 0) {
    let pdfLibPromise = null;
    await Promise.all([...assetsNeedingPageCount.values()].map(async (asset) => {
      const cacheKey = pdfAssetCacheKey(asset);
      const cached = readCachedPdf(clientCache, cacheKey);
      if (cached) {
        if (Number.isInteger(cached.pageCount) && cached.pageCount > 0) {
          pageCountByAssetId.set(asset.id, cached.pageCount);
        }
        if (cacheKey && cached.blob) {
          walkPrefetched.set(cacheKey, cached);
        }
        return;
      }
      try {
        const res = await downloadAsset(asset.storage_path);
        if (res?.error) return;
        const raw = res?.data ?? null;
        const bytes = await toUint8Array(raw);
        if (!bytes || !bytes.byteLength) return;
        const blob = toPdfBlob(raw, bytes);
        let count = null;
        try {
          if (!pdfLibPromise) pdfLibPromise = loadPdfLib();
          const { PDFDocument } = await pdfLibPromise;
          const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
          const parsed = doc.getPageCount();
          if (Number.isInteger(parsed) && parsed > 0) count = parsed;
        } catch {
          // Best-effort: leave page_count unset if PDF parsing fails.
        }
        if (count != null) {
          pageCountByAssetId.set(asset.id, count);
        }
        if (cacheKey && blob) {
          const entry = { blob, pageCount: count, size: bytes.byteLength };
          writeCachedPdf(clientCache, cacheKey, entry);
          walkPrefetched.set(cacheKey, entry);
        }
      } catch {
        // Best-effort: leave page_count unset if storage fails.
      }
    }));
  }

  const result = {
    walk: walks[0],
    pageOrder: walkPageOrder,
    nodeTypes,
    notes,
    mediaAssets,
    audioRecordings,
    pageLocations,
    floors: floors.map((floor) => {
      const rawAsset = assetById.get(floor.active_asset_id) || null;
      const pdfPageCount = rawAsset ? (pageCountByAssetId.get(rawAsset.id) ?? null) : null;
      const asset = rawAsset && pdfPageCount != null
        ? { ...rawAsset, page_count: pdfPageCount }
        : rawAsset;
      return {
        ...floor,
        ...(pdfPageCount != null ? { page_count: pdfPageCount } : {}),
        asset,
        nodes: nodes.filter((n) => n.floor_id === floor.id),
        pageLocations: pageLocations.filter((loc) => loc.floor_id === floor.id),
      };
    }),
  };
  if (walkPrefetched.size > 0) {
    walkPrefetchedPdfByWalk.set(result, walkPrefetched);
  }
  return result;
}

function pdfName(walkName, floor, floorCount) {
  const base = String(walkName || 'Walkthru walk').trim();
  const name = floorCount > 1 && floor.name && floor.name !== base ? `${base} - ${floor.name}` : base;
  return /\.pdf$/i.test(name) ? name : `${name}.pdf`;
}

function parsePageIndex(value) {
  if (value == null || value === '') return null;
  const idx = Number(value);
  return Number.isInteger(idx) && idx >= 0 ? idx : null;
}

/**
 * Apply Walkthru's per-floor page order (`walkthroughs.page_order`) — blank
 * pages, hidden pages, reorders, copies, and page rotations — to the floor's
 * PDF before Survey imports it, remapping each node's `page_index` and
 * `pageLocations` to its 0-based index in the assembled PDF (#1755, #1875,
 * #1906, #1907). Hidden pages' locations are dropped so they cannot collide
 * with shifted visible pages. Returns `{ blob, nodes, pageLocations }`
 * unchanged when the floor's page order matches the original PDF.
 */
export async function applyWalkFloorPageOrder({
  blob,
  floorId,
  assetId = null,
  pageOrder = null,
  nodes = [],
  pageLocations = [],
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

  const { PDFDocument, degrees } = await loadPdfLib();
  const srcBytes = new Uint8Array(await blob.arrayBuffer());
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

  const outDoc = await PDFDocument.create();
  const pageIndexMap = new Map();
  for (const item of plan) {
    let addedPage;
    if (item.kind === 'blank') {
      let width = item.widthPt;
      let height = item.heightPt;
      if (!(width > 0 && height > 0)) {
        const refPage = srcDoc.getPage(item.sourcePageIndex);
        const size = refPage.getSize();
        width = size.width || 612;
        height = size.height || 792;
      }
      addedPage = outDoc.addPage([width, height]);
    } else {
      const [copied] = await outDoc.copyPages(srcDoc, [item.sourcePageIndex]);
      addedPage = outDoc.addPage(copied);
    }
    if (item.rotation && typeof degrees === 'function') {
      const baseRot = addedPage.getRotation?.()?.angle || 0;
      addedPage.setRotation(degrees((baseRot + item.rotation) % 360));
    }
    pageIndexMap.set(item.pageIndex, outDoc.getPageCount() - 1);
  }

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
  return { blob: outBlob, nodes: remappedNodes, pageLocations: remappedPageLocations };
}

/**
 * Send one walk into one Survey Project.
 * @returns {Promise<{documents: Array<{floorId:string, documentId:string, added:number, updated:number}>,
 *   added:number, updated:number, defaultNodes:number, unplaced:number,
 *   notInModule:Array<{nodeTypeId:string,name:string,count:number}>, skippedFloors:Array<{floorId:string,name:string,reason:string}>}>}
 */
export async function sendWalkToProject({
  supabase, walk, template, moduleId, categoryFor, entityId = null,
  addPdfToProject, pageSizes, openDoc, linkTemplate = null, newId, outlines = null,
  onProgress = null,
  download = null,
  now = new Date().toISOString(),
}) {
  const hasCustomDownload = typeof download === 'function';
  const downloadAsset = hasCustomDownload
    ? download
    : (path) => supabase.storage.from(WALKTHRU_BUCKET).download(path);
  const clientCache = hasCustomDownload ? null : getClientPdfCache(supabase);
  const walkCache = walk && typeof walk === 'object' ? (walkPrefetchedPdfByWalk.get(walk) || null) : null;
  const totals = {
    documents: [], added: 0, updated: 0, defaultNodes: 0, unplaced: 0,
    notInModule: [], skippedFloors: [],
  };
  const missing = new Map();
  const floors = walk.floors || [];
  const walkPageOrder = Array.isArray(walk.pageOrder)
    ? walk.pageOrder
    : (Array.isArray(walk.walk?.page_order) ? walk.walk.page_order : []);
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
  for (const floor of floors) {
    processedFloors += 1;
    const asset = floor.asset;
    if (!asset?.storage_path || String(asset.format || '').toLowerCase() !== 'pdf') {
      totals.skippedFloors.push({ floorId: floor.id, name: floor.name, reason: asset ? 'not a PDF' : 'no drawing' });
      countSkippedNodes(floor);
      continue;
    }

    const cacheKey = pdfAssetCacheKey(asset);
    const cached = readCachedPdf(walkCache, cacheKey) || readCachedPdf(clientCache, cacheKey);
    let blob = cached?.blob ?? null;
    let downloadError = null;
    if (!blob) {
      try {
        const res = await downloadAsset(asset.storage_path);
        blob = res?.data ?? null;
        downloadError = res?.error ?? null;
        if (!downloadError && blob && clientCache && cacheKey) {
          writeCachedPdf(clientCache, cacheKey, { blob, size: Number(blob?.size) || 0 });
        }
      } catch (err) {
        downloadError = err;
      }
    }
    if (downloadError || !blob) {
      const detail = downloadError?.message || (typeof downloadError === 'string' && downloadError) || 'no file';
      if (!firstDownloadError) firstDownloadError = new Error(`Could not download "${floor.name}": ${detail}`);
      totals.skippedFloors.push({ floorId: floor.id, name: floor.name, reason: `could not download: ${detail}` });
      countSkippedNodes(floor);
      continue;
    }
    const rawFloorLocations = Array.isArray(floor.pageLocations)
      ? floor.pageLocations
      : walkPageLocations.filter((loc) => loc?.floor_id === floor.id);
    const prepared = await applyWalkFloorPageOrder({
      blob,
      floorId: floor.id,
      assetId: asset.id ?? floor.active_asset_id ?? null,
      pageOrder: walkPageOrder,
      nodes: floor.nodes,
      pageLocations: rawFloorLocations,
    });
    const floorBlob = prepared.blob;
    const floorNodes = prepared.nodes || [];
    const floorPageLocations = prepared.pageLocations || [];
    const pageLocationsMeta = buildPageLocationsMeta(floorPageLocations);
    const hasPageLocations = Object.keys(pageLocationsMeta).length > 0;
    const name = pdfName(walk.walk?.name, floor, floors.length);
    const file = typeof File === 'function' ? new File([floorBlob], name, { type: 'application/pdf' }) : floorBlob;
    const hasNodes = floorNodes.length > 0;
    const pageSize = hasNodes ? await pageSizes(floorBlob) : null;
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
    const doc = await addPdfToProject(file, name);
    if (!doc?.id) throw new Error(`Could not add "${name}" to the Project.`);

    if (hasNodes || hasPageLocations) {
      const handle = await openDoc(doc.id);
      try {
        let addedCount = 0;
        let updatedCount = 0;
        if (hasNodes) {
          const existing = handle.getSurveyMarkers() || {};
          const out = buildWalkMarkers({
            nodes: floorNodes, nodeTypes: walk.nodeTypes, template, moduleId, categoryFor,
            pageSize, existingMarkers: existing, newId, entityId, now, outlineFor,
            notes: walkNotes,
            mediaAssets: walkMediaAssets,
            pageLocations: floorPageLocations,
          });
          handle.applySurveyMarkers({ ...existing, ...out.markers });
          addedCount = out.added;
          updatedCount = out.updated;
          totals.added += out.added;
          totals.updated += out.updated;
          totals.defaultNodes += out.defaultNodes;
          totals.unplaced += out.unplaced;
          for (const m of out.notInModule) {
            const entry = missing.get(m.nodeTypeId) || { ...m, count: 0 };
            entry.count += m.count;
            missing.set(m.nodeTypeId, entry);
          }
        }
        if (hasPageLocations && typeof handle.setMeta === 'function') {
          const prevMeta = typeof handle.getMeta === 'function' ? handle.getMeta(SUITE_PAGE_LOCATIONS_META_KEY) : null;
          const mergedMeta = prevMeta && typeof prevMeta === 'object' && !Array.isArray(prevMeta)
            ? { ...prevMeta, ...pageLocationsMeta }
            : pageLocationsMeta;
          handle.setMeta(SUITE_PAGE_LOCATIONS_META_KEY, mergedMeta);
        }
        if (typeof handle.drain === 'function') await handle.drain();
        if (typeof handle.flushSnapshot === 'function') await handle.flushSnapshot();
        totals.documents.push({ floorId: floor.id, documentId: doc.id, added: addedCount, updated: updatedCount });
      } finally {
        if (typeof handle.destroy === 'function') await handle.destroy();
      }
    } else {
      totals.documents.push({ floorId: floor.id, documentId: doc.id, added: 0, updated: 0 });
    }
    if (linkTemplate) await linkTemplate(doc.id);
    if (typeof onProgress === 'function') onProgress({ done: processedFloors, total: totalFloors });
  }

  if (totals.documents.length === 0 && firstDownloadError) {
    throw firstDownloadError;
  }

  totals.notInModule = [...missing.values()];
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
