// A job file (.kvjob) opened with no account (KAL-1074). "Save a copy of this
// document" works without one and says the file opens again in Survey, so it
// must. Each drawing becomes a file on this device (services/deviceFiles.js)
// and gets its annotations and Survey Markers by the same steps a send into a
// Project takes. Photos and voice notes are kept in an account only, so they
// stay in the file, and the message says how many.
import { ownDocumentOf } from './jobSheets.js';
import { joinJobResults } from './jobPackage.js';

const mediaOf = (walk) => [
  ...(walk.photos || []).map(() => 'photo'),
  ...(walk.recordings || []).map((item) => item.kind || 'audio'),
];

/**
 * @param {object} input
 * @param {object} input.walk  an opened job file (Dashboard openJobFile)
 * @param {object} input.steps  the steps of a send: sendWalkToProject, importMarkups, linkPages, movePlan, pageSizes, outlines
 * @param {object} input.device  what keeps files here: { list(), read(id), keep(file), openDoc(id) }
 */
export async function putJobOnDevice({ walk, template = null, categoryFor = {}, steps, device, onStep = null, noRoom, newId = () => crypto.randomUUID() }) {
  const results = [];
  const alreadyHere = [];
  for (const part of walk.parts || [walk]) {
    const documents = (await device.list()).map((row) => ({ ...row, file_path: row.id }));
    let drawings = 0;
    const { sendWalkToProject, ...rest } = steps;
    const sent = await sendWalkToProject({
      ...rest,
      supabase: null, walk: part, template, categoryFor, keepWaiting: true, download: part.download, newId,
      openDoc: device.openDoc,
      addPdfToProject: async (file, _name, floor) => {
        onStep?.();
        // The file it was saved from is still here: its own annotations are not laid over it twice.
        const own = part.source === 'Survey' ? await ownDocumentOf({
          floor, blob: file, documents, readFile: async (id) => { const kept = await device.read(id); return kept && new Blob([kept.bytes]); },
        }) : null;
        const kept = own || await device.keep(file);
        if (!kept) throw new Error(noRoom);
        if (documents.some((row) => row.id === kept.id)) alreadyHere.push(kept.name);
        else drawings += 1;
        return { id: kept.id, name: kept.name };
      },
    });
    results.push({ ...sent, drawings });
  }
  return {
    ...(results.length > 1 ? joinJobResults(results) : results[0]),
    template, isWalk: walk.source === 'Walkthru', source: walk.source || null, alreadyHere,
    mediaNeedsAccount: (walk.parts || [walk]).flatMap(mediaOf),
  };
}
