export function combineCollaborationSyncStatus({
  annotationStatus,
  transportState,
  isSharedDocument,
}) {
  // Opened from this device's kept copy (offline-docs) or kept only on this
  // device: the server cannot be asked, so whether the document is shared is
  // unknown and does not matter. 'blocked' (the server turned an edit down)
  // outranks any transport state.
  // 'try-out' (a guest's PDF with no document id) has no server at all.
  // Marks this device could not keep (KAL-1052) outrank it too.
  if (annotationStatus?.notOnDevice > 0) return annotationStatus;
  if (['offline-copy', 'device-only', 'blocked', 'try-out'].includes(annotationStatus?.stage)) return annotationStatus;
  if (annotationStatus?.stage === 'error' || annotationStatus?.healthy === false) {
    return annotationStatus;
  }
  if (isSharedDocument == null) {
    return {
      stage: 'hydrating',
      healthy: true,
      error: 'checking whether this document uses live collaboration',
    };
  }
  if (!isSharedDocument) return annotationStatus;
  if (transportState === 'offline') {
    return {
      stage: 'error',
      healthy: false,
      error: 'live collaboration is offline',
    };
  }
  if (transportState !== 'online') {
    return {
      stage: 'hydrating',
      healthy: true,
      error: null,
    };
  }
  return annotationStatus;
}

// A PDF opened with no account and no document id (the guest sample when
// device files are off) is saved nowhere. The chip says so, with no cloud
// check (#2379).
export const TRY_OUT_SYNC_STATUS = Object.freeze({ stage: 'try-out', healthy: true, error: null });

export function isTryOutDocument({ userId, documentId }) {
  return !userId && !documentId;
}
