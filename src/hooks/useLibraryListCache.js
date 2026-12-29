import { useEffect, useLayoutEffect, useState } from 'react';
import { readLibraryListCache, writeLibraryListCache } from './libraryListCache.js';

// Opt-in device copy of a home list (libraryListCache.js). Before the first
// server read of a scope settles, the cached rows for that user+scope are
// painted and `showingCached` is true; the read then replaces them. Every
// settled list is written back so the next visit starts from it.
export function useLibraryListCache({ enabled, userId, kind, scopeKey, loadedScopeKey, rows, setRows, failed = false }) {
  const [cachedScopeKey, setCachedScopeKey] = useState(null);
  useLayoutEffect(() => {
    if (!enabled || !userId) return;
    const cached = readLibraryListCache(userId, kind);
    if (cached) {
      setRows(cached);
      setCachedScopeKey(scopeKey);
    } else {
      setRows([]);
      setCachedScopeKey(null);
    }
  }, [enabled, userId, kind, scopeKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!enabled || !userId || loadedScopeKey !== scopeKey) return;
    // A first read that failed leaves no rows: that is not a known empty list.
    if (failed && !rows.length && !readLibraryListCache(userId, kind)) return;
    writeLibraryListCache(userId, kind, rows);
  }, [enabled, userId, kind, scopeKey, loadedScopeKey, rows, failed]);
  return loadedScopeKey !== scopeKey && cachedScopeKey === scopeKey;
}

