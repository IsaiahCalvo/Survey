/**
 * The version stamp of a stored object, from Storage's `info` answer. It must
 * change whenever the bytes change: `version` is a fresh id per upload (an
 * upsert of the same path gets a new one), `etag` is the content hash, `size`
 * and `lastModified` are belt and braces. With neither version nor etag there
 * is nothing trustworthy to compare, so the file is not cached.
 */
export function pdfCacheStamp(info) {
  if (!info || typeof info !== 'object') return null;
  const version = info.version ?? null;
  const etag = info.etag ?? info.eTag ?? info.metadata?.eTag ?? null;
  const size = Number(info.size ?? info.metadata?.size);
  if (!version && !etag) return null;
  if (!Number.isFinite(size) || size <= 0) return null;
  const modified = info.lastModified ?? info.last_modified ?? info.updatedAt ?? info.updated_at ?? '';
  return JSON.stringify([version || '', etag || '', size, String(modified || '')]);
}

export const pdfCacheInfoSize = (info) => Number(info?.size ?? info?.metadata?.size);

// Storage answers "not found" for both a missing object and one the caller may
// not read (RLS), so both drop the cached copy.
const REFUSED_STATUSES = new Set([400, 401, 403, 404]);
export function isStorageRefusal(error) {
  if (!error) return false;
  const status = Number(error.status ?? error.statusCode ?? error.originalError?.status);
  if (REFUSED_STATUSES.has(status)) return true;
  return /not[\s_-]?found|not authorized|unauthorized|permission|denied|row-level security/i.test(String(error.message || ''));
}
