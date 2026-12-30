// Which Categories nobody here can use any more (KAL-1005).
//
// A Category id that is in none of the Templates on this screen may be gone
// (its Template was deleted or archived), or only out of sight: the list is
// still loading, or its owner hasn't shared it. Only the database can tell
// (gone_template_categories). No answer is no proof, and without proof a
// device's stored Category is never changed.

/** Every Category id these Templates hold. */
export function knownCategoryIds(templates) {
  const ids = new Set();
  for (const template of templates || []) {
    for (const mod of [...(template?.modules || []), ...(template?.spaces || [])]) {
      for (const category of mod?.categories || mod?.cats || []) if (category?.id != null) ids.add(category.id);
    }
  }
  return ids;
}

/** Those of `ids` that are proven gone for this document. */
export async function askGoneCategories({ client, documentId, ids }) {
  const asked = [...(ids || [])];
  if (!asked.length || !documentId) return new Set();
  try {
    const { data, error } = await client.rpc('gone_template_categories', { p_document_id: documentId, p_category_ids: asked });
    return new Set(error ? [] : data || []);
  } catch {
    return new Set();
  }
}

/** The versions of these Templates a document keeps: the ones its answers were given in. `handle` is the open document. */
export function templateVersions(handle, templates) {
  return (templates || []).map((template) => handle.getMeta(`surveyTemplateBinding:${template?.id}`))
    .filter((binding) => binding?.used && binding.snapshot).map((binding) => binding.snapshot);
}
