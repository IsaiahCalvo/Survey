import { useEffect, useState } from 'react';
import { listQueuedSurveyMedia, onSurveyMediaQueueChange } from '../services/surveyMediaUploadQueue.js';

/** What a waiting photo or recording says, on its tile and to a screen reader. */
export const WAITING_MEDIA_WORDS = 'Waiting for a signal to upload';

/** Saved items, then the ones still waiting. A file that has just landed shows once. */
export const withWaiting = (saved, waiting) => {
  const ids = new Set(saved.map((item) => item.id));
  return [...saved, ...(waiting || []).filter((item) => !ids.has(item.queued.mediaId))];
};

/**
 * A Survey Marker's files that wait on this device for a signal, as media
 * items: they open and play from here before they are sent. `lineId` is set on
 * the answer to a Photo or Signature line. `queued` is the queue's own row.
 * null until they have been read.
 */
export function useWaitingMedia(documentId, markerId) {
  const [waiting, setWaiting] = useState(null);
  useEffect(() => {
    if (!documentId || !markerId) { setWaiting([]); return undefined; }
    let live = true;
    // One link per file for as long as it waits: a second file must not stop
    // the one that is playing.
    const urls = new Map();
    const load = () => listQueuedSurveyMedia(documentId, markerId).then((rows) => {
      if (!live) return;
      const keys = new Set(rows.map((row) => row.key));
      for (const [key, url] of urls) if (!keys.has(key)) { URL.revokeObjectURL(url); urls.delete(key); }
      setWaiting(rows.filter((row) => row.blob).map((row) => {
        if (!urls.has(row.key)) urls.set(row.key, URL.createObjectURL(row.blob));
        return {
          id: `waiting-${row.key}`,
          kind: row.kind,
          name: row.meta?.line?.name || row.name,
          durationMs: row.durationMs || undefined,
          createdAt: new Date(row.createdAt || Date.now()).toISOString(),
          lineId: row.meta?.line?.id || null,
          legacyDataUrl: urls.get(row.key),
          waiting: true,
          queued: { key: row.key, documentId: row.documentId, mediaId: row.mediaId },
        };
      }));
    });
    void load();
    const off = onSurveyMediaQueueChange((docId) => { if (docId === documentId) void load(); });
    return () => {
      live = false;
      off();
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [documentId, markerId]);
  return waiting;
}
