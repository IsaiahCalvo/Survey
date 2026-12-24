// Devices that came in with a walk or a job before their Category was in the
// Template wait (KAL-1005). While this document's Survey is open they connect
// by themselves, by the Template rule (suite/templateRule.js), as soon as the
// Template has their Category: when it is chosen, and when it changes.
//
// Devices from before KAL-1005 can hold only the id of their Category in
// Walkthru. Its name is looked up once, so they connect by it too.
import { useEffect, useRef } from 'react';
import { supabase } from '../supabaseClient';
import { connectWaiting, loadProjectLinks, waitingTypeOf } from '../suite/templateRule.js';
import { isWaitingMarker } from '../suite/walkthruHandoff.js';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** The Walkthru Category ids whose name these markers don't have. */
export function namelessWaitingIds(markers) {
  const ids = new Set();
  for (const marker of Object.values(markers || {})) {
    if (!marker || !isWaitingMarker(marker)) continue;
    const type = waitingTypeOf(marker);
    if (!type.name && UUID.test(type.id)) ids.add(type.id);
  }
  return [...ids].sort();
}

/** The markers with the names found for them; the same object when none was. */
export function withWaitingNames(markers, names) {
  let next = markers;
  for (const [key, marker] of Object.entries(markers || {})) {
    if (!marker || !isWaitingMarker(marker) || waitingTypeOf(marker).name) continue;
    const name = names.get(waitingTypeOf(marker).id);
    if (!name) continue;
    if (next === markers) next = { ...markers };
    next[key] = { ...marker, suiteCategory: { name } };
  }
  return next;
}

export default function useWaitingDevices({ ready, canEdit, markers, setMarkers, template, projectId, client = supabase }) {
  const askedRef = useRef('');
  const nameless = ready && canEdit ? namelessWaitingIds(markers).join(',') : '';
  useEffect(() => {
    if (!nameless || askedRef.current === nameless || typeof client?.schema !== 'function') return;
    askedRef.current = nameless;
    client.schema('walkthru').from('node_types').select('id, name').in('id', nameless.split(',')).then(({ data }) => {
      const names = new Map((data || []).filter((row) => row.name).map((row) => [row.id, row.name]));
      if (names.size) setMarkers((prev) => withWaitingNames(prev, names));
    }, () => {});
  }, [nameless, client, setMarkers]);

  useEffect(() => {
    if (!ready || !canEdit || !template) return;
    const kept = loadProjectLinks(projectId);
    if (!Object.keys(connectWaiting(markers, template, { kept })).length) return;
    setMarkers((prev) => ({ ...prev, ...connectWaiting(prev, template, { kept }) }));
  }, [ready, canEdit, markers, setMarkers, template, projectId]);
}
