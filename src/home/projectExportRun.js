import { LIBRARY_ID_CHUNK_SIZE } from '../hooks/libraryPagination.js';
import { readProjectRows } from '../projectItems/projectItemPages.js';
// Export project (Nightly flag 'project-export'): builds the zip on the
// device. Rules and names: projectExport.js. Marks are read from the cloud
// copy of each file's annotation store (read only, the way "Upload as new
// version" reads it) and written into the PDF with the viewer's own Export
// writer, so a file comes out as "Download with marks" would give it.
// jszip, pdf-lib and the writer load only when an export runs.

import { loadMarkAuthorNamer, memberMarkAuthor } from '../utils/exportMarkAuthors.js';
import { shownPageSize } from '../../supabase/functions/_shared/suite/pdfShownBox.js';
import { commentsPathFor, projectExportPlan, projectZipName } from './projectExport.js';

const BOM = '﻿';

async function bytesOf(blob) {
  if (blob instanceof Uint8Array) return blob;
  if (blob instanceof ArrayBuffer) return new Uint8Array(blob);
  return new Uint8Array(await blob.arrayBuffer());
}

/** Older copies of each file: { [currentId]: [rows with versionNumber / isCurrent] }. */
async function loadOlderVersions(client, documents, failed, isCancelled) {
  const { listDocumentVersions } = await import('../services/documentVersionService.js');
  const chains = new Map();
  const stored = documents.filter(doc => doc?.file_path);
  // Bound simultaneous requests on large projects. The version service
  // returns at most 501 entries per file (the database's chain limit).
  for (let start = 0; start < stored.length; start += 8) {
    if (isCancelled()) return {};
    await Promise.all(stored.slice(start, start + 8).map(async (doc) => {
      try {
        const chain = await listDocumentVersions(client, doc.id);
        if (!chain.some(v => v.id === doc.id && v.isCurrent)) throw new Error('Missing current revision');
        chains.set(doc.id, chain.filter(v => v.id !== doc.id && !v.isCurrent));
      } catch {
        failed.push(`${doc.name || 'Untitled'} (revisions unavailable)`);
      }
    }));
  }
  const ids = [...new Set([...chains.values()].flat().map(v => v.id))];
  const rows = new Map();
  for (let start = 0; start < ids.length; start += LIBRARY_ID_CHUNK_SIZE) {
    if (isCancelled()) return {};
    const chunk = ids.slice(start, start + LIBRARY_ID_CHUNK_SIZE);
    const { data, error } = await readProjectRows(() => client.from('documents')
      .select('id, name, file_path, sheet_number, sheet_revision')
      .in('id', chunk));
    // A missing row is reported with the affected revision below.
    if (!error) for (const row of data) rows.set(row.id, row);
  }
  const out = {};
  for (const [currentId, chain] of chains) {
    out[currentId] = [];
    for (const v of chain) {
      const row = rows.get(v.id);
      if (!row?.file_path) failed.push(`${v.name || 'Untitled'} (revision ${v.versionNumber} unavailable)`);
      else out[currentId].push({ ...row, versionNumber: v.versionNumber, isCurrent: false });
    }
  }
  return out;
}

/** The page sizes the viewer measures (pdf.js at scale 1: its box as shown, turned with /Rotate). */
async function pageSizesOf(bytes) {
  const { PDFDocument } = await import('pdf-lib');
  const pdf = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  const sizes = {};
  pdf.getPages().forEach((page, i) => {
    sizes[i + 1] = shownPageSize(page);
  });
  return sizes;
}

/**
 * The file with its marks, or its stored bytes when it has none. With
 * `actorUserId`, work on this device that is not sent yet is in it too, and a
 * file kept here needs no internet (KAL-1037).
 */
export async function withStoredMarks(client, documentId, bytes, { actorUserId = null, ...options } = {}) {
  const here = actorUserId ? await import('./homeDownloadRun.js') : null;
  const doc = here && await here.marksHeldHere(documentId, actorUserId)
    ? await here.readMarks(documentId, actorUserId, client)
    : await (await import('../services/documentVersionMarks.js')).loadStoredAnnotationDoc(client, documentId, { complete: true });
  try {
    return await withMarksFrom(doc, documentId, bytes, options);
  } finally {
    try { doc.destroy(); } catch { /* */ }
  }
}

// Pages as records: moves, deletes, turns and added pages are a list kept with
// the marks, over the PDF as stored. The marks sit on the listed pages, so the
// file that leaves the app is built from the list (as the viewer's
// getExportSourcePdf does). A list made for other bytes is not used.
export async function pagesAsShown(records, bytes) {
  if (!records) return bytes;
  const [{ pageRecordsFitBase, normalizePageRecords, isIdentityPageRecords, pageRecordsToOperations }, { computeContentSha256 }] = await Promise.all([
    import('../utils/pageRecords.js'),
    import('../services/contentHash.js'),
  ]);
  const { PDFDocument } = await import('pdf-lib');
  const { plainPdfBytes } = await import('../utils/plainPdf.js');
  const plain = await plainPdfBytes(bytes);
  const base = await PDFDocument.load(plain, { updateMetadata: false });
  const baseCount = base.getPageCount();
  if (!pageRecordsFitBase(records, await computeContentSha256(bytes), baseCount)) return bytes;
  const { pages } = normalizePageRecords(records);
  if (isIdentityPageRecords(pages, baseCount)) return bytes;
  const buffer = () => new Uint8Array(plain).slice().buffer;
  const { operations } = pageRecordsToOperations(pages, baseCount);
  const steps = operations.map((step) => (step.type === 'restore' && !step.entry?.blank ? { ...step, baseBytes: buffer() } : step));
  const { mutatePdfPagesOffThread } = await import('../utils/pdfPageMutationOffThread.js');
  const { withoutDeletedPages } = await import('../utils/exportPdfBytes.js');
  return new Uint8Array(await withoutDeletedPages(await mutatePdfPagesOffThread(buffer, steps)));
}

/**
 * A stored PDF and an open annotation document as the viewer shows them, for
 * the job file: page changes made, marks on a hidden layer left out.
 */
export async function shownForExport(handle, pdf) {
  const [{ LAYERS_META_KEY, hiddenLayerIdSet, withoutHiddenLayers }, { PAGE_RECORDS_META_KEY }] = await Promise.all([
    import('../utils/layers.js'),
    import('../utils/pageRecords.js'),
  ]);
  const bytes = await bytesOf(pdf);
  const shown = await pagesAsShown(handle.getMeta(PAGE_RECORDS_META_KEY), bytes);
  return {
    pdf: shown === bytes ? pdf : new Blob([shown], { type: 'application/pdf' }),
    annotationsByPage: withoutHiddenLayers(handle.getByPage(), hiddenLayerIdSet(handle.getMeta(LAYERS_META_KEY))),
  };
}

/** The shared Bookmarks list as the file's outline, over the pages as shown. */
async function withSharedBookmarks(doc, records, storedBytes, bytes) {
  const [{ META_MAP }, { isSidebarMetaKey, readSharedSidebar }, { commentSheetKeys }, { normalizePageRecords, pageRecordsFitBase }, { computeContentSha256 }] = await Promise.all([
    import('../services/annotationDocStore.js'),
    import('../utils/sharedSidebar.js'),
    import('../utils/commentSheets.js'),
    import('../utils/pageRecords.js'),
    import('../services/contentHash.js'),
  ]);
  const entries = {};
  doc.getMap(META_MAP).forEach((value, key) => { if (isSidebarMetaKey(key)) entries[key] = value; });
  if (!Object.keys(entries).length) return bytes;
  const { PDFDocument } = await import('pdf-lib');
  const { plainPdfBytes } = await import('../utils/plainPdf.js');
  const pageCount = (await PDFDocument.load(await plainPdfBytes(storedBytes), { updateMetadata: false })).getPageCount();
  const sha = await computeContentSha256(storedBytes);
  const pages = records && pageRecordsFitBase(records, sha, pageCount) ? normalizePageRecords(records).pages : Array.from({ length: pageCount }, (_, index) => ({ src: index + 1, rot: 0 }));
  const shared = readSharedSidebar(entries, commentSheetKeys(pages, sha));
  if (!shared) return bytes;
  const { withBookmarkOutline } = await import('../utils/pdfOutline.js');
  return withBookmarkOutline(await plainPdfBytes(bytes), shared.bookmarks);
}

/** The same from a copy of the marks already read (`doc` is changed, never written back). */
export async function withMarksFrom(doc, documentId, storedBytes, options = {}) {
  const { getMetaValue } = await import('../services/annotationDocStore.js');
  const { PAGE_RECORDS_META_KEY } = await import('../utils/pageRecords.js');
  const records = getMetaValue(doc, PAGE_RECORDS_META_KEY);
  return withSharedBookmarks(doc, records, storedBytes, await withDrawnMarksFrom(doc, documentId, storedBytes, options));
}

async function withDrawnMarksFrom(doc, documentId, storedBytes, { authorNameFor = null } = {}) {
  const [
    store,
    { carryOverLegacyMarks },
    { deriveCalloutsFromByPage },
    { surveyMarkerRenderEntry },
    { normalizeSurveyMarkerColor },
    { LAYERS_META_KEY, hiddenLayerIdSet, withoutHiddenLayers },
    { PAGE_PRESENTATION_META_KEY, normalizePagePresentations },
    { PAGE_RECORDS_META_KEY },
    { EMBEDDED_IMPORT_MARKER_KEY },
  ] = await Promise.all([
    import('../services/annotationDocStore.js'),
    import('../services/legacyMarksCarryOver.js'),
    import('../utils/calloutAnnotationBridge.js'),
    import('../utils/surveyMarkerFamily.js'),
    import('../viewerShared.js'),
    import('../utils/layers.js'),
    import('../utils/pagePresentation.js'),
    import('../utils/pageRecords.js'),
    import('../utils/embeddedImportGate.js'),
  ]);
  const bytes = await pagesAsShown(store.getMetaValue(doc, PAGE_RECORDS_META_KEY), storedBytes);
  const pageTransformations = normalizePagePresentations(store.getMetaValue(doc, PAGE_PRESENTATION_META_KEY));
  const mirrored = Object.values(pageTransformations).some((state) => state.mirrorH || state.mirrorV);
  // Marks from older builds still sit in the old map until the file is
  // reopened; the viewer carries them on open, so do the same here (this
  // copy is never written back).
  carryOverLegacyMarks(doc, { origin: 'project-export' });
  // Marks on a hidden layer stay out, as in the viewer's export.
  const allByPage = store.docToByPage(doc);
  const hiddenLayers = hiddenLayerIdSet(store.getMetaValue(doc, LAYERS_META_KEY));
  const byPage = withoutHiddenLayers(allByPage, hiddenLayers);
  const rawMarkers = store.docToSurveyMarkers(doc) || {};
  const surveyMarkers = {};
  for (const [annotationId, marker] of Object.entries(rawMarkers)) {
    if (!marker?.pageNumber || !marker?.bounds) continue;
    const entry = surveyMarkerRenderEntry(annotationId, marker, normalizeSurveyMarkerColor);
    surveyMarkers[annotationId] = {
      ...marker,
      annotationId,
      color: entry ? (entry.color || null) : (marker?.color || null),
      needsEntity: entry ? entry.needsEntity === true : marker?.needsEntity === true,
    };
  }
  const count = Object.values(byPage || {}).reduce((n, page) => n + (page?.objects?.length || 0), 0);
  const markerCount = Object.keys(surveyMarkers).length;
  // #2313: marks drawn in Survey mode come out too, as in the viewer's export.
  const drawnInSurvey = Object.values(byPage || {}).some((page) => (page?.objects || []).some((obj) => (obj?.moduleId ?? obj?.spaceId ?? null) != null));
  // Removing the last embedded annotation leaves no drawable objects.
  const deletedPdfAnnotations = store.docToDeletedPdfAnnotations(doc);
  if (!count && !markerCount && !deletedPdfAnnotations.length && !mirrored) return bytes;
  const { savePDFWithAnnotationsPdfLib } = await import('../utils/pdfAnnotationsPdfLib.js');
  const { plainPdfBytes } = await import('../utils/plainPdf.js');
  const plain = await plainPdfBytes(bytes);
  const out = await savePDFWithAnnotationsPdfLib(
    new Blob([plain], { type: 'application/pdf' }),
    byPage,
    await pageSizesOf(plain),
    null,
    {
      returnBytes: true,
      actionType: 'pdf-export',
      documentId,
      callouts: deriveCalloutsFromByPage(byPage),
      ...(mirrored ? { pageTransformations } : {}),
      surveyMarkers,
      activeModuleId: markerCount > 0 || drawnInSurvey ? '*' : null,
      ...(authorNameFor ? { authorNameFor } : {}),
      spaces: [],
      deletedPdfAnnotations,
      documentMarks: { annotationsByPage: allByPage, surveyMarkers: rawMarkers, importMarker: store.getMetaValue(doc, EMBEDDED_IMPORT_MARKER_KEY) || null },
      requireCompleteAnnotations: true,
    },
  );
  if (!out?.byteLength) throw new Error('No marked PDF was produced.');
  return new Uint8Array(out);
}

async function addComments(zip, client, files, taken, failed, isCancelled) {
  const [{ listCommentPeople, listMarkComments, personLabel }, { commentsCsv }, { placeComments }] = await Promise.all([
    import('../services/markComments.js'),
    import('../utils/exportFilters.js'),
    import('../utils/commentSheets.js'),
  ]);
  let added = 0;
  for (const file of files) {
    if (isCancelled()) break;
    const name = file.path.slice(file.path.indexOf('/') + 1);
    let comments;
    try { comments = placeComments(await listMarkComments(client, file.documentId)); }
    catch { failed.push(`${name} (comments unavailable)`); continue; }
    if (!comments.some((c) => c && !c.deletedAt)) continue;
    let people = [];
    try { people = await listCommentPeople(client, file.documentId); }
    catch { failed.push(`${name} (comment authors unavailable)`); }
    const csv = commentsCsv(comments, {
      documentName: String(file.doc?.name || '').replace(/\.pdf$/i, ''),
      nameOf: (id) => personLabel(people.find((p) => p.id === id) || null),
    });
    zip.file(commentsPathFor(taken, file.path), `${BOM}${csv}`, { compression: 'DEFLATE' });
    added += 1;
  }
  return added;
}

async function addRegisters(zip, client, project, documents, lookupMember) {
  const [{ ITEM_KINDS, itemsCsv, registerFileName }, { loadLatestComments }] = await Promise.all([
    import('../projectItems/projectItems.js'),
    import('../projectItems/projectItemsData.js'),
  ]);
  const { data, error } = await readProjectRows(() => client.from('project_items')
    .select('id, kind, number, title, description, status, assignee_id, due_date, tags, links, created_by, created_at, updated_at, archived_at')
    .eq('project_id', project.id)
    .is('archived_at', null)
    .order('number', { ascending: true }));
  if (error) throw new Error('Could not load issues and tasks. Please retry the export.');
  if (!data.length) return 0;
  const latest = await loadLatestComments(project.id, { client });
  let added = 0;
  for (const kind of Object.keys(ITEM_KINDS)) {
    const list = data.filter((item) => item.kind === kind);
    if (!list.length) continue;
    const csv = itemsCsv(list, {
      memberName: (id) => lookupMember?.(id)?.name || '',
      docName: (id) => documents.find((d) => d.id === id)?.name || '',
      lastComment: (id) => latest?.get?.(id) || '',
    });
    zip.file(`Issues/${registerFileName(project.name, kind)}`, csv, { compression: 'DEFLATE' });
    added += 1;
  }
  return added;
}

/**
 * Build the zip. options: { allRevisions, withMarks, comments, issues,
 * restrict }. restrict (Nightly 'restrict-editing'): every PDF opens freely
 * but needs one password, made here and returned, to change.
 * download(filePath) -> Blob (useStorage's downloadDocument).
 * onProgress({ done, total, phase }); isCancelled() stops between files.
 * -> { bytes, fileName, count, failed: [names], skipped: [names], password } or null when cancelled.
 */
export async function buildProjectExport({
  client, project, documents = [], options = {}, download, lookupMember = null, actorUserId = null,
  onProgress = () => {}, isCancelled = () => false,
}) {
  const { default: JSZip } = await import('jszip');
  const failed = [];
  const versions = options.allRevisions ? await loadOlderVersions(client, documents, failed, isCancelled) : {};
  const { files, skipped } = projectExportPlan({ documents, versions, allRevisions: Boolean(options.allRevisions) });
  const zip = new JSZip();
  const taken = new Set(files.map((f) => f.path));
  let count = 0;
  const lock = options.restrict ? await import('../utils/restrictPdfEditing.js') : null;
  const password = lock ? lock.makeEditPassword() : null;
  for (const [i, file] of files.entries()) {
    if (isCancelled()) return null;
    onProgress({ done: i, total: files.length, phase: 'files' });
    try {
      let bytes = await bytesOf(await download(file.filePath));
      if (options.withMarks !== false) {
        try {
          bytes = await withStoredMarks(client, file.documentId, bytes, {
            actorUserId,
            authorNameFor: memberMarkAuthor(lookupMember, await loadMarkAuthorNamer(client, file.documentId, null)),
          });
        } catch (error) {
          // An original may contain annotations the user removed.
          console.warn('[projectExport] marked PDF omitted', file.documentId, error);
          failed.push(`${file.path.slice(file.path.indexOf('/') + 1)} (marks unavailable)`);
          continue;
        }
      }
      // A file that should be locked and can't be stays out (and is listed).
      if (lock) bytes = (await lock.restrictPdfEditing(bytes, { password })).bytes;
      zip.file(file.path, bytes);
      count += 1;
    } catch (error) {
      console.warn('[projectExport] file not added', file.documentId, error);
      failed.push(file.path.slice(file.path.indexOf('/') + 1));
    }
  }
  if (isCancelled()) return null;
  const pdfCount = count;
  onProgress({ done: files.length, total: files.length, phase: 'lists' });
  if (options.comments !== false) count += await addComments(zip, client, files.filter((f) => zip.file(f.path)), taken, failed, isCancelled);
  if (isCancelled()) return null;
  if (options.issues !== false) {
    try {
      count += await addRegisters(zip, client, project, documents, lookupMember);
    } catch (error) {
      // The files are good without the lists: save them, and say what is missing.
      console.warn('[projectExport] registers not added', error);
      failed.push('Issues and Tasks registers (unavailable)');
    }
  }
  if (isCancelled()) return null;
  onProgress({ done: files.length, total: files.length, phase: 'zip' });
  const bytes = await zip.generateAsync({ type: 'uint8array' });
  return { bytes, fileName: projectZipName(project?.name, count), count, failed, skipped, password: pdfCount ? password : null };
}
