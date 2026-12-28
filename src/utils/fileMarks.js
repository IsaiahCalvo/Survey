/**
 * fileMarks.js: marks that came inside a PDF, shown to someone who cannot
 * store them (a viewer, a commenter, a guest, or anyone while the document
 * is locked) before an editor's first open imports them for everyone
 * (embeddedImportGate.js).
 *
 * They are on screen only: laid over what the store holds, and taken out
 * again before anything is written. They carry the ids the import will store
 * them under, so the stored copy takes their place when it arrives.
 *
 * Pure JS, imported by the Node tests.
 */
import { selectEmbeddedImportObjects } from './embeddedImportGate.js';

const idOf = (object) => {
  const id = object?.id ?? object?.data?.id;
  return id == null ? null : String(id);
};

/** `byPage` with the file's marks it doesn't hold yet. */
export function withFileMarks(byPage, marksByPage, deletedPdfAnnotations = []) {
  let out = byPage || {};
  for (const [pageKey, marks] of Object.entries(marksByPage || {})) {
    const page = out[pageKey];
    const objects = Array.isArray(page?.objects) ? page.objects : [];
    const add = selectEmbeddedImportObjects(marks, Number(pageKey), {
      existingIds: new Set(objects.map(idOf)),
      deletedPdfAnnotations,
    });
    if (add.length === 0) continue;
    if (out === byPage) out = { ...byPage };
    // The file's marks lie under what people drew on top of them.
    out[pageKey] = { ...(page || {}), objects: [...add, ...objects] };
  }
  return out;
}

/** `byPage` without the file's marks, except those the store now holds. */
export function withoutFileMarks(byPage, marksByPage, isStored = () => false) {
  let out = byPage;
  for (const [pageKey, marks] of Object.entries(marksByPage || {})) {
    const page = out?.[pageKey];
    if (!Array.isArray(page?.objects)) continue;
    const ids = new Set(selectEmbeddedImportObjects(marks, Number(pageKey)).map(idOf));
    const objects = page.objects.filter((object) => !ids.has(idOf(object)) || isStored(idOf(object)));
    if (objects.length === page.objects.length) continue;
    if (out === byPage) out = { ...byPage };
    out[pageKey] = { ...page, objects };
  }
  return out;
}
