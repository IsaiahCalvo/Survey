/* Pure safety helpers for opening a project item (Issues / Tasks) without
   ever taking down the whole app on a stale lazy chunk, partial hydration, or
   malformed field (#1871). Kept JSX-free so node --test can run every branch
   directly. */

/**
 * Resolves a dynamic import safely for React.lazy.
 *
 * When a mid-session deploy replaces hashed chunks, Vite's `vite:preloadError`
 * handler may call `event.preventDefault()` and the dynamic import can either
 * reject OR resolve to `undefined` before the reload lands. Reading `m.ItemPhotos`
 * or `m.default` on `undefined` throws a TypeError directly into the top-level
 * ErrorBoundary ("Oops! Something went wrong"). This helper catches both
 * rejected imports and missing/non-function exports and returns a structured
 * result instead of throwing.
 */
export async function resolveSafeLazyExport(loader, pick = (mod) => mod?.default) {
  try {
    const mod = await loader();
    const component = mod ? pick(mod) : undefined;
    if (typeof component === 'function') {
      return { ok: true, component };
    }
    return {
      ok: false,
      error: new Error('Lazy module resolved without the expected component export.'),
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err : new Error(String(err || 'Failed to load module.')),
    };
  }
}

/** Filters an arbitrary value to a non-null array (never throws on null/object). */
export function safeArray(value) {
  return Array.isArray(value) ? value.filter((entry) => entry != null) : [];
}

/** Valid linked-document rows for an item detail panel. */
export function safeItemLinks(links) {
  return safeArray(links).filter(
    (link) => typeof link === 'object' && link.document_id != null && link.document_id !== '',
  );
}

/** Valid non-empty label strings for an item detail panel. */
export function safeItemTags(tags) {
  return safeArray(tags).filter((tag) => typeof tag === 'string' && tag.trim().length > 0);
}

/** Resolves ITEM_KINDS safely even if kind is temporarily unexpected during a tab switch. */
export function safeKindInfo(kind, itemKind, kindsMap) {
  if (!kindsMap || typeof kindsMap !== 'object') {
    return { key: 'issue', one: 'Issue', many: 'Issues', prefix: 'ISS' };
  }
  return kindsMap[kind] || kindsMap[itemKind] || kindsMap.issue;
}
