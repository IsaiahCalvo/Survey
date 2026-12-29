/* KAL-907 round 4: Download for two or more documents from Home (the bulk
   pane, the Select mode's More menu, the right-click menu on a selection).
   One document keeps the old path (it opens and the viewer's own Download
   with marks runs, utils/homeDownload.js). Several go in one zip made on
   this device, each PDF with its marks written in, as Export project makes
   them (projectExportRun.js withStoredMarks), named "Documents (N files).zip".
   A file only on this device, or one whose marks cannot be read, stays out
   and the toast says how many. jszip and the writer load only when used. */
import { exportFileBase, safeZipName, uniqueZipPath } from './projectExport.js';

export function bulkZipName(count) {
  const n = Math.max(0, Number(count) || 0);
  return `${safeZipName('Documents', 'Documents')} (${n} ${n === 1 ? 'file' : 'files'}).zip`;
}

/* The zip's entries, in list order, one per stored document. */
export function bulkDownloadPlan(documents = []) {
  const taken = new Set();
  const files = [];
  const skipped = [];
  for (const doc of documents) {
    if (!doc?.file_path || doc.device_file) { skipped.push(doc?.name || 'Untitled'); continue; }
    files.push({ doc, path: uniqueZipPath(taken, `${exportFileBase(doc)}.pdf`) });
  }
  return { files, skipped };
}

async function bytesOf(blob) {
  if (blob instanceof Uint8Array) return blob;
  if (blob instanceof ArrayBuffer) return new Uint8Array(blob);
  return new Uint8Array(await blob.arrayBuffer());
}

/* -> { saved, count, left } */
export async function downloadDocumentsZip({ client, user = null, documents, download, deliver = null }) {
  const { files, skipped } = bulkDownloadPlan(documents);
  const left = [...skipped];
  if (!files.length) return { saved: false, count: 0, left };
  const [{ default: JSZip }, { withStoredMarks }, { loadMarkAuthorNamer }] = await Promise.all([
    import('jszip'),
    import('./projectExportRun.js'),
    import('../utils/exportMarkAuthors.js'),
  ]);
  const zip = new JSZip();
  let count = 0;
  for (const { doc, path } of files) {
    try {
      let bytes = await bytesOf(await download(doc.file_path));
      bytes = await withStoredMarks(client, doc.id, bytes, { actorUserId: user?.id, authorNameFor: await loadMarkAuthorNamer(client, doc.id, user) });
      zip.file(path, bytes);
      count += 1;
    } catch (error) {
      console.warn('[homeBulkDownload] file not added', doc.id, error);
      left.push(doc.name || 'Untitled');
    }
  }
  if (!count) return { saved: false, count, left };
  const data = await zip.generateAsync({ type: 'uint8array' });
  const send = deliver || (await import('../utils/xfdfExport/deliverFile.js')).deliverGeneratedFile;
  const result = await send({
    data,
    fileName: bulkZipName(count),
    mimeType: 'application/zip',
    title: 'Download documents',
    filterName: 'Zip files',
    extensions: ['zip'],
  });
  return { saved: !result?.canceled, count, left };
}
