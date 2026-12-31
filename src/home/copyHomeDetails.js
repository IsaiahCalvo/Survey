// What Home shows beside a document's name goes with a copy of it: your labels,
// the review status, the mark count and the discipline (its marks go in cloneDocument.js).
import { listDocumentReviews, reportMarkupCount, setDocumentReview } from './documentReview.js';

/**
 * Never throws: a copy without a label is still a whole copy. The review
 * owner stays behind, the copy's own people pick theirs.
 */
export async function copyHomeDetails(client, userId, fromId, toId) {
  if (!client || !userId || !fromId || !toId) return;
  const ask = async (what, run) => {
    try {
      const { error } = (await run()) || {};
      if (error) throw error;
    } catch (error) { console.warn(`[document-copy] ${what} not copied:`, error?.message || error); }
  };
  await Promise.all([
    ask('labels', async () => {
      const { data, error } = await client.from('document_tags').select('tag').eq('user_id', userId).eq('document_id', fromId);
      if (error || !data?.length) return { error };
      return client.from('document_tags').upsert(
        data.map(({ tag }) => ({ user_id: userId, document_id: toId, tag })),
        { onConflict: 'user_id,document_id,tag', ignoreDuplicates: true },
      );
    }),
    ask('review status', async () => {
      const { status, markupCount } = (await listDocumentReviews(client, [fromId])).get(fromId) || {};
      if (status) await setDocumentReview(client, { documentId: toId, status });
      // The copy has the same marks. Without its count the row stood a line
      // shorter than its neighbours until somebody opened it.
      if (Number.isFinite(markupCount)) await reportMarkupCount(client, toId, markupCount);
    }),
    ask('discipline', async () => {
      const { data, error } = await client.rpc('list_sheet_register', { p_document_ids: [fromId] });
      const discipline = data?.[0]?.discipline;
      if (error || !discipline) return { error };
      return client.rpc('set_document_discipline', { p_document_id: toId, p_discipline: discipline });
    }),
  ]);
}
