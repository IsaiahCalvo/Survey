// Bounded, storage-revalidated in-memory PDF cache for From Walkthru handoff.
// Persists across dialog close/reopen within one signed-in session so second
// opens avoid re-downloading unchanged PDFs, while clearing automatically on
// sign-out or account change. Cached bytes are only ever served after a live
// storage metadata/header check confirms the stored object is unchanged.

export const WALKTHRU_PDF_CACHE_MAX_ENTRIES = 12;
export const WALKTHRU_PDF_CACHE_MAX_BYTES = 96 * 1024 * 1024;
export const WALKTHRU_PDF_CACHE_MAX_ENTRY_BYTES = 48 * 1024 * 1024;

const sessionPdfCacheByClient = new WeakMap();
const boundAuthClients = new WeakSet();

export function nonEmptyToken(value) {
  if (value == null) return null;
  const text = String(value).trim();
  return text === '' ? null : text;
}

/**
 * DB-level version token for a Walkthru PDF asset. Requires storage_path,
 * asset id, AND at least one explicit version or updated_at stamp. Storage
 * freshness is verified separately against Storage metadata/headers before
 * any cached bytes are reused.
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

function bindWalkthruPdfCacheToAuth(supabase) {
  if (!supabase?.auth?.onAuthStateChange || boundAuthClients.has(supabase)) return;
  boundAuthClients.add(supabase);
  let lastActor;
  supabase.auth.onAuthStateChange((event, session) => {
    const nextActor = session?.user?.id ?? null;
    const initial = event === 'INITIAL_SESSION' && lastActor === undefined;
    if (event === 'SIGNED_OUT' || (!initial && (event !== 'TOKEN_REFRESHED' || lastActor !== nextActor))) {
      clearWalkthruPdfCache(supabase);
    }
    lastActor = nextActor;
  });
}

export function getClientPdfCache(supabase) {
  if (!supabase || typeof supabase !== 'object') return null;
  bindWalkthruPdfCacheToAuth(supabase);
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

export function deleteCachedPdf(cache, key) {
  if (cache && key) cache.delete(key);
}

export function writeCachedPdf(cache, key, entry) {
  if (!cache || !key || !entry?.blob) return;
  const size = Math.max(0, Number(entry.size) || Number(entry.blob?.size) || 0);
  if (size > WALKTHRU_PDF_CACHE_MAX_ENTRY_BYTES || size > WALKTHRU_PDF_CACHE_MAX_BYTES) return;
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
