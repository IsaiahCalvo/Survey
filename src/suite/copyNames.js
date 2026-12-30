// A device copied in Walkthru or in Survey keeps the shared id of the one it was made from (SUITE-RULES). Plot holds each
// id once, so it calls the copy "<shared id>:<the copy's own id>", and that is how its job file names it. Here the copy
// has to answer to that name, or it comes in a second time beside itself (KAL-1055).

const nodesOf = (walk) => (walk?.floors || []).flatMap((floor) => floor?.nodes || []);
const nameOf = (marker, own) => (marker?.suiteId ? `${marker.suiteId}:${marker.suiteWalkBaseline?.from || own}` : null);

/**
 * Call before an import reads which devices are here. A Plot job gives the copies here Plot's name for them, in the
 * drawings and in `files`; a walk's copies take the name theirs has here, so the walk finds them again.
 * @param {object} walk
 * @param {Array<{id:string, markers:Record<string,object>}>} files
 * @param {(documentId:string)=>Promise<object>} openDoc
 */
export async function takeCopyNames(walk, files, openDoc) {
  const here = new Set((files || []).flatMap((file) => Object.values(file.markers || {}).map((marker) => marker?.suiteId)).filter(Boolean));
  if (walk?.source !== 'Plot') {
    for (const node of nodesOf(walk)) {
      const name = `${node.suite_device_id}:${node.id}`;
      if (node.suite_device_id && node.id && here.has(name)) node.suite_device_id = name;
    }
    return;
  }
  const names = new Set(nodesOf(walk).map((node) => node.suite_device_id).filter((id) => id?.includes(':') && !here.has(id)));
  if (!names.size) return;
  const rename = (markers) => {
    const next = { ...markers };
    let any = false;
    for (const [key, marker] of Object.entries(markers || {})) {
      const name = nameOf(marker, marker?.id || key);
      if (!name || !names.has(name)) continue;
      next[key] = { ...marker, suiteId: name };
      any = true;
    }
    return any ? next : null;
  };
  for (const file of files || []) {
    const next = rename(file.markers);
    if (!next) continue;
    const handle = await openDoc(file.id);
    try {
      const fresh = rename(handle.getSurveyMarkers() || {});
      if (fresh) {
        handle.applySurveyMarkers(fresh);
        await handle.drain?.();
        await handle.flushSnapshot?.();
      }
    } finally {
      await handle.destroy?.();
    }
    file.markers = next;
  }
}
