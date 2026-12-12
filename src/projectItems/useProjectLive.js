/* React side of projectLiveSync.js: keeps one project's list live while the
   screen is open. The callbacks may change every render; the channel does
   not.

   Full reads replace the list with a snapshot, so changes that arrive around
   one are laid back on top (createLiveReplay): right after the catch-up read
   that follows a join that may have missed changes, and at the end of a
   settle window after that read and after the tab comes back into view
   (when the hooks read the list themselves). */
import { useEffect, useRef } from 'react';
import { LIVE_SETTLE_MS, acquireProjectLive, createLiveReplay } from './projectLiveSync.js';

export function useProjectLive({ client, projectId, enabled, tables, onChange, reload }) {
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const reloadRef = useRef(reload);
  reloadRef.current = reload;
  const tablesKey = (tables || []).join('+');
  useEffect(() => {
    if (!enabled || !projectId) return undefined;
    const replay = createLiveReplay();
    const timers = new Set();
    let stopped = false;
    const layBack = (mark) => {
      if (stopped) return;
      for (const [table, payload] of replay.since(mark)) onChangeRef.current?.(table, payload, { replay: true });
    };
    // Lay the log on top again when the window ends, then let it go.
    const settle = (mark) => {
      const t = setTimeout(() => {
        timers.delete(t);
        layBack(mark);
        replay.close(mark);
      }, LIVE_SETTLE_MS);
      timers.add(t);
    };
    const stop = acquireProjectLive({
      client,
      projectId,
      tables: tablesKey.split('+'),
      onChange: (table, payload) => {
        replay.record(table, payload);
        onChangeRef.current?.(table, payload);
      },
      onRejoin: async () => {
        const mark = replay.mark();
        settle(mark);
        try { await reloadRef.current?.(); } catch { /* the list shows its own read error */ }
        layBack(mark);
      },
    });
    const onVisible = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') settle(replay.mark());
    };
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      for (const t of timers) clearTimeout(t);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible);
      stop();
    };
  }, [client, enabled, projectId, tablesKey]);
}
