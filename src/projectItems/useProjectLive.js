/* React side of projectLiveSync.js: keeps one project's list live while the
   screen is open. The callbacks may change every render; the channel does
   not. After a join that may have missed changes it calls `reload` (a full
   read) and then lays every change that arrived during that read back on
   top, so the read never undoes a newer live change. */
import { useEffect, useRef } from 'react';
import { acquireProjectLive, createLiveReplay } from './projectLiveSync.js';

export function useProjectLive({ client, projectId, enabled, tables, onChange, reload }) {
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const reloadRef = useRef(reload);
  reloadRef.current = reload;
  const tablesKey = (tables || []).join('+');
  useEffect(() => {
    if (!enabled || !projectId) return undefined;
    const replay = createLiveReplay();
    let stopped = false;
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
        try { await reloadRef.current?.(); } catch { /* the list shows its own read error */ }
        const missed = replay.since(mark);
        if (stopped) return;
        for (const [table, payload] of missed) onChangeRef.current?.(table, payload);
      },
    });
    return () => { stopped = true; stop(); };
  }, [client, enabled, projectId, tablesKey]);
}
