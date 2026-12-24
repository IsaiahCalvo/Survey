import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { OFFLINE_LIBRARY_EVENT, readWaiting, subscribeWaiting } from '../services/offlineLibrary.js';

/** What this person made or changed with no connection, kept current. */
export function useWaitingLibrary(userId) {
  const read = useCallback(() => readWaiting(userId), [userId]);
  return useSyncExternalStore(subscribeWaiting, read, read);
}

/** Puts rows the sender just got onto the server into a hook's own list. */
export function useSentRows(userId, kind, setRows, accept = null) {
  useEffect(() => {
    if (!userId) return undefined;
    const onSent = ({ detail }) => {
      const sent = detail?.userId === userId ? detail.sent?.[kind]?.filter((row) => !accept || accept(row)) : null;
      if (!sent?.length) return;
      setRows((rows) => {
        const byId = new Map(sent.map((row) => [row.id, row]));
        const known = new Set((rows || []).map((row) => row.id));
        return [
          ...sent.filter((row) => !known.has(row.id)),
          // Fields only the list read adds (a shared template's role) stay.
          ...(rows || []).map((row) => (byId.has(row.id) ? { ...row, ...byId.get(row.id) } : row)),
        ];
      });
    };
    globalThis.addEventListener?.(OFFLINE_LIBRARY_EVENT, onSent);
    return () => globalThis.removeEventListener?.(OFFLINE_LIBRARY_EVENT, onSent);
  }, [userId, kind]); // eslint-disable-line react-hooks/exhaustive-deps
}
