// Bounded, version-verified in-memory PDF cache for the From Walkthru dialog
// session. Kept in its own tiny zero-dependency module so WalkthruHandoffDialog
// can clear it synchronously on unmount without statically pulling
// walkthruHandoffRun.js (or pdf-lib) into the Dashboard chunk.

export const WALKTHRU_PDF_CACHE_MAX_ENTRIES = 8;
export const WALKTHRU_PDF_CACHE_MAX_BYTES = 64 * 1024 * 1024;

const sessionPdfCacheByClient = new WeakMap();

function nonEmptyToken(value) {
  if (value == null) return null;
  const text = String(value).trim();
  return text === '' ? null : text;
}

/**
 * Version-bound cache key for a Walkthru PDF asset. Requires storage_path,
 * asset id, AND at least one explicit version or updated_at stamp so an
 * unversioned asset can never be reused stale across preview and import.
 */
export function buildWalkthruPdfCacheKey(asset, floor = null) {
  const path = nonEmptyToken(asset?.storage_path);
  const assetId = nonEmptyToken(asset?.id ?? floor?.active_asset_id);
  if (!path || !assetId) return null;
  const version = nonEmptyToken(asset?.version);
  const assetUpdated = nonEmptyToken(asset?.updated_at ?? asset?.updatedAt);
  const floorUpdated = nonEmptyToken(floor?.updated_at ?? floor?.updatedAt);
  if (!version && !assetUpdated && !floorUpdated) return null;
  return `${path}::id=${assetId}::v=${version ?? ''}::au=${assetUpdated ?? ''}::fu=${floorUpdated ?? ''}`;
}

/** Clear any in-memory Walkthru PDF bytes cached for this Supabase client. */
export function clearWalkthruPdfCache(supabase) {
  if (supabase && typeof supabase === 'object') {
    sessionPdfCacheByClient.delete(supabase);
  }
}

export function getClientPdfCache(supabase) {
  if (!supabase || typeof supabase !== 'object') return null;
  let cache = sessionPdfCacheByClient.get(supabase);
  if (!cache) {
    cache = new Map();
    sessionPdfCacheByClient.set(supabase, cache);
  }
  return cache;
}

export function readCachedPdf(cache, key) {
  if (!cache || !key || !cache.has(key)) return null;
  const entry = cache.get(key);
  cache.delete(key);
  cache.set(key, entry);
  return entry;
}

export function writeCachedPdf(cache, key, entry) {
  if (!cache || !key || !entry?.blob) return;
  const size = Math.max(0, Number(entry.size) || Number(entry.blob?.size) || 0);
  if (size > WALKTHRU_PDF_CACHE_MAX_BYTES) return;
  if (cache.has(key)) cache.delete(key);
  cache.set(key, { ...entry, size });
  let totalBytes = 0;
  for (const item of cache.values()) totalBytes += item.size || 0;
  for (const [oldKey, item] of cache) {
    if (cache.size <= WALKTHRU_PDF_CACHE_MAX_ENTRIES && totalBytes <= WALKTHRU_PDF_CACHE_MAX_BYTES) break;
    cache.delete(oldKey);
    totalBytes -= item.size || 0;
  }
}
