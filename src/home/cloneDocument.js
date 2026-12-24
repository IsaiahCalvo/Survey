// src/home/cloneDocument.js
//
// KAL-443: copying a document into a project (Duplicate, Copy to project,
// Duplicate project) used to store the copy under a random id that only LOOKED
// like a content fingerprint (`{user}/{randomUUID}.pdf`) and left
// content_sha256 empty, so copies were invisible to duplicate detection
// (KAL-267) and mislabelled for the storage conversion tooling (KAL-281).
//
// A copy now carries the real fingerprint of its bytes, like every upload:
//   * the fingerprint is computed from the bytes actually copied (never trusted
//     from the source row — page edits change a stored file in place);
//   * the row goes through the same dedupe as a normal upload
//     (services/documentRowDedupe.js via the caller's createDocument). When the
//     destination already holds the same file, that document is reused and the
//     result is flagged `reusedExisting` — a rollback must never delete a
//     document the copy did not create;
//   * the bytes get the copy's OWN object, `{me}/{copyId}.pdf` — the same
//     "named by the row id" rule every new upload follows, and the exact path
//     the fork_document_file server function moves a row onto
//     (services/documentFileReplace.js), so a copy that is later page-edited
//     is already on its own object and is simply overwritten in place. (KAL-443
//     first used `{me}/{project|general}/copy-{copyId}.pdf`; rows made that
//     way keep it — documents.file_path is immutable.) The copy deliberately
//     does not share the source's object: a shared object would let editing
//     the original silently change the copy. The path is keyed by the copy's
//     stable id, so a retried batch overwrites the same object. A UUID is not a
//     64-hex digest, so the conversion tooling never mistakes it for a
//     content address.
//   * Duplicate INSIDE the same project is the one exception to the
//     fingerprint: the person asked for a second copy right next to the
//     original, and the database allows only one fingerprinted row per file
//     per person per project (documents_user_project_sha_uidx). Such a copy is
//     written without content_sha256 so Duplicate keeps working; it still gets
//     its own `{me}/{copyId}.pdf` object, and later uploads of the same file
//     keep deduping against the original.
//   * Duplicate PROJECT has the same exception for the second and later files
//     with the same bytes: the original project showed them all, so the copy
//     does too (`copiedShas`, #2570).
//
// The copy also gets the source's marks, on the same pages and spots, the way a
// new version does (services/documentVersionMarks.js, #2570).
//
// Pure: storage, row creation and hashing are injected.

import { ownDocumentObjectPath } from '../services/documentFileReplace.js';

export const REUSED_EXISTING_FLAG = 'reusedExisting';

/**
 * "Plan (Copy).pdf", or the first free "Plan (Copy 2).pdf" when `takenNames`
 * holds it. A copy of a copy counts on, it never nests "(Copy) (Copy)" (#2570).
 */
export function copyNameFor(sourceName, takenNames = []) {
  const name = sourceName || 'Untitled.pdf';
  const dot = name.toLowerCase().lastIndexOf('.pdf');
  const whole = dot >= 0 ? name.slice(0, dot) : name;
  const type = dot >= 0 ? name.slice(dot) : '';
  const stem = whole.replace(/(?: \(copy(?: \d+)?\))+$/i, '') || whole;
  const taken = new Set([...takenNames].map((entry) => String(entry || '').toLowerCase()));
  for (let n = 1; ; n += 1) {
    const candidate = `${stem} (Copy${n === 1 ? '' : ` ${n}`})${type}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}

/** The copy's own storage object, named by its row id (see above). */
export const copyObjectPath = (userId, copyId) => ownDocumentObjectPath(userId, copyId);

/** True for a copy result that is an already-existing document (dedupe hit). */
export const isReusedCopy = (value) => value?.[REUSED_EXISTING_FLAG] === true;

/**
 * @param {{
 *   source: object,                 // the documents row being copied
 *   projectId: string|null,         // destination project
 *   operationId?: string|null,      // stable id from a batch (idempotent retry)
 *   userId: string,                 // the signed-in person (owner of the copy)
 *   download: (filePath: string) => Promise<Blob>,
 *   upload: (file: File, objectPath: string) => Promise<string>,  // upsert into own folder
 *   removeObject?: (objectPath: string) => Promise<void>,         // best-effort cleanup
 *   createDocument: (row: object) => Promise<object>,             // dedupe-aware create
 *   computeSha: (bytes: Uint8Array) => Promise<string>,
 *   makeId?: () => string,
 *   takenNames?: Set<string>|null,  // names in use at the destination; the copy's is added
 *   copiedShas?: Set<string>|null,  // Duplicate project: fingerprints copied so far
 *   copyMarks?: (fromId: string, toId: string) => Promise<unknown>, // the source's marks (#2570)
 * }} args
 * @returns {Promise<object>} the copy's row; `reusedExisting: true` when the
 *   destination already had this file and that document was reused.
 */
export async function cloneDocumentIntoProject({
  source,
  projectId = null,
  operationId = null,
  userId,
  download,
  upload,
  removeObject = null,
  createDocument,
  computeSha,
  makeId = () => globalThis.crypto.randomUUID(),
  takenNames = null,
  copiedShas = null,
  copyMarks = null,
}) {
  if (!userId) throw new Error('Please sign in to copy documents.');
  const sourcePath = source?.file_path || source?.filePath;
  if (!sourcePath) throw new Error(`Document "${source?.name || 'Untitled'}" has no stored PDF.`);

  const blob = await download(sourcePath);
  const sourceProjectId = source.project_id ?? source.projectId ?? null;
  const secondCopyInPlace = sourceProjectId === (projectId ?? null);
  let contentSha = secondCopyInPlace
    ? null
    : await computeSha(new Uint8Array(await blob.arrayBuffer()));
  if (contentSha && copiedShas) {
    if (copiedShas.has(contentSha)) contentSha = null;
    else copiedShas.add(contentSha);
  }
  const copyName = copyNameFor(source.name, takenNames || []);
  takenNames?.add(copyName);

  // A batch copy supplies a stable UUID. The same key makes both the storage
  // upload and the documents insert idempotent after a committed-but-lost reply.
  const stableCopyId = operationId || makeId();
  const copyFile = new File([blob], copyName, { type: blob.type || 'application/pdf' });
  const uploadedPath = await upload(copyFile, copyObjectPath(userId, stableCopyId));

  let row;
  try {
    row = await createDocument({
      id: stableCopyId,
      name: copyName,
      file_path: uploadedPath,
      file_size: blob.size,
      page_count: source.page_count ?? null,
      project_id: projectId,
      archived: false,
      content_sha256: contentSha,
    });
  } catch (error) {
    // The row may have committed even though the response was lost. The batch
    // compensator reconciles this stable candidate by id; never remove its
    // bytes here based on the response alone.
    error.recoveryValue = { id: stableCopyId, file_path: uploadedPath };
    throw error;
  }
  if (!row?.id) throw new Error(`Could not copy "${source?.name || 'Untitled'}".`);
  if (row.id !== stableCopyId) {
    // The destination already had this file: the bytes just uploaded belong to
    // no row. Remove them (best effort — an orphan only costs space).
    if (typeof removeObject === 'function' && row.file_path !== uploadedPath) {
      try { await removeObject(uploadedPath); } catch { /* orphan only */ }
    }
    return { ...row, [REUSED_EXISTING_FLAG]: true };
  }
  if (copyMarks && source.id) {
    try {
      await copyMarks(source.id, row.id);
    } catch (error) {
      // A copy that lost its marks looks whole and is not: take it back.
      error.recoveryValue = { id: row.id, file_path: uploadedPath };
      throw error;
    }
  }
  return row;
}

/** Plain-English note for copies that landed on a document already there. */
export function describeReusedCopies(results, { projectName = null } = {}) {
  const reused = (Array.isArray(results) ? results : []).filter(isReusedCopy);
  if (reused.length === 0) return null;
  const where = projectName ? `“${projectName}”` : 'that project';
  if (reused.length === 1) {
    return `“${reused[0].name || 'This document'}” is already in ${where}, so no second copy was made.`;
  }
  return `${reused.length} of these files are already in ${where}, so no second copies were made.`;
}
