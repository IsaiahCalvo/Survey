/* React side of projectLiveSync.js: keeps one project's list live while the
   screen is open. The callbacks may change every render; the channel does
   not. */
import { useEffect, useRef } from 'react';
import { acquireProjectLive } from './projectLiveSync.js';

export function useProjectLive({ client, projectId, enabled, tables, onChange, onRejoin }) {
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onRejoinRef = useRef(onRejoin);
  onRejoinRef.current = onRejoin;
  const tablesKey = (tables || []).join('+');
  useEffect(() => {
    if (!enabled || !projectId) return undefined;
    return acquireProjectLive({
      client,
      projectId,
      tables: tablesKey.split('+'),
      onChange: (table, payload) => onChangeRef.current?.(table, payload),
      onRejoin: () => onRejoinRef.current?.(),
    });
  }, [client, enabled, projectId, tablesKey]);
}
