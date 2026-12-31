// Device files (flag device-files, 2026-11-10; on for everyone since
// KAL-658): open a PDF with no account, as Drawboard's "Temporary" files (drawboard-trial/file-model.md).
// services/deviceFiles.js keeps the PDF; the annotation store keeps its marks
// local-only under DEVICE_ACTOR_ID. This module is the glue the Documents
// list and the upload paths use.
import { useCallback, useEffect, useState } from 'react';
import { isFeatureOn, FLAGS_CHANGED_EVENT } from '../featureFlags.js';
import { beginLocalRename, confirmLocalRename, failLocalRename } from '../hooks/documentNameBus.js';
import { createDeviceFileDelete } from './deviceFileDelete.js';
import { renamedDocumentName } from './documentNameRules.js';
import {
  deviceFiles,
  DEVICE_FILES_CHANGED_EVENT,
  DEVICE_ACTOR_ID,
  DEVICE_FILE_LEAVE_EVENT,
  isDeviceDocumentId,
} from '../services/deviceFiles.js';
import { hearOtherTabs, tellOtherTabs } from '../services/deviceFilesTabs.js';
import { showToast } from '../utils/toast.js';

export const deviceFilesOn = () => isFeatureOn('device-files');

/**
 * Keep a browser File on this device and return a File the viewer can open
 * (id = the device id), or null when nothing can be kept (no IndexedDB).
 */
export async function keepFileOnDevice(file, { pageCount = null } = {}) {
  if (!file) return null;
  // The same PDF kept before reopens that copy, marks and all.
  const same = await deviceFiles().findSame?.(file);
  if (same) await deviceFiles().touch(same.id);
  const row = same || await deviceFiles().add({ name: file.name, bytes: file, pageCount });
  if (!row) return null;
  deviceFiles().markOpened?.(row.id);
  const opened = new File([file], row.name, { type: 'application/pdf' });
  opened.id = row.id;
  opened.deviceFile = true;
  opened.projectId = null;
  return opened;
}

/** Write a device file's changed pages, with their new count. False when nothing was written. */
export async function replaceDeviceFilePages(file) {
  const pageCount = await Promise.all([import('./pdfUploadWork.js'), import('../utils/pdfWorkerConfig.js')])
    .then(([{ readPdfPageCount }, { loadPdfjs }]) => readPdfPageCount(file, { readBlobAsArrayBuffer: (blob) => blob.arrayBuffer(), loadPdfjs }))
    .catch(() => undefined);
  const saved = await deviceFiles().replaceBytes(file.id, file, { pageCount });
  if (saved) tellOtherTabs({ leave: { id: file.id, why: 'pages' } });
  return saved;
}

/** A File for a device-file row, ready for the viewer; null if it is gone. */
export async function openDeviceFile(row) {
  const kept = await deviceFiles().read(row?.id);
  if (!kept) return null;
  // Last opened, kept in this browser (a visitor's file has no server row).
  deviceFiles().markOpened?.(kept.row.id);
  const file = new File([kept.bytes], kept.row.name, { type: 'application/pdf' });
  file.id = kept.row.id;
  file.deviceFile = true;
  file.projectId = null;
  return file;
}

/* The marks of a device file as one Yjs update (empty update when none). */
async function readDeviceMarks(documentId) {
  const [{ openAnnotationDoc }, Y] = await Promise.all([
    import('../services/annotationDocSync.js'),
    import('yjs'),
  ]);
  const handle = await openAnnotationDoc({
    documentId,
    supabase: null,
    actorUserId: DEVICE_ACTOR_ID,
    enableRealtime: false,
  });
  try {
    return Y.encodeStateAsUpdate(handle.doc);
  } finally {
    await handle.destroy();
  }
}

/* Lay a device file's marks into a fresh cloud document as this user's own
   edits: the store's update observer appends them to the cloud log. True
   only once the server took every one: the writes drained with nothing left
   queued, the store stayed healthy, and nothing was refused (quarantined).
   Anything less keeps the device copy, so no mark depends on a retry. */
async function carryMarksToCloud({ update, documentId, actorUserId, supabase }) {
  if (!update || update.byteLength <= 2) return true; // nothing drawn
  const [{ openAnnotationDoc }, Y] = await Promise.all([
    import('../services/annotationDocSync.js'),
    import('yjs'),
  ]);
  const handle = await openAnnotationDoc({ documentId, supabase, actorUserId, enableRealtime: false });
  try {
    const refusals = handle.getHistoryQuarantineGeneration?.() ?? 0;
    Y.applyUpdate(handle.doc, update);
    await handle.drain();
    // One checkpoint holding everything, so the next open reads it at once.
    // The log above is what keeps the marks; a failed checkpoint alone only
    // makes the next open slower.
    await handle.flushSnapshot().catch(() => false);
    const status = handle.getSyncStatus?.() || {};
    if (status.healthy === false || Number(status.queueSize) > 0) return false;
    if ((handle.getHistoryQuarantineGeneration?.() ?? 0) !== refusals) return false;
    return true;
  } finally {
    await handle.destroy();
  }
}

/* Close this device file's open tabs before its marks are read, so nothing
   drawn afterwards lands on a copy that is about to go. True if any closed. */
function leaveTabsHere(deviceId) {
  const detail = { deviceId, closed: false };
  try { globalThis.dispatchEvent?.(new CustomEvent(DEVICE_FILE_LEAVE_EVENT, { detail })); } catch { /* no DOM */ }
  return detail.closed;
}
function leaveOpenTabs(deviceId, why = 'deleted') {
  tellOtherTabs({ leave: { id: deviceId, why } });
  return leaveTabsHere(deviceId);
}

/* What another browser tab did to a file that may be open here. */
const LEFT_BECAUSE = {
  deleted: 'This file was deleted in another tab of your browser.',
  account: 'This file was saved to your account in another tab of your browser. Open it from Documents.',
  pages: 'The pages of this file changed in another tab of your browser. Open it again to see them.',
};
/* This tab is the one behind: a message shown now would be gone before anyone sees it. */
function whenLookedAt(say) {
  if (!document.hidden) { say(); return; }
  const onSeen = () => { if (document.hidden) return; document.removeEventListener('visibilitychange', onSeen); say(); };
  document.addEventListener('visibilitychange', onSeen);
}
hearOtherTabs(({ changed, renamed, leave }) => {
  if (renamed) confirmLocalRename(renamed.id, beginLocalRename(renamed.id, renamed.name));
  if (leave && leaveTabsHere(leave.id)) whenLookedAt(() => showToast(LEFT_BECAUSE[leave.why] || LEFT_BECAUSE.deleted, 'info'));
  if (changed) try { globalThis.dispatchEvent?.(new CustomEvent(DEVICE_FILES_CHANGED_EVENT)); } catch { /* no DOM */ }
});
const settle = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Save a device file to the signed-in account: upload it the normal way
 * (`upload(file)` resolves to the new document id), close its open tabs,
 * carry its marks across, then remove the device copy. The device copy is
 * kept if anything fails. `closedTabs` says a tab was open, so the caller can
 * open the cloud copy in its place (or the device copy again on a failure).
 */
export async function saveDeviceFileToAccount({ row, user, supabase, upload }) {
  if (!row?.id || !user?.id || typeof upload !== 'function') return { ok: false };
  const kept = await deviceFiles().read(row.id);
  if (!kept) return { ok: false, reason: 'gone' };
  const file = new File([kept.bytes], kept.row.name, { type: 'application/pdf' });
  const documentId = await upload(file);
  if (!documentId) return { ok: false, reason: 'upload' };
  const closedTabs = leaveOpenTabs(row.id, 'account');
  // The viewer lets go of its store as it unmounts; the marks stay in the
  // shared in-memory document, so this read still sees the last stroke. (A
  // tab of the browser that had it open stores its last one in this time.)
  await settle(250);
  try {
    const update = await readDeviceMarks(row.id);
    const accepted = await carryMarksToCloud({ update, documentId, actorUserId: user.id, supabase });
    if (!accepted) return { ok: false, reason: 'marks', documentId, closedTabs };
  } catch (error) {
    console.error('[deviceFiles] carrying marks failed', error);
    return { ok: false, reason: 'marks', documentId, closedTabs };
  }
  // Saved either way; say so if the device copy could not be cleared.
  const removed = await deviceFiles().remove(row.id).catch(() => false);
  return { ok: true, documentId, closedTabs, deviceCopyLeft: removed === false };
}

const { hiddenIds, deleteFiles } = createDeviceFileDelete({
  // Its open tab closes with it, as a deleted cloud document's does: a mark
  // drawn there would have nowhere to be saved.
  remove: (id) => { leaveOpenTabs(id); return deviceFiles().remove(id); },
  announce: () => {
    try { globalThis.dispatchEvent?.(new CustomEvent(DEVICE_FILES_CHANGED_EVENT)); } catch { /* no DOM */ }
  },
});
export const deleteDeviceFile = (row) => deleteFiles([row]);
export const deleteDeviceFiles = deleteFiles;

/** Rename a device file. The name bus tells its open tab and every list. */
export async function renameDeviceFile(row, nextName) {
  const name = renamedDocumentName(row?.name, nextName);
  if (!isDeviceDocumentId(row?.id) || !name) return false;
  const token = beginLocalRename(row.id, name);
  const saved = await deviceFiles().update(row.id, { name });
  if (saved) {
    confirmLocalRename(row.id, token);
    tellOtherTabs({ renamed: { id: row.id, name } });
  }
  else failLocalRename(row.id, token, row.name);
  return Boolean(saved);
}

/** Device-file rows for the Documents list, kept current. */
export function useDeviceFileRows() {
  const [enabled, setEnabled] = useState(deviceFilesOn);
  const [rows, setRows] = useState([]);
  useEffect(() => {
    const onFlags = () => setEnabled(deviceFilesOn());
    globalThis.addEventListener?.(FLAGS_CHANGED_EVENT, onFlags);
    return () => globalThis.removeEventListener?.(FLAGS_CHANGED_EVENT, onFlags);
  }, []);
  const reload = useCallback(() => {
    if (!enabled) { setRows([]); return; }
    deviceFiles().list()
      .then((list) => setRows(list.filter((row) => !hiddenIds.has(row.id))))
      .catch(() => setRows([]));
  }, [enabled]);
  useEffect(() => {
    reload();
    globalThis.addEventListener?.(DEVICE_FILES_CHANGED_EVENT, reload);
    return () => globalThis.removeEventListener?.(DEVICE_FILES_CHANGED_EVENT, reload);
  }, [reload]);
  return { enabled, rows };
}

export { isDeviceDocumentId };
