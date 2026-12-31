import { copyBlock, manageSelectionBlock, shareBlockReason } from './documentPermissions.js';

// An invite targets one cloud document. Check before dropping device files
// so Share never silently acts on only part of a mixed selection.
export function documentSelectionShareBlock(docs, userId) {
  if (!docs.length) return 'Select a document to share';
  if (docs.length > 1) return 'Share one document at a time';
  return shareBlockReason(docs[0], userId);
}

// Files stored only in this browser have no server document ID. Actions
// which need one cannot act on part of a selection without saying so.
export function cloudDocumentSelectionBlock(docs, userId) {
  if (!docs.length) return 'Select a document first.';
  if (!docs.some((doc) => doc.device_file)) return null;
  return userId
    ? 'Save the files on this device to your account first, or deselect them.'
    : 'Sign in and save the files on this device to your account first.';
}

// Duplicate creates new cloud copies without changing the originals.
export function duplicateSelection(docs, userId) {
  const files = docs.filter((doc) => !doc.device_file);
  const skipped = docs.length - files.length;
  return {
    files,
    reason: files.length && userId ? copyBlock(files, userId) : cloudDocumentSelectionBlock(docs, userId),
    notice: skipped === 0 ? null : skipped === 1
      ? 'Skipped 1 file stored only on this device.'
      : `Skipped ${skipped} files stored only on this device.`,
  };
}

export function documentMoreItems({ docs, reason, addLabels, registerItems, merge, download = null }) {
  if (!docs.length) return [];
  return [
    // KAL-907 round 4: Download sits in the bulk menus too (a zip of the
    // picked documents with their marks, homeBulkDownload.js).
    ...(download ? [{ key: 'download', icon: 'download', label: docs.length > 1 ? 'Export PDFs' : 'Export PDF', reason, onClick: download }] : []),
    ...(addLabels ? [{ label: 'Add labels…', reason, onClick: addLabels }] : []),
    ...registerItems,
    ...(merge && docs.length > 1 ? [{ label: 'Merge into one PDF', reason, onClick: merge }] : []),
  ];
}

// CSV is generated on the device. The other register actions need all the
// documents to be saved to the account before they can use their IDs.
export function documentRegisterItems({ docs, reason, reviewOn, open, exportCsv }) {
  if (!docs.length) return [];
  const choice = (key, icon, label) => ({
    key, icon, label, reason,
    onClick: () => open(key, docs.map((doc) => doc.id)),
  });
  return [
    ...(reviewOn ? [choice('status', 'check', 'Set status…'), choice('assign', 'users', 'Assign…')] : []),
    choice('discipline', 'layers', 'Set discipline…'),
    { key: 'csv', icon: 'fileCsv', label: 'Export list (CSV)', onClick: exportCsv },
  ];
}

// Keep the exact files shown in the dialog. If one left the list, don't
// silently transfer the remaining files or a later selection.
export function confirmedTransferFiles(files, visibleIds) {
  const visible = new Set(visibleIds);
  if (files.some((file) => !visible.has(file.id))) {
    throw new Error('The document list changed. Close this window and select the files again.');
  }
  return files;
}

// Account files go to Archive for 30 days. A device file is gone after
// the short Undo window. Never combine these two kinds of deletion.
export function documentDeleteBlock(docs, userId) {
  if (!docs.length) return 'Select a file to delete.';
  if (docs.some((doc) => doc.device_file)) {
    return docs.every((doc) => doc.device_file)
      ? null
      : 'Delete device files separately from account files. Only account files go to Archive.';
  }
  return manageSelectionBlock(docs, userId, 'delete');
}

export async function deleteDocumentSelection(docs, userId, deleteLocal, archive) {
  if (documentDeleteBlock(docs, userId)) return false;
  const run = docs[0].device_file ? deleteLocal : archive;
  return Boolean(run) && (await run(docs)) !== false;
}
