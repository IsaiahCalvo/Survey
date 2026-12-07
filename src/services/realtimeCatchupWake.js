// A tiny hand-off so the always-loaded YDocProvider can wake pending realtime
// catch-ups without importing annotationDocSync.js into the first load.
// annotationDocSync registers its retry when it loads; before that there is
// nothing waiting, so a wake does nothing.
let retry = null;

export function setRealtimeCatchupRetry(fn) {
  retry = typeof fn === 'function' ? fn : null;
}

/** Retry any catch-up read waiting on backoff for this document (or all). */
export function retryPendingRealtimeCatchups(documentId = null) {
  retry?.(documentId);
}
