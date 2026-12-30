// Devices that came in with a walk or a job before their Category was in the
// Template wait (KAL-1005). While this document's Survey is open they connect
// by themselves, by the Template rule (suite/templateRule.js), as soon as the
// Template has their Category: when it is chosen, and when it changes.
//
// Devices from before KAL-1005 can hold only the id of their Category in
// Walkthru. Its name is looked up once, so they connect by it too.
//
// A device whose Category is in no Template any more (deleted, archived, taken
// out) waits again, with its answers. When the Category is only out of this
// person's sight, the device shows as waiting and its stored Category stays.
import { useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../supabaseClient.js';
import { connectWaiting, inMovedModule, loadProjectLinks, waitingTypeOf } from '../suite/templateRule.js';
import { isWaitingMarker, unseenCategoryIds, withWaitingFor } from '../suite/waitingDevices.js';
import { askGoneCategories, knownCategoryIds } from '../suite/goneCategories.js';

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

// The Templates on this screen can still be loading, or on their way from the
// person who shared them: a Category must stay missing this long before it is asked about.
const MISSING_FOR_MS = 2500;

export default function useWaitingDevices({
  ready, canEdit, markers, setMarkers, template, projectId, client = supabase,
  documentId = null, templates = null, versionOf = null,
}) {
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

  // The document's own version of a Template can hold Categories its latest one dropped.
  const missing = useMemo(() => {
    if (!ready || !documentId || !templates) return '';
    let unseen = unseenCategoryIds(markers, knownCategoryIds([template, ...templates]));
    if (unseen.size && versionOf) unseen = unseenCategoryIds(markers, knownCategoryIds([template, ...templates, ...templates.map(versionOf)]));
    return JSON.stringify([...unseen].sort());
  }, [ready, documentId, markers, template, templates, versionOf]);
  const [answer, setAnswer] = useState({ documentId: null, missing: '' });
  useEffect(() => {
    if (!missing || missing === '[]') return undefined;
    let live = true;
    const timer = setTimeout(async () => {
      const ids = JSON.parse(missing);
      const gone = await askGoneCategories({ client, documentId, ids });
      if (!live) return;
      setAnswer({ documentId, missing });
      if (gone.size && canEdit) setMarkers((prev) => withWaitingFor(prev, gone));
    }, MISSING_FOR_MS);
    return () => { live = false; clearTimeout(timer); };
  }, [missing, documentId, canEdit, client, setMarkers]);

  useEffect(() => {
    if (!ready || !canEdit || !template) return;
    const kept = loadProjectLinks(projectId);
    if (!Object.keys(connectWaiting(markers, template, { kept })).length) return;
    setMarkers((prev) => ({ ...prev, ...connectWaiting(prev, template, { kept }) }));
  }, [ready, canEdit, markers, setMarkers, template, projectId]);

  // A Category that was moved to another Module on Home takes its marks along. Each goes to a Module once a visit:
  // someone who still has the drawing's older version open would send it back, and so on without end.
  const movedRef = useRef(new Set());
  const moved = useMemo(() => (ready && template ? inMovedModule(markers, template) : {}), [ready, markers, template]);
  useEffect(() => {
    if (!canEdit) return;
    const keyOf = ([key, marker]) => `${documentId} ${key} ${marker.moduleId}`;
    const next = Object.entries(moved).filter((entry) => !movedRef.current.has(keyOf(entry)));
    if (!next.length) return;
    for (const entry of next) movedRef.current.add(keyOf(entry));
    const keys = new Set(next.map(([key]) => key));
    setMarkers((prev) => ({ ...prev, ...Object.fromEntries(Object.entries(inMovedModule(prev, template)).filter(([key]) => keys.has(key))) }));
  }, [canEdit, documentId, moved, setMarkers, template]);

  // What the page and the panel show: a moved Category's marks in its Module, and an unseen Category's devices as waiting.
  return useMemo(() => {
    const shown = Object.keys(moved).length ? { ...markers, ...moved } : markers;
    if (missing === '[]' || !missing || answer.documentId !== documentId || answer.missing !== missing) return shown;
    return withWaitingFor(shown, new Set(JSON.parse(missing)));
  }, [markers, moved, missing, answer, documentId]);
}
