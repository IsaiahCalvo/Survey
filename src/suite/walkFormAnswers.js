// What people typed into a PDF's own form boxes in Walkthru, put in those boxes
// before the drawing comes into Survey (KAL-1033). Walkthru keeps the words by
// file and by the box's own number in it, as Survey does.
import { fillFormFields } from '../utils/pdfFormFieldExport.js';

const PAGE = 1000;
const TABLE_MISSING = /^(PGRST205|42P01)$/;

/** Every answer in a walk: file id -> its answers. */
export async function readFormAnswers(supabase, walkthroughId) {
  const byFile = new Map();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.schema('walkthru').from('pdf_form_values')
      .select('asset_id, field_id, field_name, field_type, value')
      .eq('walkthrough_id', walkthroughId).order('id').range(from, from + PAGE - 1);
    if (error && TABLE_MISSING.test(error.code || '')) return byFile;
    if (error) throw new Error(`Could not read the answers typed into the walk's forms: ${error.message || error}`);
    for (const row of data || []) {
      if (!byFile.has(row.asset_id)) byFile.set(row.asset_id, []);
      byFile.get(row.asset_id).push({ fieldId: row.field_id, fieldName: row.field_name, fieldType: row.field_type, value: row.value });
    }
    if ((data || []).length < PAGE) return byFile;
  }
}

/** fillForm(), for sendWalkToProject: the drawing with its answers in it, or the one given when it has none. */
export const walkFormFiller = (byFile) => async ({ assetId, blob }) => {
  const answers = byFile.get(assetId);
  if (!answers?.length) return blob;
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const filled = await fillFormFields(bytes, answers);
  return filled === bytes ? blob : new Blob([filled], { type: 'application/pdf' });
};
