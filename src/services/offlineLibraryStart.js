/** Runs offlineLibrarySender.js for the signed-in person while the app is open. */
import { sendOfflineLibrary } from './offlineLibrarySender.js';
import { isAnythingWaiting, OFFLINE_LIBRARY_EVENT } from './offlineLibrary.js';
import { pendingUploadFiles } from './pendingUploadFiles.js';
import { takeOverCutUploads } from './uploadsCutShort.js';
import { offlineDocuments } from './offlineDocuments.js';
import { isDesktopApp } from './keepOpenedDocuments.js';
import { sendUnsentMarks, unsentDocuments, UNSENT_CHECK_MS } from './offlineMarksSender.js';
import { listQueuedDocuments } from './surveyMediaUploadQueue.js';
import { archiveDocument } from './documentArchiveService.js';
import { archiveProject } from './projectArchiveService.js';
import { archiveTemplate } from './templateArchiveService.js';
import { buildDocumentProvenance } from '../utils/documentProvenance.js';
import { isFeatureOn } from '../featureFlags.js';
import { onServerBack } from '../utils/serverReachable.js';
import { notifyLibraryChanged, notifyTemplatesChanged } from '../hooks/libraryChangeBus.js';

const ARCHIVE = { project: archiveProject, document: archiveDocument, template: archiveTemplate };

/** Then marks made offline, whose document may only now be on the server, then
 *  the photos and recordings on their markers. */
export function startOfflineSending({ client, userId, tier, fileStamp, onNote }) {
  const bucket = () => client.storage.from('documents');
  const env = {
    client,
    userId,
    files: pendingUploadFiles(),
    uploadPdf: async (path, bytes) => {
      const { error } = await bucket().upload(path, new Blob([bytes], { type: 'application/pdf' }), { upsert: true, contentType: 'application/pdf' });
      if (error) throw error;
    },
    removePdf: async (path) => { await bucket().remove([path]); },
    archive: async ({ type, id }) => {
      const result = await ARCHIVE[type](id);
      if (!result?.success) throw new Error(result?.error || 'Not moved to Archive yet.');
    },
    hasMarks: (id) => Boolean(unsentDocuments(userId)[id]),
    // The desktop app keeps what it opened; elsewhere the copy is only needed
    // until the marks made on it are sent.
    keepCopy: async ({ id, row, bytes }) => {
      if (!bytes || row.id !== id || !isFeatureOn('offline-docs') || !(isDesktopApp() || env.hasMarks(id))) return;
      const stamp = await fileStamp(row.file_path).catch(() => null);
      await offlineDocuments().pin({ actorId: userId, row, bytes: new Blob([bytes], { type: 'application/pdf' }), stamp, auto: true });
    },
    provenance: () => buildDocumentProvenance({ subscriptionTier: tier() }),
  };

  let stopped = false;
  const run = async () => {
    await takeOverCutUploads(userId).catch(() => {});
    if (isAnythingWaiting(userId)) {
      const { notes, sent } = await sendOfflineLibrary(env);
      if (stopped) return;
      notes.forEach(onNote);
      if (sent) { notifyLibraryChanged(); notifyTemplatesChanged(); }
    }
    if (!stopped) await sendUnsentMarks({ supabase: client, actorId: userId, fileStamp });
    if (stopped || !(await listQueuedDocuments()).size) return;
    const { sendClosedDocumentMedia } = await import('./waitingMarkerMedia.js');
    if (!stopped) await sendClosedDocumentMedia({ supabase: client, actorId: userId });
  };
  const onChange = ({ detail }) => { if (detail?.userId === userId && detail.queued) void run(); };
  window.addEventListener('online', run);
  window.addEventListener(OFFLINE_LIBRARY_EVENT, onChange);
  const unwatch = onServerBack(run);
  const timer = setInterval(run, UNSENT_CHECK_MS);
  void run();
  return () => {
    stopped = true;
    clearInterval(timer);
    unwatch();
    window.removeEventListener('online', run);
    window.removeEventListener(OFFLINE_LIBRARY_EVENT, onChange);
  };
}
