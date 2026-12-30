/**
 * Work that reached a drawing after its devices or pages had gone on to other
 * drawings goes after them (KAL-1055). offlineMarksSender.js asks for it, in the
 * background, with no document open for it.
 */
import { createDetachedYDoc } from '../lib/collab/ydocRegistry.js';
import { openAnnotationDoc } from '../services/annotationDocSync.js';
import { readPdfPageSizes } from './walkthruHandoffRun.js';
import { openOnSourcePages } from './sourcePages.js';
import { carryWentOn } from './wentOn.js';

const LONGEST_CHAIN = 50;

/** (id) => the version of a drawing in use now, or null when it is gone or locked. Throws when the server doesn't say. */
export const newestVersionOf = (client) => async (documentId) => {
  let id = documentId;
  for (let step = 0; step < LONGEST_CHAIN; step += 1) {
    const { data: row, error } = await client.from('documents').select('id, superseded_by, locked_at').eq('id', id).maybeSingle();
    if (error) throw new Error(`document read failed: ${error.message}`);
    if (!row) return null;
    if (!row.superseded_by) return row.locked_at ? null : id;
    id = row.superseded_by;
  }
  return null;
};

export async function carryLateWentOn({ client, actorId, documentId, open = openAnnotationDoc, carry = carryWentOn }) {
  const newestOf = newestVersionOf(client);
  const id = await newestOf(documentId);
  if (!id) return 0;
  const openDoc = openOnSourcePages((one) => open({
    // A copy of its own, straight from the server: the same drawing may be open on the screen.
    documentId: one, supabase: client, actorUserId: actorId, enableRealtime: false, enableLocal: false, writesWhole: true,
    doc: createDetachedYDoc(`late-went-on:${one}`),
  }), {
    supabase: client,
    pageSizesOf: async (row) => {
      const [{ data: pdf, error }, { loadPdfjs }] = await Promise.all([client.storage.from('documents').download(row.file_path), import('../utils/pdfWorkerConfig.js')]);
      if (error || !pdf) throw new Error('Could not download the drawing.');
      return readPdfPageSizes(pdf, loadPdfjs);
    },
  });
  return carry({ openDoc, documentId: id, newestOf });
}
