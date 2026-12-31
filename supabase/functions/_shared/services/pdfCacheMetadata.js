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
const statusOf = (error) => Number(error.status ?? error.statusCode ?? error.originalError?.status);

// A company's web filter can answer in Storage's place, with a page of its
// own. That is no answer about the file: Storage always says why in its own
// words, so an error with only the status's name came from the filter
// (KAL-1053).
const BARE_STATUS = /^(HTTP 4\d\d( error)?|Bad Request|Unauthorized|Forbidden|Not Found|Proxy Authentication Required|Unavailable For Legal Reasons)$/i;
export const WEB_PAGE_CAME = 'A web page came instead of the file.';
export function fileDidNotCome(error) {
  const message = String(error?.message || '');
  return message === WEB_PAGE_CAME || BARE_STATUS.test(message);
}

export function isStorageRefusal(error) {
  if (!error || fileDidNotCome(error)) return false;
  const status = statusOf(error);
  if (REFUSED_STATUSES.has(status)) return true;
  return /not[\s_-]?found|not authorized|unauthorized|permission|denied|row-level security/i.test(String(error.message || ''));
}
