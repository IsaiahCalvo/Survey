// A device copied in Walkthru or in Survey keeps the shared id of the one it was made from (SUITE-RULES). Plot holds each
// id once, so it calls the copy "<shared id>:<the copy's own id>", and that is how its job file names it. Walkthru's file
// calls it by the copy's own id alone. Here the copy has to answer to that name, or it comes in a second time beside
// itself (KAL-1055).

import { fewAtOnce } from '../../supabase/functions/_shared/suite/fewAtOnce.js';

const nodesOf = (walk) => (walk?.floors || []).flatMap((floor) => floor?.nodes || []);
// Its own id here first: on a page copied in Survey both devices say the same walk's Node in `from`.
const namesOf = (marker, own) => (marker?.suiteId ? [...new Set([own, marker.suiteWalkBaseline?.from].filter(Boolean))].map((id) => `${marker.suiteId}:${id}`) : []);
const live = (marker) => marker?.suiteId && !marker.deleted && !marker.deletedAt;
/** The ids Walkthru has for this device: in the walk that came last, and in each one before it. */
const walkIdsOf = ({ suiteWalkBaseline: base }) => [base?.walkFrom, base?.from, ...Object.keys(base?.said || {})].filter(Boolean);

/**
 * Call before an import reads which devices are here. A Plot job gives the copies here Plot's name for them, in the
 * drawings and in `files`; a walk's copies take the name theirs has here, so the walk finds them again.
 * @param {object} walk
 * @param {Array<{id:string, markers:Record<string,object>}>} files
 * @param {(documentId:string)=>Promise<object>} openDoc
 */
export async function takeCopyNames(walk, files, openDoc) {
  const markers = (files || []).flatMap((file) => Object.values(file.markers || {})).filter(live);
  const here = new Set(markers.map((marker) => marker.suiteId));
  const nodes = nodesOf(walk).filter((node) => node.suite_device_id);
  const inWalk = new Set(nodes.map((node) => node.suite_device_id));
  const byWalkId = new Map();
  for (const marker of markers) for (const id of new Set(walkIdsOf(marker))) byWalkId.set(id, byWalkId.has(id) ? null : marker);
  // The name each device here is to have from now on, by the one it has and Walkthru's id for it.
  const names = new Map();
  for (const node of nodes) {
    const name = node.suite_device_id;
    if (here.has(name) && walk?.source === 'Plot') continue;
    if (walk?.source !== 'Plot' && node.id && here.has(`${name}:${node.id}`)) { node.suite_device_id = `${name}:${node.id}`; continue; }
    // A job file, Plot's too, has Walkthru's own id for a copy as its name.
    const marker = (walk?.source !== 'Plot' && byWalkId.get(node.id)) || byWalkId.get(node.copied_from) || byWalkId.get(name);
    if (!marker || marker.suiteId === name) continue;
    if (walk?.source !== 'Plot' && !inWalk.has(marker.suiteId)) { inWalk.add(marker.suiteId); node.suite_device_id = marker.suiteId; } else if (!here.has(name)) names.set(marker, name);
  }
  if (walk?.source === 'Plot') {
    const plots = new Set([...inWalk].filter((id) => id.includes(':') && !here.has(id)));
    for (const file of files || []) {
      for (const [key, marker] of Object.entries(file.markers || {})) {
        const name = namesOf(marker, marker?.id || key).find((one) => plots.has(one));
        if (name) names.set(marker, name);
      }
    }
  }
  if (!names.size) return;
  await fewAtOnce(files, async (file) => {
    const mine = Object.entries(file.markers || {}).filter(([, marker]) => names.has(marker)).map(([key, marker]) => [key, marker.suiteId, names.get(marker)]);
    if (!mine.length) return;
    const rename = (all) => {
      const next = { ...all };
      for (const [key, was, name] of mine) if (next[key]?.suiteId === was) next[key] = { ...next[key], suiteId: name };
      return next;
    };
    const handle = await openDoc(file.id);
    try {
      handle.applySurveyMarkers(rename(handle.getSurveyMarkers() || {}));
      await handle.drain?.();
      await handle.flushSnapshot?.();
    } finally {
      await handle.destroy?.();
    }
    file.markers = rename(file.markers);
  });
}
