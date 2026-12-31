// src/services/annotationDocSync.js
//
// The durable wiring on top of annotationDocStore's pure engine. Makes a
// document's Y.Doc survive everything:
//   * INSTANT local durability via y-indexeddb (works fully offline).
//   * DURABLE cloud persistence via the append-only annotation_updates log —
//     every Y.Doc mutation is written as one row BEFORE anything else, so a
//     mark can never be "rendered but never saved" again. There is no
//     documentId-timing gate: the moment a documentId exists, ops flush.
//   * FAST open via the latest annotation_snapshots row + the tail of ops after
//     it (Y.applyUpdate(snapshot) then replay).
//   * LIVE multi-device via Realtime inserts on annotation_updates.
//
// The Supabase + Yjs core is injectable-free of the browser: pass
// enableLocal:false / enableRealtime:false and it runs headlessly in Node
// against the real backend (see agent-cli/yjs-roundtrip.mjs), which is how the
// durable path is proved before the viewer is wired to it.

import * as Y from 'yjs';
import * as encoding from 'lib0/encoding';
import {
  createDetachedYDoc,
  getOrCreateYDoc,
  purgeYDoc,
  purgeYDocsByPrefix,
  releaseYDoc,
  ydocRefCount,
} from '../lib/collab/ydocRegistry.js';
import {
  createAnnotationOutbox,
  normalizeSnapshotIdentity,
} from './annotationDocOutbox.js';
import { isRefused, listenToRowNotes } from './rowNotes.js';
import { erasedPathSurvivorsShareGeometry } from '../utils/pageSpaceEraser.js';
import {
  ERASE_OUTBOX_MAP,
  applyEraseHistoryTransitionOnDoc,
  commitEraseIntent as commitEraseIntentOnDoc,
  drainEraseOutbox as drainEraseOutboxOnDoc,
  restoreEraseDeletionOnDoc,
} from '../utils/annotationEraseTransaction.js';
import { getAnnotationAuthorId } from '../lib/collab/permissionScope.js';
import { isFeatureOn } from '../featureFlags.js';
import { LAYERS_META_KEY } from '../utils/layers.js';
import {
  createAnnotationStorageKeyResolver,
  normalizeByPageAnnotationIdentities,
} from '../utils/annotationStorageIdentity.js';
import {
  ANNOTATIONS_MAP,
  DELETED_PDF_ANNOTATIONS_MAP,
  ERASER_OPS_MAP,
  META_MAP,
  SURVEY_MARKERS_MAP,
  SURVEY_MARKER_PARTS_MAP,
  deletedPdfAnnotationStorageKey,
  getAnnotationsMap,
  getDeletedPdfAnnotationsMap,
  getEraserOpsMap,
  getSurveyMarkerPartsMap,
  getSurveyMarkersMap,
  markerIdFromPartKey,
  extractAnnotationId,
  docToByPage,
  docToDeletedPdfAnnotations,
  syncByPageToDoc,
  encodeSnapshot,
  getMetaValue,
  metaKeyChanged,
  setMetaValue,
  docToMarkersGoneOn,
  holdDeliveredObjects,
  holdDeliveredSurveyMarkers,
  setMarkersGoneOn,
  docToSurveyMarkers,
  readSurveyMarkerValue,
  syncSurveyMarkersToDoc,
  createSurveyMarkerCaptureState,
  recordSurveyMarkerDelivery,
  recordSurveyMarkerObject,
  repairStackedInkDuplicates,
  createViewerCaptureState,
  recordViewerDelivery,
  recordViewerObject,
  getViewerEchoVersions,
  readAnnotationEntry,
  writeAnnotationMark,
  materializeAnnotationKeys,
  materializeObjectUnderLanes,
} from './annotationDocStore.js';
import {
  copyDurableMapValue,
  decodeAnnotationEntry,
  rootKeysChangedByTransaction,
} from './annotationMarkStore.js';
import { WAL_UPDATE_MAX_BYTES, splitYjsUpdate } from './annotationUpdateSplit.js';
import { carryOverLegacyMarks, legacyCarryOverChangedCount } from './legacyMarksCarryOver.js';
import { compactAnnotationStore } from './annotationStoreCompaction.js';
import { syncTrace } from './syncTrace.js';
import { shareWithOtherTabs } from './otherTabs.js';
import {
  acquireLiveBus,
  base64ToBytes,
  bytesToBase64,
} from './annotationLiveBus.js';
import {
  LIVE_EDIT_EXPIRE_MS,
  LIVE_EDIT_FLAG,
  LIVE_EDIT_MAX_ENTRIES,
  LIVE_EDIT_VERSION,
  applyLiveEditPatch,
  buildLiveEditEntries,
  carriesLiveEditFlag,
  liveEditToken,
  mergeLiveOverlays,
  parseLiveEditPayload,
  stripLiveEditObjects,
} from './annotationLiveOverlay.js';
import {
  LIVE_MARKER_VERSION,
  buildLiveMarkerPayload,
  collectLiveMarkerOverlay,
  parseLiveMarkerPayload,
} from './annotationLiveMarkers.js';
import {
  LIVE_STROKE_VERSION,
  applyRemoteLiveStroke,
  clearLiveStrokes,
  hasLiveStrokeGhosts,
  markLiveStrokesLanded,
  setLiveStrokeSink,
} from './annotationLiveStrokes.js';
import {
  LIVE_CURSOR_VERSION,
  applyRemoteLiveCursor,
  clearLiveCursors,
  setLiveCursorSink,
} from './annotationLiveCursors.js';
import {
  SPOTLIGHT_VERSION,
  applyRemoteSpotlight,
  setSpotlightSink,
} from './annotationSpotlight.js';
import {
  bytesToPgHex,
  gunzipBytes as gunzip,
  mergeCheckpointWithUpdate,
  pgHexToBytes,
} from './annotationCheckpointCore.js';
import {
  applyToCheckpointMirror,
  breakCheckpointMirror,
  checkpointCoveredUpdatesOffThread,
  compactAcceptedInWorker,
  createCheckpointMirror,
  prepareCheckpointUploadOffThread,
  requestMirrorCheckpoint,
  requestMirrorState,
} from './annotationCheckpointOffload.js';
import {
  canSubstituteCheckpointBody,
  registerCheckpointBody,
  releaseCheckpointBody,
} from './checkpointBodyFetch.js';
import { setRealtimeCatchupRetry } from './realtimeCatchupWake.js';
import { readStoredAuthUser } from '../utils/storedAuthUser.js';
import { commitNow, pageIsLeaving } from '../utils/leavingPage.js';

// The flat annotation store gets its OWN registry-managed Y.Doc, keyed apart
// from the legacy CRDT doc so the two never share a map. (The applyUpdate-only
// invariant requires all Y.Doc construction to live in the registry module.)
const REGISTRY_PREFIX = 'annoflat:';

/** True while a handle for this document and actor is open (a viewer). */
export function isAnnotationDocLive(documentId, actorUserId) {
  if (!documentId || !actorUserId) return false;
  return ydocRefCount(`${REGISTRY_PREFIX}${documentId}:${actorUserId}`) > 0;
}

// w33 (2026-09-25): routine checkpoints are rare and written by ONE screen.
// A checkpoint only shortens reopen (and records what a device's saved copy
// holds); the WAL row is what makes an edit durable and live. w32 measured
// today's main: 3 screens drawing 45 strokes made 45 WAL rows but 85
// checkpoint uploads (every screen ~1.2 s after each of its own edits, plus
// conflict retries that re-downloaded the whole snapshot). Now:
//   * the writer whose OWN row got a document seq that is a multiple of
//     CHECKPOINT_EVERY_ROWS checkpoints (seqs are document-local and gapless,
//     so exactly one screen owns each boundary, with no coordination);
//   * or a screen whose own rows since its last checkpoint add up to
//     CHECKPOINT_OWN_BYTES (a big import checkpoints once, after its last part);
//   * idle / close / tab hide: only a screen that wrote rows since the
//     checkpoint it knows of, only once the tail since it is at least
//     CHECKPOINT_MIN_TAIL_ROWS rows, and (idle) only the author of the newest
//     row, after CHECKPOINT_IDLE_MS with no own edit;
//   * a screen that only receives rows never checkpoints for them;
//   * before a routine upload one identity read: another screen's recent
//     checkpoint (under 2 x CHECKPOINT_EVERY_ROWS rows old) covers it (skip);
//     an older one is taken in first (prepareRoutineCheckpoint);
//   * durability repairs (failed append, gap after reconnect) and an explicit
//     save are unchanged.
// w35: another screen of the same user takes over an erase's follow-up work
// only when the erasing screen has not acknowledged it for this long.
const ERASE_OUTBOX_TAKEOVER_MS = 60_000;
const CHECKPOINT_EVERY_ROWS = 40;
const CHECKPOINT_OWN_BYTES = 512 * 1024;
const CHECKPOINT_MIN_TAIL_ROWS = 8;
const CHECKPOINT_IDLE_MS = 60_000;
// A due checkpoint waits for this long without an own append (a burst such
// as an import, one transaction per page, checkpoints once at its end).
const CHECKPOINT_DUE_QUIET_MS = 2_000;
const CHECKPOINT_DUE_MAX_WAIT_MS = 30_000;
const SNAPSHOT_RETRIES = 4;         // the checkpoint is the durability guarantee — retry hard
const SNAPSHOT_ENC_GZIP = 2;        // encoding_version 2 = gzipped Y.encodeStateAsUpdate
const CLOUD_REQUEST_TIMEOUT_MS = 15_000;
// Tail / catch-up reads fetch at most this many WAL rows per request. Rows
// written by this build are at most 256 KB, so a page is at most ~4 MB
// (~8 MB as hex). A page that times out (rows written before w26 can be
// several MB each) is retried with a quarter of the rows, down to one.
const WAL_READ_PAGE_ROWS = 16;
const GAP_REPAIR_RETRY_MS = 1_000;
const GAP_REPAIR_RETRY_MAX_MS = 30_000;
const REMOTE_ORIGIN = 'remote';
const HYDRATE_ORIGIN = 'hydrate';
const PERMISSION_ROLLBACK_ORIGIN = 'permission-rollback';
// 2026-10-07 (first-open save, owner-approved): a PDF's own markup imported
// on a document's first open is written by its own Yjs client in transactions
// with this origin and saved as ONE checkpoint (accepted state + the import),
// never as WAL rows. The user's edits keep the WAL to themselves meanwhile:
// they do not wait behind the import (only an edit of an imported mark waits
// for that checkpoint). Open screens learn about it from one small WAL row
// (BULK_CHECKPOINT_NOTICE_KEY) and take the stored checkpoint in.
const BULK_ORIGIN = 'bulk-import';
const BULK_NOTICE_ORIGIN = Object.freeze({ source: 'bulk-checkpoint-notice' });
export const BULK_CHECKPOINT_NOTICE_KEY = 'bulkCheckpointNotice';
const BULK_RETRY_BASE_MS = 1_000;
const BULK_RETRY_MAX_MS = 30_000;
const BULK_QUICK_RETRIES = 3;          // refusals retried at once (after catching up)
const BULK_QUIET_MS = 600;             // no local edit for this long before uploading
const BULK_QUIET_MAX_WAIT_MS = 8_000;  // ...but never wait longer than this
// w30 live previews (annotationLiveBus.js): another screen's NEW mark,
// broadcast the moment it was drawn, shown here as an overlay until its WAL row
// arrives. It never enters this screen's Y.Doc (so nothing can build on it,
// persist it, checkpoint it or write it back), and it is taken off the screen
// when its row arrives (the real mark then comes from the doc) or after
// LIVE_PREVIEW_EXPIRE_MS if it never does.
const LIVE_PREVIEW_MAX_BYTES = 48 * 1024;   // pen strokes are ~5 KB; bigger edits ride the WAL only
const LIVE_PREVIEW_RATE_PER_SEC = 20;       // sender: cap the extra messages (a drag is many rows)
const LIVE_PREVIEW_BURST = 40;
const LIVE_PREVIEW_RECEIVE_PER_SEC = 50;    // receiver: per writer, a flood is dropped
const LIVE_PREVIEW_EXPIRE_MS = 20_000;
const LIVE_PREVIEW_SWEEP_MS = 5_000;
const LIVE_PREVIEW_MAX_ENTRIES = 200;
const LIVE_PREVIEW_KEYS_MAX = 2_000;
// w32: overlay objects remembered for the capture (an edit made on one after
// it left the screen is still recognised). Whole marks: keep it small.
const LIVE_EDIT_TOKENS_MAX = 300;
const LIVE_EDIT_BASES_MAX = 1_500;
const LIVE_EDIT_FULL_EVERY = 8;
const LIVE_EDIT_FULL_MS = 500;
// Set on every preview object handed to the screen (never on a real mark), so
// any copy of one is recognised by applyByPage however it got there.
const LIVE_PREVIEW_FLAG = '__surveyLivePreview';
const DURABLE_MAP_NAMES = [
  ANNOTATIONS_MAP,
  DELETED_PDF_ANNOTATIONS_MAP,
  ERASER_OPS_MAP,
  META_MAP,
  SURVEY_MARKERS_MAP,
  SURVEY_MARKER_PARTS_MAP,
  ERASE_OUTBOX_MAP,
];
const REBASE_MAP_ORDER = [META_MAP, ...DURABLE_MAP_NAMES.filter((mapName) => mapName !== META_MAP)];
const ACTIVE_STATES = (globalThis.__annotationDocSyncActiveStates__ ??= new Map());

function historyQuarantineDedupeKey(state, evidenceKeys = []) {
  const normalizedKeys = [...new Set(
    (evidenceKeys || []).map((key) => String(key || '').trim()).filter(Boolean),
  )].sort();
  if (normalizedKeys.length === 0) return null;
  return [
    state.documentId,
    state.actorUserId,
    state.documentIncarnation,
    ...normalizedKeys,
  ].join('\u0001');
}

function deletedDocumentError(documentId) {
  const error = new Error(`annotation document ${documentId} was deleted`);
  error.code = 'ANNOTATION_DOCUMENT_DELETED';
  return error;
}

function assertStateWritable(state) {
  if (state.deleted) throw deletedDocumentError(state.documentId);
}

// Public callers must not mutate through a retired handle. Internal queued
// appends use assertStateWritable so pre-close work can still finish safely.
function assertHandleWritable(state) {
  assertStateWritable(state);
  if (state.closePromise || state.destroyed) {
    const error = new Error(`annotation handle for ${state.documentId} is closed`);
    error.code = 'ANNOTATION_HANDLE_CLOSED';
    throw error;
  }
}

function registerActiveState(state) {
  let states = ACTIVE_STATES.get(state.documentId);
  if (!states) {
    states = new Set();
    ACTIVE_STATES.set(state.documentId, states);
  }
  states.add(state);
}

function unregisterActiveState(state) {
  const states = ACTIVE_STATES.get(state.documentId);
  if (!states) return;
  states.delete(state);
  if (states.size === 0) ACTIVE_STATES.delete(state.documentId);
}

// A job or walk added from Home writes through a handle of its own, on the same
// live document a tab may have open. Yjs raises no remote change for that tab,
// so it kept showing the page without the new marks until a reload.
const HANDLE_WRITES = ['applyByPage', 'setMeta', 'applySurveyMarkers'];

function showWritesOnOpenScreens(state, handle) {
  const told = new Set();
  const tellOpenScreens = () => {
    for (const other of ACTIVE_STATES.get(state.documentId) || []) {
      if (other === state || other.doc !== state.doc || !other.changeListeners.size || told.has(other)) continue;
      told.add(other);
      queueMicrotask(() => {
        told.delete(other);
        if (!other.destroyed && !other.deleted) notifyChange(other);
      });
    }
  };
  for (const name of HANDLE_WRITES) {
    const write = handle[name];
    handle[name] = (...args) => {
      let wrote = false;
      const onUpdate = () => { wrote = true; };
      state.doc.on('update', onUpdate);
      try {
        return write.apply(handle, args);
      } finally {
        state.doc.off('update', onUpdate);
        if (wrote) tellOpenScreens();
      }
    };
  }
  return handle;
}

function invalidateDeletedState(state, error = deletedDocumentError(state.documentId)) {
  if (state.deleted) return;
  state.deleted = true;
  state.destroyed = true;
  unregisterActiveState(state);
  if (state.snapshotTimer) {
    clearTimeout(state.snapshotTimer);
    state.snapshotTimer = null;
  }
  clearDueCheckpointTimer(state);
  if (state.outboxReplayTimer) {
    clearTimeout(state.outboxReplayTimer);
    state.outboxReplayTimer = null;
  }
  state.eraseOutboxClosing = true;
  clearEraseOutboxRetry(state);
  clearGapRepairTimer(state);
  clearRealtimeRowRecovery(state);
  if (state.onDocUpdate) {
    try { state.doc.off('update', state.onDocUpdate); } catch { /* already detached */ }
    state.onDocUpdate = null;
  }
  state.doc.transact(() => {
    for (const mapName of DURABLE_MAP_NAMES) {
      const map = state.doc.getMap(mapName);
      for (const key of [...map.keys()]) map.delete(key);
    }
  }, PERMISSION_ROLLBACK_ORIGIN);
  state.lastByPage = null;
  markSyncHealth(state, false, error);
  notifyChange(state);
  destroyLocalPersistence(state);
}

// gzip / gunzip and the bytea hex text helpers live in the pure checkpoint
// module (annotationCheckpointCore.js), shared with the checkpoint worker.

// A checkpoint upload's p_snapshot can be the worker's JSON bytes (never a
// multi-MB string on this thread) only through the RPC of a client whose
// fetch swaps upload markers for their bytes: the app's client (see
// supabaseClient.js). Anything else (test doubles, the table-upsert
// compatibility path) gets the hex string, as before.
function useCheckpointJsonBody(state) {
  return typeof state.supabase?.rpc === 'function' && canSubstituteCheckpointBody(state.supabase);
}

// Every change to acceptedDoc goes through here (2026-10-06): the same bytes
// then go to the checkpoint worker's mirror of it, in the same order, so a
// checkpoint can be encoded there instead of on this thread. A failed apply
// may have changed acceptedDoc part way: the mirror is no longer a copy, so
// it is dropped (checkpoints are then encoded here, as before).
function applyAcceptedUpdate(state, update) {
  // Flag 'lazy-accepted-shadow': while acceptedDoc is unbuilt the bytes are
  // kept and only the worker's mirror applies them (see defineLazyAcceptedDoc).
  if (state.acceptedUnbuilt) {
    state.acceptedUnbuilt.push(update);
    applyToCheckpointMirror(state.checkpointMirror, update);
    refreshAcceptedMirrorState(state);
    return;
  }
  try {
    Y.applyUpdate(state.acceptedDoc, update, HYDRATE_ORIGIN);
  } catch (error) {
    breakCheckpointMirror(state.checkpointMirror);
    throw error;
  }
  applyToCheckpointMirror(state.checkpointMirror, update);
}

function randomClientId() {
  return crypto.randomUUID();
}

function persistenceActorScope(actorUserId) {
  return encodeURIComponent(String(actorUserId));
}

function persistenceGenerationKey(documentId, actorUserId) {
  return `annotationPersistenceGeneration:${documentId}:${persistenceActorScope(actorUserId)}`;
}

function persistenceActorsKey(documentId) {
  return `annotationPersistenceActors:${documentId}`;
}

function registerPersistenceActor(documentId, actorUserId) {
  try {
    const key = persistenceActorsKey(documentId);
    const actors = new Set(JSON.parse(localStorage.getItem(key) || '[]'));
    actors.add(persistenceActorScope(actorUserId));
    localStorage.setItem(key, JSON.stringify([...actors]));
  } catch { /* local persistence unavailable */ }
}

function persistenceDatabaseName(documentId, actorUserId, generation) {
  return `anno-${documentId}-actor-${persistenceActorScope(actorUserId)}-g${generation}`;
}

function readPersistenceGeneration(documentId, actorUserId) {
  try {
    return Math.max(
      0,
      Number(localStorage.getItem(persistenceGenerationKey(documentId, actorUserId))) || 0,
    );
  } catch {
    return 0;
  }
}

function writePersistenceGeneration(documentId, actorUserId, generation) {
  try {
    localStorage.setItem(
      persistenceGenerationKey(documentId, actorUserId),
      String(generation),
    );
  } catch { /* local persistence unavailable */ }
}

/** A per-install stable client id (browser). Node callers pass one in. */
export function getClientId() {
  try {
    if (typeof localStorage !== 'undefined') {
      let id = localStorage.getItem('annoClientId');
      if (!id) { id = randomClientId(); localStorage.setItem('annoClientId', id); }
      return id;
    }
  } catch { /* ignore */ }
  return randomClientId();
}

/**
 * Open (or create) a durable annotation document.
 *
 * @returns {Promise<AnnotationDocHandle>}
 */
export async function openAnnotationDoc({
  documentId,
  supabase,
  clientId = getClientId(),
  writerId = null,
  enableLocal = true,
  enableRealtime = true,
  doc = null,
  localPersistenceFactory = null,
  legacyPersistenceFactory = null,
  localSyncTimeoutMs = 3000,
  requestTimeoutMs = CLOUD_REQUEST_TIMEOUT_MS,
  // Largest WAL row / Realtime message this handle sends (bytes; tests shrink it).
  walUpdateMaxBytes = WAL_UPDATE_MAX_BYTES,
  // Rows per tail/catch-up read page (halved on a timeout, see readWalRowsAfter).
  walReadPageRows = WAL_READ_PAGE_ROWS,
  // w30: broadcast each small local edit and apply other screens' broadcasts
  // as previews (annotationLiveBus.js). The app turns it on; off by default so
  // a handle without it behaves exactly as before.
  livePreview = false,
  // The live channel is private (only the document's people may join; needs
  // the realtime.messages policies). false = a public topic: dev/test only.
  livePreviewPrivate = true,
  // Tests shorten these: { expireMs, sweepMs, editExpireMs }.
  livePreviewTimings = null,
  snapshotRetryDelayMs = 400,
  liveJoinPatienceMs = LIVE_JOIN_PATIENCE_MS,
  liveBlockedReadMs = LIVE_BLOCKED_READ_MS,
  repairRetryDelayMs = GAP_REPAIR_RETRY_MS,
  outboxStore = null,
  actorUserId,
  eraseEffectConsumer = null,
  eraseOutboxRetryBaseMs = 250,
  eraseOutboxRetryMaxMs = 30_000,
  eraseOutboxTakeoverMs = ERASE_OUTBOX_TAKEOVER_MS,
  // Open speed (w29): optional display-only early paint. Called with a byPage
  // read of the live doc as soon as it holds marks from this device's saved
  // copy (before any network) and again once the cloud snapshot is in, while
  // the rest of the open (shadow copies, reconciliation) still runs. The
  // caller must not treat it as hydrated: no writes, no imports. The handle
  // (resolved later) is the authoritative read.
  onPreview = null,
  // Open speed (round 5): optional; returns a promise that settles once the
  // viewer has drawn a page of the PDF. After this device's saved copy is
  // previewed, the rest of the open waits for it (FIRST_PAGE_WAIT_MS at most).
  whenFirstPageDrawn = null,
  // Only a saved copy at least this big waits (tests lower it).
  firstPageWaitMinBytes = FIRST_PAGE_WAIT_MIN_BYTES,
  coldOpenWaitsForFirstPage = false,
  // Flag 'lazy-accepted-shadow': acceptedDoc is built only when this thread
  // reads it (defineLazyAcceptedDoc).
  lazyAcceptedShadow = false,
  // w33: routine checkpoint thresholds (see CHECKPOINT_EVERY_ROWS); tests
  // shrink them: { everyRows, ownBytes, minTailRows, idleMs, dueQuietMs }.
  checkpointPolicy = null,
  // No screen: the caller reads everything, changes it and writes it back (a
  // hand-off, KAL-1055). What it read and leaves out is then deleted. Without
  // this only what an earlier write of the same handle held can be deleted.
  writesWhole = false,
}) {
  if (!documentId) throw new Error('openAnnotationDoc: documentId required');
  if (!actorUserId) throw new Error('openAnnotationDoc: actorUserId required');

  // Default: a dedicated registry-managed Y.Doc for this document's flat store.
  const registryKey = `${REGISTRY_PREFIX}${documentId}:${actorUserId}`;
  const ownsRegistryDoc = !doc;
  const activeDoc = doc || getOrCreateYDoc(registryKey);
  const activeWriterId = writerId || `${clientId}:${randomClientId()}`;
  const useRealtime = Boolean(
    enableRealtime && supabase && typeof supabase.channel === 'function',
  );

  const state = {
    documentId,
    registryKey,
    stagedDocRaw: null,    // see defineLazyStagedDoc
    ownsRegistryDoc,
    supabase,
    clientId,
    // clientId identifies an installation. WAL idempotency needs a writer
    // identity per OPEN: two tabs otherwise both seed client_seq=N and race
    // different payloads into the same unique key.
    writerId: activeWriterId,
    doc: activeDoc,
    acceptedDoc: createDetachedYDoc(`accepted:${documentId}:${activeWriterId}`),
    // The checkpoint worker's copy of acceptedDoc (null: no worker, or no
    // cloud to checkpoint to). See applyAcceptedUpdate.
    checkpointMirror: supabase ? createCheckpointMirror() : null,
    persistedDoc: createDetachedYDoc(`persisted:${documentId}:${activeWriterId}`),
    stagedSeeded: false,   // w29: stagedDoc is seeded from acceptedDoc late in the open
    unbuiltStagedUpdates: [], // writes kept for an unbuilt stagedDoc (applyToStaged)
    localPersistenceDoc: null,
    // Cold open: the snapshot, then any later updates, waiting to go into
    // localPersistenceDoc once the open is done (deferSnapshotToLocalPersistence).
    deferredPersistence: null,
    // Cold open, once the open is done: every update stored in the IndexedDB
    // copy as its own bytes, in order, while localPersistenceDoc stays empty
    // (null once that doc is filled). See storeLocalPersistenceRaw.
    localPersistenceRaw: null,
    // The open's clean-cache receipt, written once the open is done (writeOpenReceipt).
    openReceiptPending: false,
    onLocalPersistenceUpdate: null,
    map: getAnnotationsMap(activeDoc),
    lastSeq: 0,            // highest annotation_updates.seq we've applied
    coveredSeq: 0,         // highest seq included by an ordered hydrate/catch-up
                           // read. Realtime alone never advances this because a
                           // delivered seq N does not prove a lower transaction
                           // has committed yet.
    replayFromSeq: 0,      // snapshot baseline. Catch-up always replays from
                           // here so a transaction that commits late with a
                           // lower identity seq cannot be skipped.
    snapshotBaseAtSeq: null,
    snapshotBaseWriterId: null,
    snapshotBaseWriterEpoch: 0,
    snapshotGeneration: 0,
    catchupChain: Promise.resolve(), // serializes catch-up reads across reconnects
    realtimePhase: useRealtime ? 'connecting' : 'ready',
    realtimeSubscribed: false,
    withoutLiveTimer: null,
    caughtUpWithoutLive: false,
    liveRefused: false,
    realtimeCatchupGeneration: 0,
    realtimeCatchupRetryTimer: null,
    realtimeCatchupRetryAttempt: 0,
    authoritativeChain: Promise.resolve(),
    outboxReplayChain: Promise.resolve(),
    outboxReplayScheduled: false,
    outboxReplayTimer: null,
    outboxReplayRetryAttempt: 0,
    realtimeRowRecoveryTimer: null, // w26: re-read a row Realtime could not carry
    livePreview: Boolean(livePreview && useRealtime),
    livePreviewPrivate: livePreviewPrivate !== false,
    livePreviewExpireMs: Number(livePreviewTimings?.expireMs) || LIVE_PREVIEW_EXPIRE_MS,
    livePreviewSweepMs: Number(livePreviewTimings?.sweepMs) || LIVE_PREVIEW_SWEEP_MS,
    liveBus: null,
    livePreviews: new Map(),        // writer + clientSeq -> { receivedAt, byPage, ids } shown, not in the doc
    confirmedPreviewKeys: new Set(), // rows already applied (a late broadcast is ignored)
    livePreviewSweepTimer: null,
    livePreviewTokens: LIVE_PREVIEW_BURST,
    livePreviewTokensAt: 0,
    livePreviewReceiveCounts: new Map(), // writer -> { second, count }
    expiredPreviewMarks: new Map(),  // mark id -> key of previews that expired (still never written)
    // w32 live edits (annotationLiveOverlay.js): writer + clientSeq ->
    // { writerId, clientSeq, receivedAt, entries: Map<key, {page, object}|null> }
    liveEdits: new Map(),
    // w53 live Survey Markers / spaces (annotationLiveMarkers.js): writer +
    // clientSeq -> { writerId, clientSeq, receivedAt, markers, spaces }
    liveMarkerEdits: new Map(),
    liveMarkerOverlayVersion: 0,
    liveMarkerOverlayCache: null,
    liveEditExpireMs: Number(livePreviewTimings?.editExpireMs) || LIVE_EDIT_EXPIRE_MS,
    liveEditTokens: new Map(),       // token -> { key, object } handed to the screen (bounded)
    liveEditBases: new Map(),        // token -> this screen's own copy when the overlay arrived (kept longer)
    liveMarkEpochs: new Map(),       // mark key -> bumped when an applied row changes the mark
    liveMarkEpochClock: 0,
    liveMarkEpochFloor: 0,
    liveSentObjects: new Map(),      // key -> the mark as this screen last broadcast it (delta base)
    appliedSeqByWriter: new Map(),   // writer -> highest client_seq applied here (bounded)
    livePreviewListeners: new Set(),
    realtimeRowRecoveryAttempt: 0,
    realtimeRowRecoveryFromSeq: null,
    catchupPending: 0,     // catch-ups running or queued (row recovery defers to them)
    clientSeq: 0,          // monotonic per-(doc,writer-open) op counter
    // w33 routine-checkpoint bookkeeping (see CHECKPOINT_EVERY_ROWS).
    checkpointPolicy: {
      everyRows: Math.max(1, Number(checkpointPolicy?.everyRows) || CHECKPOINT_EVERY_ROWS),
      ownBytes: Math.max(1, Number(checkpointPolicy?.ownBytes) || CHECKPOINT_OWN_BYTES),
      minTailRows: Math.max(1, Number(checkpointPolicy?.minTailRows) || CHECKPOINT_MIN_TAIL_ROWS),
      idleMs: Math.max(1, Number(checkpointPolicy?.idleMs) || CHECKPOINT_IDLE_MS),
      dueQuietMs: Math.max(0, Number(checkpointPolicy?.dueQuietMs ?? CHECKPOINT_DUE_QUIET_MS)),
    },
    dueCheckpointTimer: null,
    dueCheckpointSince: 0,
    routineCheckpointRunning: false,
    checkpointMustWrite: false, // the store compaction's checkpoint (w33)
    compactionCheckpointEpoch: 0, // editEpoch of the compaction's last row (w35)
    liveSendSuppressed: false,    // the store compaction is never broadcast (w35)
    checkpointDue: false,
    ownRowsSinceCheckpoint: 0,
    ownBytesSinceCheckpoint: 0,
    lastOwnSeq: 0,
    lastByPage: null,      // last byPage applied or materialized (eraser page commits)
    // What the viewer holds, so a capture writes only the viewer's own edits
    // (per-field sync, 2026-09-24 — see createViewerCaptureState).
    viewer: createViewerCaptureState(),
    writesWhole,
    // What the screen last showed for Survey Markers (#1963), so a whole-marker
    // save only writes the fields/lines/parts that changed.
    surveyMarkerViewer: createSurveyMarkerCaptureState(),
    // Local updates made durable only by a snapshot (their WAL append failed,
    // then a gap-repair checkpoint covered them). Open peers only read the
    // WAL, so these are re-sent through it (exact bytes, same writer/seq).
    liveResendQueue: [],
    liveResendTimer: null,
    liveResendAttempt: 0,
    liveResendChain: Promise.resolve(),
    compactionChain: Promise.resolve(), // w30: the 40-row checkpoint, off the append queue
    snapshotTimer: null,   // debounced full-state checkpoint
    lastSnapshotBytes: 0,  // gzipped size of the last checkpoint read or written (w30)
    repairTimer: null,
    repairRetryAttempt: 0,
    snapshotChain: Promise.resolve(false), // serializes ALL snapshot writes so two
                           // never overlap and clobber each other (debounce vs eager vs destroy)
    editEpoch: 0,          // bumped on every local edit
    snapshottedEpoch: 0,   // highest editEpoch a successful snapshot has captured;
                           // editEpoch > snapshottedEpoch ⇒ uncaptured work remains.
                           // A generation counter, NOT a boolean, so a stale in-flight
                           // snapshot that completes after a newer edit can't wrongly
                           // mark that newer edit as saved.
    destroyed: false,
    closePromise: null,
    deleted: false,
    idbProvider: null,
    stopRowNotes: null,     // stops hearing which rows of the log are new
    stopOtherTabs: null,    // stops telling this device's other tabs (no server)
    notedFromSeq: null,     // lowest seq heard of and not read yet
    notedToSeq: null,       // highest one: a catch-up may cover the lowest only
    notedRowsTimer: null,
    notedReadAt: 0,         // when the last read of noted rows began
    notedReadRange: null,   // [from, to]: what the last read of noted rows took in
    changeListeners: new Set(),
    syncListeners: new Set(),
    historyQuarantineListeners: new Set(),
    historyQuarantineGeneration: 0,
    lastHistoryQuarantineEvent: null,
    openHistoryQuarantineEvidenceKeys: new Set(),
    syncHealthy: true,     // false once an op append fails until it recovers (BL-24)
    durabilityGap: false,  // a locally-applied update is absent from both WAL and snapshot
    durabilityGapGeneration: 0,
    repairCheckpointUpdate: null, // immutable staged prefix through the last append result
    repairCheckpointEpoch: 0,
    repairCheckpointGeneration: 0,
    pendingAppends: 0,
    localMutationOrdinal: 0,
    permissionRejectedCutoff: 0,
    outbox: outboxStore,
    actorUserId,
    documentIncarnation: 0,
    appendRecords: new Map(),
    acceptedReceiptKeys: new Set(),
    acceptedEditEpoch: 0,
    persistedReconciliationDone: false,
    rebaseLocalMutations: false,
    quarantinedLocalHistory: false,
    lastSyncError: null,
    onPageHide: null,      // window listener that force-checkpoints on real tab close
    onDocUpdate: null,     // the local-mutation observer, kept so teardown can detach it
    flushQueue: Promise.resolve(),
    // 2026-10-07 bulk lane (see BULK_ORIGIN): updates waiting to be folded
    // into a checkpoint, the Yjs clients they were written by (client -> end
    // clock) until a checkpoint holding them is accepted, and who waits.
    bulk: {
      clientId: null,
      pending: [],
      unaccepted: new Map(),
      waiter: null,
      retryTimer: null,
      attempt: 0,
      scheduled: false,
      lastQueuedAt: 0,
      blocked: 0, // queued edits waiting for this checkpoint (bulkDependencyFor)
    },
    lastLocalEditAt: 0,
    bulkChain: Promise.resolve(),
    lastBulkNoticeSeen: null,
    requestTimeoutMs,
    walUpdateMaxBytes: Math.max(1024, Number(walUpdateMaxBytes) || WAL_UPDATE_MAX_BYTES),
    walReadPageRows: Math.max(1, Math.floor(Number(walReadPageRows) || WAL_READ_PAGE_ROWS)),
    snapshotRetryDelayMs,
    liveJoinPatienceMs,
    liveBlockedReadMs,
    repairRetryDelayMs,
    localPersistenceFactory,
    legacyPersistenceFactory,
    localSyncTimeoutMs,
    onPreview: typeof onPreview === 'function' ? onPreview : null,
    whenFirstPageDrawn: typeof whenFirstPageDrawn === 'function' ? whenFirstPageDrawn : null,
    coldOpenWaitsForFirstPage: coldOpenWaitsForFirstPage === true,
    firstPageWaitMinBytes: Number.isFinite(firstPageWaitMinBytes)
      ? firstPageWaitMinBytes
      : FIRST_PAGE_WAIT_MIN_BYTES,
    eraseEffectConsumer: typeof eraseEffectConsumer === 'function'
      ? eraseEffectConsumer
      : null,
    eraseOutboxDrain: Promise.resolve({
      status: 'idle',
      acknowledged: 0,
      pending: 0,
    }),
    eraseOutboxRetryTimer: null,
    eraseOutboxRetryAttempt: 0,
    eraseOutboxRetryBaseMs: Math.max(1, Number(eraseOutboxRetryBaseMs) || 250),
    eraseOutboxRetryMaxMs: Math.max(
      Math.max(1, Number(eraseOutboxRetryBaseMs) || 250),
      Number(eraseOutboxRetryMaxMs) || 30_000,
    ),
    eraseOutboxClosing: false,
    eraseOutboxOrigin: Object.freeze({ source: 'erase-outbox', writerId: activeWriterId }),
    // w35: erase follow-up work belongs to the screen that erased. Entries
    // already in the document when this screen opened are recovery work
    // (their screen is gone) and run here as before; entries another screen
    // of this user makes while this one is open wait for that screen's ack,
    // up to eraseOutboxTakeoverMs after this screen first saw them.
    eraseOutboxTakeoverMs: Math.max(0, Number(eraseOutboxTakeoverMs) || 0),
    eraseOutboxKnownAtOpen: null,
    eraseOutboxForeignSeenAt: new Map(),
    persistenceGeneration: readPersistenceGeneration(documentId, actorUserId),
    legacyPersistenceDoc: null,
    legacyClearDocument: null,
    legacyRecoveryPending: false,
    legacyUnresolvedEntries: 0,
  };  defineLazyStagedDoc(state);
  if (lazyAcceptedShadow === true && state.checkpointMirror) defineLazyAcceptedDoc(state);


  // Everything below can fail (network, storage). A partially-opened state must
  // not outlive the failure: the update observer would keep appending ops from a
  // handle the caller never received (double-appends + client_seq collisions
  // against the retry's handle), and the registry refcount/IDB provider would
  // leak on every failed open. Tear down whatever was attached, then rethrow so
  // the caller still sees the failure.
  try {
    // Open speed (w29): the backend reads start early and run while IndexedDB
    // loads (the writer-sequence read now, the snapshot read as soon as the
    // saved copy is known). Their results are used at the same points as before.
    if (supabase) startBackendPrefetch(state);
    if (supabase && !state.outbox) {
      state.outbox = await createAnnotationOutbox();
    }
    if (state.outbox) {
      state.documentIncarnation = Number(
        await state.outbox.getDocumentIncarnation?.(documentId),
      ) || 0;
      await hydrateCleanAcceptedState(state);
      await yieldToMain();
      await loadPendingOutboxRecords(state);
      const quarantined = await state.outbox.listQuarantined?.(
        state.documentId,
        state.actorUserId,
      );
      // #1996: a refusal rotates the local copy to a clean generation
      // (rotateCleanPersistence). Evidence stamped with an older generation
      // than the copy now in use no longer describes that copy: the copy
      // holds accepted state plus edits made since, which go through the
      // normal permission check. Evidence with no stamp, or from this
      // generation (the rotation never happened), still holds the copy back.
      const holding = (quarantined || []).filter((record) => (
        record?.persistenceGeneration == null
        || !Number.isFinite(Number(record.persistenceGeneration))
        || Number(record.persistenceGeneration) >= state.persistenceGeneration
      ));
      for (const record of holding) {
        if (record?.key) state.openHistoryQuarantineEvidenceKeys.add(record.key);
      }
      state.quarantinedLocalHistory = (
        state.quarantinedLocalHistory
        || holding.length > 0
      );
    }
    // --- local instant durability (browser only) ---
    if (enableLocal && typeof indexedDB !== 'undefined') {
      try {
        registerPersistenceActor(documentId, actorUserId);
        const persistenceDoc = createDetachedYDoc(
          `persistence:${documentId}:${activeWriterId}`,
        );
        state.localPersistenceDoc = persistenceDoc;
        if (localPersistenceFactory) {
          state.idbProvider = await localPersistenceFactory(
            persistenceDatabaseName(documentId, actorUserId, state.persistenceGeneration),
            persistenceDoc,
          );
        } else {
          const { IndexeddbPersistence } = await import('y-indexeddb');
          state.idbProvider = new IndexeddbPersistence(
            persistenceDatabaseName(documentId, actorUserId, state.persistenceGeneration),
            persistenceDoc,
          );
          guardClosedIdbStore(state.idbProvider, persistenceDoc);
          skipStoreEncodeWhileLoading(state.idbProvider, persistenceDoc);
        }
        const localReady = await whenSynced(state.idbProvider, localSyncTimeoutMs);
        if (!localReady) {
          // A provider that misses the load bound must never remain attached to
          // the exposed live document. Its eventual replay is untrusted until a
          // future open can load and authorize it from the detached store.
          try { state.idbProvider.destroy(); } catch { /* */ }
          state.idbProvider = null;
          try { persistenceDoc.destroy(); } catch { /* */ }
          state.localPersistenceDoc = null;
          console.warn('[annotationDocSync] indexeddb initial load timed out');
        } else if (!supabase) {
          watchLocalStore(state);
        }
      } catch (err) {
        destroyLocalPersistence(state);
        console.warn('[annotationDocSync] indexeddb unavailable', err?.message);
      }
    }
    // Freeze the detached local cache before backend hydration or new user
    // edits. It is only an authorization candidate; it never seeds acceptedDoc.
    if (!state.quarantinedLocalHistory) {
      if (state.localPersistenceDoc && !localPersistenceNearTrim(state)) {
        // w29: the IndexedDB copy itself is the candidate (no ~20 MB copy).
        // Until reconciliation this handle only applies backend-accepted bytes
        // to it (the snapshot, tail rows), which stagedDoc also holds, so it
        // yields the same local-only difference as a frozen copy would.
        // y-indexeddb's own compaction (at 500 stored updates) re-reads the
        // database and could pull in another tab's local updates, so a real
        // copy is frozen instead (as before) whenever that is near: here, and
        // before each backend apply (applyToLocalPersistence). A rotation
        // before reconciliation also freezes a real copy.
        try { state.persistedDoc?.destroy(); } catch { /* */ }
        state.persistedDoc = state.localPersistenceDoc;
        state.persistedDocIsLocalPersistence = true;
      } else {
        Y.applyUpdate(
          state.persistedDoc,
          encodeSnapshot(state.localPersistenceDoc || activeDoc),
          HYDRATE_ORIGIN,
        );
      }
      // Local-only documents have no backend accepted-state reconciliation.
      // Their actor-scoped IndexedDB snapshot is authoritative on a fresh
      // process, so hydrate it into the exposed doc before any new mutation.
      if (!supabase && state.localPersistenceDoc) {
        Y.applyUpdate(
          activeDoc,
          encodeSnapshot(state.localPersistenceDoc),
          HYDRATE_ORIGIN,
        );
      }
    }

    // --- seed the per-(doc,client) op counter so client_seq stays unique ---
    if (supabase) {
      await yieldToMain();
      const { data, error } = await takeBackendPrefetch(state, 'writerSeq');
      if (error) throw toSyncError(error, 'writer sequence read failed');
      if (data && data[0]) state.clientSeq = Number(data[0].client_seq) || 0;
    }

    // --- load snapshot + tail from the cloud ---
    if (supabase) await loadFromBackend(state);
    // The accepted shadow is populated only by backend snapshot/WAL bytes.
    // Never seed it from activeDoc: activeDoc may already contain optimistic
    // IndexedDB state that the backend has never authorized.
    // stagedDoc is now acceptedDoc plus nothing pending, so it stays unbuilt
    // until something reads or writes it (defineLazyStagedDoc); a doc that is
    // only viewed never pays for a third full copy of its marks.
    seedStagedFromAccepted(state);
    if (supabase) {
      await yieldToMain();
      await loadLegacyPersistenceCandidate(state);
      // Reconcile the frozen pre-open local delta before exposing the handle.
      // New edits can therefore enqueue their exact observer bytes immediately
      // and can never overtake an older persisted predecessor while Realtime is
      // still joining (or never joins).
      await replayOutbox(state);
      if (state.quarantinedLocalHistory) {
        publishAcceptedState(state);
        const terminalRecords = [...state.appendRecords.values()].filter((record) => (
          record.status === 'rejected'
          || record.status === 'integrity-error'
          || record.status === 'dependency-error'
        ));
        for (const record of terminalRecords) {
          if (record?.key) state.openHistoryQuarantineEvidenceKeys.add(record.key);
        }
        if (!state.lastHistoryQuarantineEvent) {
          const hasIntegrityFailure = terminalRecords.some((record) => (
            record.status === 'integrity-error'
            || record.status === 'dependency-error'
          ));
          emitHistoryQuarantine(state, {
            reason: hasIntegrityFailure
              ? 'wal-integrity-collision'
              : 'permission-denied',
            code: hasIntegrityFailure ? '23505' : '42501',
            mutationIds: [],
            requiresFullHistoryReset: true,
            evidenceKeys: [...state.openHistoryQuarantineEvidenceKeys],
          });
        }
        state.rebaseLocalMutations = true;
        releasePersistedCandidate(state);
      } else {
        // Flag 'lazy-accepted-shadow': a saved copy holding nothing beyond
        // what the cloud accepted (a first open that stored the rows it read)
        // is let go without building acceptedDoc to compare.
        if (await persistedCopyHeldByAccepted(state)) {
          state.persistedReconciliationDone = true;
          releasePersistedCandidate(state);
          publishAcceptedAndVisiblePendingState(state);
        } else {
          await reconcilePersistedLocalState(state);
        }
      }
      await yieldToMain();
      await reconcileLegacyLocalState(state);
    }
    // The provider is attached to a detached Y.Doc so pre-open bytes can be
    // authorized safely. Once reconciliation is complete, mirror subsequent
    // live updates into that detached actor-scoped persistence document.
    attachLocalPersistenceMirror(state);

    // --- observe local mutations → append to the durable log ---
    state.onDocUpdate = (update, origin, _doc, transaction) => {
      if (state.destroyed || state.deleted) return;
      // A closing handle owns only receipts from its already-running effects,
      // not new edits in the registry doc borrowed by the next viewer.
      if (
        state.closePromise
        && origin !== state.eraseOutboxOrigin
        && origin !== BULK_NOTICE_ORIGIN
      ) return;
      if (origin?.source === 'erase-outbox' && origin !== state.eraseOutboxOrigin) return;
      // Ignore writes we didn't originate as user edits: remote ops, the initial
      // hydrate, and the local IndexedDB replay (re-appending those would loop).
      if (origin === REMOTE_ORIGIN) {
        // Never mirror the live doc's derived conflict-resolution update into
        // clean shadows. It can contain a tombstone for the authoritative row
        // when an optimistic same-key item wins by client-id ordering. Only
        // applyAuthoritativeCloudRow's original server bytes are acceptance.
        return;
      }
      if (origin === HYDRATE_ORIGIN) {
        applyAcceptedUpdate(state, update);
        if (state.stagedDocRaw) Y.applyUpdate(state.stagedDocRaw, update, HYDRATE_ORIGIN);
        if (state.persistedDoc) Y.applyUpdate(state.persistedDoc, update, HYDRATE_ORIGIN);
        return;
      }
      if (origin === PERMISSION_ROLLBACK_ORIGIN || origin === state.idbProvider) return;
      if (origin === BULK_ORIGIN) {
        // Saved as part of one checkpoint, not appended (see BULK_ORIGIN).
        if (supabase) queueBulkUpdate(state, update);
        return;
      }
      if (supabase) {
        syncTrace('local-update', { bytes: update.length });
        state.editEpoch += 1;
        state.lastLocalEditAt = Date.now(); // the import checkpoint waits for a pause
        const staged = state.rebaseLocalMutations
          ? stageRebasedLocalMutation(state, transaction)
          : stageExactLocalUpdate(state, update);
        if (!staged) {
          // Rebased staging returns null only when this transaction changed no
          // durable map (or its durable projection is already identical).
          // There is nothing to append or roll back. Restoring acceptedDoc here
          // used to hide unrelated, valid pending WAL records until reopen.
          return;
        }
        syncTrace('staged', { bytes: staged.update.length, snapshotBytes: staged.snapshot?.length });
        const enqueuedRecords = [];
        enqueueAppend(state, staged.update, staged.snapshot, state.editEpoch, {
          historyTag: origin?.historyTag?.mutationId
            ? { ...origin.historyTag }
            : null,
          collectRecords: enqueuedRecords,
        });
        // w30: other screens see it now, not after the WAL round trip.
        // w32: edits too (move, recolour, erase, delete), as an overlay.
        if (enqueuedRecords.length === 1) sendLiveUpdate(state, enqueuedRecords[0], transaction);
        // The full-state checkpoint is the durability GUARANTEE: even if an
        // individual op insert fails (network), the next checkpoint re-captures
        // the whole doc from memory. Schedule it on every local edit.
        scheduleSnapshot(state);
      }
      // No notifyChange here: the viewer already holds the state it just produced.
      // Pushing it back would clobber per-page render metadata. Remote ops DO
      // notify (see subscribeRealtime).
    };
    activeDoc.on('update', state.onDocUpdate);
    if (!supabase && state.idbProvider) {
      state.stopOtherTabs = shareWithOtherTabs({
        name: persistenceDatabaseName(documentId, actorUserId, state.persistenceGeneration),
        doc: activeDoc,
        isEdit: (origin) => origin !== HYDRATE_ORIGIN && !state.destroyed && !state.deleted,
        onUpdate: (update) => {
          if (state.destroyed || state.deleted) return;
          if (applyToLiveDoc(state, update, HYDRATE_ORIGIN)) notifyChange(state);
        },
      });
    }

    // Recover side effects from a core erase that survived a prior crash.
    // The consumer runs only after local/cloud hydration and observer wiring,
    // so its acknowledgements are themselves persisted like any other edit.
    state.eraseOutboxKnownAtOpen = new Set(state.doc.getMap(ERASE_OUTBOX_MAP).keys());
    if (state.eraseEffectConsumer) {
      void queueEraseOutboxDrain(state);
    }

    // --- live multi-device: apply remote ops as they land ---
    if (useRealtime) {
      subscribeRealtime(state);
    }

    // --- crash/tab-close durability: force a final checkpoint when the tab is
    // actually being unloaded (navigation, close, bfcache). React's cleanup
    // destroy() only fires on an orderly unmount; a tab-kill or navigation never
    // runs it, leaving any op that failed to append (BL-24) unrecovered until the
    // next open. We bind ONLY `pagehide` — NOT `visibilitychange` — so an ordinary
    // alt-tab / tab-switch does not trigger a full snapshot upload, and only flush
    // when there is uncaptured local work. Best-effort: the browser may not await
    // an async write during unload, but the local IndexedDB copy already captured
    // the mutation, so this is an extra guard, not the sole one.
    if (supabase && typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      state.onPageHide = () => {
        if (
          state.destroyed
          || state.editEpoch === state.snapshottedEpoch
          || state.pendingAppends > 0
          // w33: the WAL already holds every accepted edit; upload only when
          // a reopen would otherwise read a long tail (or to repair a gap).
          || !routineCheckpointWanted(state)
        ) return;
        try {
          writeRoutineCheckpoint(state).catch(() => {});
        } catch { /* best-effort */ }
      };
      window.addEventListener('pagehide', state.onPageHide);
    }
    if (state.outbox?.getDocumentIncarnation) {
      const currentIncarnation = Number(
        await state.outbox.getDocumentIncarnation(documentId),
      ) || 0;
      if (currentIncarnation !== state.documentIncarnation) {
        throw deletedDocumentError(documentId);
      }
    }
    // No await between the final incarnation check and registration: purge
    // either sees this opening state or its bumped incarnation rejects open.
    registerActiveState(state);
    state.openComplete = true;
    if (state.openReceiptPending) writeOpenReceiptWhenIdle(state);
    if (state.deferredPersistence) flushDeferredPersistenceWhenIdle(state);
  } catch (err) {
    abortBackendPrefetch(state);
    clearEraseOutboxRetry(state);
    state.destroyed = true;
    closeLivePreviews(state);
    clearGapRepairTimer(state);
    if (state.onDocUpdate) { try { activeDoc.off('update', state.onDocUpdate); } catch { /* */ } }
    state.stopRowNotes?.();
    state.stopOtherTabs?.();
    destroyLocalPersistence(state);
    if (state.onPageHide && typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('pagehide', state.onPageHide);
    }
    try { await state.outbox?.close?.(); } catch { /* */ }
    destroyAcceptedDoc(state);
    breakCheckpointMirror(state.checkpointMirror);
    try { state.stagedDocRaw?.destroy(); } catch { /* */ }
    releasePersistedCandidate(state);
    try { state.legacyPersistenceDoc?.destroy(); } catch { /* */ }
    if (ownsRegistryDoc) releaseYDoc(registryKey);
    throw err;
  }

  return enableRealtime ? makeHandle(state) : showWritesOnOpenScreens(state, makeHandle(state));
}

// Opened with no server (a visitor's file, an offline copy), this store is the
// only place the marks are kept. y-indexeddb writes without looking at the
// answer, so a full device lost them in silence (KAL-1052). An aborted write
// reaches the database as an event: count it, and try to store the whole
// document until there is room.
function watchLocalStore(state) {
  const provider = state.idbProvider;
  const database = provider?.db;
  if (typeof database?.addEventListener !== 'function') return;
  // The last edit before a reload or a closed tab: end its write by hand, or
  // the browser undoes it (leavingPage.js).
  const begin = database.transaction.bind(database);
  database.transaction = (...args) => {
    const transaction = begin(...args);
    if (pageIsLeaving()) queueMicrotask(() => commitNow(transaction));
    return transaction;
  };
  const gone = () => state.destroyed || state.deleted || state.idbProvider !== provider;
  const retry = () => {
    if (state.localStoreTimer) return;
    state.localStoreTimer = setTimeout(() => {
      state.localStoreTimer = null;
      if (gone()) return;
      try {
        const transaction = database.transaction(['updates'], 'readwrite');
        transaction.surveyRetry = true;
        transaction.objectStore('updates').add(Y.encodeStateAsUpdate(state.doc));
        const refusedBefore = state.localStoreRefused;
        transaction.oncomplete = () => {
          // Edits refused since this write began still wait for the next one.
          state.localStoreRefused -= refusedBefore;
          notifySyncStatus(state);
          if (state.localStoreRefused > 0) retry();
        };
        transaction.onabort = retry;
        transaction.commit?.();
      } catch { retry(); }
    }, Math.max(1, Number(state.repairRetryDelayMs) || GAP_REPAIR_RETRY_MS) * 5);
    state.localStoreTimer?.unref?.();
  };
  database.addEventListener('abort', (event) => {
    if (gone() || event.target?.surveyRetry) return;
    state.localStoreRefused = (state.localStoreRefused || 0) + 1;
    notifySyncStatus(state);
    retry();
  });
}

function destroyLocalPersistence(state) {
  state.deferredPersistence = null;
  state.localPersistenceRaw = null;
  if (state.onLocalPersistenceUpdate) {
    try { state.doc.off('update', state.onLocalPersistenceUpdate); } catch { /* */ }
    state.onLocalPersistenceUpdate = null;
  }
  if (state.idbProvider) {
    try { state.idbProvider.destroy(); } catch { /* */ }
    state.idbProvider = null;
  }
  if (state.localPersistenceDoc) {
    try { state.localPersistenceDoc.destroy(); } catch { /* */ }
    state.localPersistenceDoc = null;
  }
}

function attachLocalPersistenceMirror(state) {
  if (
    state.onLocalPersistenceUpdate
    || !state.localPersistenceDoc
    || state.destroyed
    || state.deleted
  ) return;
  const target = state.localPersistenceDoc;
  state.onLocalPersistenceUpdate = (update, origin) => {
    if (
      state.destroyed
      || state.deleted
      || state.localPersistenceDoc !== target
      // Applying an authoritative row to a live doc with an optimistic
      // same-key winner can re-emit derived conflict DeleteSets. Persist only
      // the original server bytes applied explicitly by
      // applyAuthoritativeCloudUpdate, never that derived live update.
      || origin === REMOTE_ORIGIN
    ) return;
    // A local edit (a bulk import skips the outbox, so this copy is its only
    // local one until its checkpoint is stored) is written at once: fill the
    // copy with what waits for it first.
    if (state.deferredPersistence) flushDeferredPersistence(state);
    if (storeLocalPersistenceRaw(state, update)) return;
    // This is one-way only: the provider observes `target`; no listener ever
    // applies target updates back to the live doc, so there is no update loop.
    Y.applyUpdate(target, update, HYDRATE_ORIGIN);
  };
  state.doc.on('update', state.onLocalPersistenceUpdate);
}

// The pre-open local candidate may be the IndexedDB doc itself (w29); drop the
// reference without destroying a doc this handle still persists through.
function releasePersistedCandidate(state) {
  const candidate = state.persistedDoc;
  const aliased = state.persistedDocIsLocalPersistence;
  state.persistedDoc = null;
  state.persistedDocIsLocalPersistence = false;
  if (candidate && !aliased) {
    try { candidate.destroy(); } catch { /* */ }
  }
}

// Reconciliation has not run yet and the local candidate is the IndexedDB
// doc itself (w29): make it a real frozen copy before that doc can change in
// a way the alias does not allow for.
function freezePersistedCandidate(state) {
  if (!state.persistedDocIsLocalPersistence || !state.persistedDoc) return;
  fillLocalPersistence(state);
  const frozen = createDetachedYDoc(
    `persisted:${state.documentId}:${state.writerId}:frozen`,
  );
  Y.applyUpdate(frozen, encodeSnapshot(state.persistedDoc), HYDRATE_ORIGIN);
  state.persistedDoc = frozen;
  state.persistedDocIsLocalPersistence = false;
}

// y-indexeddb compacts once 500 updates are stored (PREFERRED_TRIM_SIZE) and
// re-reads its database then; stay well clear of it.
function localPersistenceNearTrim(state) {
  return Number(state.idbProvider?._dbsize) >= 450;
}

function applyToLocalPersistence(state, update) {
  if (!state.localPersistenceDoc) return;
  if (state.deferredPersistence) {
    state.deferredPersistence.push(update);
    return;
  }
  if (localPersistenceNearTrim(state)) freezePersistedCandidate(state);
  if (storeLocalPersistenceRaw(state, update)) return;
  Y.applyUpdate(state.localPersistenceDoc, update, HYDRATE_ORIGIN);
}

// Yjs encodes a transaction's update only for a doc with 'update' listeners,
// and y-indexeddb's store (_storeUpdate) is the only one on the local
// persistence doc. Round 5 (open speed): two of its encodes at open are waste.
//  - Loading: the provider applies its stored updates under its own origin,
//    which its store ignores, yet Yjs still re-encodes all of them (~20 MB
//    on a dense reopen) just to hand the store bytes it drops.
//  - Cold open: the snapshot goes into an empty doc, so the update Yjs would
//    encode is the snapshot again (~0.5 s for 20 MB). Storing the snapshot's
//    own bytes is the same write (one stored update; a later load applies it
//    to the same state).
// Both skip only the encode: every doc gets the same applyUpdate calls in
// the same order, and the store runs at the same point.
function idbStoreListener(provider, doc) {
  return provider?.doc === doc && typeof provider._storeUpdate === 'function'
    ? provider._storeUpdate
    : null;
}

// The browser closes this device's copy (IndexedDB) under the open document
// when another tab deletes or upgrades the same database. y-indexeddb then
// throws "The database connection is closing" from its store, inside the
// Yjs update that carried the user's edit, and the throw reached React: the
// app showed "Something went wrong" and the edit was lost (#1659, seen in
// client_errors on Nightly). The cloud queue still carries every edit, so a
// closed local copy only skips the local write.
export function isClosedIdbError(error) {
  return error?.name === 'InvalidStateError'
    || /database connection is closing|connection is closing|database is closed/i.test(String(error?.message || ''));
}

export function guardClosedIdbStore(provider, doc) {
  const original = provider?._storeUpdate;
  if (typeof original !== 'function' || provider.doc !== doc) return;
  let warned = false;
  const guarded = (update, origin) => {
    try {
      return original(update, origin);
    } catch (error) {
      if (!isClosedIdbError(error)) throw error;
      if (!warned) {
        warned = true;
        console.warn('[annotationDocSync] this device\'s copy closed; edits go to the cloud only until reopen');
      }
      return undefined;
    }
  };
  doc.off('update', original);
  doc.on('update', guarded);
  provider._storeUpdate = guarded;
}

function skipStoreEncodeWhileLoading(provider, doc) {
  const store = idbStoreListener(provider, doc);
  if (!store || provider.synced) return;
  doc.off('update', store);
  provider.once('synced', () => {
    if (!provider._destroyed) doc.on('update', store);
  });
}

function docIsEmpty(doc) {
  return doc.store.clients.size === 0
    && !doc.store.pendingStructs
    && !doc.store.pendingDs;
}

function applySnapshotToLocalPersistence(state, bytes) {
  const doc = state.localPersistenceDoc;
  const store = idbStoreListener(state.idbProvider, doc);
  if (!doc || !store || !state.idbProvider.db || !docIsEmpty(doc)) {
    applyToLocalPersistence(state, bytes);
    return;
  }
  if (localPersistenceNearTrim(state)) freezePersistedCandidate(state);
  doc.off('update', store);
  try {
    Y.applyUpdate(doc, bytes, HYDRATE_ORIGIN);
  } finally {
    doc.on('update', store);
  }
  if (docIsEmpty(doc)) return; // nothing applied: Yjs would emit nothing
  store(ownBytes(bytes), HYDRATE_ORIGIN);
}

// Open speed (cold open, 2026-10-27): filling this device's offline copy with
// the downloaded snapshot is one more full decode of every mark (~0.36 s and
// ~27 MB on the big drawing set) that the open waited for, though nothing in
// the open reads that copy: it is empty (nothing saved here yet), so the
// pre-open local difference is empty either way. It is filled once the open
// is done. Until then the snapshot and later cloud rows for it wait in order,
// and are applied in that same order, so the copy ends up the same. The first
// local edit, or a close, fills it first; a purge or failed open drops it
// with the copy.
function deferSnapshotToLocalPersistence(state, bytes) {
  const doc = state.localPersistenceDoc;
  if (!doc || !idbStoreListener(state.idbProvider, doc) || !state.idbProvider.db || !docIsEmpty(doc)) {
    applySnapshotToLocalPersistence(state, bytes);
    return;
  }
  state.deferredPersistence = [bytes];
}

// IndexedDB clones the whole buffer behind a view: store exact bytes.
function ownBytes(bytes) {
  return bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
    ? bytes
    : bytes.slice();
}

// Cold open, phones (2026-11-10): filling the empty IndexedDB copy decoded
// the whole snapshot on this thread once more, one 0.35-0.5 s freeze a few
// seconds after the open (big drawing set). Nothing reads that doc's content
// after the open unless a rare path below asks for it, and y-indexeddb loads
// a copy by applying its stored updates in order. So every update is stored
// as its own bytes, in the order it would have been applied, and the doc
// stays empty: a later load reaches the same state. The bytes are kept
// (less memory than the filled doc) to fill the doc the first time something
// does read it (fillLocalPersistence). y-indexeddb's own compaction re-reads
// and applies every update stored since the load, which fills the doc too.
function storeLocalPersistenceRaw(state, update) {
  const raw = state.localPersistenceRaw;
  if (!raw) return false;
  const doc = state.localPersistenceDoc;
  const store = idbStoreListener(state.idbProvider, doc);
  if (!doc || !store || !state.idbProvider.db || !docIsEmpty(doc)) {
    fillLocalPersistence(state);
    return false;
  }
  const own = ownBytes(update);
  raw.push(own);
  store(own, HYDRATE_ORIGIN);
  return true;
}

function fillLocalPersistence(state) {
  const raw = state.localPersistenceRaw;
  if (!raw) return;
  state.localPersistenceRaw = null;
  const doc = state.localPersistenceDoc;
  if (!doc) return;
  // Already stored: apply without the provider's store (Yjs skips what the
  // doc already holds, such as after a compaction filled it).
  const store = idbStoreListener(state.idbProvider, doc);
  if (store) doc.off('update', store);
  try {
    Y.transact(doc, () => {
      for (const update of raw) Y.applyUpdate(doc, update, HYDRATE_ORIGIN);
    }, HYDRATE_ORIGIN);
  } finally {
    if (store) doc.on('update', store);
  }
}

function flushDeferredPersistence(state) {
  const queued = state.deferredPersistence;
  if (!queued) return;
  state.deferredPersistence = null;
  if (!state.localPersistenceDoc) return;
  const doc = state.localPersistenceDoc;
  if (
    !state.localPersistenceRaw
    && idbStoreListener(state.idbProvider, doc)
    && state.idbProvider.db
    && docIsEmpty(doc)
  ) {
    state.localPersistenceRaw = [];
    for (const update of queued) storeLocalPersistenceRaw(state, update);
    return;
  }
  applySnapshotToLocalPersistence(state, queued[0]);
  for (let i = 1; i < queued.length; i += 1) applyToLocalPersistence(state, queued[i]);
}

async function flushDeferredPersistenceWhenIdle(state) {
  await waitForIdle(3000);
  if (!state.destroyed) flushDeferredPersistence(state);
}

async function rotateCleanPersistence(state) {
  if (!state.localPersistenceDoc && !state.idbProvider) return;
  freezePersistedCandidate(state);
  destroyLocalPersistence(state);
  state.persistenceGeneration += 1;
  writePersistenceGeneration(
    state.documentId,
    state.actorUserId,
    state.persistenceGeneration,
  );
  const persistenceDoc = createDetachedYDoc(
    `persistence:${state.documentId}:${state.writerId}:g${state.persistenceGeneration}`,
  );
  Y.applyUpdate(persistenceDoc, encodeSnapshot(state.acceptedDoc), HYDRATE_ORIGIN);
  state.localPersistenceDoc = persistenceDoc;
  try {
    const name = persistenceDatabaseName(
      state.documentId,
      state.actorUserId,
      state.persistenceGeneration,
    );
    if (state.localPersistenceFactory) {
      state.idbProvider = await state.localPersistenceFactory(name, persistenceDoc);
    } else if (typeof indexedDB !== 'undefined') {
      const { IndexeddbPersistence } = await import('y-indexeddb');
      state.idbProvider = new IndexeddbPersistence(name, persistenceDoc);
    }
    if (state.idbProvider) {
      const ready = await whenSynced(state.idbProvider, state.localSyncTimeoutMs);
      if (!ready) throw new Error('clean persistence reseed timed out');
    }
    attachLocalPersistenceMirror(state);
  } catch (error) {
    destroyLocalPersistence(state);
    console.warn('[annotationDocSync] clean persistence rotation failed', error?.message);
  }
}

function whenSynced(provider, timeoutMs = 3000) {
  return new Promise((resolve) => {
    if (provider.synced) return resolve(true);
    let settled = false;
    let timer = null;
    const finish = (synced) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(synced);
    };
    provider.once('synced', () => finish(true));
    timer = setTimeout(() => finish(false), timeoutMs);
  });
}

// Read per write (not cached at load) so tests can toggle it; cheap.
function surveyMarkerFieldsOn() {
  try { return isFeatureOn('survey-marker-fields'); } catch { return false; }
}

function legacyEntryAuthorId(mapName, value) {
  if (mapName === ANNOTATIONS_MAP) return getAnnotationAuthorId(decodeAnnotationEntry(value)?.o);
  if (mapName === SURVEY_MARKERS_MAP) return getAnnotationAuthorId(readSurveyMarkerValue(value));
  return null;
}

async function legacyDatabaseMayExist(name) {
  try {
    if (typeof indexedDB?.databases !== 'function') return true;
    const databases = await indexedDB.databases();
    if (!Array.isArray(databases)) return true;
    return databases.some((database) => database?.name === name);
  } catch {
    return true;
  }
}

async function loadLegacyPersistenceCandidate(state) {
  if (
    !state.supabase
    || (
      typeof indexedDB === 'undefined'
      && !state.legacyPersistenceFactory
    )
  ) return;
  const name = `anno-${state.documentId}`;
  // w29: opening a y-indexeddb provider CREATES its database, and the
  // reconcile below deletes it again, so every open paid for an empty legacy
  // store. When the browser can list its databases and this one is not there,
  // there is nothing to recover.
  if (!state.legacyPersistenceFactory && !(await legacyDatabaseMayExist(name))) return;
  const legacyDoc = createDetachedYDoc(
    `legacy-persistence:${state.documentId}:${state.writerId}`,
  );
  let provider = null;
  try {
    if (state.legacyPersistenceFactory) {
      const created = await state.legacyPersistenceFactory(name, legacyDoc);
      provider = created?.provider ?? created;
      state.legacyClearDocument = created?.clearDocument ?? null;
    } else {
      const { IndexeddbPersistence, clearDocument } = await import('y-indexeddb');
      provider = new IndexeddbPersistence(name, legacyDoc);
      state.legacyClearDocument = () => clearDocument(name);
    }
    const ready = provider
      ? await whenSynced(provider, state.localSyncTimeoutMs)
      : false;
    try { await provider?.destroy?.(); } catch { /* detached load only */ }
    provider = null;
    if (!ready) {
      state.legacyRecoveryPending = true;
      state.legacyUnresolvedEntries = 1;
      try { legacyDoc.destroy(); } catch { /* */ }
      console.warn('[annotationDocSync] legacy IndexedDB recovery load timed out');
      return;
    }
    state.legacyPersistenceDoc = legacyDoc;
  } catch (error) {
    try { await provider?.destroy?.(); } catch { /* */ }
    try { legacyDoc.destroy(); } catch { /* */ }
    state.legacyRecoveryPending = true;
    state.legacyUnresolvedEntries = 1;
    console.warn('[annotationDocSync] legacy IndexedDB recovery unavailable', error?.message);
  }
}

function isEmptyYDoc(doc) {
  return doc.store.clients.size === 0
    && !doc.store.pendingStructs
    && !doc.store.pendingDs;
}

async function clearLegacyPersistence(state, legacyDoc) {
  try {
    await state.legacyClearDocument?.();
    try { legacyDoc.destroy(); } catch { /* */ }
    state.legacyPersistenceDoc = null;
  } catch (error) {
    state.legacyRecoveryPending = true;
    state.legacyUnresolvedEntries = Math.max(1, state.legacyUnresolvedEntries);
    console.warn('[annotationDocSync] legacy IndexedDB retirement deferred', error?.message);
  }
}

async function reconcileLegacyLocalState(state) {
  const legacyDoc = state.legacyPersistenceDoc;
  if (!legacyDoc) return;
  if (state.appendRecords.size > 0) {
    // Actorless legacy bytes have no exact ordering relationship to the
    // actor-bound outbox. Even a net-zero pending update can carry a touched
    // key only in Yjs history, so visible staged-key comparison is insufficient.
    // Defer all legacy import until every exact outbox record is settled.
    const legacyUpdate = encodeSnapshot(legacyDoc);
    const decoded = Y.decodeUpdate(legacyUpdate);
    if (decoded.structs.length > 0 || decoded.ds.clients.size > 0) {
      state.legacyRecoveryPending = true;
      state.legacyUnresolvedEntries = Math.max(1, state.legacyUnresolvedEntries);
      console.warn('[annotationDocSync] legacy annotations wait for exact pending writes');
    }
    return;
  }
  if (state.quarantinedLocalHistory) {
    const legacyUpdate = encodeSnapshot(legacyDoc);
    const decoded = Y.decodeUpdate(legacyUpdate);
    if (decoded.structs.length > 0 || decoded.ds.clients.size > 0) {
      state.legacyRecoveryPending = true;
      state.legacyUnresolvedEntries = Math.max(1, state.legacyUnresolvedEntries);
      console.warn('[annotationDocSync] legacy annotations remain quarantined after a rejected local write');
    }
    return;
  }
  if (isEmptyYDoc(legacyDoc)) {
    // w29: nothing was ever stored there (y-indexeddb creates the database on
    // open). Merging an empty doc over cloud truth changes nothing and every
    // key compares equal, so the full pass below would end exactly here:
    // nothing unresolved, publish, clear. Skip straight to that.
    state.legacyUnresolvedEntries = 0;
    state.legacyRecoveryPending = false;
    publishAcceptedAndVisiblePendingState(state);
    await clearLegacyPersistence(state, legacyDoc);
    return;
  }
  const mergedDoc = createDetachedYDoc(
    `legacy-merge:${state.documentId}:${state.writerId}`,
  );
  const recoverable = [];
  const ownedSemanticChanges = [];
  const unresolvedConflicts = new Set();
  try {
    // Merge the complete legacy Yjs history over current cloud truth. Unlike
    // iterating visible map entries, this preserves deletion tombstones and
    // lets authoritative cloud tombstones suppress stale legacy additions.
    Y.applyUpdate(mergedDoc, encodeSnapshot(state.acceptedDoc), HYDRATE_ORIGIN);
    Y.applyUpdate(mergedDoc, encodeSnapshot(legacyDoc), HYDRATE_ORIGIN);

    for (const mapName of DURABLE_MAP_NAMES) {
      const accepted = state.acceptedDoc.getMap(mapName);
      const legacy = legacyDoc.getMap(mapName);
      const merged = mergedDoc.getMap(mapName);
      const staged = stagedView(state).getMap(mapName);
      const stagedConflicts = new Set();
      for (const [key, value] of legacy.entries()) {
        if (accepted.has(key) && !mapValueEqual(accepted.get(key), value)) {
          // Preserve a visible legacy/cloud value disagreement even when Yjs
          // conflict resolution currently picks the cloud value. Clearing the
          // database would otherwise discard the only copy of that user data.
          unresolvedConflicts.add(`${mapName}\u0000${key}`);
        }
        if (staged.has(key) && !mapValueEqual(staged.get(key), value)) {
          // Ordinary actor-bound outbox rows are newer, exact local evidence.
          // Actorless legacy storage cannot override or re-author a stale
          // same-key value while that exact pending row is unresolved.
          stagedConflicts.add(key);
          unresolvedConflicts.add(`${mapName}\u0000${key}`);
        }
      }
      const keys = new Set([...accepted.keys(), ...merged.keys()]);
      for (const key of keys) {
        if (stagedConflicts.has(key)) continue;
        const acceptedHas = accepted.has(key);
        const mergedHas = merged.has(key);
        const acceptedValue = acceptedHas ? accepted.get(key) : undefined;
        const mergedValue = mergedHas ? merged.get(key) : undefined;
        if (
          acceptedHas === mergedHas
          && (!acceptedHas || mapValueEqual(acceptedValue, mergedValue))
        ) continue;

        const isAddition = !acceptedHas && mergedHas;
        const isDeletion = acceptedHas && !mergedHas;
        if (
          (!isAddition && !isDeletion)
          || (mapName !== ANNOTATIONS_MAP && mapName !== SURVEY_MARKERS_MAP)
        ) {
          unresolvedConflicts.add(`${mapName}\u0000${key}`);
          continue;
        }

        if (isDeletion) {
          // A shipped actorless Yjs tombstone contains a client/clock DeleteSet,
          // not the account that performed the delete. The deleted object's
          // author is not proof of the deleting actor, so never re-author a
          // legacy deletion automatically under whichever account opens next.
          unresolvedConflicts.add(`${mapName}\u0000${key}`);
          continue;
        }

        const authorId = legacyEntryAuthorId(mapName, mergedValue);
        if (String(authorId || '') !== String(state.actorUserId)) {
          unresolvedConflicts.add(`${mapName}\u0000${key}`);
          continue;
        }

        const change = {
          mapName,
          key,
          deleted: isDeletion,
          value: mergedValue,
        };
        ownedSemanticChanges.push(change);
        const stagedAlreadyCovers = isDeletion
          ? !staged.has(key)
          : staged.has(key) && mapValueEqual(staged.get(key), mergedValue);
        if (!stagedAlreadyCovers) recoverable.push(change);
      }
    }

    if (recoverable.length > 0) {
      const before = Y.encodeStateVector(state.stagedDoc);
      state.stagedDoc.transact(() => {
        for (const entry of recoverable) {
          const map = state.stagedDoc.getMap(entry.mapName);
          if (entry.deleted) map.delete(entry.key);
          else copyDurableMapValue(map, entry.key, entry.value);
        }
      }, HYDRATE_ORIGIN);
      const update = Y.encodeStateAsUpdate(state.stagedDoc, before);
      const decoded = Y.decodeUpdate(update);
      if (decoded.structs.length > 0 || decoded.ds.clients.size > 0) {
        state.editEpoch += 1;
        await enqueueAppend(
          state,
          update,
          encodeSnapshot(state.stagedDoc),
          state.editEpoch,
          { publishAfterAcceptance: true },
        );
        scheduleSnapshot(state);
      }
    }

    let pendingOwnedChanges = 0;
    for (const change of ownedSemanticChanges) {
      const accepted = state.acceptedDoc.getMap(change.mapName);
      const acceptedCovers = change.deleted
        ? !accepted.has(change.key)
        : (
          accepted.has(change.key)
          && mapValueEqual(accepted.get(change.key), change.value)
        );
      if (!acceptedCovers) pendingOwnedChanges += 1;
    }
    state.legacyUnresolvedEntries = unresolvedConflicts.size + pendingOwnedChanges;
    state.legacyRecoveryPending = state.legacyUnresolvedEntries > 0;

    if (state.legacyRecoveryPending) {
      console.warn('[annotationDocSync] legacy annotations quarantined for explicit recovery');
      return;
    }
    publishAcceptedAndVisiblePendingState(state);
    try {
      await state.legacyClearDocument?.();
      try { legacyDoc.destroy(); } catch { /* */ }
      state.legacyPersistenceDoc = null;
    } catch (error) {
      state.legacyRecoveryPending = true;
      state.legacyUnresolvedEntries = Math.max(1, ownedSemanticChanges.length);
      console.warn('[annotationDocSync] legacy IndexedDB retirement deferred', error?.message);
    }
  } finally {
    try { mergedDoc.destroy(); } catch { /* */ }
  }
}

function withCloudRequest(state, request, label, timeoutOverrideMs = null) {
  const timeoutMs = Math.max(
    1,
    Number(timeoutOverrideMs) || Number(state.requestTimeoutMs) || CLOUD_REQUEST_TIMEOUT_MS,
  );
  let timer = null;
  return Promise.race([
    Promise.resolve(request),
    new Promise((_resolve, reject) => {
      timer = setTimeout(() => {
        const error = new Error(`${label} timed out after ${timeoutMs}ms`);
        error.code = 'ETIMEDOUT';
        reject(error);
      }, timeoutMs);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

// Ordered WAL read from `fromSeq` (exclusive), page by page, calling
// `onRow(row)` for each row in seq order. Pages shrink on a TIMEOUT so one
// huge row can never make the whole tail unreadable (w26): the page is
// re-read with a quarter of the rows, down to a single row, after a short
// wait. Other failures (offline, permission) are thrown at once — smaller
// pages would not help and would only add load. A single-row timeout is
// thrown too.
//
// Gentle on the database (w26 review): the timed-out request is aborted
// where the client supports it; the smallest page that worked is remembered
// per document (this tab and, best effort, localStorage), so the next read or
// reopen does not repeat the failing large query; a page grows back by
// doubling, never to a size that failed in the same read, and the remembered
// size grows back once full pages come back small (under ~1 MB).
// Returns the seq of the last row handed to onRow (fromSeq when none).
const WAL_READ_RETRY_DELAY_MS = 500;
const WAL_READ_GROW_BELOW_BYTES = 1024 * 1024;
const WAL_READ_CEILING_STORAGE_PREFIX = 'survey:walReadCeiling:';
const walReadCeilings = new Map(); // documentId -> learned max rows per read

function learnedWalReadCeiling(documentId) {
  if (walReadCeilings.has(documentId)) return walReadCeilings.get(documentId);
  try {
    const stored = Number(globalThis.localStorage?.getItem(`${WAL_READ_CEILING_STORAGE_PREFIX}${documentId}`));
    if (Number.isFinite(stored) && stored >= 1) {
      walReadCeilings.set(documentId, stored);
      return stored;
    }
  } catch { /* storage unavailable */ }
  return null;
}

function rememberWalReadCeiling(documentId, rows) {
  walReadCeilings.set(documentId, rows);
  try {
    globalThis.localStorage?.setItem(`${WAL_READ_CEILING_STORAGE_PREFIX}${documentId}`, String(rows));
  } catch { /* storage unavailable */ }
}

function isShrinkableReadFailure(error) {
  const code = String(error?.code || '');
  if (code === '57014' || code === 'ETIMEDOUT') return true;
  const status = Number(error?.status);
  if (Number.isFinite(status) && status >= 500) return true;
  return /statement timeout|timed out|timeout|payload too large|too large|response.*size/i.test(error?.message || '');
}

async function readWalRowsAfter(state, fromSeq, label, onRow) {
  let cursor = fromSeq;
  const maxRows = Math.max(1, Number(state.walReadPageRows) || WAL_READ_PAGE_ROWS);
  const learned = learnedWalReadCeiling(state.documentId);
  let ceiling = learned ? Math.min(maxRows, learned) : maxRows;
  let failedCeiling = maxRows; // largest size allowed after a failure in this read
  let pageRows = ceiling;
  for (;;) {
    let rows = null;
    let failure = null;
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    try {
      let query = state.supabase
        .from('annotation_updates')
        .select('seq, data, client_id, client_seq, actor_user_id')
        .eq('document_id', state.documentId)
        .gt('seq', cursor)
        .order('seq', { ascending: true })
        .limit(pageRows);
      if (controller && typeof query.abortSignal === 'function') query = query.abortSignal(controller.signal);
      const { data, error } = await withCloudRequest(state, query, label);
      if (error) failure = error;
      else rows = data || [];
    } catch (error) {
      failure = error;
    }
    if (failure) {
      // Stop the abandoned request (the fetch, at least) instead of letting
      // it run on in the background.
      try { controller?.abort(); } catch { /* */ }
      if (pageRows > 1 && isShrinkableReadFailure(failure) && !state.destroyed) {
        console.warn(`[annotationDocSync] ${label} failed for ${pageRows} rows; retrying smaller`, failure?.message);
        failedCeiling = Math.max(1, pageRows - 1);
        pageRows = Math.max(1, Math.floor(pageRows / 4));
        ceiling = pageRows;
        rememberWalReadCeiling(state.documentId, pageRows);
        await new Promise((resolve) => setTimeout(resolve, WAL_READ_RETRY_DELAY_MS));
        continue;
      }
      throw failure;
    }
    let pageBytes = 0;
    for (const row of rows) {
      pageBytes += typeof row?.data === 'string' ? row.data.length / 2 : 0;
      await onRow(row);
      cursor = Number(row.seq);
    }
    if (rows.length < pageRows) return cursor;
    if (pageRows >= ceiling && ceiling < failedCeiling && pageBytes < WAL_READ_GROW_BELOW_BYTES) {
      ceiling = Math.min(maxRows, failedCeiling, ceiling * 2);
      if (learned || ceiling < maxRows) rememberWalReadCeiling(state.documentId, ceiling);
    }
    pageRows = Math.min(ceiling, pageRows * 2);
  }
}

function applyAuthoritativeCloudUpdate(state, update) {
  // A committed row can be an idempotent self-echo in the optimistic live doc,
  // so its live update event may not fire. Cloud acceptance must still advance
  // every clean shadow explicitly.
  const liveChanged = applyToLiveDoc(state, update, REMOTE_ORIGIN);
  applyAcceptedUpdate(state, update);
  applyToLocalPersistence(state, update);
  // Before the open seeds stagedDoc from acceptedDoc (which then holds this
  // row), rows would only sit there as pending structs (w29 review A).
  // An unbuilt staged doc is built from acceptedDoc, which holds this row.
  if (state.stagedSeeded && state.stagedDocRaw) Y.applyUpdate(state.stagedDocRaw, update, HYDRATE_ORIGIN);
  return liveChanged;
}

// Apply to the live doc and report whether anything changed (an own echo
// changes nothing: w30).
function applyToLiveDoc(state, update, origin) {
  let changed = false;
  state.lastAppliedTouched = null;
  state.lastAppliedMarkerTouched = null;
  const onUpdate = (_update, _origin, _doc, transaction) => {
    changed = true;
    // w32: which marks this row changed (older edit overlays of the same
    // screen are dropped for those marks only, see confirmLivePreview), and
    // their arrival copies go stale (every path that applies a row or a
    // snapshot comes through here).
    // w53: which Survey Markers / whether the spaces list this row changed
    // (an overlay of an older message loses only those, see confirm).
    if (state.liveMarkerEdits?.size > 0) {
      try {
        const touchedMarkers = liveTouchedMarks(state, transaction);
        if (touchedMarkers) {
          state.lastAppliedMarkerTouched ??= { keys: new Set(), spaces: false };
          for (const key of touchedMarkers.surveyMarkerKeys) state.lastAppliedMarkerTouched.keys.add(key);
          if (touchedMarkers.spacesChanged) state.lastAppliedMarkerTouched.spaces = true;
        }
      } catch { /* only narrows overlay removal */ }
    }
    if (state.liveEdits?.size > 0 || state.liveEditBases?.size > 0) {
      try {
        const touched = liveTouchedMarks(state, transaction);
        if (touched) {
          state.lastAppliedTouched ??= new Set();
          for (const key of [...touched.markKeys, ...touched.laneMarkKeys]) {
            state.lastAppliedTouched.add(key);
            // w35 review B: one clock for every mark, newest last, and a
            // forgotten mark reads as the clock at the last eviction (never
            // 0 again), so an arrival copy recorded before a big row (the
            // store compaction touches thousands of marks) is never taken
            // for current.
            state.liveMarkEpochClock += 1;
            state.liveMarkEpochs.delete(key);
            state.liveMarkEpochs.set(key, state.liveMarkEpochClock);
          }
          while (state.liveMarkEpochs.size > 2_000) {
            state.liveMarkEpochs.delete(state.liveMarkEpochs.keys().next().value);
            state.liveMarkEpochFloor = state.liveMarkEpochClock;
          }
        }
      } catch { /* only narrows overlay removal */ }
    }
  };
  state.doc.on('update', onUpdate);
  try {
    Y.applyUpdate(state.doc, update, origin);
  } finally {
    state.doc.off('update', onUpdate);
  }
  return changed;
}

function bytesEqual(left, right) {
  if (!(left instanceof Uint8Array) || !(right instanceof Uint8Array)) return false;
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) return false;
  }
  return true;
}

// Per-field sync (2026-09-24) made every mark a nested Y.Map, so one import
// or bulk capture is thousands of structs, each pointing at its own mark's map
// (a reference into the SAME update). The dependency scan used to decode every
// pending record's whole update once per reference — structs x records full
// decodes, which froze a 36-page document with hundreds of marks for minutes
// on open (w25). Record ranges are now decoded once per update (updates are
// never mutated once enqueued), references to the update's own structs are
// skipped (a clock belongs to exactly one update), and each distinct
// (client, clock) is looked up once per scan. Same answers, linear work.
const clockRangesByUpdate = new WeakMap();
let clockRangeDecodes = 0;

function updateClockRanges(update) {
  const cached = update instanceof Uint8Array ? clockRangesByUpdate.get(update) : null;
  if (cached) return cached;
  clockRangeDecodes += 1;
  const ranges = new Map();
  for (const struct of Y.decodeUpdate(update).structs) {
    const client = Number(struct.id?.client);
    const start = Number(struct.id?.clock);
    const end = start + Number(struct.length || 0);
    if (!Number.isFinite(client) || !Number.isFinite(start) || !Number.isFinite(end)) continue;
    const existing = ranges.get(client);
    ranges.set(client, existing
      ? { start: Math.min(existing.start, start), end: Math.max(existing.end, end) }
      : { start, end });
  }
  if (update instanceof Uint8Array) clockRangesByUpdate.set(update, ranges);
  return ranges;
}

function recordCoveringClock(records, client, clock, excludeKey) {
  for (const candidate of records) {
    if (candidate.key === excludeKey) continue;
    const range = updateClockRanges(candidate.update).get(client);
    if (range && range.start <= clock && clock < range.end) return candidate.key;
  }
  return null;
}

function causalDependenciesForUpdate(state, update, excludeKey = null) {
  const dependencies = new Set();
  const acceptedVector = acceptedStateVectorMap(state);
  const records = [...state.appendRecords.values()];
  const decoded = Y.decodeUpdate(update);
  // Exact clock spans of this update's own structs, per client.
  const ownSpans = new Map();
  for (const struct of decoded.structs) {
    const client = Number(struct.id?.client);
    const start = Number(struct.id?.clock);
    const length = Number(struct.length || 0);
    if (!Number.isFinite(client) || !Number.isFinite(start) || !(length > 0)) continue;
    if (!ownSpans.has(client)) ownSpans.set(client, []);
    ownSpans.get(client).push([start, start + length]);
  }
  for (const spans of ownSpans.values()) spans.sort((a, b) => a[0] - b[0]);
  const isOwnClock = (client, clock) => {
    const spans = ownSpans.get(client);
    if (!spans) return false;
    let low = 0;
    let high = spans.length - 1;
    while (low <= high) {
      const mid = (low + high) >> 1;
      if (clock < spans[mid][0]) high = mid - 1;
      else if (clock >= spans[mid][1]) low = mid + 1;
      else return true;
    }
    return false;
  };
  const looked = new Set();
  for (const [client, range] of updateClockRanges(update)) {
    const acceptedClock = Number(acceptedVector.get(client)) || 0;
    if (range.start > acceptedClock) {
      const dependency = recordCoveringClock(
        records,
        client,
        range.start - 1,
        excludeKey,
      );
      if (dependency) dependencies.add(dependency);
    }
  }
  // Deletions name the structs they remove. A pending record that holds any
  // of them must commit first, or a replay could apply the delete to nothing
  // and a peer would keep the item (w26 review: a split transaction's
  // delete-set-only last part had no dependency at all).
  for (const [client, deleteRanges] of decoded.ds.clients) {
    const acceptedClock = Number(acceptedVector.get(client)) || 0;
    for (const deleteRange of deleteRanges) {
      const start = Number(deleteRange.clock);
      const end = start + Number(deleteRange.len || 0);
      if (!(end > acceptedClock)) continue;
      for (const candidate of records) {
        if (candidate.key === excludeKey) continue;
        const range = updateClockRanges(candidate.update).get(client);
        if (range && range.start < end && start < range.end) dependencies.add(candidate.key);
      }
    }
  }
  for (const struct of decoded.structs) {
    for (const reference of [struct.origin, struct.rightOrigin, struct.parent]) {
      const client = Number(reference?.client);
      const clock = Number(reference?.clock);
      if (!Number.isFinite(client) || !Number.isFinite(clock)) continue;
      const acceptedClock = Number(acceptedVector.get(client)) || 0;
      if (clock < acceptedClock) continue;
      if (isOwnClock(client, clock)) continue;
      const lookupKey = `${client}:${clock}`;
      if (looked.has(lookupKey)) continue;
      looked.add(lookupKey);
      const dependency = recordCoveringClock(records, client, clock, excludeKey);
      if (dependency) dependencies.add(dependency);
    }
  }
  return [...dependencies].sort();
}

function rejectedRecordClosure(state, rejectedKeys) {
  const rejected = new Set(rejectedKeys);
  let changed = true;
  while (changed) {
    changed = false;
    for (const record of state.appendRecords.values()) {
      if (rejected.has(record.key)) continue;
      if ((record.dependsOn || []).some((key) => rejected.has(key))) {
        rejected.add(record.key);
        changed = true;
      }
    }
  }
  return rejected;
}

function unresolvedDependencyForRecord(state, record) {
  for (const key of record.dependsOn || []) {
    const dependency = state.appendRecords.get(key);
    if (dependency) return dependency;
    if (!state.acceptedReceiptKeys.has(key)) {
      return { key, status: 'missing' };
    }
  }
  return null;
}

async function quarantineRejectedRecords(
  state,
  rejectedKeys,
  error,
  { terminalStatus = 'rejected' } = {},
) {
  // This can run during replay, after the open-time quarantine sample. Flip the
  // live state immediately so actorless legacy storage cannot be re-enqueued
  // again later in the same open under a fresh writer id.
  state.quarantinedLocalHistory = true;
  const cutoffKeys = state.permissionRejectedCutoff > 0
    ? [...state.appendRecords.values()]
      .filter((record) => (Number(record.ordinal) || 0) <= state.permissionRejectedCutoff)
      .map((record) => record.key)
    : [];
  const closure = rejectedRecordClosure(
    state,
    [...new Set([...rejectedKeys, ...cutoffKeys])],
  );
  const keys = [...closure];
  const records = keys
    .map((key) => state.appendRecords.get(key))
    .filter(Boolean);
  const historyTags = records
    .map((record) => record.historyTag)
    .filter((tag) => tag?.mutationId);
  // Parts of one split transaction carry the same tag: report it once.
  const mutationIds = [...new Set(historyTags.map((tag) => tag.mutationId))];
  // A split transaction rolled back only in part (some of its parts were
  // accepted before the denial) leaves the document holding half of that
  // edit: Undo cannot be trusted per mutation any more (w26 review).
  const splitPartsRolledBack = new Map();
  for (const record of records) {
    if (!record.splitGroupId) continue;
    splitPartsRolledBack.set(record.splitGroupId, (splitPartsRolledBack.get(record.splitGroupId) || 0) + 1);
  }
  const partialSplitRollback = records.some((record) => (
    record.splitGroupId
    && splitPartsRolledBack.get(record.splitGroupId) < (Number(record.splitPartCount) || 1)
  ));
  const requiresFullHistoryReset = (
    records.length !== keys.length
    || records.some((record) => !record.historyTag?.mutationId)
    || partialSplitRollback
  );
  // Visible rollback must not depend on IndexedDB cleanup succeeding.
  restoreAcceptedState(state, {
    reason: terminalStatus === 'integrity-error'
      ? 'wal-integrity-collision'
      : 'permission-denied',
    code: error?.code || (terminalStatus === 'integrity-error' ? '23505' : '42501'),
    mutationIds,
    requiresFullHistoryReset,
    evidenceKeys: keys,
  });
  if (terminalStatus === 'integrity-error') {
    const rootKeys = new Set(rejectedKeys);
    for (const key of keys) {
      const record = state.appendRecords.get(key);
      if (!record) continue;
      record.status = rootKeys.has(key) ? 'integrity-error' : 'dependency-error';
      await persistOutboxRecord(state, record).catch((cleanupError) => {
        console.warn('[annotationDocSync] integrity quarantine persistence failed', cleanupError?.message);
      });
    }
    try {
      await rotateCleanPersistence(state);
    } catch (cleanupError) {
      console.warn('[annotationDocSync] integrity persistence rotation failed', cleanupError?.message);
    }
    markSyncHealth(state, false, error);
    return;
  }
  for (const key of keys) {
    const record = state.appendRecords.get(key);
    if (record) record.status = terminalStatus;
  }
  let cleanupFailed = false;
  try {
    await state.outbox?.markRejected?.(keys, state.documentIncarnation, {
      // The local copy generation that may hold the refused bytes (#1996).
      persistenceGeneration: state.persistenceGeneration,
    });
  } catch (cleanupError) {
    cleanupFailed = true;
    console.warn('[annotationDocSync] rejected outbox quarantine failed', cleanupError?.message);
  }
  let deleted = false;
  try {
    if (typeof state.outbox?.deleteMany === 'function') {
      await state.outbox.deleteMany(keys, state.documentIncarnation);
    } else {
      await Promise.all(keys.map(
        (key) => state.outbox?.delete(key, state.documentIncarnation),
      ));
    }
    deleted = true;
  } catch (cleanupError) {
    cleanupFailed = true;
    console.warn('[annotationDocSync] denied outbox deletion failed', cleanupError?.message);
  }
  if (deleted) {
    for (const key of keys) state.appendRecords.delete(key);
  }
  try {
    await rotateCleanPersistence(state);
  } catch (cleanupError) {
    cleanupFailed = true;
    console.warn('[annotationDocSync] denied outbox cleanup failed', cleanupError?.message);
  }
  if (cleanupFailed) {
    // Keep the handle visibly unhealthy. If both quarantine and deletion failed,
    // the residual row cannot be proven safe across a process restart.
    state.lastSyncError = error;
  }
  markSyncHealth(state, false, error);
}

function appendRecordForCloudRow(state, row, update) {
  const actorUserId = row?.actor_user_id == null ? null : String(row.actor_user_id);
  const writerId = row?.client_id == null ? null : String(row.client_id);
  const clientSeq = Number(row?.client_seq);
  if (
    actorUserId !== String(state.actorUserId)
    || !writerId
    || !Number.isFinite(clientSeq)
  ) return { record: null, collision: null };
  const record = [...state.appendRecords.values()].find((candidate) => (
    candidate.documentId === state.documentId
    && String(candidate.actorUserId) === actorUserId
    && candidate.writerId === writerId
    && Number(candidate.clientSeq) === clientSeq
  ));
  if (!record) return { record: null, collision: null };
  if (!bytesEqual(record.update, update)) {
    const error = new Error('authoritative WAL receipt reused an idempotency key with different bytes');
    error.code = '23505';
    return { record, collision: error };
  }
  return { record, collision: null };
}

async function settleAcceptedRecord(
  state,
  record,
  update = record.update,
  { alreadyApplied = false } = {},
) {
  if (!record || record.status === 'accepted') return;
  // A record held back from the screen until accepted (publishAfterAcceptance)
  // changes the live doc here; its own realtime echo is then a no-op and no
  // longer repaints (w30), so repaint now.
  if (!alreadyApplied && applyAuthoritativeCloudUpdate(state, update)) notifyChange(state);
  const previousStatus = record.status;
  if (typeof state.outbox?.settleAccepted === 'function') {
    try {
      await state.outbox.settleAccepted({ ...record, status: 'accepted' });
    } catch (error) {
      // A full device never held this one (KAL-1052): the server has it now,
      // and the next open reads it from there.
      if (!record.notOnDevice) {
        record.status = previousStatus;
        throw error;
      }
    }
  } else {
    await state.outbox?.delete(record.key, state.documentIncarnation);
  }
  record.status = 'accepted';
  state.acceptedReceiptKeys.add(record.key);
  state.appendRecords.delete(record.key);
  pruneKeptStagedUpdates(state);
  state.acceptedEditEpoch = Math.max(
    state.acceptedEditEpoch,
    Number(record.editEpoch) || 0,
  );
  await writeOpenReceipt(state);
  try {
    const token = newCleanCheckpointToken();
    const outcome = {};
    let compacted = null;
    // 2026-10-06: the compaction itself (every COMPACT_AFTER_DELTAS accepted
    // rows: encode the accepted state, merge it with the stored copy, write
    // it) runs in the checkpoint worker, from its mirror of acceptedDoc as it
    // is in this tick, on the worker's own connection to the same database.
    if (
      state.outbox?.storage === 'indexeddb'
      && typeof state.outbox.compactionDue === 'function'
      && state.checkpointMirror && !state.checkpointMirror.broken
      && await state.outbox.compactionDue(state.documentId, state.actorUserId)
    ) {
      try {
        const inWorker = compactAcceptedInWorker(state.checkpointMirror, {
          documentId: state.documentId,
          actorUserId: state.actorUserId,
          update: null,
          force: false,
          expectedIncarnation: state.documentIncarnation,
          expectedVector: acceptedVectorForWorker(state),
          options: {
            covered: cleanCoverage(state),
            identity: currentSnapshotIdentity(state),
            token,
          },
        });
        const result = inWorker ? await inWorker : null;
        if (result) {
          compacted = result.compacted;
          if (result.merged != null) outcome.merged = result.merged;
        }
      } catch (error) {
        console.warn('[annotationDocSync] accepted cache compaction in the worker failed; compacting here', error?.message);
        compacted = null;
      }
    }
    if (compacted == null) {
      compacted = await state.outbox?.compactAccepted(
        state.documentId,
        state.actorUserId,
        // Lazy: encoded only when the outbox actually compacts (w26).
        () => encodeSnapshot(state.acceptedDoc),
        false,
        state.documentIncarnation,
        // w29: see cleanCoverage / currentSnapshotIdentity. The identity is read
        // in the same tick as the lazy encode.
        {
          covered: cleanCoverage(state),
          identity: () => currentSnapshotIdentity(state),
          token,
          outcome,
        },
      );
    }
    noteCleanCompaction(state, compacted, token, outcome);
  } catch (error) {
    // The exact accepted delta is already durable in the clean journal. A
    // failed compaction is non-destructive and will be retried later.
    console.warn('[annotationDocSync] accepted cache compaction failed', error?.message);
  }
  if (state.appendRecords.size === 0 && state.durabilityGap) {
    state.durabilityGap = false;
    clearGapRepairTimer(state);
    clearRepairCheckpoint(state);
  }
  if (!state.durabilityGap && state.appendRecords.size === 0) {
    if (state.outboxReplayTimer) {
      clearTimeout(state.outboxReplayTimer);
      state.outboxReplayTimer = null;
    }
    clearEraseOutboxRetry(state);
    state.outboxReplayRetryAttempt = 0;
    const wasHealthy = state.syncHealthy;
    markSyncHealth(state, true);
    // A live save reports its own end (enqueueAppend). Queued edits sent again
    // by replayOutbox don't, so say it here or the dot stays on "Saving...".
    if (wasHealthy && state.pendingAppends === 0) notifySyncStatus(state);
  }
  // Core acceptance is the authorization boundary for irreversible erase
  // effects. Wake the worker from every receipt path, including snapshot
  // coverage and Realtime—not only the direct append caller.
  void queueEraseOutboxDrain(state);
  if (state.appendRecords.size > 0) scheduleOutboxReplay(state);
}

// `snapshotVector`: the checkpoint bytes' state vector, when the caller has it
// (the checkpoint upload computes it, in the worker when there is one).
async function settleSnapshotCoveredRecords(state, snapshotUpdate, epochAtStart, snapshotVector = null) {
  if (!snapshotUpdate || state.appendRecords.size === 0) return;
  const vector = snapshotVector || Y.encodeStateVectorFromUpdate(snapshotUpdate);
  const records = [...state.appendRecords.values()]
    .filter((record) => (
      (Number(record.editEpoch) || 0) <= (Number(epochAtStart) || 0)
    ))
    .sort((left, right) => (
      (left.ordinal || 0) - (right.ordinal || 0)
      || String(left.key).localeCompare(String(right.key))
    ))
    // Cheap first test (a small record against the vector): no struct of it
    // may be missing from the checkpoint.
    .filter((record) => Y.decodeUpdate(Y.diffUpdate(record.update, vector)).structs.length === 0);
  if (records.length === 0) return;
  // The semantic test rebuilds the whole checkpoint twice per record (~1 s on
  // Package 2 on a phone): in the checkpoint worker when there is one
  // (2026-10-06). Pure on bytes, so asking first and settling after gives the
  // same answers as asking per record.
  const covered = await checkpointCoveredUpdatesOffThread(
    snapshotUpdate,
    records.map((record) => record.update),
    DURABLE_MAP_NAMES,
    vector,
  );
  for (let index = 0; index < records.length; index += 1) {
    if (!covered[index]) continue;
    const record = records[index];
    // Durable now, but only in the snapshot: peers that already have the
    // document open read the WAL, never the snapshot. Re-send the exact bytes
    // under the same writer/seq (an exact replay is idempotent server-side)
    // so an offline edit reaches them once this screen is back online.
    queueLiveResend(state, record);
    await settleAcceptedRecord(state, record, record.update, { alreadyApplied: true });
  }
}

// The live re-send is best effort and bounded: the snapshot already makes the
// update durable for every later open. An update bigger than Realtime can
// carry (Postgres Changes ~1 MB) is never re-sent, and one that keeps failing
// is given up after LIVE_RESEND_MAX_ATTEMPTS tries or on a payload-too-large
// answer — never re-uploaded forever.
const LIVE_RESEND_MAX_BYTES = 900 * 1024;
const LIVE_RESEND_MAX_ATTEMPTS = 6;

function isPayloadTooLarge(error) {
  const code = String(error?.code || error?.status || '');
  return code === '413' || code === '54000'
    || /payload too large|request entity too large|too large|exceeds.*(size|limit)/i.test(String(error?.message || ''));
}

function queueLiveResend(state, record) {
  if (!state.supabase || !record?.update || record.writerId == null) return;
  if (record.update.length > LIVE_RESEND_MAX_BYTES) {
    console.warn('[annotationDocSync] snapshot-only update too large to re-send live', record.update.length);
    return;
  }
  state.liveResendQueue.push({
    writerId: String(record.writerId),
    clientSeq: Number(record.clientSeq),
    update: new Uint8Array(record.update),
    attempts: 0,
  });
  scheduleLiveResend(state);
}

function scheduleLiveResend(state, { delayed = false } = {}) {
  if (state.destroyed || state.deleted || state.liveResendQueue.length === 0) return;
  if (delayed) {
    if (state.liveResendTimer) return;
    const baseDelay = Math.max(1, Number(state.repairRetryDelayMs) || GAP_REPAIR_RETRY_MS);
    const delayMs = Math.min(
      GAP_REPAIR_RETRY_MAX_MS,
      baseDelay * (2 ** Math.min(state.liveResendAttempt, 5)),
    );
    state.liveResendTimer = setTimeout(() => {
      state.liveResendTimer = null;
      scheduleLiveResend(state);
    }, delayMs);
    state.liveResendTimer.unref?.();
    return;
  }
  state.liveResendChain = state.liveResendChain
    .then(() => flushLiveResend(state))
    .catch((error) => {
      console.warn('[annotationDocSync] live re-send failed', error?.message);
    });
}

async function flushLiveResend(state) {
  while (state.liveResendQueue.length > 0 && !state.destroyed && !state.deleted) {
    const item = state.liveResendQueue[0];
    item.attempts = (item.attempts || 0) + 1;
    try {
      const data = await requestWalAppend(state, item);
      state.liveResendQueue.shift();
      state.liveResendAttempt = 0;
      // w33 review B: this row may own a checkpoint boundary too.
      const row = Array.isArray(data) ? data[0] : data;
      const seq = Number(row?.seq ?? row);
      if (Number.isFinite(seq) && seq > 0 && seq % state.checkpointPolicy.everyRows === 0 && !state.checkpointDue) {
        state.checkpointDue = true;
        scheduleDueCheckpoint(state);
      }
    } catch (error) {
      if (
        String(error?.code || '') === '23505'
        || isPermissionDenied(error)
        || isPayloadTooLarge(error)
        || item.attempts >= LIVE_RESEND_MAX_ATTEMPTS
      ) {
        // Already there under different bytes (never expected: one writer
        // never reuses a seq), or no longer permitted: the snapshot still
        // carries the edit for every later open. Nothing more to do live.
        console.warn('[annotationDocSync] live re-send dropped', error?.message);
        state.liveResendQueue.shift();
        continue;
      }
      state.liveResendAttempt += 1;
      scheduleLiveResend(state, { delayed: true });
      return;
    }
  }
}

async function applyAuthoritativeCloudRow(state, row) {
  const update = pgHexToBytes(row.data);
  const liveChanged = applyAuthoritativeCloudUpdate(state, update);
  noteBulkCheckpointNotice(state);
  confirmLivePreview(state, row?.client_id, row?.client_seq);
  if (hasLiveStrokeGhosts(state.documentId)) {
    const marks = getAnnotationsMap(state.doc);
    markLiveStrokesLanded(state.documentId, (id) => marks.has(String(id)));
  }
  const { record, collision } = appendRecordForCloudRow(state, row, update);
  if (collision && record) {
    state.permissionRejectedCutoff = state.localMutationOrdinal;
    await quarantineRejectedRecords(
      state,
      [record.key],
      collision,
      { terminalStatus: 'integrity-error' },
    );
    return true;
  }
  if (record) {
    await settleAcceptedRecord(state, record, update, { alreadyApplied: true });
  }
  return liveChanged;
}

async function hydrateCleanAcceptedState(state) {
  const clean = await state.outbox?.loadCleanState?.(
    state.documentId,
    state.actorUserId,
  );
  // w29: which checkpoint acceptedDoc is seeded with (its token; its bytes
  // only for a checkpoint saved before tokens existed), so a later compaction
  // can skip re-merging what acceptedDoc already holds, and which cloud
  // snapshot row that checkpoint is known to contain, so the open can skip
  // downloading that row again.
  state.cleanCheckpointToken = clean?.checkpointToken ?? null;
  state.cleanCheckpointBytes = clean?.checkpointUpdate && clean?.checkpointToken == null
    ? new Uint8Array(clean.checkpointUpdate)
    : null;
  state.cleanSnapshotIdentity = normalizeSnapshotIdentity(clean?.snapshotIdentity);
  state.cleanCopyRecordCount = clean?.records?.length || 0;
  state.cleanCheckpointByteLength = clean?.checkpointUpdate?.byteLength || 0;
  startSnapshotPrefetch(state);
  const updates = [
    clean?.checkpointUpdate,
    ...(clean?.records || []).map((record) => record.update),
  ].filter(Boolean).map((update) => new Uint8Array(update));
  for (const key of clean?.acceptedKeys || []) state.acceptedReceiptKeys.add(key);
  for (const record of clean?.records || []) {
    state.acceptedReceiptKeys.add(record.key);
  }
  // The live doc first, so the saved copy can be shown (w29 preview) before
  // the accepted shadow is filled. stagedDoc is not filled here (w29, one
  // ~20 MB apply less): the open seeds it from the complete acceptedDoc,
  // which contains these updates, before anything reads it.
  for (const update of updates) Y.applyUpdate(state.doc, update, HYDRATE_ORIGIN);
  if (updates.length && await emitOpenPreview(state, 'local-copy')) {
    const savedBytes = updates.reduce((sum, update) => sum + update.byteLength, 0);
    if (savedBytes >= state.firstPageWaitMinBytes) await waitForFirstPageDrawn(state);
  }
  for (const update of updates) {
    applyAcceptedUpdate(state, update);
  }
}

// w29 preview: hand the caller what the live doc holds right now, then give
// the browser a frame to paint it before the open's next heavy step.
// Resolves true once a preview was handed over.
async function emitOpenPreview(state, stage) {
  const onPreview = state.onPreview;
  if (!onPreview || state.destroyed) return false;
  let byPage;
  let surveyMarkers;
  let spaces;
  let annotationLayers;
  try {
    // Owner 2026-11-03: every kind of mark shows in the same frame, so the
    // early paint carries the Survey markers and spaces too (they used to
    // wait for the whole open while the other marks were already up).
    // #1766: include saved annotationLayers in the same preview so hidden
    // layers stay hidden (and appear in the Layers panel) while Syncing.
    surveyMarkers = docToSurveyMarkers(state.doc);
    spaces = getMetaValue(state.doc, LIVE_SPACES_META_KEY);
    annotationLayers = getMetaValue(state.doc, LAYERS_META_KEY);
    const hasMarks = getAnnotationsMap(state.doc).size > 0;
    const hasSurvey = !!surveyMarkers && Object.keys(surveyMarkers).length > 0;
    const hasSpaces = Array.isArray(spaces) && spaces.length > 0;
    const hasLayers = Boolean(annotationLayers && typeof annotationLayers === 'object');
    if (!hasMarks && !hasSurvey && !hasSpaces && !hasLayers) return false;
    byPage = hasMarks ? docToByPage(state.doc) : {};
    if (!hasSurvey) surveyMarkers = null;
    if (!hasSpaces) spaces = null;
    if (!hasLayers) annotationLayers = null;
  } catch (error) {
    console.warn('[annotationDocSync] open preview read failed', error?.message);
    return false;
  }
  try {
    onPreview(byPage, { stage, surveyMarkers, spaces, annotationLayers });
  } catch (error) {
    console.warn('[annotationDocSync] open preview failed', error?.message);
    return false;
  }
  await waitForPaint();
  return true;
}

// Open speed (round 5): on a reopen the saved copy is previewed about 1 s in,
// but the steps after it (the accepted shadow, then loading the IndexedDB
// copy: ~2 s of main thread on a dense document) ran before the PDF's own
// steps got a turn, so the page stayed blank until ~4 s. They now wait until
// the viewer has drawn a page, or FIRST_PAGE_WAIT_MS. Only when they run
// changes: the same updates go to the same docs in the same order, and the
// handle (hydration, writes) still resolves only after all of them.
const FIRST_PAGE_WAIT_MS = 2500;
// A small saved copy's shadow work is a few ms: waiting for the page there
// only delays when the page takes input (clicks land on the preview blocker).
// ~1 MB of saved copy is ~0.1 s of shadow work on a dense document.
const FIRST_PAGE_WAIT_MIN_BYTES = 1024 * 1024;

async function waitForFirstPageDrawn(state) {
  const wait = state.whenFirstPageDrawn;
  state.whenFirstPageDrawn = null;
  if (!wait || state.destroyed) return;
  let timer = null;
  try {
    await Promise.race([
      Promise.resolve().then(wait).catch(() => {}),
      new Promise((resolve) => { timer = setTimeout(resolve, FIRST_PAGE_WAIT_MS); }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
  // The page is drawn into its canvas; let that frame reach the screen.
  await waitForPaint();
}

function waitForIdle(timeout = 1000) {
  return new Promise((resolve) => {
    if (typeof requestIdleCallback === 'function') requestIdleCallback(() => resolve(), { timeout });
    else setTimeout(resolve, 0);
  });
}

function waitForPaint() {
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    // A hidden tab never runs animation frames: never wait more than a beat.
    setTimeout(finish, 50);
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => setTimeout(finish, 0));
    }
  });
}

async function loadPendingOutboxRecords(state) {
  const records = await (
    state.outbox?.list(state.documentId, state.actorUserId) ?? []
  );
  for (const rawRecord of records) {
    const record = {
      ...rawRecord,
      update: new Uint8Array(rawRecord.update),
      checkpointUpdate: rawRecord.checkpointUpdate
        ? new Uint8Array(rawRecord.checkpointUpdate)
        : null,
    };
    if (
      record.status === 'rejected'
      || record.status === 'integrity-error'
      || record.status === 'dependency-error'
    ) {
      // Terminal pending evidence is itself a quarantine boundary. It can
      // survive a crash before a rejected record is copied to the dedicated
      // quarantine store, and integrity/dependency failures never enter that
      // store at all. A cold open must not re-author detached local bytes while
      // any of those unresolved records remain.
      state.quarantinedLocalHistory = true;
      state.openHistoryQuarantineEvidenceKeys.add(record.key);
      state.appendRecords.set(record.key, record);
      markSyncHealth(
        state,
        false,
        new Error(record.status === 'rejected'
          ? 'a rejected local annotation update is quarantined'
          : 'an annotation idempotency collision requires repair'),
      );
      continue;
    }
    state.appendRecords.set(record.key, record);
    state.localMutationOrdinal = Math.max(
      state.localMutationOrdinal,
      Number(record.ordinal) || 0,
    );
    if (record.writerId === state.writerId) {
      state.clientSeq = Math.max(state.clientSeq, Number(record.clientSeq) || 0);
    }
  }
  for (const record of state.appendRecords.values()) {
    if (!Array.isArray(record.dependsOn)) {
      record.dependsOn = causalDependenciesForUpdate(state, record.update, record.key);
    }
  }
}

// Open speed (w29, 2026-09-24): the writer-sequence read starts with the open
// and the snapshot read as soon as this device's saved copy is known (a few
// ms in), both in parallel with the IndexedDB loads, instead of one after
// another once those finished. A big document's snapshot (Package 2: ~6 MB
// on the wire) used to start downloading 0.2-1.7 s into the open. Each
// result is consumed exactly once, at the same point as the old sequential
// read; a failed open aborts whatever is still downloading.
function snapshotReadQuery(state, signal = null) {
  let query = state.supabase
    .from('annotation_snapshots')
    .select('snapshot, at_seq, encoding_version, writer_id, writer_epoch')
    .eq('document_id', state.documentId)
    .maybeSingle();
  if (signal && typeof query?.abortSignal === 'function') query = query.abortSignal(signal);
  return query;
}

function writerSeqReadQuery(state, signal = null) {
  let query = state.supabase
    .from('annotation_updates')
    .select('client_seq')
    .eq('document_id', state.documentId)
    .eq('client_id', state.writerId)
    .order('client_seq', { ascending: false })
    .limit(1);
  if (signal && typeof query?.abortSignal === 'function') query = query.abortSignal(signal);
  return query;
}

function snapshotIdentityReadQuery(state, signal = null) {
  let query = state.supabase
    .from('annotation_snapshots')
    .select('at_seq, encoding_version, writer_id, writer_epoch')
    .eq('document_id', state.documentId)
    .maybeSingle();
  if (signal && typeof query?.abortSignal === 'function') query = query.abortSignal(signal);
  return query;
}

// Held until taken; never an unhandled rejection if the open fails first.
function settlePrefetch(promise) {
  return Promise.resolve(promise).then(
    (value) => ({ value }),
    (error) => ({ error }),
  );
}

function startBackendPrefetch(state) {
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  state.backendPrefetch = {
    controller,
    writerSeq: settlePrefetch(withCloudRequest(state, writerSeqReadQuery(state, controller?.signal), 'writer sequence read')),
    // The snapshot read starts once this device's saved copy is known
    // (startSnapshotPrefetch, a few ms into the open).
    snapshot: null,
  };
}

function snapshotIdentitiesEqual(left, right) {
  return Boolean(left && right)
    && left.atSeq === right.atSeq
    && left.writerId === right.writerId
    && left.writerEpoch === right.writerEpoch;
}

// w29 (open speed): this device's saved copy (the outbox's clean checkpoint)
// records which cloud snapshot row it already contains. When the row is
// unchanged, re-downloading it (Package 2: ~6 MB, 2-10 s, and a heavy read on
// a small database) adds nothing, so only its identity is read. Anything
// else (no saved copy, a different row, a failed identity read) downloads
// the row exactly as before.
function startSnapshotPrefetch(state) {
  const prefetch = state.backendPrefetch;
  if (!prefetch || prefetch.snapshot || prefetch.snapshotTaken) return;
  const signal = prefetch.controller?.signal || null;
  const download = () => settlePrefetch(
    withCloudRequest(state, snapshotReadQuery(state, signal), 'snapshot read'),
  );
  const local = state.cleanSnapshotIdentity;
  if (!local) {
    prefetch.snapshot = download();
    return;
  }
  // Only the row's identity (a few bytes) first.
  prefetch.snapshot = settlePrefetch(
    withCloudRequest(state, snapshotIdentityReadQuery(state, signal), 'snapshot identity read'),
  )
    .then((settled) => {
      const row = settled?.value?.data;
      const remote = !settled?.error && !settled?.value?.error && row
        ? normalizeSnapshotIdentity({
          atSeq: row.at_seq,
          writerId: row.writer_id,
          writerEpoch: row.writer_epoch,
        })
        : null;
      if (snapshotIdentitiesEqual(remote, local)) {
        return { value: { data: { ...row, snapshot: null, alreadyHeld: true }, error: null } };
      }
      return download();
    });
}

async function takeBackendPrefetch(state, name) {
  const held = state.backendPrefetch?.[name];
  if (name === 'snapshot' && state.backendPrefetch) state.backendPrefetch.snapshotTaken = true;
  if (!held) {
    const query = name === 'snapshot' ? snapshotReadQuery(state) : writerSeqReadQuery(state);
    return withCloudRequest(state, query, name === 'snapshot' ? 'snapshot read' : 'writer sequence read');
  }
  state.backendPrefetch[name] = null;
  const settled = await held;
  if (settled.error) throw settled.error;
  return settled.value;
}

function abortBackendPrefetch(state) {
  const prefetch = state.backendPrefetch;
  state.backendPrefetch = null;
  if (!prefetch) return;
  try { prefetch.controller?.abort(); } catch { /* */ }
}

// The encoding of acceptedDoc loadFromBackend made for the clean-cache
// receipt, handed once to the staged-doc seed right after it (w29: one 20 MB
// encode instead of two). Dropped if anything touched acceptedDoc between.
function takeAcceptedEncoding(state) {
  const held = state.acceptedEncoding;
  state.acceptedEncoding = null;
  if (!held) return null;
  return Y.equalSnapshots(Y.snapshot(state.acceptedDoc), held.snapshot) ? held.update : null;
}

// Give the browser a turn between the heavy steps of an open (w29): each step
// is still one block of work, but the PDF page, the toolbar and input get to
// run in between instead of waiting for the whole multi-second open.
function yieldToMain() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

async function loadFromBackend(state) {
  const { doc } = state;
  // 1. snapshot baseline
  const { data: snapRow, error: snapshotError } = await takeBackendPrefetch(state, 'snapshot');
  if (snapshotError) throw toSyncError(snapshotError, 'snapshot read failed');
  if (snapRow && snapRow.snapshot) {
    let bytes = pgHexToBytes(snapRow.snapshot);
    state.lastSnapshotBytes = bytes.length; // sizes the checkpoint debounce (w30)
    if (snapRow.encoding_version === SNAPSHOT_ENC_GZIP) {
      try {
        bytes = await gunzip(bytes);
      } catch (err) {
        throw new Error(`snapshot decode failed: ${err?.message || 'invalid gzip'}`, { cause: err });
      }
    }
    if (bytes) {
      try {
        Y.applyUpdate(doc, bytes, HYDRATE_ORIGIN);
        const previewed = await emitOpenPreview(state, 'cloud-snapshot');
        // The marks are on screen now. Each further full apply of a big
        // snapshot (the accepted shadow, the IndexedDB mirror) is a few
        // hundred ms of decode; run back to back they held up mounting and
        // drawing the first PDF page (it stays covered until then). Let the
        // page's own work go first. Yjs updates commute, so anything applied
        // to these docs in between changes no result.
        // Flag 'open-visible-first' (2026-11-10): idle came while the PDF
        // was still opening, so the shadow's decode (~0.34 s on a phone)
        // landed right before the first page drew; wait for that page, as
        // a reopen does (waitForFirstPageDrawn).
        if (
          previewed
          && state.coldOpenWaitsForFirstPage
          && bytes.byteLength >= state.firstPageWaitMinBytes
        ) await waitForFirstPageDrawn(state);
        await waitForIdle();
        applyAcceptedUpdate(state, bytes);
        deferSnapshotToLocalPersistence(state, bytes);
      } catch (err) {
        throw new Error(`snapshot decode failed: ${err?.message || 'invalid Yjs update'}`, { cause: err });
      }
      state.lastSeq = Number(snapRow.at_seq) || 0;
      state.replayFromSeq = state.lastSeq;
      state.snapshotBaseAtSeq = state.lastSeq;
      state.snapshotBaseWriterId = snapRow.writer_id ?? null;
      state.snapshotBaseWriterEpoch = Number(snapRow.writer_epoch) || 0;
      state.snapshotGeneration = Math.max(
        state.snapshotGeneration,
        state.snapshotBaseWriterEpoch,
      );
    }
  } else if (snapRow?.alreadyHeld) {
    // w29: the saved copy hydrated into doc and acceptedDoc already contains
    // this exact row (startSnapshotPrefetch). Same baseline as applying it.
    if (state.localPersistenceDoc) {
      fillLocalPersistence(state);
      // The local mirror normally receives the row too; give it whatever of
      // the accepted state it lacks (usually nothing).
      // Flag 'lazy-accepted-shadow': the worker's mirror tells whether there
      // is anything to give without building acceptedDoc here.
      if (!state.acceptedUnbuilt || !(await localPersistenceHoldsAccepted(state))) {
        applyToLocalPersistence(
          state,
          Y.encodeStateAsUpdate(state.acceptedDoc, Y.encodeStateVector(state.localPersistenceDoc)),
        );
      }
    }
    state.lastSeq = Number(snapRow.at_seq) || 0;
    state.replayFromSeq = state.lastSeq;
    state.snapshotBaseAtSeq = state.lastSeq;
    state.snapshotBaseWriterId = snapRow.writer_id ?? null;
    state.snapshotBaseWriterEpoch = Number(snapRow.writer_epoch) || 0;
    state.snapshotGeneration = Math.max(
      state.snapshotGeneration,
      state.snapshotBaseWriterEpoch,
    );
  }
  // 2. tail ops after the snapshot, in order (byte-safe pages, w26)
  let cursor = state.lastSeq;
  let error = null;
  let tailRows = 0;
  // Whether acceptedDoc is still exactly this device's saved copy (below):
  // a tokened checkpoint with no records after it, plus a snapshot row it
  // already holds. A tail row it also already holds changes nothing (Y.snapshot
  // is a few ms; the full encode it can save is 100+ ms).
  const cleanBeforeTail = (
    snapRow?.alreadyHeld
    && state.cleanCheckpointToken != null
    && state.cleanCopyRecordCount === 0
  ) ? await acceptedSnapshotNow(state) : null;
  try {
    cursor = await readWalRowsAfter(state, cursor, 'annotation tail read', async (row) => {
      tailRows += 1;
      await applyAuthoritativeCloudRow(state, row);
      state.lastSeq = Math.max(state.lastSeq, Number(row.seq));
    });
  } catch (readError) {
    error = readError || new Error('unknown');
  }
  // A failed tail read aborts the open (never hydrate a partial tail).
  if (error) throw new Error(`tail read: ${error.message}`);
  state.lastSeq = Math.max(state.lastSeq, cursor);
  state.coveredSeq = cursor;
  // Nothing new since this device's saved copy: acceptedDoc is exactly the
  // stored checkpoint, and the receipt below would encode every mark (~210 ms
  // on a 240-sheet set), read the stored multi-MB copy back and write the
  // same bytes under a new token (~300 ms of IndexedDB work on the main thread).
  let unchangedSinceSavedCopy = Boolean(cleanBeforeTail) && tailRows === 0;
  if (cleanBeforeTail && tailRows > 0) {
    const after = await acceptedSnapshotNow(state);
    unchangedSinceSavedCopy = Boolean(after) && Y.equalSnapshots(cleanBeforeTail, after);
  }
  if (unchangedSinceSavedCopy) {
    if (!state.lastSnapshotBytes) state.lastSnapshotBytes = Math.round(state.cleanCheckpointByteLength / 4);
    return;
  }
  // Open speed (2026-10-27): the receipt below encodes every mark and writes
  // them to IndexedDB (~0.5 s on the big set, cold), and the open waited for
  // it, though only the NEXT open reads it. It is written once this open is
  // done (writeOpenReceiptWhenIdle), or at close. Its coverage, identity and
  // encoding are still taken in one tick, so it claims exactly what it holds.
  if (!state.lastSnapshotBytes && state.cleanCheckpointByteLength) {
    state.lastSnapshotBytes = Math.round(state.cleanCheckpointByteLength / 4);
  }
  state.openReceiptPending = true;
}

// One acknowledged custom IndexedDB transaction is the clean-cache receipt.
// y-indexeddb's update observer is fire-and-forget and cannot authorize
// deleting an outbox record or claiming crash durability by call order.
// Written once: when the open is done, at close, or first thing before any
// other write of this device's saved copy (a settled row's compaction, a
// written snapshot), so the saved copy changes in the same order as before.
// Never rejects.
function writeOpenReceipt(state) {
  if (state.openReceiptPending) {
    state.openReceiptPending = false;
    state.openReceiptWrite = writeOpenReceiptNow(state).catch((error) => {
      // Best effort, as any later compaction: the next open reads the cloud.
      console.warn('[annotationDocSync] saving the opened copy locally failed', error?.message);
    });
  }
  return state.openReceiptWrite || Promise.resolve();
}

async function writeOpenReceiptNow(state) {
  // 2026-11-10: encoded and saved in the checkpoint worker, from its mirror
  // of acceptedDoc as it is in this tick (same rule as the periodic
  // compaction). On this thread it was one ~0.3-0.5 s task right after a
  // first open on a phone, when the user starts to scroll.
  if (await writeOpenReceiptInWorker(state)) return;
  // Flag 'lazy-accepted-shadow': an unbuilt acceptedDoc is encoded from the
  // worker's mirror (posted in this tick: exactly acceptedDoc as it is now,
  // like the coverage and identity below).
  const fromMirror = state.acceptedUnbuilt ? requestMirrorCheckpoint(state.checkpointMirror, null) : null;
  let acceptedUpdate = null;
  const covered = cleanCoverage(state);
  const identity = currentSnapshotIdentity(state);
  if (fromMirror) {
    try {
      acceptedUpdate = (await fromMirror).update;
    } catch (error) {
      // Skip the receipt rather than build acceptedDoc here for it: it only
      // saves the next open a download.
      console.warn('[annotationDocSync] encoding the opened copy in the worker failed', error?.message);
      breakCheckpointMirror(state.checkpointMirror);
      return;
    }
  }
  acceptedUpdate ||= encodeSnapshot(state.acceptedDoc);
  // The checkpoint body was not downloaded (already held locally): estimate
  // its gzipped size for the checkpoint debounce (w30; ~4:1 on real marks).
  if (!state.lastSnapshotBytes) state.lastSnapshotBytes = Math.round(acceptedUpdate.length / 4);
  const token = newCleanCheckpointToken();
  const outcome = {};
  const compacted = await state.outbox?.compactAccepted?.(
    state.documentId,
    state.actorUserId,
    acceptedUpdate,
    true,
    state.documentIncarnation,
    {
      outcome,
      // w29: acceptedDoc already holds the loaded checkpoint and records, so
      // when IndexedDB still holds exactly them the receipt is acceptedUpdate
      // alone, without re-merging ~20 MB; and it contains the snapshot row
      // just applied (or already held), recorded so the next open can skip it.
      covered,
      identity,
      token,
    },
  );
  noteCleanCompaction(state, compacted, token, outcome);
}

// True when the worker saved it (or decided there was nothing to save).
async function writeOpenReceiptInWorker(state) {
  if (
    state.outbox?.storage !== 'indexeddb'
    || !state.checkpointMirror
    || state.checkpointMirror.broken
    // No size known yet (no snapshot downloaded or held): the encode here
    // sizes the checkpoint debounce, and such a document is small anyway.
    || !state.lastSnapshotBytes
  ) return false;
  const token = newCleanCheckpointToken();
  try {
    const inWorker = compactAcceptedInWorker(state.checkpointMirror, {
      documentId: state.documentId,
      actorUserId: state.actorUserId,
      update: null,
      force: true,
      expectedIncarnation: state.documentIncarnation,
      expectedVector: acceptedVectorForWorker(state),
      options: {
        covered: cleanCoverage(state),
        identity: currentSnapshotIdentity(state),
        token,
      },
    });
    const result = inWorker ? await inWorker : null;
    if (!result) return false;
    const outcome = result.merged != null ? { merged: result.merged } : {};
    noteCleanCompaction(state, result.compacted, token, outcome);
    return true;
  } catch (error) {
    console.warn('[annotationDocSync] saving the opened copy in the worker failed; saving here', error?.message);
    return false;
  }
}

async function writeOpenReceiptWhenIdle(state) {
  await waitForIdle(3000);
  // A closing handle writes it itself, before its outbox closes.
  if (state.destroyed || state.closePromise) return;
  await writeOpenReceipt(state);
}

// ---- clean checkpoint bookkeeping (w29) ----------------------------------
// What acceptedDoc is known to contain, for the outbox's compaction fast path
// (annotationDocOutbox.js compactionPlan): the checkpoint it was seeded with
// or last stored AS-IS from its own encoding (a merged checkpoint is never
// claimed: token null), and every accepted record key applied to it.
// acceptedDoc only grows, so this stays true for any later encoding of it.
function cleanCoverage(state) {
  return {
    token: state.cleanCheckpointToken ?? null,
    checkpointUpdate: state.cleanCheckpointBytes || null,
    recordKeys: new Set(state.acceptedReceiptKeys),
  };
}

// The cloud snapshot row acceptedDoc contains: every place that moves the
// snapshot base applies that row's content to acceptedDoc in the same tick.
function currentSnapshotIdentity(state) {
  if (state.snapshotBaseAtSeq == null) return null;
  return normalizeSnapshotIdentity({
    atSeq: state.snapshotBaseAtSeq,
    writerId: state.snapshotBaseWriterId,
    writerEpoch: state.snapshotBaseWriterEpoch,
  });
}

function newCleanCheckpointToken() {
  try {
    if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID();
  } catch { /* fall through */ }
  return `${Date.now().toString(36)}-${randomClientId()}`;
}

// w29: a snapshot this handle wrote becomes this device's saved copy, named
// by its cloud row, so the next open here can skip downloading that row.
// `update` is exactly the row's content and contains everything `covered`
// names (both taken when it was encoded), so the outbox stores it as-is when
// nothing else was saved meanwhile; otherwise nothing is done (no merge on
// the main thread after every snapshot). Best effort: skipping or failing
// only means the next open downloads the row.
// 2026-10-06: `transferUpdate` — the bytes are this call's to give away (the
// worker's own encoding): with an IndexedDB outbox the save then runs in the
// checkpoint worker (the multi-MB read of the stored copy and write of the
// new one off this thread). A failed worker save is skipped like any failed
// save here.
async function recordWrittenSnapshotInCleanState(state, update, covered, identity, { transferUpdate = false } = {}) {
  if (!covered || !update || typeof state.outbox?.compactAccepted !== 'function') return;
  await writeOpenReceipt(state);
  const token = newCleanCheckpointToken();
  const outcome = {};
  try {
    let compacted = null;
    const inWorker = state.outbox.storage === 'indexeddb'
      ? compactAcceptedInWorker(state.checkpointMirror, {
        documentId: state.documentId,
        actorUserId: state.actorUserId,
        update,
        transfer: transferUpdate,
        force: true,
        expectedIncarnation: state.documentIncarnation,
        options: { covered, identity, token, onlyIfCovered: true },
      })
      : null;
    if (inWorker) {
      try {
        const result = await inWorker;
        compacted = result?.compacted ?? false;
        if (result?.merged != null) outcome.merged = result.merged;
      } catch (error) {
        console.warn('[annotationDocSync] saving the written snapshot locally (worker) failed', error?.message);
        compacted = update.length > 0 ? null : false;
      }
    }
    if (compacted == null) {
      compacted = await state.outbox.compactAccepted(
        state.documentId,
        state.actorUserId,
        update,
        true,
        state.documentIncarnation,
        // Only the cheap as-is store (review A): anything that would need a
        // ~20 MB merge is left for the next open's compaction.
        { covered, identity, token, outcome, onlyIfCovered: true },
      );
    }
    noteCleanCompaction(state, compacted, token, outcome);
  } catch (error) {
    console.warn('[annotationDocSync] saving the written snapshot locally failed', error?.message);
  }
}

function noteCleanCompaction(state, compacted, token, outcome = {}) {
  if (compacted !== true) return;
  // A merged checkpoint may hold content acceptedDoc lacks (another tab's):
  // never claim it as covered, so the next compaction merges again (review A).
  state.cleanCheckpointToken = outcome.merged === false ? token : null;
  state.cleanCheckpointBytes = null;
}

// Close the hydrate-vs-subscribe gap: Postgres realtime only forwards rows
// inserted AFTER the channel is live, so an op another device commits between
// our tail read and the SUBSCRIBED confirmation would otherwise stay invisible
// until the next full reopen. Whenever the channel (re)confirms SUBSCRIBED we
// re-read the log from the accepted snapshot baseline. Y.applyUpdate is
// idempotent, so the intentional overlap with prior catch-up/realtime delivery
// is harmless and a late lower sequence remains discoverable.
function catchUpTail(state, { countsAsReconnect = true } = {}) {
  // w33 review B: a catch-up a checkpoint retry starts does not restore sync
  // health, so realtime row recovery must not defer to it.
  const counted = countsAsReconnect !== false;
  if (counted) state.catchupPending = (Number(state.catchupPending) || 0) + 1;
  state.catchupChain = state.catchupChain.then(async () => {
    if (state.destroyed || !state.supabase) return false;
    // PostgreSQL identity values are allocated before commit. A transaction
    // with seq=N can legally become visible after seq=N+1. Replaying from the
    // last accepted snapshot (rather than the last observed row) makes the
    // lower late commit visible on the next sweep; Yjs makes overlap free.
    let cursor = state.replayFromSeq;
    let applied = 0;
    let seen = 0;
    let checkGap = true;
    const stopped = { stop: true };
    const pruned = { pruned: true };
    for (;;) { try {
      // Byte-safe pages (w26): an oversized row shrinks the page instead of
      // failing the whole catch-up.
      await readWalRowsAfter(state, cursor, 'realtime catch-up read', async (row) => {
        if (state.destroyed) throw stopped; // handle torn down mid-sweep — stop touching the doc
        // w36: the server prunes WAL rows a newer stored checkpoint covers
        // once they are old (supabase/proposed/..._w36_prune_annotation_wal).
        // Seqs are gapless per document (allocated under the document lock),
        // so a first row past cursor + 1 means rows this screen still needed
        // are gone (it slept or stayed offline for days): applying the rest
        // would silently miss those edits. Take the stored checkpoint in
        // instead (recoverFromPrunedTail) - but only when the stored
        // checkpoint really is past the cursor (the prune never deletes rows
        // at or after its at_seq). Rows written before the July 2026 WAL
        // migration can carry identity gaps: those read on (w36 review B).
        // Rows at or below coveredSeq were applied by an ordered read already
        // (a viewer's replayFromSeq stays behind while coveredSeq climbs), so
        // only a gap above coveredSeq can hide an edit (w36 review C); a gap
        // already found to be history at this cursor is not asked about again.
        if (
          checkGap
          && seen === 0
          && Number(row.seq) > Number(cursor) + 1
          && Number(row.seq) - 1 > (Number(state.coveredSeq) || 0)
          && state.historyGapCursor !== Number(cursor)
        ) throw pruned;
        seen += 1;
        try {
          // clientId is stable per install, not per open handle. Another tab or
          // a handle still tearing down can therefore author a row with OUR
          // clientId that this doc has never seen. Always apply; Yjs makes an
          // actual self-echo idempotent.
          await applyAuthoritativeCloudRow(state, row);
          applied += 1;
        } catch (err) {
          // Do NOT advance past bytes that never made it into the doc: cursor
          // stays on the last good row, so this seq is retried on the next
          // SUBSCRIBED instead of being permanently marked covered (and a
          // snapshot's at_seq can never over-claim it).
          console.warn('[annotationDocSync] catch-up apply failed — will retry from seq', cursor, err?.message);
          if (cursor > state.lastSeq) state.lastSeq = cursor;
          state.coveredSeq = cursor;
          if (applied > 0) notifyChange(state);
          throw stopped;
        }
        cursor = Number(row.seq);
        if (cursor > state.lastSeq) state.lastSeq = cursor;
        // Only rises here: an ordered sweep from the snapshot baseline
        // re-reads rows below the frontier already proven (w26 review).
        if (cursor > state.coveredSeq) state.coveredSeq = cursor;
      });
      break;
    } catch (error) {
      if (error === pruned) {
        const verdict = await prunedTailVerdict(state, cursor);
        if (verdict === 'pruned') return recoverFromPrunedTail(state, cursor);
        if (verdict === 'gap-is-history' && !state.destroyed) {
          state.historyGapCursor = Number(cursor);
          checkGap = false;
          continue;
        }
        return false; // identity unreadable: the next catch-up tries again
      }
      if (error !== stopped) {
        // coveredSeq stays on the last applied row — the next SUBSCRIBED retries from here
        console.warn('[annotationDocSync] post-subscribe catch-up read failed', error?.message);
        if (applied > 0 && !state.destroyed) notifyChange(state);
      }
      return false;
    } }
    if (applied > 0 && !state.destroyed) notifyChange(state);
    if (applied > 0 && !state.destroyed) void queueEraseOutboxDrain(state);
    return true;
  }).catch((err) => {
    console.warn('[annotationDocSync] catch-up failed', err?.message);
    return false;
  }).finally(() => {
    if (counted) state.catchupPending = Math.max(0, (Number(state.catchupPending) || 0) - 1);
  });
  return state.catchupChain;
}

// w36: catch-up found the rows after its baseline pruned (see catchUpTail).
// Take in the stored checkpoint and the rows after it, exactly as a cloud row
// is taken in (live, accepted, local copy, staged), then move the baselines up
// to it so the next catch-up starts where rows still exist, and build the next
// checkpoint on it. One checkpoint download, only for a screen that missed
// more than the server's retention window.
// w36 review B: is a gap after `fromSeq` pruning (the stored checkpoint is past
// it: the prune only deletes rows below a checkpoint's at_seq) or history
// (identity-era gaps before the July 2026 WAL migration)? One small identity
// read. 'unknown' when it cannot be read.
async function prunedTailVerdict(state, fromSeq) {
  if (state.destroyed || !state.supabase) return 'unknown';
  try {
    const { data, error } = await withCloudRequest(state, snapshotIdentityReadQuery(state), 'pruned-tail identity read');
    if (error) return 'unknown';
    const storedAtSeq = Number(data?.at_seq);
    return Number.isFinite(storedAtSeq) && storedAtSeq > Number(fromSeq) ? 'pruned' : 'gap-is-history';
  } catch {
    return 'unknown';
  }
}

async function recoverFromPrunedTail(state, fromSeq) {
  if (state.destroyed || !state.supabase) return false;
  console.warn('[annotationDocSync] catch-up rows after seq', fromSeq, 'were pruned; taking the stored checkpoint in');
  return takeInLatestCloudCheckpoint(state, 'pruned-tail recovery');
}

// The stored checkpoint and the rows after it, taken in exactly as a cloud
// row is (live, accepted, local copy, staged); the baselines move up to it.
// Shared by the pruned-tail recovery (w36) and an import checkpoint notice
// (2026-10-07).
async function takeInLatestCloudCheckpoint(state, label) {
  if (state.destroyed || !state.supabase) return false;
  let latest;
  try {
    latest = await loadLatestCloudCheckpoint(state);
  } catch (error) {
    console.warn(`[annotationDocSync] ${label} failed; retrying later`, error?.message);
    return false;
  }
  if (state.destroyed) return false;
  try {
    applyAuthoritativeCloudUpdate(state, latest.update);
  } catch (error) {
    console.warn(`[annotationDocSync] ${label} apply failed`, error?.message);
    return false;
  }
  const covered = Number(latest.coveredSeq) || 0;
  if (covered > state.lastSeq) state.lastSeq = covered;
  if (covered > state.coveredSeq) state.coveredSeq = covered;
  const base = Number(latest.baseAtSeq) || 0;
  if (base > state.replayFromSeq) state.replayFromSeq = base;
  // w36 review B: build on the checkpoint just taken in (as
  // refreshAfterSnapshotConflict does), so the next repair/save checkpoint
  // is not refused and made to download it a second time. acceptedDoc
  // already holds it; a request already sent with the old base is refused
  // and rebases as usual.
  if (latest.baseAtSeq != null && latest.baseAtSeq >= (Number(state.snapshotBaseAtSeq) || 0)) {
    state.snapshotBaseAtSeq = latest.baseAtSeq;
    state.snapshotBaseWriterId = latest.baseWriterId;
    state.snapshotBaseWriterEpoch = latest.baseWriterEpoch;
    state.snapshotGeneration = Math.max(state.snapshotGeneration, latest.baseWriterEpoch);
  }
  notifyChange(state);
  void queueEraseOutboxDrain(state);
  return true;
}

function currentSyncStatus(state) {
  const bulkPending = state.bulk && (state.bulk.pending.length > 0 || state.bulk.unaccepted.size > 0) ? 1 : 0;
  const queueSize = Math.max(
    0,
    Number(state.pendingAppends) || 0,
    state.appendRecords?.size || 0,
  ) + bulkPending;
  return {
    healthy: state.syncHealthy,
    error: state.syncHealthy ? null : state.lastSyncError,
    stage: state.syncHealthy
      ? (
        queueSize > 0
          ? 'pending'
          : (state.realtimePhase === 'ready' || state.caughtUpWithoutLive ? 'idle' : 'hydrating')
      )
      : 'error',
    queueSize,
    notOnDevice: marksNotOnDevice(state).length + (state.localStoreRefused || 0),
  };
}

// Waiting edits this device refused to write down (its storage is full):
// they are only in the open document until they are sent (KAL-1052).
function marksNotOnDevice(state) {
  return [...(state.appendRecords?.values() || [])].filter((record) => record.notOnDevice);
}

function notifySyncStatus(state) {
  const status = currentSyncStatus(state);
  for (const cb of state.syncListeners) {
    try { cb(status); } catch (err) { console.warn('[annotationDocSync] sync listener threw', err?.message); }
  }
}

function emitHistoryQuarantine(state, details = {}) {
  state.historyQuarantineGeneration += 1;
  const dedupeKey = historyQuarantineDedupeKey(state, details.evidenceKeys)
    || [
      state.documentId,
      state.actorUserId,
      state.documentIncarnation,
      state.writerId,
      `generation:${state.historyQuarantineGeneration}`,
    ].join('\u0001');
  const event = Object.freeze({
    documentId: state.documentId,
    documentIncarnation: state.documentIncarnation,
    generation: state.historyQuarantineGeneration,
    reason: details.reason || 'authoritative-rollback',
    code: details.code == null ? null : String(details.code),
    mutationIds: Object.freeze(
      [...new Set((details.mutationIds || []).map(String).filter(Boolean))],
    ),
    requiresFullHistoryReset: details.requiresFullHistoryReset !== false,
    dedupeKey,
  });
  state.lastHistoryQuarantineEvent = event;
  for (const cb of state.historyQuarantineListeners) {
    try {
      cb(event);
    } catch (error) {
      console.warn('[annotationDocSync] history quarantine listener threw', error?.message);
    }
  }
  return event;
}

function subscribeHistoryQuarantine(state, cb) {
  state.historyQuarantineListeners.add(cb);
  const event = state.lastHistoryQuarantineEvent;
  if (event) {
    try {
      cb(event);
    } catch (error) {
      console.warn(
        '[annotationDocSync] history quarantine listener threw',
        error?.message,
      );
    }
  }
  return () => state.historyQuarantineListeners.delete(cb);
}

// Notify sync-health listeners when the durable-append path flips between
// healthy and failing, deduped so we only emit on an actual transition (BL-24).
function markSyncHealth(state, healthy, error) {
  // A save that lands while others still wait proves nothing about those, so
  // health stays as it was. It used to turn a fine document into 'error', and
  // the dot said "Offline · N saved locally" during a normal save (KAL-1027).
  // After a real failure it stays red until nothing is waiting.
  if (healthy && state.appendRecords?.size > 0) return;
  const changed = state.syncHealthy !== healthy;
  state.syncHealthy = healthy;
  state.lastSyncError = healthy ? null : (error?.message || String(error || 'sync failed'));
  if (changed) notifySyncStatus(state);
}

function isPermissionDenied(error) {
  return String(error?.code || '') === '42501'
    || /row.level security|permission denied|permission revoked/i.test(error?.message || '');
}

function toSyncError(error, fallback = 'sync failed') {
  if (error instanceof Error) return error;
  const normalized = new Error(error?.message || String(error || fallback));
  if (error?.code != null) normalized.code = error.code;
  return normalized;
}

function mapValueEqual(left, right) {
  if (left === right) return true;
  try { return JSON.stringify(left) === JSON.stringify(right); } catch { return false; }
}

function resetStagedToAccepted(state) {
  try { state.stagedDocRaw?.destroy(); } catch { /* */ }
  state.stagedDocRaw = null;
  state.unbuiltStagedUpdates = [];
  seedStagedFromAccepted(state);
}

// stagedDoc = acceptedDoc + every pending local update. Until the open seeds
// it, and again whenever it is reset to acceptedDoc, nothing is pending, so
// it is not built: the first read or write of state.stagedDoc builds it from
// acceptedDoc as of that moment, which by then holds every row the built copy
// would have been given. On a big set that is one full copy of the marks
// (~26 MB at 4,000 marks) a view-only session never needs. Code that only
// compares against the staged state reads stagedView instead.
// Flag 'lazy-accepted-shadow' (2026-11-10): the accepted shadow is one more
// full copy of every mark; applying the cloud snapshot to it was ~0.34 s on a
// phone at every cold open, though the checkpoint worker already keeps the
// same copy (its mirror) and does the checkpoints and the saved copy from it.
// With the flag acceptedDoc stays unbuilt: its updates are kept (the same
// bytes, in order, go to the mirror) and applied the first time something on
// this thread reads it. Yjs updates commute, so that builds the same document.
// A view-only session never builds it. A worker request needs no state vector
// from it while unbuilt: the mirror holds exactly the kept updates, which
// expectedApplied already checks (acceptedVectorForWorker).
let acceptedBuilds = 0;
function defineLazyAcceptedDoc(state) {
  let doc = state.acceptedDoc;
  state.acceptedUnbuilt = [];
  Object.defineProperty(state, 'acceptedDoc', {
    enumerable: true,
    configurable: true,
    get() {
      const kept = state.acceptedUnbuilt;
      if (kept) {
        state.acceptedUnbuilt = null;
        acceptedBuilds += 1;
        try {
          for (const update of kept) Y.applyUpdate(doc, update, HYDRATE_ORIGIN);
        } catch (error) {
          // As a failed eager apply: the mirror is no longer a copy.
          breakCheckpointMirror(state.checkpointMirror);
          throw error;
        }
      }
      return doc;
    },
    set(next) {
      doc = next;
    },
  });
}

// What the worker last said acceptedDoc holds (its mirror's state vector,
// snapshot and whether structs wait there for others), asked again after
// every kept update. Code on this thread that needs acceptedDoc's vector or
// snapshot uses it, so an edit, which needs the vector to name its
// dependencies, does not build acceptedDoc. Updates kept since that answer
// (an own edit just accepted, a peer's row) are worked into the vector here
// when each of their structs would integrate at once (advanceStateVector).
// Otherwise acceptedDoc is built and read, as without the flag.
// One question at a time: updates kept while one is out are asked about once
// it is answered (a long tail of rows at open is not one question per row).
function refreshAcceptedMirrorState(state) {
  if (state.acceptedMirrorStateAsking) {
    state.acceptedMirrorStateStale = true;
    return;
  }
  state.acceptedMirrorStateAsking = true;
  state.acceptedMirrorStateStale = false;
  queueMicrotask(() => {
    const asked = state.acceptedUnbuilt && !state.destroyed ? requestMirrorState(state.checkpointMirror) : null;
    if (!asked) {
      state.acceptedMirrorStateAsking = false;
      return;
    }
    asked.then((reply) => {
      const known = state.acceptedMirrorState;
      if (known && (known.applied > reply.applied || (known.applied === reply.applied && known.snapshot))) return;
      state.acceptedMirrorState = {
        applied: reply.applied,
        stateVector: Y.decodeStateVector(reply.stateVector),
        snapshot: Y.decodeSnapshot(reply.snapshot),
        pending: Boolean(reply.pending),
      };
    }, () => { /* unknown: acceptedDoc is built when read */ })
      .finally(() => {
        state.acceptedMirrorStateAsking = false;
        if (state.acceptedMirrorStateStale) refreshAcceptedMirrorState(state);
      });
  });
}

// The worker's answer, if it is usable for this thread right now.
function knownAcceptedMirrorState(state) {
  const known = state.acceptedMirrorState;
  const mirror = state.checkpointMirror;
  const kept = state.acceptedUnbuilt;
  if (!kept || !known || !mirror || mirror.broken || known.pending) return null;
  // Every kept update went to the mirror, and nothing else did.
  if (kept.length !== mirror.applied || known.applied > mirror.applied) return null;
  return known;
}

// acceptedDoc's snapshot when the worker's answer covers every kept update.
function currentAcceptedMirrorState(state) {
  const known = knownAcceptedMirrorState(state);
  return known && known.snapshot && known.applied === state.checkpointMirror.applied ? known : null;
}

// Asks the worker for its mirror's state now. Usable (and kept as the known
// answer) only when it covers every kept update; else null.
async function askAcceptedMirrorState(state) {
  const asked = state.acceptedUnbuilt && !state.destroyed ? requestMirrorState(state.checkpointMirror) : null;
  if (!asked) return null;
  let reply;
  try {
    reply = await asked;
  } catch {
    return null;
  }
  const mirror = state.checkpointMirror;
  const kept = state.acceptedUnbuilt;
  if (!kept || !mirror || mirror.broken || reply.pending) return null;
  if (reply.applied !== mirror.applied || kept.length !== mirror.applied) return null;
  const known = {
    applied: reply.applied,
    stateVector: Y.decodeStateVector(reply.stateVector),
    snapshot: Y.decodeSnapshot(reply.snapshot),
    pending: false,
  };
  state.acceptedMirrorState = known;
  return known;
}

// acceptedDoc's Y.snapshot: from the worker while it is unbuilt (null when
// the worker cannot say), else from the document.
async function acceptedSnapshotNow(state) {
  if (!state.acceptedUnbuilt) return Y.snapshot(state.acceptedDoc);
  return (await askAcceptedMirrorState(state))?.snapshot || null;
}

// The device's IndexedDB copy already holds every struct and deletion of
// acceptedDoc (the worker's mirror says so). False means "not known".
async function localPersistenceHoldsAccepted(state) {
  const known = await askAcceptedMirrorState(state);
  const local = state.localPersistenceDoc;
  if (!known || !local) return false;
  const held = Y.snapshot(local);
  for (const [client, clock] of known.stateVector) {
    if ((held.sv.get(client) || 0) < clock) return false;
  }
  return deleteSetCoveredBy(known.snapshot.ds, held.ds);
}

// acceptedDoc's state vector (a Map) without building it, or null.
function knownAcceptedStateVector(state) {
  const known = knownAcceptedMirrorState(state);
  if (!known) return null;
  const applied = state.checkpointMirror.applied;
  if (known.applied === applied) return known.stateVector;
  const advanced = advanceStateVector(known.stateVector, state.acceptedUnbuilt.slice(known.applied));
  if (!advanced) return null;
  state.acceptedMirrorState = { applied, stateVector: advanced, snapshot: null, pending: false };
  return advanced;
}

// acceptedDoc's state vector, decoded (a Map).
function acceptedStateVectorMap(state) {
  return knownAcceptedStateVector(state) || Y.decodeStateVector(Y.encodeStateVector(state.acceptedDoc));
}

// The state vector of a document with state vector `vector` and no structs
// waiting, after `updates` are applied to it; null when any struct of them
// would wait (a clock gap or a missing origin, right origin or parent): only
// the document itself then knows. A struct integrates when it starts at or
// below its client's clock and every struct it names is held (Yjs
// Item.getMissing); a GC struct names none.
function advanceStateVector(vector, updates) {
  const next = new Map(vector);
  const held = (id) => id == null || typeof id !== 'object' || id.clock < (next.get(id.client) || 0);
  for (const update of updates) {
    const queues = new Map();
    for (const struct of Y.decodeUpdate(update).structs) {
      if (struct instanceof Y.Skip) return null;
      const client = struct.id.client;
      if (!queues.has(client)) queues.set(client, []);
      queues.get(client).push(struct);
    }
    let progress = true;
    while (progress) {
      progress = false;
      for (const queue of queues.values()) {
        while (queue.length > 0) {
          const struct = queue[0];
          const client = struct.id.client;
          const clock = next.get(client) || 0;
          if (struct.id.clock > clock) break;
          const end = struct.id.clock + struct.length;
          if (end > clock && struct instanceof Y.Item) {
            // A struct partly held integrates from `clock` on, with the held
            // part as its origin.
            const origin = struct.id.clock < clock ? null : struct.origin;
            if (!held(origin) || !held(struct.rightOrigin) || !held(struct.parent)) break;
          }
          if (end > clock) next.set(client, end);
          queue.shift();
          progress = true;
        }
      }
    }
    for (const queue of queues.values()) if (queue.length > 0) return null;
  }
  return next;
}

// acceptedDoc's state vector for a request to the checkpoint worker: null
// (no check there beyond the update count) while it is unbuilt.
function acceptedVectorForWorker(state) {
  return state.acceptedUnbuilt ? null : Y.encodeStateVector(state.acceptedDoc);
}

// Drop acceptedDoc at close without building it.
function destroyAcceptedDoc(state) {
  state.acceptedUnbuilt = null;
  try { state.acceptedDoc.destroy(); } catch { /* */ }
}

let stagedBuilds = 0;
function defineLazyStagedDoc(state) {
  Object.defineProperty(state, 'stagedDoc', {
    enumerable: true,
    configurable: true,
    get() {
      if (!state.stagedDocRaw) {
        stagedBuilds += 1;
        const doc = createDetachedYDoc(
          `staged:${state.documentId}:${state.writerId}:${state.localMutationOrdinal || 0}`,
        );
        if (state.stagedSeeded) {
          if (state.acceptedUnbuilt) {
            // acceptedDoc unbuilt: the same updates build the same state.
            for (const update of state.acceptedUnbuilt) Y.applyUpdate(doc, update, HYDRATE_ORIGIN);
          } else {
            // w29: the encoding of acceptedDoc the open just made, when unchanged.
            Y.applyUpdate(doc, takeAcceptedEncoding(state) || encodeSnapshot(state.acceptedDoc), HYDRATE_ORIGIN);
          }
          for (const update of state.unbuiltStagedUpdates) Y.applyUpdate(doc, update, HYDRATE_ORIGIN);
        }
        state.unbuiltStagedUpdates = [];
        state.stagedDocRaw = doc;
      }
      return state.stagedDocRaw;
    },
    set(doc) {
      state.stagedDocRaw = doc;
    },
  });
}

function seedStagedFromAccepted(state) {
  // Built before the seed (not in the current open order, kept as before):
  // give it the accepted state now.
  if (state.stagedDocRaw && !state.stagedSeeded) {
    Y.applyUpdate(
      state.stagedDocRaw,
      takeAcceptedEncoding(state) || encodeSnapshot(state.acceptedDoc),
      HYDRATE_ORIGIN,
    );
  }
  state.stagedSeeded = true;
  // The held encoding only feeds a build; don't keep ~20 MB alive for one.
  if (!state.stagedDocRaw) state.acceptedEncoding = null;
}

// The staged state for reading: the built doc, or acceptedDoc while it is
// unbuilt and nothing is pending (they are equal then). Never write through this.
function stagedView(state) {
  if (state.stagedDocRaw) return state.stagedDocRaw;
  return state.stagedSeeded && state.unbuiltStagedUpdates.length === 0 ? state.acceptedDoc : state.stagedDoc;
}

// A write to stagedDoc. While it is unbuilt the update is kept and applied when
// something reads it: the first edit after an open used to build it (one full
// copy of acceptedDoc, ~0.7 s on a 240-sheet set, all at the edit's drop), and
// an ordinary edit only writes it. Yjs updates commute, so applying them later,
// over acceptedDoc as of then, builds the same document.
function applyToStaged(state, update) {
  if (!state.stagedDocRaw && state.stagedSeeded) {
    state.unbuiltStagedUpdates.push(new Uint8Array(update));
    return;
  }
  Y.applyUpdate(state.stagedDoc, update, HYDRATE_ORIGIN);
}

// Kept writes already in acceptedDoc (their rows were accepted) are dropped
// once in a while, so a long session that never builds the staged doc does not
// hold a copy of every edit it made. Y.snapshot walks the whole doc, so it runs
// only when the kept list has doubled since the last pass.
const KEPT_STAGED_PRUNE_MIN = 32;
function pruneKeptStagedUpdates(state) {
  const kept = state.unbuiltStagedUpdates;
  if (state.stagedDocRaw || kept.length < (state.keptStagedPruneAt || KEPT_STAGED_PRUNE_MIN)) return;
  // Flag 'lazy-accepted-shadow': an unbuilt acceptedDoc is not built for
  // this; the worker's snapshot of it is used, or the pass waits for one.
  const accepted = state.acceptedUnbuilt
    ? currentAcceptedMirrorState(state)?.snapshot
    : Y.snapshot(state.acceptedDoc);
  if (!accepted) return;
  state.unbuiltStagedUpdates = kept.filter((update) => !Y.snapshotContainsUpdate(accepted, update));
  state.keptStagedPruneAt = Math.max(KEPT_STAGED_PRUNE_MIN, state.unbuiltStagedUpdates.length * 2);
}

function setRepairCheckpoint(state, checkpointUpdate, editEpoch) {
  state.repairCheckpointUpdate = new Uint8Array(checkpointUpdate);
  state.repairCheckpointEpoch = editEpoch || 0;
  state.repairCheckpointGeneration = state.durabilityGapGeneration;
}

const TERMINAL_RECORD_STATUSES = new Set(['rejected', 'integrity-error', 'dependency-error']);

// w30: the local part of the staged state as of `record` — every pending,
// not-quarantined local update up to and including it (and the rest of its
// split transaction, which the old shared per-edit checkpoint covered too).
// encodeRepairCheckpoint merges it with the accepted state, which only grows,
// so accepted ⊕ this equals the per-edit staged checkpoint it replaces
// (plus any cloud rows accepted since, which a checkpoint may always hold).
// Records rejected since are left out, as a reset staged doc left them out.
function localPrefixThrough(state, record) {
  const ordinal = Number(record?.ordinal) || 0;
  const updates = [...state.appendRecords.values()]
    .filter((candidate) => (
      !TERMINAL_RECORD_STATUSES.has(candidate.status)
      && candidate.status !== 'accepted'
      && (
        (Number(candidate.ordinal) || 0) <= ordinal
        || (record?.splitGroupId && candidate.splitGroupId === record.splitGroupId)
      )
    ))
    .sort((left, right) => (Number(left.ordinal) || 0) - (Number(right.ordinal) || 0))
    .map((candidate) => candidate.update);
  // An empty update (no structs, no deletions) when nothing local is pending.
  return updates.length > 0 ? Y.mergeUpdates(updates) : new Uint8Array([0, 0]);
}

function setRecordRepairCheckpoint(state, record, editEpoch) {
  setRepairCheckpoint(
    state,
    record.checkpointUpdate || localPrefixThrough(state, record),
    editEpoch,
  );
}

function clearRepairCheckpoint(state) {
  state.repairCheckpointUpdate = null;
  state.repairCheckpointEpoch = 0;
  state.repairCheckpointGeneration = 0;
}

function clearGapRepairTimer(state) {
  if (state.repairTimer) clearTimeout(state.repairTimer);
  state.repairTimer = null;
  state.repairRetryAttempt = 0;
}

function clearRealtimeRowRecovery(state) {
  if (state.notedRowsTimer) clearTimeout(state.notedRowsTimer);
  state.notedRowsTimer = null;
  if (state.realtimeRowRecoveryTimer) clearTimeout(state.realtimeRowRecoveryTimer);
  state.realtimeRowRecoveryTimer = null;
}

function scheduleGapRepair(state) {
  if (
    state.destroyed
    || !state.durabilityGap
    || !state.repairCheckpointUpdate
    || state.repairTimer
  ) return;
  const baseDelay = Math.max(1, Number(state.repairRetryDelayMs) || GAP_REPAIR_RETRY_MS);
  const delayMs = Math.min(
    GAP_REPAIR_RETRY_MAX_MS,
    baseDelay * (2 ** Math.min(state.repairRetryAttempt, 5)),
  );
  state.repairRetryAttempt += 1;
  state.repairTimer = setTimeout(async () => {
    state.repairTimer = null;
    if (state.destroyed || !state.durabilityGap) return;
    if (state.pendingAppends > 0) {
      scheduleGapRepair(state);
      return;
    }
    const result = await writeSnapshot(state, captureSnapshotOptions(state)).catch((error) => ({
      ok: false,
      permissionDenied: isPermissionDenied(error),
      containsUnacceptedPrefix: true,
      error: toSyncError(error),
    }));
    await finalizeSnapshotResult(state, result);
    if (state.durabilityGap && !result?.permissionDenied) scheduleGapRepair(state);
  }, delayMs);
}

function encodeRepairCheckpoint(state) {
  if (
    !state.repairCheckpointUpdate
    || state.repairCheckpointGeneration !== state.durabilityGapGeneration
  ) return null;
  // The saved local prefix is immutable, while acceptedDoc may have gained
  // cloud rows during a reconnect catch-up. Merge only those two acknowledged
  // sources; stagedDoc can already contain later appends whose authorization is
  // still pending.
  const repairDoc = createDetachedYDoc(
    `repair:${state.documentId}:${state.writerId}:${state.durabilityGapGeneration}`,
  );
  try {
    Y.applyUpdate(repairDoc, encodeSnapshot(state.acceptedDoc), HYDRATE_ORIGIN);
    Y.applyUpdate(repairDoc, state.repairCheckpointUpdate, HYDRATE_ORIGIN);
    return encodeSnapshot(repairDoc);
  } finally {
    try { repairDoc.destroy(); } catch { /* */ }
  }
}

function captureSnapshotOptions(state) {
  // cleanCoverage is taken in the same tick as the encoding (w29): the bytes
  // contain everything it names, so a successful write can become this
  // device's saved copy without another ~20 MB encode (writeSnapshotNow).
  if (state.durabilityGap) {
    const snapshotUpdate = encodeRepairCheckpoint(state);
    return {
      snapshotUpdate,
      atSeqAtEncode: state.coveredSeq,
      epoch: state.repairCheckpointEpoch,
      repairsGap: true,
      gapGeneration: state.repairCheckpointGeneration,
      cleanCoverage: snapshotUpdate ? cleanCoverage(state) : null,
    };
  }
  // 2026-10-06: the checkpoint worker encodes its mirror of acceptedDoc as
  // it is in this tick (no mirror: encoded here, as before).
  const pendingSnapshot = requestMirrorCheckpoint(
    state.checkpointMirror,
    acceptedVectorForWorker(state),
    { asJsonBody: useCheckpointJsonBody(state) },
  );
  pendingSnapshot?.catch(() => {}); // awaited (and its failure handled) in writeSnapshotOnce
  return {
    snapshotUpdate: pendingSnapshot ? null : encodeSnapshot(state.acceptedDoc),
    pendingSnapshot,
    fromAccepted: true,
    // w33 review B: the frontier these bytes hold (same tick as the encode).
    atSeqAtEncode: state.coveredSeq,
    epoch: state.acceptedEditEpoch,
    repairsGap: false,
    cleanCoverage: cleanCoverage(state),
  };
}

// IndexedDB replay completes before the live observer is attached. Reconcile
// that persisted local state explicitly through the same staged WAL path: an
// authorized backend accepts it; 42501 rolls it back to cloud truth.
function stagePersistedLocalDifferences(state) {
  if (!state.persistedDoc) return null;
  // Nothing saved on this device (a first open): nothing to stage, without
  // reading the staged state (flag 'lazy-accepted-shadow': that would build
  // acceptedDoc). Same answer as below: an empty update.
  const persistedStore = state.persistedDoc.store;
  if (persistedStore.clients.size === 0 && !persistedStore.pendingStructs && !persistedStore.pendingDs) return null;
  const localOnly = Y.encodeStateAsUpdate(
    state.persistedDoc,
    Y.encodeStateVector(stagedView(state)),
  );
  const decodedLocalOnly = Y.decodeUpdate(localOnly);
  if (
    decodedLocalOnly.structs.length === 0
    && decodedLocalOnly.ds.clients.size === 0
  ) return null;
  // w29: an update always carries the doc's WHOLE delete set, so a local copy
  // with nothing new still looked "different" and paid for a full probe copy
  // plus a key-by-key compare (~1 s on a big document) on every warm open.
  // No new structs and every deletion already in staged = applying it would
  // change nothing, which is what the probe below would conclude.
  if (
    decodedLocalOnly.structs.length === 0
    && deleteSetCoveredBy(decodedLocalOnly.ds, Y.createDeleteSetFromStructStore(stagedView(state).store))
  ) return null;
  const probe = createDetachedYDoc(
    `persisted-probe:${state.documentId}:${state.writerId}:${randomClientId()}`,
  );
  Y.applyUpdate(probe, encodeSnapshot(stagedView(state)), HYDRATE_ORIGIN);
  Y.applyUpdate(probe, localOnly, HYDRATE_ORIGIN);
  let hasRecoverableChange = false;
  for (const mapName of DURABLE_MAP_NAMES) {
    const staged = stagedView(state).getMap(mapName);
    const projected = probe.getMap(mapName);
    const keys = new Set([...staged.keys(), ...projected.keys()]);
    for (const key of keys) {
      const stagedHas = staged.has(key);
      const projectedHas = projected.has(key);
      if (
        stagedHas === projectedHas
        && (!stagedHas || mapValueEqual(staged.get(key), projected.get(key)))
      ) continue;
      hasRecoverableChange = true;
    }
  }
  if (!hasRecoverableChange) {
    try { probe.destroy(); } catch { /* */ }
    return null;
  }
  // The database name is actor-scoped, so additions, updates, and DeleteSet-
  // only deletions are trusted local intent. Preserve their exact Yjs lineage
  // and let the backend authorize or reject the mutation.
  Y.applyUpdate(state.stagedDoc, localOnly, HYDRATE_ORIGIN);
  try { probe.destroy(); } catch { /* */ }
  return {
    update: new Uint8Array(localOnly),
    snapshot: encodeSnapshot(state.stagedDoc),
  };
}

// True when acceptedDoc is unbuilt (staged too, so staged holds it) and the
// worker's mirror shows that the frozen saved copy holds no struct and no
// deletion it lacks: stagePersistedLocalDifferences would find nothing.
// False means "not known": the caller reconciles as usual.
async function persistedCopyHeldByAccepted(state) {
  if (!state.acceptedUnbuilt || state.stagedDocRaw || !state.persistedDoc || state.destroyed) return false;
  if (state.quarantinedLocalHistory || state.persistedReconciliationDone) return false;
  // An empty copy needs no question (stagePersistedLocalDifferences sees it).
  if (state.persistedDoc.store.clients.size === 0) return false;
  const asked = requestMirrorState(state.checkpointMirror);
  if (!asked) return false;
  let reply;
  try {
    reply = await asked;
  } catch {
    return false;
  }
  if (!state.persistedDoc || state.destroyed || state.persistedReconciliationDone) return false;
  if (reply.pending) return false;
  // The staged state may have grown since (rows applied meanwhile): an older
  // accepted state that already holds the copy still proves it.
  const localOnly = Y.decodeUpdate(Y.encodeStateAsUpdate(state.persistedDoc, reply.stateVector));
  if (localOnly.structs.length > 0) return false;
  return deleteSetCoveredBy(localOnly.ds, Y.decodeSnapshot(reply.snapshot).ds);
}

// Every deleted range in `inner` lies inside a deleted range of `outer`.
// `outer` comes from createDeleteSetFromStructStore: per client, sorted,
// maximal runs (adjacent deleted structs merged), so a contiguous deleted
// range can only sit inside one run.
function deleteSetCoveredBy(inner, outer) {
  for (const [client, items] of inner.clients) {
    if (!items?.length) continue;
    const runs = outer.clients.get(client);
    if (!runs?.length) return false;
    for (const item of items) {
      if (!item?.len) continue;
      let lo = 0;
      let hi = runs.length - 1;
      let found = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (runs[mid].clock <= item.clock) { found = mid; lo = mid + 1; } else hi = mid - 1;
      }
      if (found < 0) return false;
      const run = runs[found];
      if (run.clock + run.len < item.clock + item.len) return false;
    }
  }
  return true;
}

function stageExactLocalUpdate(state, update) {
  applyToStaged(state, update);
  const stagedUpdate = new Uint8Array(update);
  const decoded = Y.decodeUpdate(stagedUpdate);
  if (decoded.structs.length === 0 && decoded.ds.clients.size === 0) return null;
  // w30: no full-state checkpoint per edit. Encoding the whole staged
  // document on every stroke cost ~165 ms on a 3,000-mark document before the
  // stroke could even be queued. The repair checkpoint a failed append needs
  // is rebuilt only then (localPrefixThrough).
  return { update: stagedUpdate, snapshot: null };
}

// A 42501 leaves rejected structs in the live Y.Doc history even after their
// visible values are compensated. Later exact updates to the same Y.Map key can
// point at that quarantined item and be unusable without it. For the remainder
// of that handle, rebase only the transaction's changed durable keys onto the
// clean staged cloud prefix. The persisted semantic probe prevents the rejected
// live lineage from being reuploaded on reopen.
function stageRebasedLocalMutation(state, transaction) {
  if (!transaction?.changed) return null;
  const before = Y.encodeStateVector(state.stagedDoc);
  // Marks are nested maps: a field edit changes annotations[key].o, not the
  // root map, so collect the ROOT keys each changed type lives under.
  const liveRoots = DURABLE_MAP_NAMES.map((mapName) => state.doc.getMap(mapName));
  const changedByRoot = rootKeysChangedByTransaction(transaction, liveRoots);
  state.stagedDoc.transact(() => {
    // Meta first (w28 re-review): a carry-over batch writes its record of
    // carried keys before the marks, and that record must keep the lower
    // clocks here too, or a split part could hold marks without it.
    for (const mapName of REBASE_MAP_ORDER) {
      const live = state.doc.getMap(mapName);
      const staged = state.stagedDoc.getMap(mapName);
      const changedKeys = changedByRoot.get(live);
      if (!changedKeys) continue;
      const keys = changedKeys.has(null)
        ? new Set([...live.keys(), ...staged.keys()])
        : changedKeys;
      for (const key of keys) {
        if (!live.has(key)) {
          if (staged.has(key)) staged.delete(key);
        } else if (!mapValueEqual(staged.get(key), live.get(key))) {
          copyDurableMapValue(staged, key, live.get(key));
        }
      }
    }
  }, HYDRATE_ORIGIN);
  const update = Y.encodeStateAsUpdate(state.stagedDoc, before);
  const decoded = Y.decodeUpdate(update);
  if (decoded.structs.length === 0 && decoded.ds.clients.size === 0) return null;
  return { update, snapshot: null }; // checkpoint rebuilt only when needed (w30)
}

function reconcilePersistedLocalState(state) {
  if (state.destroyed || state.persistedReconciliationDone) return Promise.resolve();
  state.persistedReconciliationDone = true;
  if (state.quarantinedLocalHistory) {
    releasePersistedCandidate(state);
    publishAcceptedState(state);
    return Promise.resolve();
  }
  const persisted = stagePersistedLocalDifferences(state);
  releasePersistedCandidate(state);
  if (!persisted) {
    publishAcceptedAndVisiblePendingState(state);
    return Promise.resolve();
  }
  // 2026-10-07: more than one WAL row's worth (a first-open import whose tab
  // closed before its checkpoint was stored) is saved the way the import is:
  // one checkpoint, after the open, not dozens of rows the open waits for.
  // The screen holds the real bytes (as replayOutbox does for records), so
  // an edit of one of those marks names structs the checkpoint will hold
  // (and waits for it, see bulkDependencyFor).
  if (state.supabase && persisted.update.length > state.walUpdateMaxBytes) {
    Y.applyUpdate(state.doc, persisted.update, HYDRATE_ORIGIN);
    queueBulkUpdate(state, persisted.update, { alreadyStaged: true });
    return Promise.resolve();
  }
  state.editEpoch += 1;
  const queued = enqueueAppend(state, persisted.update, persisted.snapshot, state.editEpoch);
  scheduleSnapshot(state);
  return queued.then(() => {
    if (state.appendRecords.size === 0 && !state.durabilityGap) {
      publishAcceptedState(state);
    }
  });
}

// The waiting updates are shared by every tab of this account, so a replay can
// bring in another tab's edit. The row's own note changes nothing after that
// (the doc already holds it), so the screen is told here (KAL-1052: a marker
// made offline in one tab stayed missing from the other until a reload).
function showReplayedUpdate(state, update) {
  const changed = applyToLiveDoc(state, update, HYDRATE_ORIGIN);
  if (changed && state.changeListeners.size > 0) notifyChange(state);
}

async function replayOutbox(state) {
  const stored = await (
    state.outbox?.list(state.documentId, state.actorUserId) ?? []
  );
  // Those this device had no room to write down are only here (KAL-1052).
  const storedKeys = new Set(stored.map((record) => record.key));
  const onlyHere = marksNotOnDevice(state).filter((record) => !storedKeys.has(record.key));
  const records = onlyHere.length
    ? [...stored, ...onlyHere].sort((a, b) => (a.ordinal || 0) - (b.ordinal || 0))
    : stored;
  if (!records.length) return;
  for (const rawRecord of records) {
    const existingRecord = state.appendRecords.get(rawRecord.key);
    const record = {
      ...existingRecord,
      ...rawRecord,
      update: new Uint8Array(rawRecord.update),
      checkpointUpdate: existingRecord?.checkpointUpdate
        ? new Uint8Array(existingRecord.checkpointUpdate)
        : (rawRecord.checkpointUpdate
          ? new Uint8Array(rawRecord.checkpointUpdate)
          : null),
    };
    state.localMutationOrdinal = Math.max(state.localMutationOrdinal, record.ordinal || 0);
    if (record.writerId === state.writerId) {
      state.clientSeq = Math.max(state.clientSeq, record.clientSeq || 0);
    }
    state.appendRecords.set(record.key, record);
    if (
      record.status === 'rejected'
      || record.status === 'integrity-error'
      || record.status === 'dependency-error'
    ) {
      markSyncHealth(
        state,
        false,
        new Error(record.status === 'rejected'
          ? 'a rejected local annotation update is quarantined'
          : 'an annotation idempotency collision requires repair'),
      );
      continue;
    }
    const dependency = unresolvedDependencyForRecord(state, record);
    if (dependency) {
      const terminal = (
        dependency.status === 'integrity-error'
        || dependency.status === 'dependency-error'
        || dependency.status === 'rejected'
        || dependency.status === 'missing'
      );
      record.status = terminal ? 'dependency-error' : 'pending';
      await persistOutboxRecord(state, record).catch(() => {});
      markSyncHealth(
        state,
        false,
        new Error(`annotation update waits for unresolved record ${dependency.key}`),
      );
      continue;
    }
    if (!record.publishAfterAcceptance) showReplayedUpdate(state, record.update);
    applyToStaged(state, record.update);
    // w30: no whole-staged checkpoint here. stagedDoc already holds every
    // later local edit (live records no longer carry a per-edit checkpoint),
    // and a repair checkpoint must stop at this record: setRecordRepairCheckpoint
    // rebuilds exactly that prefix when one is needed.
    try {
      await appendOp(state, record);
    } catch (error) {
      if (String(error?.code || '') === '23505') {
        state.permissionRejectedCutoff = state.localMutationOrdinal;
        await quarantineRejectedRecords(
          state,
          [record.key],
          error,
          { terminalStatus: 'integrity-error' },
        );
        return;
      }
      if (isPermissionDenied(error)) {
        state.permissionRejectedCutoff = state.localMutationOrdinal;
        await quarantineRejectedRecords(state, [record.key], error);
        return;
      }
      record.status = String(error?.code || '') === 'ETIMEDOUT' ? 'ambiguous' : 'pending';
      state.durabilityGap = true;
      state.durabilityGapGeneration += 1;
      setRecordRepairCheckpoint(state, record, record.editEpoch);
      markSyncHealth(state, false, error);
      await persistOutboxRecord(state, record).catch((persistError) => {
        console.warn('[annotationDocSync] replay status persistence failed', persistError?.message);
      });
      // Later records are causal dependents. Keep and render them, but do not
      // overtake the unresolved exact idempotency key.
      for (const laterRaw of records) {
        if ((laterRaw.ordinal || 0) <= (record.ordinal || 0)) continue;
        if (!laterRaw.publishAfterAcceptance) showReplayedUpdate(state, new Uint8Array(laterRaw.update));
        applyToStaged(state, new Uint8Array(laterRaw.update));
      }
      scheduleGapRepair(state);
      scheduleOutboxReplay(state, { delayed: true });
      return;
    }
  }
}

function scheduleOutboxReplay(state, { delayed = false } = {}) {
  if (state.destroyed || state.deleted) return;
  if (delayed) {
    if (state.outboxReplayTimer) return;
    const baseDelay = Math.max(1, Number(state.repairRetryDelayMs) || GAP_REPAIR_RETRY_MS);
    const delayMs = Math.min(
      GAP_REPAIR_RETRY_MAX_MS,
      baseDelay * (2 ** Math.min(state.outboxReplayRetryAttempt, 5)),
    );
    state.outboxReplayRetryAttempt += 1;
    state.outboxReplayTimer = setTimeout(() => {
      state.outboxReplayTimer = null;
      scheduleOutboxReplay(state);
    }, delayMs);
    return;
  }
  if (state.outboxReplayScheduled) return;
  state.outboxReplayScheduled = true;
  queueMicrotask(() => {
    state.outboxReplayScheduled = false;
    state.outboxReplayChain = state.outboxReplayChain.then(async () => {
      await state.flushQueue.catch(() => {});
      if (state.destroyed || state.deleted) return;
      await replayOutbox(state);
    }).catch((error) => {
      markSyncHealth(state, false, error);
    });
  });
}

function publishProjectedState(state, projectedDoc) {
  state.doc.transact(() => {
    for (const mapName of DURABLE_MAP_NAMES) {
      const live = state.doc.getMap(mapName);
      const projected = projectedDoc.getMap(mapName);
      const projectedKeys = new Set();
      projected.forEach((_value, key) => projectedKeys.add(key));
      const toDelete = [];
      live.forEach((_value, key) => {
        if (!projectedKeys.has(key)) toDelete.push(key);
      });
      for (const key of toDelete) live.delete(key);
      projected.forEach((value, key) => {
        if (!mapValueEqual(live.get(key), value)) copyDurableMapValue(live, key, value);
      });
    }
  }, PERMISSION_ROLLBACK_ORIGIN);
  state.lastByPage = null;
  notifyChange(state);
}

// Restore only the durable root maps. The rollback itself remains in IndexedDB,
// but is never appended to the cloud WAL. This makes a rejected optimistic edit
// disappear immediately and prevents the registry-backed Y.Doc from reviving it
// on reopen.
function publishAcceptedState(state) {
  publishProjectedState(state, state.acceptedDoc);
}

// Two docs hold the same Yjs content (the same structs and the same
// deletions), so every map value in them is equal (w29).
function sameYjsContent(leftDoc, rightDoc) {
  return Y.equalSnapshots(Y.snapshot(leftDoc), Y.snapshot(rightDoc));
}

// publishProjectedState when the live doc already equals the projection
// (w29): the key-by-key compare (every mark serialised twice) is skipped;
// listeners are still told, as before.
function publishProjectedStateIfChanged(state, projectedDoc) {
  if (!sameYjsContent(state.doc, projectedDoc)) {
    publishProjectedState(state, projectedDoc);
    return;
  }
  state.lastByPage = null;
  notifyChange(state);
}

function publishAcceptedAndVisiblePendingState(state) {
  const records = [...state.appendRecords.values()].sort((left, right) => (
    (left.ordinal || 0) - (right.ordinal || 0)
    || String(left.key).localeCompare(String(right.key))
  )).filter((record) => !(
    record.publishAfterAcceptance
    || record.status === 'rejected'
    || record.status === 'integrity-error'
    || record.status === 'dependency-error'
  ));
  // 2026-10-07: an import on its way to its checkpoint is pending too.
  const bulkPending = state.bulk?.pending || [];
  if (records.length === 0 && bulkPending.length === 0) {
    // Flag 'lazy-accepted-shadow': with acceptedDoc unbuilt, the worker's
    // mirror says whether the live doc already equals it (it nearly always
    // does). If it does not, or the worker fails, this runs again with
    // acceptedDoc built, over whatever is pending by then.
    const known = currentAcceptedMirrorState(state);
    if (known) {
      if (Y.equalSnapshots(known.snapshot, Y.snapshot(state.doc))) {
        state.lastByPage = null;
        notifyChange(state);
        return;
      }
      void state.acceptedDoc;
    }
    const fromMirror = !known && state.acceptedUnbuilt ? requestMirrorState(state.checkpointMirror) : null;
    if (fromMirror) {
      const liveAtRequest = Y.snapshot(state.doc);
      fromMirror.then(({ snapshot }) => Y.equalSnapshots(Y.decodeSnapshot(snapshot), liveAtRequest), () => false)
        .then((same) => {
          if (state.destroyed) return;
          if (same && Y.equalSnapshots(liveAtRequest, Y.snapshot(state.doc))) {
            state.lastByPage = null;
            notifyChange(state);
            return;
          }
          if (state.acceptedUnbuilt) void state.acceptedDoc;
          publishAcceptedAndVisiblePendingState(state);
        });
      return;
    }
    // Nothing pending to show: the projection is acceptedDoc itself (w29, no
    // ~20 MB copy on every open).
    publishProjectedStateIfChanged(state, state.acceptedDoc);
    return;
  }
  const projection = createDetachedYDoc(
    `pending-projection:${state.documentId}:${state.writerId}:${randomClientId()}`,
  );
  try {
    Y.applyUpdate(projection, encodeSnapshot(state.acceptedDoc), HYDRATE_ORIGIN);
    for (const update of bulkPending) Y.applyUpdate(projection, update, HYDRATE_ORIGIN);
    for (const record of records) {
      Y.applyUpdate(projection, record.update, HYDRATE_ORIGIN);
    }
    publishProjectedStateIfChanged(state, projection);
  } finally {
    try { projection.destroy(); } catch { /* */ }
  }
}

function restoreAcceptedState(state, quarantineDetails = {}) {
  publishAcceptedState(state);
  state.durabilityGap = false;
  clearGapRepairTimer(state);
  clearRepairCheckpoint(state);
  state.snapshottedEpoch = state.editEpoch;
  resetStagedToAccepted(state);
  // Rejected and compensating structs remain in this live Y.Doc's history.
  // Start later authorized edits on a fresh Yjs client clock so their exact
  // updates never depend on the quarantined clock range.
  const freshClock = createDetachedYDoc(
    `post-denial-clock:${state.documentId}:${state.writerId}:${randomClientId()}`,
  );
  state.doc.clientID = freshClock.clientID;
  try { freshClock.destroy(); } catch { /* */ }
  state.rebaseLocalMutations = true;
  emitHistoryQuarantine(state, quarantineDetails);
}

async function resolveAmbiguousAppends(state) {
  const ambiguous = [...state.appendRecords.values()]
    .filter((record) => record.status === 'ambiguous')
    .sort((left, right) => (
      (left.ordinal || 0) - (right.ordinal || 0)
      || String(left.key).localeCompare(String(right.key))
    ));
  for (const record of ambiguous) {
    try {
      // Only the actor-bound exact idempotency replay can disambiguate a
      // timed-out append. An empty tail read is not proof: the original request
      // may still commit after that read.
      await appendOp(state, record);
    } catch (error) {
      if (String(error?.code || '') === '23505') {
        state.permissionRejectedCutoff = state.localMutationOrdinal;
        await quarantineRejectedRecords(
          state,
          [record.key],
          error,
          { terminalStatus: 'integrity-error' },
        );
        return { status: 'terminal' };
      }
      if (isPermissionDenied(error)) {
        record.status = 'rejected';
        continue;
      }
      return { status: 'unresolved' };
    }
  }
  return { status: 'resolved' };
}

async function quarantineDefinitivePermissionDenial(
  state,
  error,
  {
    additionalKeys = [],
    reason = 'permission-denied',
  } = {},
) {
  if (state.snapshotTimer) {
    clearTimeout(state.snapshotTimer);
    state.snapshotTimer = null;
  }
  const resolution = await resolveAmbiguousAppends(state);
  if (resolution.status !== 'resolved') {
    if (resolution.status === 'unresolved') {
      markSyncHealth(state, false, error);
      scheduleGapRepair(state);
      scheduleOutboxReplay(state, { delayed: true });
    }
    return resolution;
  }
  // Only a definitive resolution may close the optimistic prefix. A transient
  // exact-replay failure must retain every queued dependent in the durable
  // outbox; advancing the cutoff early made later records self-delete.
  state.permissionRejectedCutoff = state.localMutationOrdinal;
  const unresolvedPrefixKeys = [...state.appendRecords.values()]
    .filter((record) => (
      (Number(record.ordinal) || 0) <= state.permissionRejectedCutoff
      && record.status !== 'accepted'
      && record.status !== 'integrity-error'
      && record.status !== 'dependency-error'
    ))
    .map((record) => record.key);
  const rejectedKeys = [...new Set([
    ...additionalKeys.filter((key) => state.appendRecords.has(key)),
    ...unresolvedPrefixKeys,
    ...[...state.appendRecords.values()]
      .filter((record) => record.status === 'rejected')
      .map((record) => record.key),
  ])];
  if (
    rejectedKeys.length === 0
    && state.appendRecords.size === 0
    && !state.durabilityGap
  ) {
    // Exact WAL replay proved every formerly ambiguous byte was accepted.
    // The snapshot endpoint can still deny independently; keep sync red, but
    // do not invalidate history for mutations already present in acceptedDoc.
    markSyncHealth(state, false, error);
    return { status: 'accepted-before-snapshot-denial' };
  }
  if (rejectedKeys.length > 0) {
    await quarantineRejectedRecords(state, rejectedKeys, error);
  } else {
    restoreAcceptedState(state, {
      reason,
      code: error?.code || '42501',
      requiresFullHistoryReset: true,
    });
  }
  markSyncHealth(state, false, error);
  return { status: 'quarantined' };
}

function handleSnapshotResult(state, result) {
  if (result?.ok) {
    const refusedSince = result.quarantineGenerationAtStart != null
      && result.quarantineGenerationAtStart !== state.historyQuarantineGeneration;
    if (
      state.appendRecords.size === 0
      && (result.repairedGap || !state.durabilityGap)
      && !refusedSince
    ) markSyncHealth(state, true);
    return result;
  }
  if (result?.permissionDenied) {
    if (result.containsUnacceptedPrefix) {
      state.permissionRejectedCutoff = state.localMutationOrdinal;
      if (state.snapshotTimer) { clearTimeout(state.snapshotTimer); state.snapshotTimer = null; }
      restoreAcceptedState(state, {
        reason: 'permission-denied-snapshot',
        code: result?.error?.code || '42501',
        requiresFullHistoryReset: true,
      });
    }
    markSyncHealth(state, false, result.error);
  }
  return result;
}

// ---------------------------------------------------------------------------
// 2026-10-07 bulk lane (first-open save; see BULK_ORIGIN).
//
// Before: the PDF's own markup (Package 2: 3,055 marks, ~5.8 MB) was cut into
// ~25 WAL rows of 256 KB, appended one after another on the same queue as the
// user's edits, each echoed back over Realtime and applied again; the user's
// first edit waited behind all of them (6 s and more), and a full checkpoint
// was uploaded afterwards anyway. Now the import is written by its own Yjs
// client and saved as ONE checkpoint (the accepted state plus the import,
// built and gzipped in the checkpoint worker), then announced by one small WAL
// row. Nothing about the server changes: the checkpoint RPC's compare-and-set
// still guards the frontier, and every checkpoint written after it contains it.

// A Yjs client that has never written into this document.
function bulkClientIdFor(state) {
  if (state.bulk.clientId != null) return state.bulk.clientId;
  let id = null;
  while (id == null || id === state.doc.clientID || state.doc.store.clients.has(id)) {
    const probe = createDetachedYDoc(`bulk-client:${state.documentId}:${randomClientId()}`);
    id = probe.clientID;
    try { probe.destroy(); } catch { /* */ }
  }
  state.bulk.clientId = id;
  return id;
}

// Run `run` (which makes transactions with BULK_ORIGIN) as the bulk client.
// Yjs itself reassigns doc.clientID at runtime (on a client-id clash), and
// restoreAcceptedState does too: items are stamped with the client current
// when they are created, and the main client's clock simply continues after.
function runBulkTransaction(state, run) {
  const mainClient = state.doc.clientID;
  state.doc.clientID = bulkClientIdFor(state);
  try {
    run();
  } finally {
    state.doc.clientID = mainClient;
  }
}

function queueBulkUpdate(state, update, { alreadyStaged = false } = {}) {
  // Staged like any local update (stagedDoc = accepted + everything pending).
  if (!alreadyStaged) applyToStaged(state, update);
  const bytes = new Uint8Array(update);
  state.bulk.pending.push(bytes);
  state.bulk.lastQueuedAt = Date.now();
  for (const [client, range] of updateClockRanges(bytes)) {
    const end = state.bulk.unaccepted.get(client) || 0;
    if (range.end > end) state.bulk.unaccepted.set(client, range.end);
  }
  if (!state.bulk.waiter) {
    let resolve;
    const promise = new Promise((done) => { resolve = done; });
    state.bulk.waiter = { promise, resolve };
  }
  syncTrace('bulk-queued', { bytes: bytes.length, parts: state.bulk.pending.length });
  notifySyncStatus(state);
  scheduleBulkFold(state);
}

function settleBulkWaiter(state, ok) {
  const waiter = state.bulk.waiter;
  state.bulk.waiter = null;
  waiter?.resolve(ok);
}

// One fold per burst (an import writes one transaction per page, all in the
// same task): queued behind a macrotask so every page is in it. A retry
// waits `delayMs` unless the handle starts closing (then it runs at once).
function scheduleBulkFold(state, delayMs = 0) {
  if (state.bulk.scheduled || state.destroyed) return;
  state.bulk.scheduled = true;
  state.bulkChain = state.bulkChain
    .then(() => new Promise((resolve) => {
      state.bulk.wake = resolve;
      state.bulk.retryTimer = setTimeout(resolve, state.closePromise ? 0 : delayMs);
    }))
    .then(() => {
      if (state.bulk.retryTimer) clearTimeout(state.bulk.retryTimer);
      state.bulk.retryTimer = null;
      state.bulk.wake = null;
      return runBulkFold(state);
    })
    .catch((error) => {
      state.bulk.scheduled = false;
      console.warn('[annotationDocSync] import checkpoint failed', error?.message);
    });
}

function pruneAcceptedBulkClients(state) {
  if (state.bulk.unaccepted.size === 0) return;
  const accepted = acceptedStateVectorMap(state);
  for (const [client, end] of [...state.bulk.unaccepted]) {
    if ((Number(accepted.get(client)) || 0) >= end) state.bulk.unaccepted.delete(client);
  }
}

async function runBulkFold(state) {
  state.bulk.scheduled = false;
  // Queued during the open (reconcilePersistedLocalState): run once it is
  // done, so the notice row goes through the attached observer.
  while (!state.openComplete && !state.destroyed && !state.deleted) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  if (state.destroyed || state.deleted) {
    settleBulkWaiter(state, false);
    return;
  }
  if (state.bulk.pending.length === 0) {
    pruneAcceptedBulkClients(state);
    if (state.bulk.unaccepted.size === 0) settleBulkWaiter(state, true);
    return;
  }
  // The checkpoint must claim the log head when it lands (the RPC refuses it
  // otherwise, and a refusal costs a whole re-upload): start it when this
  // screen's own appends are done and the user paused for a moment.
  await waitForBulkQuiet(state);
  if (state.destroyed || state.deleted) {
    settleBulkWaiter(state, false);
    return;
  }
  const updates = state.bulk.pending.slice();
  // The parts as they are: the checkpoint worker merges them into its bytes
  // (2026-10-28; merging them here took ~0.4 s on Package 2).
  const bulkUpdate = updates.length === 1 ? updates[0] : updates;
  const folded = new Map();
  for (const update of updates) {
    for (const [client, range] of updateClockRanges(update)) {
      if (range.end > (folded.get(client) || 0)) folded.set(client, range.end);
    }
  }
  syncTrace('bulk-fold-start', { bytes: updates.reduce((sum, update) => sum + update.length, 0), parts: updates.length });
  const result = await writeSnapshot(state, {
    bulkUpdate,
    repairsGap: false,
    // Not an edit epoch of its own: the bytes cover what acceptedDoc covers.
    epoch: state.acceptedEditEpoch,
    // A refusal comes back at once (no main-thread rebase merge of the whole
    // document); the retry below rebuilds the bytes in the worker.
    conflictAttempt: SNAPSHOT_RETRIES - 1,
  });
  syncTrace('bulk-fold-end', { ok: Boolean(result?.ok), stale: Boolean(result?.stale) });
  if (!result?.ok && result?.stale && !state.destroyed) {
    // Refused: the log head moved (someone wrote meanwhile) or another
    // checkpoint was stored. Catch up / take that checkpoint in, then try
    // again soon.
    await rebaseBulkFold(state);
    state.bulk.attempt += 1;
    if (state.bulk.attempt <= BULK_QUICK_RETRIES && !state.closePromise) {
      scheduleBulkFold(state);
      return;
    }
  }
  if (result?.ok) {
    state.bulk.pending.splice(0, updates.length);
    state.bulk.attempt = 0;
    pruneAcceptedBulkClients(state);
    await finalizeSnapshotResult(state, result);
    writeBulkCheckpointNotice(state, folded);
    if (state.bulk.pending.length > 0) scheduleBulkFold(state);
    else if (state.bulk.unaccepted.size === 0) settleBulkWaiter(state, true);
    notifySyncStatus(state);
    return;
  }
  if (result?.permissionDenied) {
    // The document cannot take these marks (locked, or access withdrawn):
    // they go, exactly like a refused WAL append's.
    state.bulk.pending.length = 0;
    state.bulk.unaccepted.clear();
    state.bulk.clientId = null;
    settleBulkWaiter(state, false);
    const outcome = await quarantineDefinitivePermissionDenial(state, result.error, {
      reason: 'permission-denied-snapshot',
    });
    if (outcome?.status === 'accepted-before-snapshot-denial') {
      restoreAcceptedState(state, {
        reason: 'permission-denied-snapshot',
        code: result?.error?.code || '42501',
        requiresFullHistoryReset: true,
      });
    }
    notifySyncStatus(state);
    return;
  }
  // Not stored (network, repeated refusals): try again later. The marks stay
  // on this device (IndexedDB) meanwhile; a reopen saves them too.
  if (!result?.stale) markSyncHealth(state, false, result?.error || new Error('import checkpoint not stored yet'));
  if (state.closePromise) {
    console.warn('[annotationDocSync] import checkpoint not stored before close; the next open saves it');
    settleBulkWaiter(state, false);
    return;
  }
  if (!result?.stale) state.bulk.attempt += 1;
  scheduleBulkFold(state, Math.min(
    BULK_RETRY_MAX_MS,
    BULK_RETRY_BASE_MS * (2 ** Math.max(0, state.bulk.attempt - 1 - BULK_QUICK_RETRIES)),
  ));
}

// Until this screen has no append of its own on the way (other than edits
// waiting for this very checkpoint), and no local edit and no import batch
// for BULK_QUIET_MS.
// Bounded: a screen that never pauses still gets its turn.
async function waitForBulkQuiet(state) {
  const until = Date.now() + BULK_QUIET_MAX_WAIT_MS;
  while (!state.destroyed && !state.closePromise && Date.now() < until) {
    const appending = (Number(state.pendingAppends) || 0) - (Number(state.bulk.blocked) || 0) > 0;
    const editedRecently = Date.now() - (Number(state.lastLocalEditAt) || 0) < BULK_QUIET_MS;
    // 2026-10-28: the import is saved a batch at a time (PDFViewer); fold it
    // once the batches stop, not the first one alone.
    const importing = Date.now() - (Number(state.bulk.lastQueuedAt) || 0) < BULK_QUIET_MS;
    if (!appending && !editedRecently && !importing) break;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  // Rows other screens wrote are read in order first, so at_seq can be the
  // head (Realtime alone never moves the frontier).
  if (!state.destroyed && (Number(state.lastSeq) || 0) > (Number(state.coveredSeq) || 0)) {
    await catchUpTail(state, { countsAsReconnect: false });
  }
}

// After a refused import checkpoint: the same base with a moved head needs
// only the rows after it; a different stored checkpoint is taken in whole.
async function rebaseBulkFold(state) {
  try {
    const { data, error } = await withCloudRequest(
      state,
      snapshotIdentityReadQuery(state),
      'snapshot identity read',
    );
    if (error || state.destroyed) return;
    if (snapshotRowMatchesBase(state, data || null)) {
      await catchUpTail(state, { countsAsReconnect: false });
    } else {
      await (state.catchupChain = state.catchupChain.then(() => takeInLatestCloudCheckpoint(state, 'import checkpoint rebase')));
    }
  } catch (error) {
    console.warn('[annotationDocSync] import checkpoint rebase failed', error?.message);
  }
}

// One small row after the checkpoint is stored: screens that already have
// the document open read the WAL only, so this tells them to take the stored
// checkpoint in (noteBulkCheckpointNotice). Fresh opens read the checkpoint.
function writeBulkCheckpointNotice(state, folded) {
  if (state.destroyed || state.deleted || folded.size === 0) return;
  try {
    setMetaValue(state.doc, BULK_CHECKPOINT_NOTICE_KEY, {
      writerId: state.writerId,
      atSeq: state.snapshotBaseAtSeq,
      at: new Date().toISOString(),
      clients: [...folded].map(([client, clock]) => [client, clock]),
    }, BULK_NOTICE_ORIGIN);
  } catch (error) {
    console.warn('[annotationDocSync] import checkpoint notice failed', error?.message);
  }
}

// An edit that names a struct of an import not stored yet (an edit or delete
// of an imported mark) waits for that checkpoint: a WAL row may never refer
// to bytes no reader can get. Returns the promise to wait for, or null.
function bulkDependencyFor(state, update) {
  if (state.bulk.unaccepted.size === 0 || !state.bulk.waiter) return null;
  const pending = state.bulk.unaccepted;
  const names = (id) => id != null && typeof id === 'object' && pending.has(Number(id.client));
  const decoded = Y.decodeUpdate(update);
  for (const struct of decoded.structs) {
    if (names(struct.origin) || names(struct.rightOrigin) || names(struct.parent)) return state.bulk.waiter.promise;
  }
  for (const client of decoded.ds.clients.keys()) {
    if (pending.has(Number(client))) return state.bulk.waiter.promise;
  }
  return null;
}

// Peer side: a row changed the notice and this screen lacks what it names.
function noteBulkCheckpointNotice(state) {
  if (!state.supabase || state.destroyed) return;
  const notice = state.doc.getMap(META_MAP).get(BULK_CHECKPOINT_NOTICE_KEY);
  if (!notice || notice === state.lastBulkNoticeSeen) return;
  state.lastBulkNoticeSeen = notice;
  if (!Array.isArray(notice.clients) || notice.clients.length === 0) return;
  // Flag 'lazy-accepted-shadow': while acceptedDoc is unbuilt its vector
  // comes from the worker's mirror (the same updates), not from building it.
  const knownVector = knownAcceptedStateVector(state);
  const fromMirror = !knownVector && state.acceptedUnbuilt ? requestMirrorState(state.checkpointMirror) : null;
  if (fromMirror) {
    fromMirror.then(
      ({ stateVector }) => adoptBulkCheckpointIfMissing(state, notice, Y.decodeStateVector(stateVector)),
      () => adoptBulkCheckpointIfMissing(state, notice, null),
    );
    return;
  }
  adoptBulkCheckpointIfMissing(state, notice, knownVector);
}

// `accepted`: acceptedDoc's decoded state vector, or null to read it here.
function adoptBulkCheckpointIfMissing(state, notice, accepted) {
  if (state.destroyed) return;
  if (!accepted) accepted = Y.decodeStateVector(Y.encodeStateVector(state.acceptedDoc));
  const missing = notice.clients.some(([client, clock]) => (
    (Number(accepted.get(Number(client))) || 0) < Number(clock)
  ));
  if (!missing || state.bulkAdoptQueued) return;
  state.bulkAdoptQueued = true;
  state.catchupChain = state.catchupChain.then(async () => {
    state.bulkAdoptQueued = false;
    if (state.destroyed) return false;
    const taken = await takeInLatestCloudCheckpoint(state, 'import checkpoint notice');
    if (!taken && !state.destroyed) {
      // Read it again shortly.
      state.lastBulkNoticeSeen = null;
      const retry = setTimeout(() => noteBulkCheckpointNotice(state), 2_000);
      retry?.unref?.();
    }
    return taken;
  }).catch((error) => {
    state.bulkAdoptQueued = false;
    console.warn('[annotationDocSync] taking the import checkpoint in failed', error?.message);
    return false;
  });
}

// Serialize appends so client_seq increments cleanly and ordering is stable.
//
// No WAL row may be huge (w26, 2026-09-24): an update over
// WAL_UPDATE_MAX_BYTES is cut into parts (annotationUpdateSplit.js), each its
// own row with its own client_seq, queued back to back. Every writer goes
// through here, so a PDF import, an IndexedDB replay or a recovery can no
// longer produce an 8 MB row that Realtime cannot carry and a tail read cannot
// return. The parts share ONE copy of the checkpoint: the staged state after
// the WHOLE transaction, so a gap repair after any failed part re-captures
// every part at once. A history tag rides on every part (a rollback of any
// part names the same mutation) and each part depends on the part before it.
// Returns the queue promise that settles after the last part.
function enqueueAppend(
  state,
  update,
  checkpointUpdate,
  editEpoch,
  options = {},
) {
  const parts = splitYjsUpdate(update, state.walUpdateMaxBytes);
  // null = rebuilt on demand from the accepted state and the pending records
  // (w30, see localPrefixThrough).
  const sharedCheckpoint = checkpointUpdate ? new Uint8Array(checkpointUpdate) : null;
  let queued = state.flushQueue;
  let previousKey = null;
  const splitGroupId = parts.length > 1 ? `${state.writerId}:${randomClientId()}` : null;
  let partIndex = 0;
  for (const part of parts) {
    // Each part depends on the part before it, explicitly: the WAL must hold
    // them in order even when one part fails and a later one (e.g. a
    // delete-set-only tail) has no struct reference into it.
    const { collectRecords, ...recordOptions } = options;
    const record = enqueueAppendRecord(state, part, sharedCheckpoint, editEpoch, {
      ...recordOptions,
      previousPartKey: previousKey,
      splitGroupId,
      splitPartIndex: partIndex,
      splitPartCount: parts.length,
    });
    partIndex += 1;
    previousKey = record.key;
    queued = record.queued;
    if (Array.isArray(collectRecords)) collectRecords.push(record.record);
  }
  return queued;
}

function enqueueAppendRecord(
  state,
  update,
  checkpointUpdate,
  editEpoch,
  {
    publishAfterAcceptance = false,
    historyTag = null,
    previousPartKey = null,
    splitGroupId = null,
    splitPartIndex = 0,
    splitPartCount = 1,
  } = {},
) {
  const ordinal = ++state.localMutationOrdinal;
  const clientSeq = ++state.clientSeq;
  const record = {
    key: [
      state.documentId,
      state.actorUserId,
      state.writerId,
      clientSeq,
    ].join('\u0000'),
    documentId: state.documentId,
    actorUserId: state.actorUserId,
    incarnation: state.documentIncarnation,
    ordinal,
    writerId: state.writerId,
    clientSeq,
    update: new Uint8Array(update),
    // Already a private copy (enqueueAppend), shared by every part of one
    // transaction; never mutated. null for a live edit (w30): rebuilt only
    // when a repair needs it (localPrefixThrough).
    checkpointUpdate,
    editEpoch,
    publishAfterAcceptance,
    historyTag: historyTag?.mutationId
      ? {
        historyKind: String(historyTag.historyKind || 'erase'),
        mutationId: String(historyTag.mutationId),
      }
      : null,
    status: 'pending',
  };
  record.dependsOn = causalDependenciesForUpdate(state, record.update, record.key);
  if (previousPartKey && !record.dependsOn.includes(previousPartKey)) {
    record.dependsOn = [...record.dependsOn, previousPartKey].sort();
  }
  // Parts of one split transaction share a group id (persisted with the
  // record). Rolling back some parts after a sibling was accepted cannot be
  // undone per mutation (w26 review): see quarantineRejectedRecords.
  if (splitGroupId) {
    record.splitGroupId = splitGroupId;
    record.splitPartIndex = splitPartIndex;
    record.splitPartCount = splitPartCount;
  }
  state.appendRecords.set(record.key, record);
  syncTrace('enqueued', { writer: state.writerId, clientSeq, deps: record.dependsOn.length, pending: state.appendRecords.size });
  const persisted = persistOutboxRecord(state, record);
  // 2026-10-07: an edit of a mark whose import checkpoint is not stored yet
  // waits for it (bulkDependencyFor); every other edit goes straight on.
  const bulkWait = bulkDependencyFor(state, record.update);
  if (bulkWait) state.bulk.blocked += 1;
  state.pendingAppends += 1;
  notifySyncStatus(state);
  state.flushQueue = state.flushQueue.then(async () => {
    try {
      syncTrace('queue-start', { writer: state.writerId, clientSeq });
      // Nowhere to write it down on this device: sending it at once is the
      // best it can get (KAL-1052).
      await persisted.catch((error) => { if (!record.notOnDevice) throw error; });
      syncTrace('outbox-persisted', { writer: state.writerId, clientSeq });
      if (bulkWait) {
        syncTrace('bulk-wait', { writer: state.writerId, clientSeq });
        let stored;
        try {
          stored = await bulkWait;
        } finally {
          state.bulk.blocked = Math.max(0, state.bulk.blocked - 1);
        }
        // Closing without it: the record stays in the outbox and the next
        // open sends it together with the import.
        if (!stored && (state.closePromise || state.destroyed)) return;
      }
      if (ordinal <= state.permissionRejectedCutoff) {
        if (
          record.status === 'integrity-error'
          || record.status === 'dependency-error'
        ) {
          return;
        }
        await state.outbox?.delete(record.key, state.documentIncarnation);
        state.appendRecords.delete(record.key);
        return;
      }
      const dependency = unresolvedDependencyForRecord(state, record);
      if (dependency) {
        const terminal = (
          dependency.status === 'integrity-error'
          || dependency.status === 'dependency-error'
          || dependency.status === 'rejected'
          || dependency.status === 'missing'
        );
        record.status = terminal ? 'dependency-error' : 'pending';
        await persistOutboxRecord(state, record).catch(() => {});
        markSyncHealth(
          state,
          false,
          new Error(`annotation update waits for unresolved record ${dependency.key}`),
        );
        return;
      }
      await appendOp(state, record);
    } catch (err) {
      if (state.deleted || String(err?.code || '') === 'ANNOTATION_DOCUMENT_DELETED') {
        invalidateDeletedState(state, err);
        state.appendRecords.delete(record.key);
        await state.outbox?.delete?.(
          record.key,
          state.documentIncarnation,
        ).catch(() => {});
        return;
      }
      if (String(err?.code || '') === '23505') {
        state.permissionRejectedCutoff = state.localMutationOrdinal;
        await quarantineRejectedRecords(
          state,
          [record.key],
          err,
          { terminalStatus: 'integrity-error' },
        );
        return;
      }
      if (isPermissionDenied(err)) {
        // Everything already queued was authored before this definitive access
        // denial became visible. Quarantine those updates together, restore the
        // last cloud-accepted state, and never run the snapshot fallback with
        // forbidden bytes.
        await quarantineDefinitivePermissionDenial(state, err, {
          additionalKeys: [record.key],
        });
        return;
      }
      // The individual op insert failed (usually network). The mutation is already
      // applied to the in-memory doc, so an eager full-state checkpoint captures it
      // durably NOW instead of waiting for a later checkpoint and hoping the tab
      // survives — this is BL-24's fix: a dropped op no longer relies on the debounce
      // + a clean unmount. Also surface the failure so the UI can stop claiming
      // "saved" while writes are failing.
      console.warn('[annotationDocSync] append failed — forcing checkpoint', err?.message);
      if (String(err?.code || '') === 'ETIMEDOUT') {
        record.status = 'ambiguous';
      }
      state.durabilityGap = true;
      state.durabilityGapGeneration += 1;
      setRecordRepairCheckpoint(state, record, editEpoch);
      markSyncHealth(state, false, err);
      if (record.status === 'ambiguous') {
        await persistOutboxRecord(state, record).catch((persistError) => {
          console.warn('[annotationDocSync] ambiguous outbox status persistence failed', persistError?.message);
        });
      }
      if (state.snapshotTimer) { clearTimeout(state.snapshotTimer); state.snapshotTimer = null; }
      const snapshotResult = await writeSnapshot(state, {
        // The accepted state plus this record's local prefix: the same
        // bytes the per-edit checkpoint used to carry (w30).
        atSeqAtEncode: state.coveredSeq,
        snapshotUpdate: encodeRepairCheckpoint(state),
        epoch: editEpoch,
        repairsGap: true,
        gapGeneration: state.repairCheckpointGeneration,
      }).catch(() => false);
      if (snapshotResult?.permissionDenied && snapshotResult.containsUnacceptedPrefix) {
        await quarantineDefinitivePermissionDenial(state, snapshotResult.error, {
          additionalKeys: [record.key],
          reason: 'permission-denied-snapshot',
        });
        return;
      }
      await finalizeSnapshotResult(state, snapshotResult);
      if (state.durabilityGap && !snapshotResult?.permissionDenied) {
        scheduleGapRepair(state);
        scheduleOutboxReplay(state, { delayed: true });
      }
    } finally {
      state.pendingAppends = Math.max(0, state.pendingAppends - 1);
      notifySyncStatus(state);
    }
  });
  return { key: record.key, queued: state.flushQueue, record };
}

function persistOutboxRecord(state, record) {
  if (!state.outbox) return Promise.resolve();
  const {
    checkpointUpdate: _checkpointUpdate,
    historyTag: _historyTag,
    notOnDevice: _notOnDevice,
    ...durableRecord
  } = record;
  return state.outbox.put(durableRecord).then((value) => {
    if (record.notOnDevice) {
      record.notOnDevice = false;
      notifySyncStatus(state);
    }
    return value;
  }, (error) => {
    // A deleted file refuses the edit on purpose: that is not a full device.
    if (error?.code !== 'ANNOTATION_DOCUMENT_DELETED' && !record.notOnDevice && !state.destroyed && !state.deleted) {
      record.notOnDevice = true;
      notifySyncStatus(state);
      retryNotOnDevice(state);
    }
    throw error;
  });
}

// Room can come back (another file removed, another site cleared) while the
// document is still open and offline: try the write again.
function retryNotOnDevice(state) {
  if (state.notOnDeviceTimer) return;
  state.notOnDeviceTimer = setTimeout(async () => {
    state.notOnDeviceTimer = null;
    if (state.destroyed || state.deleted) return;
    for (const record of marksNotOnDevice(state)) {
      try {
        await persistOutboxRecord(state, record);
      } catch { break; }
      // Sent while this was being written: it is no longer waiting.
      if (!state.appendRecords.has(record.key)) {
        await state.outbox?.delete?.(record.key, state.documentIncarnation)?.catch?.(() => {});
      }
    }
    if (marksNotOnDevice(state).length) retryNotOnDevice(state);
  }, Math.max(1, Number(state.repairRetryDelayMs) || GAP_REPAIR_RETRY_MS) * 4);
  state.notOnDeviceTimer?.unref?.();
}

// Every save goes out under whoever is signed in on this browser at that
// moment. After someone else signs in (another tab, the "sign-in expired"
// notice) the marks still waiting here would be saved as theirs, or refused
// and set aside for good (KAL-1052). They wait for the person who drew them:
// no error code, so it reads as "not sent yet".
function assertOwnSignIn(state) {
  const signedIn = readStoredAuthUser(state.supabase?.auth?.storageKey)?.id;
  if (signedIn && signedIn !== state.actorUserId) {
    throw new Error('someone else is signed in on this browser: these marks wait for the person who drew them');
  }
}

// One WAL row (exact bytes, writer/seq idempotency key). Throws on error.
async function requestWalAppend(state, { writerId, clientSeq, update }) {
  assertOwnSignIn(state);
  const row = {
    document_id: state.documentId,
    client_id: writerId,
    client_seq: clientSeq,
    data: bytesToPgHex(update),
  };
  let data;
  let error;
  if (typeof state.supabase.rpc === 'function') {
    ({ data, error } = await withCloudRequest(
      state,
      state.supabase.rpc('append_annotation_update', {
        p_document_id: row.document_id,
        p_client_id: row.client_id,
        p_client_seq: row.client_seq,
        p_data: row.data,
      }),
      'annotation WAL append',
    ));
  } else {
    ({ data, error } = await withCloudRequest(
      state,
      state.supabase
        .from('annotation_updates')
        .insert(row)
        .select('seq')
        .single(),
      'annotation WAL append',
    ));
  }
  if (error) {
    // The RPC returns the existing seq for an exact replay. A 23505 now means
    // the same idempotency key was reused for DIFFERENT bytes; treating that as
    // success would silently discard one tab's mutation.
    if (error.code === '23505') {
      const collision = new Error(`WAL writer sequence collision: ${error.message}`);
      collision.code = '23505';
      throw collision;
    }
    const writeError = new Error(error.message);
    writeError.code = error.code;
    throw writeError;
  }
  return data;
}

async function appendOp(state, record) {
  if (state.destroyed || state.deleted) throw deletedDocumentError(state.documentId);
  const {
    update,
    editEpoch,
  } = record;
  syncTrace('wal-start', { writer: record.writerId, clientSeq: record.clientSeq, bytes: update.length });
  const data = await requestWalAppend(state, record);
  syncTrace('wal-end', { writer: record.writerId, clientSeq: record.clientSeq });
  assertStateWritable(state);
  await settleAcceptedRecord(state, record, update);
  syncTrace('settled', { writer: record.writerId, clientSeq: record.clientSeq });
  // Irreversible History/trash/Excel effects may run only after this exact
  // core mutation has entered acceptedDoc.
  void queueEraseOutboxDrain(state);
  if (state.durabilityGap) {
    // This immutable transaction-time checkpoint ends at this exact successful
    // append. Later queued edits have already entered stagedDoc, so stagedDoc is
    // never a safe repair source here.
    setRecordRepairCheckpoint(state, record, editEpoch);
  }
  // A later append cannot repair an earlier missing Yjs predecessor. Health
  // stays red until a full accepted snapshot proves the complete in-memory
  // state is reconstructible by a fresh client.
  if (!state.durabilityGap) markSyncHealth(state, true);
  // Advance our log position so snapshots record the correct at_seq and a reopen
  // doesn't needlessly replay ops already folded into the snapshot.
  const rpcRow = Array.isArray(data) ? data[0] : data;
  const assignedSeq = Number(rpcRow?.seq ?? rpcRow);
  if (Number.isFinite(assignedSeq)) {
    if (assignedSeq > state.lastSeq) state.lastSeq = assignedSeq;
    // The server-assigned immediate successor proves there is no unseen row
    // between the last contiguous baseline and this already-applied local op.
    if (assignedSeq === state.coveredSeq + 1) state.coveredSeq = assignedSeq;
  }
  // w33: this screen owes a checkpoint only when its own row owns a
  // CHECKPOINT_EVERY_ROWS boundary, or its own rows since its last checkpoint
  // reach CHECKPOINT_OWN_BYTES (see the constants).
  state.ownRowsSinceCheckpoint += 1;
  state.ownBytesSinceCheckpoint += update?.length || 0;
  if (Number.isFinite(assignedSeq) && assignedSeq > state.lastOwnSeq) state.lastOwnSeq = assignedSeq;
  if (
    (Number.isFinite(assignedSeq) && assignedSeq > 0 && assignedSeq % state.checkpointPolicy.everyRows === 0)
    || state.ownBytesSinceCheckpoint >= state.checkpointPolicy.ownBytes
  ) {
    state.checkpointDue = true;
  }
  // A split bulk write (e.g. a PDF import cut into dozens of rows) still has
  // parts after this one: do not stop the queue to upload a multi-MB
  // checkpoint in the middle of it. The checkpoint runs after its last part
  // (checkpointDue stays set).
  const midSplit = record.splitGroupId
    && (Number(record.splitPartIndex) || 0) < (Number(record.splitPartCount) || 1) - 1;
  if (state.checkpointDue && midSplit) {
    // after the last part
  } else if (state.checkpointDue && !state.durabilityGap) {
    // w33: once this screen's burst of rows is over (an import writes a page
    // per transaction), not per row.
    scheduleDueCheckpoint(state);
  } else if (state.checkpointDue) {
    resetOwnCheckpointCounters(state);
    const repairsGap = state.durabilityGap;
    const result = await writeSnapshot(state, {
      atSeqAtEncode: state.coveredSeq,
      snapshotUpdate: repairsGap ? encodeRepairCheckpoint(state) : encodeSnapshot(state.acceptedDoc),
      // Same tick as the encode just above (w29, see captureSnapshotOptions).
      cleanCoverage: cleanCoverage(state),
      epoch: repairsGap ? state.repairCheckpointEpoch : state.acceptedEditEpoch,
      repairsGap,
      ...(repairsGap ? { gapGeneration: state.repairCheckpointGeneration } : {}),
    });
    await finalizeSnapshotResult(state, result);
  }
}

async function finalizeSnapshotResult(state, result) {
  if (result?.permissionDenied && result.containsUnacceptedPrefix) {
    await quarantineDefinitivePermissionDenial(
      state,
      result.error,
      { reason: 'permission-denied-snapshot' },
    );
    return result;
  }
  handleSnapshotResult(state, result);
  return result;
}

function clearDueCheckpointTimer(state) {
  if (state.dueCheckpointTimer) clearTimeout(state.dueCheckpointTimer);
  state.dueCheckpointTimer = null;
}

// w33: the checkpoint this screen owes (row boundary / own bytes), written
// once its own appends have been quiet for dueQuietMs. w30: it does not hold
// the append queue; it encodes only the accepted state (never an unaccepted
// byte) when the snapshot chain reaches it. drain() waits for a running one.
function scheduleDueCheckpoint(state) {
  if (state.destroyed) return;
  // Someone drawing without a 2 s pause still checkpoints within ~30 s.
  const now = Date.now();
  if (!state.dueCheckpointSince) state.dueCheckpointSince = now;
  const overdue = now - state.dueCheckpointSince >= CHECKPOINT_DUE_MAX_WAIT_MS;
  if (overdue && state.dueCheckpointTimer) return;
  clearDueCheckpointTimer(state);
  state.dueCheckpointTimer = setTimeout(() => {
    state.dueCheckpointTimer = null;
    if (state.destroyed || !state.checkpointDue) return;
    if (state.pendingAppends > 0) { scheduleDueCheckpoint(state); return; }
    // A gap is repaired by its own checkpoint path.
    if (state.durabilityGap) return;
    state.compactionChain = writeRoutineCheckpoint(state)
      .catch((error) => {
        console.warn('[annotationDocSync] compaction checkpoint failed', error?.message);
      });
  }, overdue ? Math.min(250, state.checkpointPolicy.dueQuietMs) : state.checkpointPolicy.dueQuietMs);
}

function resetOwnCheckpointCounters(state) {
  state.checkpointDue = false;
  state.dueCheckpointSince = 0;
  state.ownRowsSinceCheckpoint = 0;
  state.ownBytesSinceCheckpoint = 0;
}

// w33: rows the WAL holds after the checkpoint this screen knows of (a reopen
// reads them one by one).
function checkpointTailRows(state) {
  const base = Number(state.snapshotBaseAtSeq) || 0;
  const head = Math.max(Number(state.coveredSeq) || 0, Number(state.lastSeq) || 0);
  return Math.max(0, head - base);
}

function snapshotRowMatchesBase(state, identity) {
  if (!identity) return state.snapshotBaseAtSeq == null && state.snapshotBaseWriterId == null;
  return Number(identity.at_seq) === state.snapshotBaseAtSeq
    && (identity.writer_id ?? null) === state.snapshotBaseWriterId
    && (Number(identity.writer_epoch) || 0) === state.snapshotBaseWriterEpoch;
}

/**
 * w33 review B: before a routine (not repair, not explicit) checkpoint upload.
 * One small identity read: when another screen checkpointed since the one
 * this screen built on, and less than 2 x everyRows rows followed it, this
 * screen skips (that screen holds the base now; rebasing here would download
 * its whole checkpoint). Rows this screen saw but has not read in order are
 * read first, so at_seq can be the WAL head (else the upload is refused).
 * Returns 'go', 'covered' (another screen's recent checkpoint covers it),
 * 'rebase' (another screen's checkpoint is 2 x everyRows or more behind: take
 * it in, then write, instead of an upload that would be refused) or 'failed'.
 */
async function prepareRoutineCheckpoint(state, { coverable = true } = {}) {
  if (!state.supabase || typeof state.supabase.from !== 'function') return 'go';
  let identity = null;
  try {
    const { data, error } = await withCloudRequest(
      state,
      snapshotIdentityReadQuery(state),
      'snapshot identity read',
    );
    if (error) return 'failed';
    identity = data || null;
  } catch {
    return 'failed';
  }
  if (state.destroyed) return 'failed';
  // No stored row at all: nothing can cover this one (the upload's CAS sorts
  // out the rest).
  if (identity && !snapshotRowMatchesBase(state, identity)) {
    const head = Math.max(Number(state.coveredSeq) || 0, Number(state.lastSeq) || 0);
    if (coverable && head - (Number(identity?.at_seq) || 0) < 2 * state.checkpointPolicy.everyRows) return 'covered';
    return 'rebase';
  }
  if ((Number(state.lastSeq) || 0) > (Number(state.coveredSeq) || 0)) {
    const caughtUp = await catchUpTail(state, { countsAsReconnect: false });
    if (!caughtUp) return 'failed';
  }
  return 'go';
}

// A routine checkpoint (due / idle / close / tab hide). A durability gap
// takes the repair path unchanged. Failed or skipped: still owed.
async function writeRoutineCheckpoint(state) {
  if (state.durabilityGap) {
    const result = await writeSnapshot(state, captureSnapshotOptions(state));
    return finalizeSnapshotResult(state, result);
  }
  // Review B pass 2: one at a time (own appends during the identity read or
  // a rebase download re-arm the due timer; a second run would upload the
  // same checkpoint again). The owed flag stays for the next trigger.
  if (state.routineCheckpointRunning) return { ok: false, skipped: 'running' };
  state.routineCheckpointRunning = true;
  try {
    const quarantineGeneration = state.historyQuarantineGeneration;
    // Another screen's recent checkpoint may stand in for this one, unless
    // this screen wrote a lot since (an import) or the store compaction asked
    // for it: those rows would otherwise stay in every reopen's tail.
    const coverable = state.ownBytesSinceCheckpoint < state.checkpointPolicy.ownBytes
      && !state.checkpointMustWrite;
    const decision = await prepareRoutineCheckpoint(state, { coverable });
    if (decision === 'covered') {
      resetOwnCheckpointCounters(state);
      return { ok: false, skipped: 'covered' };
    }
    if (decision !== 'go' && decision !== 'rebase') return { ok: false, skipped: 'failed' };
    let result;
    if (decision === 'rebase') {
      // The stored checkpoint may hold repaired edits the WAL lacks: merge it
      // (one download) and build on it, as a refused upload would.
      let merged;
      try {
        merged = await refreshAfterSnapshotConflict(state, encodeSnapshot(state.acceptedDoc));
      } catch {
        state.checkpointDue = true;
        return { ok: false, skipped: 'failed' };
      }
      result = await writeSnapshot(state, {
        snapshotUpdate: merged, mergeAcceptedAtStart: true, repairsGap: false, routine: true, coverable,
      });
    } else {
      // Encoded in the snapshot chain, in the same tick as its at_seq.
      result = await writeSnapshot(state, { repairsGap: false, routine: true, coverable });
    }
    if (result?.covered) resetOwnCheckpointCounters(state);
    else if (!result?.ok && !result?.permissionDenied) state.checkpointDue = true;
    // A refusal that lands while it uploads must stay red: its result may not
    // mark the handle healthy then (w30 review B).
    return finalizeSnapshotResult(
      state,
      result?.ok && state.historyQuarantineGeneration !== quarantineGeneration
        ? { ...result, ok: false }
        : result,
    );
  } finally {
    state.routineCheckpointRunning = false;
  }
}

/**
 * w33: whether an idle / close / tab-hide checkpoint is worth an upload. Only
 * a screen that wrote rows since its last checkpoint, and only once the tail
 * a reopen would read is long enough. `requireNewestAuthor`: the idle one is
 * written only by the author of the newest row this screen has seen, so of
 * several idle editors exactly one does it. A durability gap always is (the
 * repair checkpoint is what makes those edits durable).
 */
function routineCheckpointWanted(state, { requireNewestAuthor = false } = {}) {
  if (state.durabilityGap) return true;
  if (state.checkpointDue) return true;
  if (state.ownRowsSinceCheckpoint === 0) return false;
  if (checkpointTailRows(state) < state.checkpointPolicy.minTailRows) return false;
  if (requireNewestAuthor && state.lastOwnSeq < (Number(state.lastSeq) || 0)) return false;
  return true;
}

// After a local edit: no checkpoint per edit any more (w33). At most one idle
// checkpoint once this screen has been quiet for CHECKPOINT_IDLE_MS, and only
// when routineCheckpointWanted says so. Cheap to call on every op.
function scheduleSnapshot(state) {
  if (state.destroyed) return;
  if (state.snapshotTimer) clearTimeout(state.snapshotTimer);
  state.snapshotTimer = setTimeout(() => {
    state.snapshotTimer = null;
    // Never checkpoint optimistic bytes before their WAL authorization result.
    // A pending 42501 must roll them back instead of racing a snapshot upload.
    if (state.pendingAppends > 0) {
      scheduleSnapshot(state);
      return;
    }
    if (!routineCheckpointWanted(state, { requireNewestAuthor: true })) return;
    writeRoutineCheckpoint(state).catch((error) => {
      console.warn('[annotationDocSync] idle checkpoint failed', error?.message);
    });
  }, state.checkpointPolicy.idleMs);
}

// Serialize ALL snapshot writes through one chain so two can never run at once.
// Before BL-24 the only triggers were a self-cancelling debounce, the 40-op
// compaction, and destroy(); BL-24 adds an eager write on append failure, which
// clusters exactly with queued edits during flaky connections. Without this
// serialization a stale in-flight write could land AFTER a fresher one and
// overwrite it — rolling at_seq forward past ops the stale bytes don't contain,
// which drops those ops on the next reopen (they're skipped by the seq>at_seq
// tail read). The chain guarantees the last write to land is always the freshest.
function writeSnapshot(state, options = {}) {
  state.snapshotChain = state.snapshotChain.then(() => {
    // Which refusals had happened when these bytes were taken: a result may
    // not turn a later refusal's red status green (w30 review C).
    const quarantineGenerationAtStart = state.historyQuarantineGeneration;
    return writeSnapshotNow(state, options).then((result) => (
      result && typeof result === 'object'
        ? { ...result, quarantineGenerationAtStart }
        : result
    ));
  });
  return state.snapshotChain;
}

// The snapshot guard raises PT409 (HTTP 409). Older databases raised 40001,
// which PostgREST 14 retries in a loop, so accept both.
function isSnapshotConflict(error) {
  const code = String(error?.code || '');
  return code === 'PT409' || code === '40001'
    || /stale annotation snapshot/i.test(error?.message || '');
}

async function loadLatestCloudCheckpoint(state) {
  const cloudDoc = createDetachedYDoc(
    `snapshot-refresh:${state.documentId}:${state.writerId}:${randomClientId()}`,
  );
  try {
    const { data: snapRow, error: snapshotError } = await withCloudRequest(
      state,
      state.supabase
        .from('annotation_snapshots')
        .select('snapshot, at_seq, encoding_version, writer_id, writer_epoch')
        .eq('document_id', state.documentId)
        .maybeSingle(),
      'snapshot refresh read',
    );
    if (snapshotError) throw toSyncError(snapshotError, 'snapshot refresh read failed');

    let cursor = 0;
    let baseAtSeq = null;
    let baseWriterId = null;
    let baseWriterEpoch = 0;
    if (snapRow?.snapshot) {
      let bytes = pgHexToBytes(snapRow.snapshot);
      if (snapRow.encoding_version === SNAPSHOT_ENC_GZIP) bytes = await gunzip(bytes);
      Y.applyUpdate(cloudDoc, bytes, HYDRATE_ORIGIN);
      cursor = Number(snapRow.at_seq) || 0;
      baseAtSeq = cursor;
      baseWriterId = snapRow.writer_id ?? null;
      baseWriterEpoch = Number(snapRow.writer_epoch) || 0;
    }

    try {
      cursor = await readWalRowsAfter(state, cursor, 'snapshot refresh tail read', async (row) => {
        const update = pgHexToBytes(row.data);
        Y.applyUpdate(cloudDoc, update, HYDRATE_ORIGIN);
        await applyAuthoritativeCloudRow(state, row);
      });
    } catch (error) {
      throw toSyncError(error, 'snapshot refresh tail read failed');
    }

    return {
      update: encodeSnapshot(cloudDoc),
      coveredSeq: cursor,
      baseAtSeq,
      baseWriterId,
      baseWriterEpoch,
    };
  } finally {
    try { cloudDoc.destroy(); } catch { /* */ }
  }
}

// w33: a checkpoint refused because rows landed after its at_seq (the RPC
// needs at_seq == WAL head) while the stored checkpoint is still the one this
// screen built on: read only those rows and retry, instead of downloading the
// whole stored checkpoint again (Package 2: ~2-6 MB per retry). Returns
// { update, atSeq } (atSeq taken in the same tick as the encode), or null
// when the stored checkpoint changed or its identity could not be read: the
// caller then takes the full refresh (refreshAfterSnapshotConflict), which
// merges that checkpoint's content (it may hold repaired edits the WAL lacks).
// A routine checkpoint refused because another screen just wrote one (w33
// review B): that one covers it; downloading it to rebase would cost more
// than the tail it saves.
const ROUTINE_CHECKPOINT_COVERED = Symbol('routine-checkpoint-covered');

async function refreshAfterWalHeadMoved(state, localSnapshotUpdate, { routine = false, coverable = true } = {}) {
  let identity = null;
  try {
    const { data, error } = await withCloudRequest(
      state,
      snapshotIdentityReadQuery(state),
      'snapshot identity read',
    );
    if (error) return null;
    identity = data || null;
  } catch {
    return null;
  }
  const storedAtSeq = identity ? Number(identity.at_seq) : null;
  const same = identity
    ? (
      storedAtSeq === state.snapshotBaseAtSeq
      && (identity.writer_id ?? null) === state.snapshotBaseWriterId
      && (Number(identity.writer_epoch) || 0) === state.snapshotBaseWriterEpoch
    )
    : (state.snapshotBaseAtSeq == null && state.snapshotBaseWriterId == null);
  if (!same) {
    const head = Math.max(Number(state.coveredSeq) || 0, Number(state.lastSeq) || 0);
    if (routine && coverable && identity && head - (Number(storedAtSeq) || 0) < 2 * state.checkpointPolicy.everyRows) {
      return ROUTINE_CHECKPOINT_COVERED;
    }
    return null;
  }
  const caughtUp = await catchUpTail(state, { countsAsReconnect: false });
  if (!caughtUp || state.destroyed) return null;
  // The retry merges the (now caught-up) accepted state in the same tick as
  // it takes at_seq (writeSnapshotNow's mergeAcceptedAtStart).
  return localSnapshotUpdate;
}

// One conflict retry's bytes: the cheap path when only the WAL head moved,
// else the full refresh (which merges the stored checkpoint's content).
async function rebaseAfterSnapshotConflict(state, localSnapshotUpdate, { routine = false, coverable = true } = {}) {
  const cheap = await refreshAfterWalHeadMoved(state, localSnapshotUpdate, { routine, coverable });
  if (cheap) return cheap;
  return refreshAfterSnapshotConflict(state, localSnapshotUpdate);
}

// Two Yjs updates as one (w33).
function mergeSnapshotUpdates(left, right) {
  const merged = createDetachedYDoc(
    `snapshot-merge:${randomClientId()}`,
  );
  try {
    Y.applyUpdate(merged, left, HYDRATE_ORIGIN);
    Y.applyUpdate(merged, right, HYDRATE_ORIGIN);
    return encodeSnapshot(merged);
  } finally {
    try { merged.destroy(); } catch { /* */ }
  }
}

async function refreshAfterSnapshotConflict(state, localSnapshotUpdate) {
  const latest = await loadLatestCloudCheckpoint(state);
  const candidate = createDetachedYDoc(
    `snapshot-candidate:${state.documentId}:${state.writerId}:${randomClientId()}`,
  );
  try {
    Y.applyUpdate(candidate, latest.update, HYDRATE_ORIGIN);
    Y.applyUpdate(candidate, localSnapshotUpdate, HYDRATE_ORIGIN);

    // Publish only cloud-acknowledged bytes before the retry. The local
    // candidate remains staged until the snapshot CAS accepts it.
    applyAcceptedUpdate(state, latest.update);
    if (state.stagedDocRaw) Y.applyUpdate(state.stagedDocRaw, latest.update, HYDRATE_ORIGIN);
    // w35 review B: through the same path as a row, so marks the stored
    // checkpoint changes refresh their live-edit arrival copies (w33's
    // routine "rebase" takes a checkpoint in without its rows).
    applyToLiveDoc(state, latest.update, REMOTE_ORIGIN);
    state.snapshotBaseAtSeq = latest.baseAtSeq;
    state.snapshotBaseWriterId = latest.baseWriterId;
    state.snapshotBaseWriterEpoch = latest.baseWriterEpoch;
    state.snapshotGeneration = Math.max(
      state.snapshotGeneration,
      latest.baseWriterEpoch,
    );
    state.lastSeq = latest.coveredSeq;
    state.coveredSeq = latest.coveredSeq;
    state.replayFromSeq = latest.baseAtSeq ?? 0;
    notifyChange(state);

    return encodeSnapshot(candidate);
  } finally {
    try { candidate.destroy(); } catch { /* */ }
  }
}

// A document with thousands of imported ink marks has a multi-MB checkpoint
// (Package 2: ~4.3 MB gzipped, ~8.7 MB as hex). The flat 15 s request timeout
// gave up on it while the upload was still running, four times in a row, and
// each retry re-sent it (w26). Allow ~3 s more per MB on the wire, capped.
const SNAPSHOT_TIMEOUT_PER_MB_MS = 3_000;
const SNAPSHOT_TIMEOUT_MAX_MS = 60_000;
function snapshotWriteTimeoutMs(state, payloadChars) {
  const base = Math.max(1, Number(state.requestTimeoutMs) || CLOUD_REQUEST_TIMEOUT_MS);
  const extra = Math.floor((Number(payloadChars) || 0) / (1024 * 1024)) * SNAPSHOT_TIMEOUT_PER_MB_MS;
  return Math.max(base, Math.min(SNAPSHOT_TIMEOUT_MAX_MS, base + extra));
}

// Write the full Y.Doc as one idempotent checkpoint. Retries hard — this is the
// durability guarantee that makes dropped op inserts self-heal on next open.
// 2026-10-06: a checkpoint of acceptedDoc is built by the checkpoint worker
// from its mirror of acceptedDoc. When that fails, the whole attempt starts
// over here, encoding on this thread exactly as before (a fresh at_seq taken
// in the same tick as the encode), with the mirror switched off.
const MIRROR_CHECKPOINT_FAILED = Symbol('mirror-checkpoint-failed');
async function writeSnapshotNow(state, options = {}) {
  // Upload bodies registered for this write (checkpointBodyFetch.js).
  const bodyMarkers = [];
  try {
    const result = await writeSnapshotOnce(state, options, bodyMarkers);
    if (result !== MIRROR_CHECKPOINT_FAILED) return result;
    return await writeSnapshotOnce(state, options, bodyMarkers);
  } finally {
    for (const marker of bodyMarkers) releaseCheckpointBody(marker);
  }
}

async function writeSnapshotOnce(state, {
  snapshotUpdate = null,
  // w33: a conflict retry's bytes are merged with the accepted state HERE,
  // in the same tick as at_seq is taken, so rows applied while the retry was
  // prepared are in the bytes whenever at_seq claims them.
  mergeAcceptedAtStart = false,
  // w33 review B: the coveredSeq the given bytes were encoded at. A write
  // queued behind another (the snapshot chain) runs later; if rows were
  // covered meanwhile, the accepted state is merged in (unknown = merge).
  atSeqAtEncode = undefined,
  // w33: a routine checkpoint gives up (instead of downloading the stored
  // one to rebase) when another screen's recent checkpoint covers it and it
  // is `coverable` (see writeRoutineCheckpoint).
  routine = false,
  coverable = true,
  epoch = null,
  conflictAttempt = 0,
  repairsGap = null,
  gapGeneration = null,
  // What the bytes are known to contain of this device's saved copy, taken
  // when they were encoded (w29, see captureSnapshotOptions). null = unknown:
  // the write is not recorded in the saved copy.
  cleanCoverage: cleanCoverageAtEncode = null,
  // captureSnapshotOptions' bytes, still being encoded by the checkpoint
  // worker (2026-10-06): { update, hex, gzippedLength, stateVector }.
  pendingSnapshot = null,
  // The given bytes are an encoding of acceptedDoc (captureSnapshotOptions).
  fromAccepted = false,
  // 2026-10-07: a bulk import saved by this checkpoint (runBulkFold): the
  // bytes are acceptedDoc plus it, merged where acceptedDoc is encoded (the
  // checkpoint worker); acceptedDoc takes it in once the write is accepted.
  // An update, or a list of them (its parts).
  bulkUpdate = null,
} = {}, bodyMarkers = []) {
  const repairsGapAtStart = repairsGap ?? state.durabilityGap;
  const gapGenerationAtStart = gapGeneration ?? state.durabilityGapGeneration;
  if (!state.supabase) {
    return {
      ok: false,
      permissionDenied: false,
      containsUnacceptedPrefix: repairsGapAtStart,
      error: null,
    };
  }
  let preparedGiven = null;
  if (pendingSnapshot && !snapshotUpdate) {
    try {
      preparedGiven = await pendingSnapshot;
      snapshotUpdate = preparedGiven.update;
    } catch (err) {
      console.warn('[annotationDocSync] checkpoint worker failed; encoding on the main thread', err?.message);
      breakCheckpointMirror(state.checkpointMirror);
      // acceptedDoc only grows: encoded now it holds everything the capture
      // named (epoch, cleanCoverage) and the frontier read in this tick.
      snapshotUpdate = encodeSnapshot(state.acceptedDoc);
      atSeqAtEncode = state.coveredSeq;
    }
  }
  // Capture at_seq AND the edit generation BEFORE encoding (same synchronous
  // tick as encodeSnapshot, no await between). at_seq can then never claim an op
  // not in these bytes; and epochAtStart records exactly which edits these bytes
  // cover, so a stale in-flight snapshot that finishes AFTER a newer edit only
  // advances snapshottedEpoch to what it actually captured — it can't mark the
  // newer edit as saved and suppress the tab-close flush for it.
  // A realtime row can arrive out of order. `lastSeq` is merely the highest
  // observed row, while `coveredSeq` is the highest ordered-read frontier
  // actually folded into this doc. Claiming lastSeq here could make a snapshot
  // skip an unseen delete forever on reopen.
  const atSeq = state.coveredSeq;
  if (snapshotUpdate && atSeqAtEncode !== atSeq) mergeAcceptedAtStart = true;
  // w33: this capture covers every row this screen wrote so far.
  resetOwnCheckpointCounters(state);
  // The app's Supabase client can send the worker's JSON bytes as the
  // p_snapshot text without this thread ever holding the multi-MB string.
  const asJsonBody = useCheckpointJsonBody(state);
  // 2026-10-28: the merge with the accepted state is built by the checkpoint
  // worker from its mirror of acceptedDoc, posted in THIS tick (so exactly
  // acceptedDoc as it is now). On a big drawing the merge here (encode the
  // whole document, apply both into a scratch doc, encode again) froze the
  // page for ~1 s on every conflict retry. No mirror: merged here, as before.
  let mergedInWorker = null;
  if (mergeAcceptedAtStart && snapshotUpdate) {
    mergedInWorker = requestMirrorCheckpoint(
      state.checkpointMirror,
      acceptedVectorForWorker(state),
      { asJsonBody, extraUpdate: snapshotUpdate },
    );
    if (!mergedInWorker) {
      snapshotUpdate = mergeSnapshotUpdates(encodeSnapshot(state.acceptedDoc), snapshotUpdate);
    }
  }
  syncTrace('snapshot-encode-start');
  const epochAtStart = epoch ?? (
    repairsGapAtStart ? state.repairCheckpointEpoch : state.acceptedEditEpoch
  );
  // `epochAtStart` tracks which local edits the bytes cover. Snapshot CAS needs
  // a separate document-wide generation: local edit epochs can repeat across
  // writers (A1 → B1 → A1), which would make a stale base token valid again.
  // Every non-idempotent attempt therefore consumes a value above the latest
  // snapshot generation observed from the backend.
  const snapshotGenerationAtStart = Math.max(
    state.snapshotGeneration,
    state.snapshotBaseWriterEpoch,
  ) + 1;
  // The bytes are acceptedDoc itself (not given bytes, not a repair
  // checkpoint): the worker encodes its mirror of acceptedDoc. The request is
  // posted in THIS tick, after every acceptedDoc update so far, so the bytes
  // are acceptedDoc exactly as it is now (2026-10-06); later edits go into
  // the next checkpoint. No mirror: encoded here, as before.
  const encodesAccepted = !snapshotUpdate && !repairsGapAtStart;
  const withBulk = encodesAccepted && bulkUpdate ? bulkUpdate : null;
  const mirrorCheckpoint = mergedInWorker || (encodesAccepted
    ? requestMirrorCheckpoint(state.checkpointMirror, acceptedVectorForWorker(state), { asJsonBody, extraUpdate: withBulk })
    : null);
  let updateAtStart = snapshotUpdate || (
    repairsGapAtStart ? encodeRepairCheckpoint(state) : (mirrorCheckpoint ? null : encodeSnapshot(state.acceptedDoc))
  );
  // The bytes come from the worker's merge (above).
  if (mergedInWorker) updateAtStart = null;
  if (withBulk && updateAtStart && !mirrorCheckpoint) {
    updateAtStart = mergeCheckpointWithUpdate(updateAtStart, withBulk);
  }
  const coverageAtStart = snapshotUpdate
    ? cleanCoverageAtEncode
    : ((updateAtStart || mirrorCheckpoint) ? cleanCoverage(state) : null);
  if (!updateAtStart && !mirrorCheckpoint) {
    return {
      ok: false,
      permissionDenied: false,
      containsUnacceptedPrefix: repairsGapAtStart,
      error: new Error('no immutable repair checkpoint is available'),
    };
  }
  let hex;
  let hexLength = 0;
  let prepared = null;
  // The worker already prepared the given bytes (not merged since).
  if (preparedGiven && updateAtStart === preparedGiven.update) prepared = preparedGiven;
  if (mirrorCheckpoint) {
    try {
      prepared = await mirrorCheckpoint;
      updateAtStart = prepared.update;
    } catch (err) {
      console.warn('[annotationDocSync] checkpoint worker failed; encoding on the main thread', err?.message);
      breakCheckpointMirror(state.checkpointMirror);
      return MIRROR_CHECKPOINT_FAILED;
    }
  }
  try {
    // gzip + bytea hex (+ the bytes' state vector), in the worker when there
    // is one; same text either way.
    if (!prepared) prepared = await prepareCheckpointUploadOffThread(updateAtStart, { asJsonBody });
    state.lastSnapshotBytes = prepared.gzippedLength;
    hexLength = prepared.hexLength;
    if (prepared.jsonBody && asJsonBody) {
      // p_snapshot is a marker the client's fetch swaps for these bytes.
      hex = registerCheckpointBody(prepared.jsonBody);
      bodyMarkers.push(hex);
    } else {
      hex = prepared.hex ?? (prepared.jsonBody ? JSON.parse(await prepared.jsonBody.text()) : null);
    }
  } catch (err) {
    console.warn('[annotationDocSync] snapshot gzip failed, storing raw', err?.message);
    return {
      ok: false,
      permissionDenied: false,
      containsUnacceptedPrefix: repairsGapAtStart,
      error: toSyncError(err),
    };
  }
  for (let attempt = 1; attempt <= SNAPSHOT_RETRIES; attempt += 1) {
    // 2026-10-07: an import checkpoint is several MB. When this screen
    // already knows the RPC would refuse it (its own row landed, or is on
    // the way, since at_seq was taken), it is not sent: the caller catches
    // up and builds it again.
    if (withBulk && (
      state.coveredSeq !== atSeq
      || (Number(state.pendingAppends) || 0) - (Number(state.bulk?.blocked) || 0) > 0
    )) {
      syncTrace('bulk-fold-skip-send', { atSeq, coveredSeq: state.coveredSeq });
      return {
        ok: false,
        permissionDenied: false,
        stale: true,
        containsUnacceptedPrefix: false,
        error: null,
      };
    }
    try {
      assertOwnSignIn(state);
      let error;
      let accepted = true;
      if (typeof state.supabase.rpc === 'function') {
        let data;
        syncTrace('snapshot-rpc-start', { hexChars: hexLength });
        ({ data, error } = await withCloudRequest(
          state,
          state.supabase.rpc('store_annotation_snapshot', {
            p_document_id: state.documentId,
            p_at_seq: atSeq,
            p_snapshot: hex,
            p_encoding_version: SNAPSHOT_ENC_GZIP,
            p_writer_id: state.writerId,
            p_writer_epoch: snapshotGenerationAtStart,
            p_expected_at_seq: state.snapshotBaseAtSeq,
            p_expected_writer_id: state.snapshotBaseWriterId,
            p_expected_writer_epoch: state.snapshotBaseWriterEpoch,
          }),
          'annotation snapshot write',
          snapshotWriteTimeoutMs(state, hexLength),
        ));
        syncTrace('snapshot-rpc-end', { error: error?.message || null });
        const rpcResult = Array.isArray(data) ? data[0] : data;
        accepted = rpcResult?.accepted ?? rpcResult ?? false;
      } else {
        // Compatibility path for older test doubles/dev backends. The
        // production RPC below performs this check atomically under a
        // per-document advisory lock.
        const { data: current } = await withCloudRequest(
          state,
          state.supabase
            .from('annotation_snapshots')
            .select('at_seq, writer_id, writer_epoch')
            .eq('document_id', state.documentId)
            .maybeSingle(),
          'annotation snapshot CAS read',
        );
        const currentSeq = Number(current?.at_seq);
        const currentEpoch = Number(current?.writer_epoch) || 0;
        const matchesLoadedBase = (
          (Number.isFinite(currentSeq) ? currentSeq : null) === state.snapshotBaseAtSeq
          &&
          (current?.writer_id ?? null) === state.snapshotBaseWriterId
          && currentEpoch === state.snapshotBaseWriterEpoch
        );
        if (
          Number.isFinite(currentSeq)
          && (
            currentSeq !== atSeq
            || !matchesLoadedBase
          )
        ) {
          accepted = false;
        }
        if (accepted) {
          ({ error } = await withCloudRequest(
            state,
            state.supabase
              .from('annotation_snapshots')
              .upsert({
                document_id: state.documentId,
                at_seq: atSeq,
                snapshot: hex,
                encoding_version: SNAPSHOT_ENC_GZIP,
                writer_id: state.writerId,
                writer_epoch: snapshotGenerationAtStart,
                base_at_seq: state.snapshotBaseAtSeq,
                base_writer_id: state.snapshotBaseWriterId,
                base_writer_epoch: state.snapshotBaseWriterEpoch,
                updated_at: new Date().toISOString(),
              }, { onConflict: 'document_id' }),
            'annotation snapshot write',
          ));
        }
      }
      if (!error && accepted) {
        // w35 review B: a checkpoint encoded before the store compaction's
        // rows were accepted does not stand for them (its reset of the owed
        // flags at encode would otherwise drop the compaction's checkpoint
        // for good): still owed, and due.
        // Only while a compaction row is still on its way: one that ended
        // refused or in error never will be accepted, and re-arming for it
        // would upload a checkpoint every few seconds for good (w35 pass C).
        const compactionRowPending = Boolean(state.compactionCheckpointEpoch) && [...state.appendRecords.values()].some((record) => (
          !TERMINAL_RECORD_STATUSES.has(record?.status)
          && (Number(record?.editEpoch) || 0) <= state.compactionCheckpointEpoch
        ));
        if (
          !state.compactionCheckpointEpoch
          || (Number(epochAtStart) || 0) >= state.compactionCheckpointEpoch
          || !compactionRowPending
        ) {
          state.checkpointMustWrite = false;
          state.compactionCheckpointEpoch = 0;
        } else if (state.checkpointMustWrite) {
          // Written once this screen is quiet (the compaction row's own ack
          // may already have come and gone); the idle rule is the backstop.
          state.checkpointDue = true;
          if (!state.destroyed && !state.durabilityGap) scheduleDueCheckpoint(state);
        }
        // Only advance the captured generation — never regress it — so a stale
        // snapshot completing late can't clear a newer edit's dirty state.
        if (epochAtStart > state.snapshottedEpoch) state.snapshottedEpoch = epochAtStart;
        if (atSeq > state.replayFromSeq) state.replayFromSeq = atSeq;
        state.snapshotBaseAtSeq = atSeq;
        state.snapshotBaseWriterId = state.writerId;
        state.snapshotBaseWriterEpoch = snapshotGenerationAtStart;
        state.snapshotGeneration = Math.max(
          state.snapshotGeneration,
          snapshotGenerationAtStart,
        );
        const repairedGap = (
          repairsGapAtStart
          && state.durabilityGap
          && state.durabilityGapGeneration === gapGenerationAtStart
        );
        if (repairedGap) {
          state.durabilityGap = false;
          clearGapRepairTimer(state);
          clearRepairCheckpoint(state);
        }
        // Bytes encoded from acceptedDoc (or its mirror), possibly merged with
        // a later encoding of it, are already in it: applying them back
        // decoded the whole document for nothing (~0.1-0.5 s on Package 2).
        // Repair or rebased bytes may hold more: applied.
        if (!encodesAccepted && !(fromAccepted && !repairsGapAtStart)) applyAcceptedUpdate(state, updateAtStart);
        // Only the import is new to acceptedDoc (the rest is its own encoding).
        else if (withBulk) {
          for (const part of Array.isArray(withBulk) ? withBulk : [withBulk]) applyAcceptedUpdate(state, part);
        }
        state.acceptedEditEpoch = Math.max(state.acceptedEditEpoch, epochAtStart || 0);
        await settleSnapshotCoveredRecords(state, updateAtStart, epochAtStart, prepared?.stateVector || null);
        await recordWrittenSnapshotInCleanState(state, updateAtStart, coverageAtStart, {
          atSeq,
          writerId: state.writerId,
          writerEpoch: snapshotGenerationAtStart,
        }, {
          // The worker's own encoding, used for nothing after this: moved
          // back to the worker for the save instead of copied.
          transferUpdate: Boolean(prepared?.update) && prepared.update === updateAtStart,
        });
        void queueEraseOutboxDrain(state);
        if (repairedGap && state.pendingAppends === 0 && state.appendRecords.size > 0) {
          scheduleOutboxReplay(state);
        }
        return {
          ok: true,
          permissionDenied: false,
          repairedGap,
          containsUnacceptedPrefix: repairsGapAtStart,
          error: null,
        };
      }
      if (!error && !accepted) {
        if (conflictAttempt >= SNAPSHOT_RETRIES - 1) {
          return {
            ok: false,
            permissionDenied: false,
            stale: true,
            containsUnacceptedPrefix: repairsGapAtStart,
            error: null,
          };
        }
        try {
          const rebasedUpdate = await rebaseAfterSnapshotConflict(state, updateAtStart, { routine: routine && !repairsGapAtStart, coverable });
          if (rebasedUpdate === ROUTINE_CHECKPOINT_COVERED) {
            return { ok: false, permissionDenied: false, stale: true, covered: true, containsUnacceptedPrefix: repairsGapAtStart, error: null };
          }
          return writeSnapshotNow(state, {
            snapshotUpdate: rebasedUpdate,
            mergeAcceptedAtStart: true,
            routine,
            coverable,
            epoch: epochAtStart,
            conflictAttempt: conflictAttempt + 1,
            repairsGap: repairsGapAtStart,
            gapGeneration: gapGenerationAtStart,
            // The rebased bytes contain the original bytes (w29).
            cleanCoverage: coverageAtStart,
          });
        } catch (refreshError) {
          return {
            ok: false,
            permissionDenied: false,
            stale: true,
            containsUnacceptedPrefix: repairsGapAtStart,
            error: toSyncError(refreshError, 'snapshot conflict refresh failed'),
          };
        }
      }
      if (isPermissionDenied(error)) {
        return {
          ok: false,
          permissionDenied: true,
          containsUnacceptedPrefix: repairsGapAtStart,
          error: toSyncError(error, 'snapshot permission denied'),
        };
      }
      if (isSnapshotConflict(error)) {
        if (conflictAttempt >= SNAPSHOT_RETRIES - 1) {
          return {
            ok: false,
            permissionDenied: false,
            stale: true,
            containsUnacceptedPrefix: repairsGapAtStart,
            error: toSyncError(error, 'snapshot conflict'),
          };
        }
        const rebasedUpdate = await rebaseAfterSnapshotConflict(state, updateAtStart, { routine: routine && !repairsGapAtStart, coverable });
        if (rebasedUpdate === ROUTINE_CHECKPOINT_COVERED) {
          return { ok: false, permissionDenied: false, stale: true, covered: true, containsUnacceptedPrefix: repairsGapAtStart, error: null };
        }
        return writeSnapshotNow(state, {
          snapshotUpdate: rebasedUpdate,
          mergeAcceptedAtStart: true,
          routine,
          coverable,
          epoch: epochAtStart,
          conflictAttempt: conflictAttempt + 1,
          repairsGap: repairsGapAtStart,
          gapGeneration: gapGenerationAtStart,
          // The rebased bytes contain the original bytes (w29).
          cleanCoverage: coverageAtStart,
        });
      }
      console.warn(`[annotationDocSync] snapshot write failed (attempt ${attempt})`, error.message);
    } catch (err) {
      if (isPermissionDenied(err)) {
        return {
          ok: false,
          permissionDenied: true,
          containsUnacceptedPrefix: repairsGapAtStart,
          error: toSyncError(err, 'snapshot permission denied'),
        };
      }
      if (isSnapshotConflict(err)) {
        if (conflictAttempt >= SNAPSHOT_RETRIES - 1) {
          return {
            ok: false,
            permissionDenied: false,
            stale: true,
            containsUnacceptedPrefix: repairsGapAtStart,
            error: toSyncError(err, 'snapshot conflict'),
          };
        }
        try {
          const rebasedUpdate = await rebaseAfterSnapshotConflict(state, updateAtStart, { routine: routine && !repairsGapAtStart, coverable });
          if (rebasedUpdate === ROUTINE_CHECKPOINT_COVERED) {
            return { ok: false, permissionDenied: false, stale: true, covered: true, containsUnacceptedPrefix: repairsGapAtStart, error: null };
          }
          return writeSnapshotNow(state, {
            snapshotUpdate: rebasedUpdate,
            mergeAcceptedAtStart: true,
            routine,
            coverable,
            epoch: epochAtStart,
            conflictAttempt: conflictAttempt + 1,
            repairsGap: repairsGapAtStart,
            gapGeneration: gapGenerationAtStart,
            // The rebased bytes contain the original bytes (w29).
            cleanCoverage: coverageAtStart,
          });
        } catch (refreshError) {
          return {
            ok: false,
            permissionDenied: false,
            stale: true,
            containsUnacceptedPrefix: repairsGapAtStart,
            error: toSyncError(refreshError, 'snapshot conflict refresh failed'),
          };
        }
      }
      console.warn(`[annotationDocSync] snapshot threw (attempt ${attempt})`, err?.message);
    }
    if (attempt < SNAPSHOT_RETRIES) {
      const delayMs = Math.max(0, Number(state.snapshotRetryDelayMs) || 0) * attempt;
      if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  return {
    ok: false,
    permissionDenied: false,
    containsUnacceptedPrefix: repairsGapAtStart,
    error: null,
  };
}

// Some company networks let the app through but not live updates. The channel
// then never answers: the document said "Saving..." for half a minute after
// every change, with all of it saved, and other people's marks never came in
// (KAL-1053). So after this long the log is read the ordinary way, and again
// every LIVE_BLOCKED_READ_MS until live updates get through.
const LIVE_JOIN_PATIENCE_MS = 4_000;
const LIVE_BLOCKED_READ_MS = 20_000;

function armReadWithoutLive(state, waitMs = state.liveJoinPatienceMs) {
  clearTimeout(state.withoutLiveTimer);
  state.withoutLiveTimer = setTimeout(() => {
    state.withoutLiveTimer = null;
    void readWithoutLive(state);
  }, waitMs);
  state.withoutLiveTimer?.unref?.();
}

// Is anything in the log that this screen has not taken in? One small read.
async function logHasNewRows(state) {
  const { data, error } = await withCloudRequest(state, state.supabase
    .from('annotation_updates')
    .select('seq')
    .eq('document_id', state.documentId)
    .gt('seq', Number(state.coveredSeq) || 0)
    .order('seq', { ascending: true })
    .limit(1), 'new rows check');
  if (error) throw error;
  return (data || []).length > 0;
}

async function readWithoutLive(state) {
  const waiting = () => !state.destroyed && !state.closePromise && !state.realtimeSubscribed
    && !state.liveRefused && state.realtimePhase === 'connecting';
  if (!waiting()) return;
  const offline = globalThis.navigator?.onLine === false;
  if (offline || globalThis.document?.visibilityState === 'hidden') {
    if (offline) lostWithoutLive(state);
    armReadWithoutLive(state);
    return;
  }
  let caughtUp = false;
  try {
    caughtUp = (state.caughtUpWithoutLive && !(await logHasNewRows(state)))
      || await catchUpTail(state, { countsAsReconnect: false });
  } catch (error) {
    console.warn('[annotationDocSync] read without live updates failed', error?.message);
  }
  if (!waiting()) return;
  if (!caughtUp) {
    lostWithoutLive(state);
  } else {
    const first = !state.caughtUpWithoutLive;
    state.caughtUpWithoutLive = true;
    // Only the lost channel is healed by this, never a failed save.
    if (!state.syncHealthy && !state.durabilityGap && /^realtime /.test(state.lastSyncError || '')) markSyncHealth(state, true);
    if (first) notifySyncStatus(state);
  }
  armReadWithoutLive(state, state.liveBlockedReadMs);
}

function lostWithoutLive(state) {
  if (!state.caughtUpWithoutLive) return;
  state.caughtUpWithoutLive = false;
  markSyncHealth(state, false, new Error('realtime away and the log could not be read'));
}

function subscribeRealtime(state) {
  acquireLiveChannel(state);
  armReadWithoutLive(state);
  state.stopRowNotes = listenToRowNotes(state.supabase, {
    scope: 'document',
    id: state.documentId,
    tables: ['annotation_updates'],
    onNote: ({ rows }) => hearNewCloudRows(state, rows),
    onStatus: (status, error) => {
      // Fires on the initial join AND after every reconnect re-join. Each time,
      // sweep the log for ops that landed while we weren't listening.
      if (status === 'SUBSCRIBED') {
        if (state.livePreview && (!state.liveBus || state.liveBus.isClosed?.())) {
          state.liveBus = null;
          acquireLiveChannel(state);
        }
        clearRealtimeCatchupRetry(state);
        clearTimeout(state.withoutLiveTimer);
        state.withoutLiveTimer = null;
        state.caughtUpWithoutLive = false;
        state.liveRefused = false;
        state.realtimeSubscribed = true;
        const catchupGeneration = ++state.realtimeCatchupGeneration;
        return runRealtimeCatchup(state, catchupGeneration);
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        // Invalidate any catch-up that started under the channel we just lost.
        // Otherwise its delayed success can race this callback and turn the
        // status green even though Realtime is still offline.
        clearRealtimeCatchupRetry(state);
        state.realtimeSubscribed = false;
        state.realtimeCatchupGeneration += 1;
        state.realtimePhase = 'connecting';
        // Shut by the server (no more access, a sign-in that ended) is not a
        // network without live updates: that one stays red until it is let in.
        state.liveRefused = status === 'CLOSED' || isRefused(error);
        if (state.caughtUpWithoutLive && !state.liveRefused) return;
        state.caughtUpWithoutLive = false;
        markSyncHealth(state, false, new Error(`realtime ${String(status).toLowerCase()}`));
        if (!state.liveRefused && !state.withoutLiveTimer) armReadWithoutLive(state);
      }
    },
  });
}

// The database says which rows of the log are new, not what is in them (KAL-985,
// rowNotes.js), so they are read here. Rows that arrive together are one read.
// Seqs are gapless per document and commit in order (allocated under the
// document lock), so a read from the lowest new seq on takes in all of them.
const NOTED_ROWS_DELAY_MS = 40;
// While someone else keeps drawing, their edits are already on this screen as
// live previews, so the rows behind them are read together at this pace.
const NOTED_ROWS_GAP_MS = 400;
// This screen's own row is settled by its append. Only if that answer never
// came is the row read back.
const OWN_ROW_SETTLE_MS = 1_000;

function hearNewCloudRows(state, rows) {
  if (state.destroyed) return;
  for (const row of rows) {
    const seq = Number(row?.seq);
    if (!Number.isFinite(seq)) continue;
    const own = row.client_id === state.writerId;
    syncTrace('rt-recv', { seq, writer: row.client_id, clientSeq: Number(row.client_seq), own });
    if (!own) {
      scheduleNotedRowsRead(state, seq);
      continue;
    }
    setTimeout(() => {
      const waiting = [...state.appendRecords.values()]
        .some((record) => record.writerId === state.writerId && Number(record.clientSeq) === Number(row.client_seq));
      if (waiting) scheduleNotedRowsRead(state, seq);
    }, OWN_ROW_SETTLE_MS)?.unref?.();
  }
}

function scheduleNotedRowsRead(state, seq) {
  if (state.destroyed || seq <= (Number(state.coveredSeq) || 0)) return;
  const [readFrom, readTo] = state.notedReadRange || [];
  if (seq >= readFrom && seq <= readTo) return;
  state.notedFromSeq = state.notedFromSeq == null ? seq : Math.min(state.notedFromSeq, seq);
  state.notedToSeq = Math.max(Number(state.notedToSeq) || 0, seq);
  armNotedRowsRead(state);
}

function armNotedRowsRead(state) {
  if (state.notedRowsTimer) return;
  const wait = Math.max(NOTED_ROWS_DELAY_MS, state.notedReadAt + NOTED_ROWS_GAP_MS - Date.now());
  state.notedRowsTimer = setTimeout(() => {
    state.notedRowsTimer = null;
    if (state.destroyed) return;
    // A catch-up under way may take these rows in; what it leaves is read after it.
    if ((Number(state.catchupPending) || 0) > 0) {
      void state.catchupChain.then(() => armNotedRowsRead(state));
      return;
    }
    void readNotedRows(state);
  }, Math.min(wait, NOTED_ROWS_GAP_MS));
}

function readNotedRows(state) {
  state.notedReadAt = Date.now();
  let from = null;
  state.authoritativeChain = state.authoritativeChain.then(async () => {
    from = state.notedFromSeq;
    const to = state.notedToSeq;
    state.notedFromSeq = null;
    state.notedToSeq = null;
    // A catch-up or a checkpoint can have covered the first rows heard of
    // since; the later ones are still unread (KAL-1050: they were dropped, and
    // a mark stayed missing on this screen until it was opened again).
    const covered = Number(state.coveredSeq) || 0;
    if (state.destroyed || from == null || to <= covered) return;
    from = Math.max(from, covered + 1);
    let changed = false;
    let failure = null;
    const readTo = await readWalRowsAfter(state, from - 1, 'new rows read', async (row) => {
      if (state.destroyed) return;
      // Same-install handles share clientId. Apply matching rows too so one
      // handle cannot miss another handle's delete and later checkpoint stale
      // geometry at that delete's seq. True self-echoes are Yjs no-ops.
      let liveChanged = false;
      try { liveChanged = await applyAuthoritativeCloudRow(state, row); } catch (error) {
        // One bad row does not hold back the rows after it.
        failure = failure || { seq: Number(row.seq), error };
        return;
      }
      syncTrace('applied', { seq: Number(row.seq), liveChanged });
      changed = changed || liveChanged;
      if (Number(row.seq) > state.lastSeq) state.lastSeq = Number(row.seq);
    });
    if (state.destroyed) return;
    state.notedReadRange = [from, readTo];
    // w30: an own echo or an already-previewed row changes nothing on
    // screen; re-rendering a 3,000-mark page for it cost ~150 ms.
    if (changed) notifyChange(state);
    syncTrace('notified', { seq: readTo });
    void queueEraseOutboxDrain(state);
    if (failure) {
      from = failure.seq;
      throw failure.error;
    }
  }).catch((err) => {
    console.warn('[annotationDocSync] remote apply failed', err?.message);
    markSyncHealth(state, false, err);
    // The rows are committed; fetch them (and anything after) by an ordered
    // read rather than waiting for the next reconnect (w26).
    scheduleRealtimeRowRecovery(state, from);
  });
  return state.authoritativeChain;
}

// #1999: if a post-subscribe catch-up read fails transiently while the channel
// stays subscribed, retry with bounded exponential backoff under the same
// channel generation. Cancel on close, teardown, or a newer SUBSCRIBED join.
const REALTIME_CATCHUP_RETRY_BASE_MS = 250;

function clearRealtimeCatchupRetry(state) {
  if (state.realtimeCatchupRetryTimer) clearTimeout(state.realtimeCatchupRetryTimer);
  state.realtimeCatchupRetryTimer = null;
  state.realtimeCatchupRetryAttempt = 0;
}

function scheduleRealtimeCatchupRetry(state, catchupGeneration) {
  if (
    state.destroyed
    || state.closePromise
    || !state.realtimeSubscribed
    || catchupGeneration !== state.realtimeCatchupGeneration
    || state.realtimeCatchupRetryTimer
  ) return;
  const attempt = Number(state.realtimeCatchupRetryAttempt) || 0;
  const delayMs = Math.min(
    GAP_REPAIR_RETRY_MAX_MS,
    REALTIME_CATCHUP_RETRY_BASE_MS * (2 ** Math.min(attempt, 7)),
  );
  state.realtimeCatchupRetryAttempt = attempt + 1;
  state.realtimeCatchupRetryTimer = setTimeout(() => {
    state.realtimeCatchupRetryTimer = null;
    if (
      state.destroyed
      || state.closePromise
      || !state.realtimeSubscribed
      || catchupGeneration !== state.realtimeCatchupGeneration
    ) return;
    void runRealtimeCatchup(state, catchupGeneration);
  }, delayMs);
}

function runRealtimeCatchup(state, catchupGeneration) {
  if (
    state.destroyed
    || state.closePromise
    || !state.realtimeSubscribed
    || catchupGeneration !== state.realtimeCatchupGeneration
  ) return Promise.resolve();
  state.realtimePhase = 'catching-up';
  notifySyncStatus(state);
  return catchUpTail(state).then(async (caughtUp) => {
    if (state.destroyed || state.closePromise || catchupGeneration !== state.realtimeCatchupGeneration) return;
    if (!caughtUp) {
      state.realtimePhase = 'connecting';
      markSyncHealth(state, false, new Error('realtime catch-up failed'));
      scheduleRealtimeCatchupRetry(state, catchupGeneration);
      return;
    }
    clearRealtimeCatchupRetry(state);
    // Keep the reconnect lifecycle open through repair. A catch-up that
    // found every remote row is not complete while a known local WAL gap
    // is still awaiting its authoritative checkpoint (or rollback).
    const hadDurabilityGap = state.durabilityGap;
    if (hadDurabilityGap) {
      const result = await writeSnapshot(state, captureSnapshotOptions(state));
      await finalizeSnapshotResult(state, result);
    }
    if (state.destroyed || state.closePromise || catchupGeneration !== state.realtimeCatchupGeneration) return;
    state.realtimePhase = 'ready';
    // Gap finalization owns health: success repairs it; denial/failure
    // must stay red. A plain catch-up can safely recover transport health.
    if (!hadDurabilityGap) markSyncHealth(state, true);
    notifySyncStatus(state);
    // Back online: anything only a snapshot carried goes out live now.
    scheduleLiveResend(state);
  });
}

/** Kick off an immediate retry for any active doc waiting on catch-up backoff (e.g. on wake/online). */
export function retryPendingRealtimeCatchups(documentId = null) {
  const groups = documentId
    ? [ACTIVE_STATES.get(documentId) || []]
    : [...ACTIVE_STATES.values()];
  for (const activeStates of groups) {
    for (const state of activeStates) {
      if (
        state.destroyed
        || state.closePromise
        || !state.realtimeSubscribed
        || state.realtimePhase === 'ready'
        || !state.realtimeCatchupRetryTimer
      ) continue;
      const catchupGeneration = state.realtimeCatchupGeneration;
      clearRealtimeCatchupRetry(state);
      void runRealtimeCatchup(state, catchupGeneration);
    }
  }
}

setRealtimeCatchupRetry(retryPendingRealtimeCatchups);

// A new row that could not be read or applied is
// read back from the log, from THAT row on — not the whole tail from the
// snapshot baseline (w26 review). Coalesced: a burst of bad rows is one read
// from the lowest missing seq. Skipped while a reconnect catch-up is running
// or queued (it reads those rows anyway). coveredSeq is not touched: this read
// does not prove the rows below it. Health stays red until it succeeds; after
// REALTIME_ROW_RECOVERY_MAX_ATTEMPTS failures it stays red and the next
// reconnect catch-up retries.
const REALTIME_ROW_RECOVERY_DELAY_MS = 250;
const REALTIME_ROW_RECOVERY_MAX_ATTEMPTS = 6;
function scheduleRealtimeRowRecovery(state, seq = null) {
  if (state.destroyed) return;
  const missing = Number(seq);
  if (Number.isFinite(missing)) {
    state.realtimeRowRecoveryFromSeq = state.realtimeRowRecoveryFromSeq == null
      ? missing
      : Math.min(state.realtimeRowRecoveryFromSeq, missing);
  } else if (state.realtimeRowRecoveryFromSeq == null) {
    state.realtimeRowRecoveryFromSeq = state.coveredSeq + 1;
  }
  if (state.realtimeRowRecoveryTimer) return;
  const attempt = Number(state.realtimeRowRecoveryAttempt) || 0;
  const delayMs = Math.min(
    GAP_REPAIR_RETRY_MAX_MS,
    REALTIME_ROW_RECOVERY_DELAY_MS * (2 ** attempt),
  );
  state.realtimeRowRecoveryTimer = setTimeout(() => {
    state.realtimeRowRecoveryTimer = null;
    void runRealtimeRowRecovery(state);
  }, delayMs);
}

async function runRealtimeRowRecovery(state) {
  if (state.destroyed || state.realtimeRowRecoveryFromSeq == null) return;
  if ((Number(state.catchupPending) || 0) > 0) {
    // The reconnect catch-up covers these rows; it owns health from here.
    state.realtimeRowRecoveryFromSeq = null;
    state.realtimeRowRecoveryAttempt = 0;
    return;
  }
  const fromSeq = state.realtimeRowRecoveryFromSeq;
  state.realtimeRowRecoveryFromSeq = null;
  let applied = 0;
  let ok = true;
  const recovery = state.authoritativeChain.then(async () => {
    if (state.destroyed) return;
    await readWalRowsAfter(state, fromSeq - 1, 'realtime row recovery read', async (row) => {
      if (state.destroyed) return;
      await applyAuthoritativeCloudRow(state, row);
      applied += 1;
      if (Number(row.seq) > state.lastSeq) state.lastSeq = Number(row.seq);
    });
  }).catch((error) => {
    ok = false;
    console.warn('[annotationDocSync] realtime row recovery failed', error?.message);
  });
  state.authoritativeChain = recovery;
  await recovery;
  if (state.destroyed) return;
  if (applied > 0) {
    notifyChange(state);
    void queueEraseOutboxDrain(state);
  }
  if (ok) {
    state.realtimeRowRecoveryAttempt = 0;
    if (!state.durabilityGap && state.realtimeRowRecoveryFromSeq == null) {
      markSyncHealth(state, true);
    }
    return;
  }
  state.realtimeRowRecoveryAttempt = (Number(state.realtimeRowRecoveryAttempt) || 0) + 1;
  markSyncHealth(state, false, new Error('a realtime row could not be read from the log'));
  if (state.realtimeRowRecoveryAttempt >= REALTIME_ROW_RECOVERY_MAX_ATTEMPTS) {
    // Give up for now (stay red); the next SUBSCRIBED catch-up retries.
    state.realtimeRowRecoveryAttempt = 0;
    return;
  }
  scheduleRealtimeRowRecovery(state, fromSeq);
}

// ---------------------------------------------------------------------------
// w30 live previews: other screens' new marks, shown before their WAL row
// ---------------------------------------------------------------------------
//
// Why an overlay and not the Y.Doc: bytes that reach the live doc become
// something this screen's own edits can build on (a move, a delete, a repair),
// and those edits would then depend on data the log may never accept (a
// refused or forged broadcast): stuck for every other screen. So a preview is
// decoded in a throwaway doc and kept beside the document, display only. Only
// brand-new marks qualify (an update that needs nothing it does not carry);
// an edit to an existing mark arrives through its WAL row as before.

function livePreviewKey(writerId, clientSeq) {
  return `${writerId}\u0000${clientSeq}`;
}

function rememberBounded(set, key) {
  set.delete(key);
  set.add(key);
  if (set.size > LIVE_PREVIEW_KEYS_MAX) set.delete(set.values().next().value);
}

function acquireLiveChannel(state) {
  if (!state.livePreview || state.liveBus || state.liveBusAcquiring) return;
  state.liveBusAcquiring = true;
  acquireLiveBus(
    state.supabase,
    state.documentId,
    (payload) => onLivePreviewMessage(state, payload),
    { isPrivate: state.livePreviewPrivate },
  )
    .then((bus) => {
      if (!bus) return;
      if (state.destroyed || state.closePromise || state.liveBus) bus.release();
      else {
        state.liveBus = bus;
        // w32: this screen's in-progress pen strokes go out on the same
        // channel (annotationLiveStrokes.js; SVGAnnotationLayer sends).
        state.unregisterLiveStrokeSink?.();
        state.unregisterLiveStrokeSink = setLiveStrokeSink({
          documentId: state.documentId,
          writerId: state.writerId,
          send: (payload) => (
            state.liveBus === bus
            && !state.destroyed
            && !state.closePromise
            && !(state.permissionRejectedCutoff > 0)
            && bus.send(payload)
          ),
        });
        // KAL-399: where this screen points goes out on the same channel
        // (annotationLiveCursors.js; useLiveCursorBroadcast sends). Display
        // only, so a read-only screen sends it too (the channel's own
        // policy decides who may).
        state.unregisterLiveCursorSink?.();
        state.unregisterLiveCursorSink = setLiveCursorSink({
          documentId: state.documentId,
          writerId: state.writerId,
          send: (payload) => (
            state.liveBus === bus
            && !state.destroyed
            && !state.closePromise
            && bus.send(payload)
          ),
        });
        // Spotlight (Nightly): the presenter's view and who follows it go
        // out on the same channel (annotationSpotlight.js).
        state.unregisterSpotlightSink?.();
        state.unregisterSpotlightSink = setSpotlightSink({
          documentId: state.documentId,
          writerId: state.writerId,
          send: (payload) => (
            state.liveBus === bus
            && !state.destroyed
            && !state.closePromise
            && bus.send(payload)
          ),
        });
      }
    })
    .catch((error) => {
      console.warn('[annotationDocSync] live channel unavailable; edits arrive through the log only', error?.message);
    })
    .finally(() => { state.liveBusAcquiring = false; });
}

// One screen update per frame however many live messages or rows arrive in
// it (review B: a peer editing at the send rate made every receiver re-read
// the whole document per message).
function notifyLivePreviewListeners(state) {
  if (state.livePreviewNotifyScheduled) return;
  state.livePreviewNotifyScheduled = true;
  const run = () => {
    state.livePreviewNotifyScheduled = false;
    if (state.destroyed) return;
    for (const cb of state.livePreviewListeners) {
      try { cb(); } catch (error) {
        console.warn('[annotationDocSync] live preview listener threw', error?.message);
      }
    }
  };
  if (typeof requestAnimationFrame === 'function'
    && typeof document !== 'undefined' && document.visibilityState !== 'hidden') {
    requestAnimationFrame(run);
  } else {
    setTimeout(run, 0);
  }
}

// Which marks a local transaction changed as the screen sees them: mark
// keys (rootLevel = the mark's entry itself was set, i.e. created or
// replaced whole) and eraser lanes (by the mark they belong to).
function liveTouchedMarks(state, transaction) {
  if (!transaction?.changed) return null;
  const marksMap = getAnnotationsMap(state.doc);
  const eraserMap = getEraserOpsMap(state.doc);
  const roots = DURABLE_MAP_NAMES.map((name) => state.doc.getMap(name));
  const changed = rootKeysChangedByTransaction(transaction, roots);
  const markKeys = new Set();
  const laneMarkKeys = new Set();
  // w53: Survey Markers and the spaces list the transaction changed.
  const surveyMarkersMap = getSurveyMarkersMap(state.doc);
  const surveyMarkerPartsMap = getSurveyMarkerPartsMap(state.doc);
  const metaMap = state.doc.getMap(META_MAP);
  const surveyMarkerKeys = new Set();
  let spacesChanged = false;
  let otherRoots = false;
  for (const [root, keys] of changed) {
    if (keys.has(null)) return null; // unknown: skip the fast lane
    if (root === surveyMarkersMap) {
      for (const key of keys) surveyMarkerKeys.add(String(key));
      otherRoots = true;
    } else if (root === surveyMarkerPartsMap) {
      for (const key of keys) {
        const markerId = markerIdFromPartKey(String(key));
        if (markerId != null) surveyMarkerKeys.add(markerId);
      }
      otherRoots = true;
    } else if (root === metaMap) {
      if (metaKeyChanged(keys, LIVE_SPACES_META_KEY)) spacesChanged = true;
      otherRoots = true;
    } else if (root === marksMap) {
      for (const key of keys) markKeys.add(String(key));
    } else if (root === eraserMap) {
      for (const laneKey of keys) {
        const text = String(laneKey);
        const lane = eraserMap.get(text);
        const separator = text.indexOf('\u0000');
        const storageKey = lane?.storageKey != null
          ? String(lane.storageKey)
          : (separator >= 0 ? text.slice(separator + 1) : null);
        if (storageKey) laneMarkKeys.add(storageKey);
      }
    } else if (keys.size > 0) {
      otherRoots = true;
    }
  }
  const rootLevel = transaction.changed.get(marksMap) || new Set();
  return { markKeys, laneMarkKeys, otherRoots, rootLevel, surveyMarkerKeys, spacesChanged };
}

// The document-level meta key the spaces list is stored under
// (useAnnotationDoc SPACES_KEY).
const LIVE_SPACES_META_KEY = 'spaces';

// w53: Survey Markers and spaces changed by this edit, as the store now
// holds them, to the same channel (display only on the receivers).
function sendLiveMarkerUpdate(state, record, touched) {
  const bus = state.liveBus;
  if (!bus) return;
  const markers = new Map();
  if (touched.surveyMarkerKeys.size > 0) {
    const map = getSurveyMarkersMap(state.doc);
    for (const key of touched.surveyMarkerKeys) {
      markers.set(key, readSurveyMarkerValue(map.get(key), state.doc, key));
    }
  }
  let spaces;
  if (touched.spacesChanged) {
    const value = getMetaValue(state.doc, LIVE_SPACES_META_KEY);
    if (Array.isArray(value)) spaces = value;
  }
  const payload = buildLiveMarkerPayload({
    writerId: state.writerId,
    clientSeq: record.clientSeq,
    markers,
    spaces,
  });
  if (!payload) return;
  if (!takeLiveToken(state)) return;
  if (bus.send(payload)) {
    syncTrace('live-marker-sent', {
      writer: state.writerId,
      clientSeq: record.clientSeq,
      markers: markers.size,
      spaces: Boolean(payload.sp),
    });
  }
}

function takeLiveToken(state) {
  const now = Date.now();
  state.livePreviewTokens = Math.min(
    LIVE_PREVIEW_BURST,
    state.livePreviewTokens
      + ((now - (state.livePreviewTokensAt || now)) * LIVE_PREVIEW_RATE_PER_SEC) / 1000,
  );
  state.livePreviewTokensAt = now;
  if (state.livePreviewTokens < 1) return false;
  state.livePreviewTokens -= 1;
  return true;
}

// Sender: one message per small local edit, keyed by its WAL row's
// idempotency key (writer id + client_seq).
//   * a brand-new mark (the update only adds whole marks): v1, the exact
//     bytes its WAL row will carry (w30);
//   * anything else that changes what a mark looks like (a field edit, an
//     eraser lane, a delete): v2, what the screen shows for each such mark
//     (w32, annotationLiveOverlay.js).
function sendLiveUpdate(state, record, transaction) {
  const bus = state.liveBus;
  if (!bus || !record?.update || state.closePromise || state.destroyed) return;
  if (state.liveSendSuppressed) return; // the store compaction (w35)
  // After a refusal this screen's edits are likely refused again: never show
  // other screens something the log will not take.
  if (state.permissionRejectedCutoff > 0) return;
  const touched = liveTouchedMarks(state, transaction);
  if (!touched) return;
  if (touched.surveyMarkerKeys.size > 0 || touched.spacesChanged) {
    dropLiveMarkerOverlaysForLocalWrite(state, touched);
    sendLiveMarkerUpdate(state, record, touched);
  }
  if (touched.markKeys.size === 0 && touched.laneMarkKeys.size === 0) return; // nothing drawn changed
  let pureAddition = false;
  try {
    pureAddition = Y.decodeUpdate(record.update).ds.clients.size === 0;
  } catch {
    return;
  }
  const onlyNewMarks = pureAddition
    && !touched.otherRoots
    && touched.laneMarkKeys.size === 0
    && [...touched.markKeys].every((key) => touched.rootLevel.has(key));
  if (onlyNewMarks) {
    if (record.update.length > LIVE_PREVIEW_MAX_BYTES) return;
    if (!takeLiveToken(state)) return;
    const sent = bus.send({
      v: 1,
      w: state.writerId,
      s: record.clientSeq,
      u: bytesToBase64(record.update),
    });
    if (sent) {
      syncTrace('preview-sent', {
        writer: state.writerId,
        clientSeq: record.clientSeq,
        bytes: record.update.length,
      });
    }
    return;
  }
  const keys = new Set([...touched.markKeys, ...touched.laneMarkKeys]);
  if (keys.size > LIVE_EDIT_MAX_ENTRIES) return; // a bulk edit: the row only
  let built = null;
  let materialized = null;
  try {
    materialized = materializeAnnotationKeys(state.doc, keys);
    // Only the changed fields, and only against what this screen broadcast
    // for that mark in its IMMEDIATELY previous message (receivers apply the
    // patch onto that message's object; verify pass: never onto their own,
    // possibly different, copy). Anything else: the whole mark.
    built = buildLiveEditEntries(materialized, {
      baseOf: (key) => {
        const previous = state.liveSentObjects.get(key);
        if (!previous || previous.seq !== record.clientSeq - 1) return null;
        // A whole copy at least every 8 messages / 500 ms per mark, so one
        // lost message never ends live display of that mark for long.
        if (previous.sinceFull >= LIVE_EDIT_FULL_EVERY - 1 || Date.now() - previous.fullAt >= LIVE_EDIT_FULL_MS) return null;
        return previous.object;
      },
    });
  } catch (error) {
    console.warn('[annotationDocSync] live edit not sent', error?.message);
    return;
  }
  if (!built) return;
  if (!takeLiveToken(state)) return;
  const sent = bus.send({
    v: LIVE_EDIT_VERSION,
    w: state.writerId,
    s: record.clientSeq,
    e: built.entries,
  });
  if (sent) {
    // Only marks this message actually carried (verify pass 2).
    const now = Date.now();
    for (const entry of built.entries) {
      const value = materialized.get(entry.k);
      const previous = state.liveSentObjects.get(entry.k);
      state.liveSentObjects.delete(entry.k);
      if (!value?.object) continue;
      const full = entry.o !== undefined;
      state.liveSentObjects.set(entry.k, {
        object: value.object,
        seq: record.clientSeq,
        fullAt: full ? now : (previous?.fullAt ?? now),
        sinceFull: full ? 0 : (previous?.sinceFull ?? 0) + 1,
      });
    }
    while (state.liveSentObjects.size > 500) {
      state.liveSentObjects.delete(state.liveSentObjects.keys().next().value);
    }
    syncTrace('live-edit-sent', {
      writer: state.writerId,
      clientSeq: record.clientSeq,
      marks: built.entries.length,
      bytes: built.bytes,
    });
  }
}

function livePreviewReceiveAllowed(state, writerId) {
  const second = Math.floor(Date.now() / 1000);
  const entry = state.livePreviewReceiveCounts.get(writerId);
  if (!entry || entry.second !== second) {
    state.livePreviewReceiveCounts.set(writerId, { second, count: 1 });
    if (state.livePreviewReceiveCounts.size > 64) {
      state.livePreviewReceiveCounts.delete(state.livePreviewReceiveCounts.keys().next().value);
    }
    return true;
  }
  entry.count += 1;
  return entry.count <= LIVE_PREVIEW_RECEIVE_PER_SEC;
}

// Decode a broadcast into the marks it adds, in a throwaway doc. null unless
// it is self-contained (nothing pending), deletes nothing, touches only the
// marks map, and every mark it adds is new to this screen's document.
function decodeLivePreview(state, update) {
  const decoded = Y.decodeUpdate(update);
  if (decoded.ds.clients.size > 0 || decoded.structs.length === 0) return null;
  // Self-contained: every struct it points at (left/right neighbour, parent)
  // is one of its own. A new mark qualifies; an edit of an existing one
  // points into the document and waits for its row.
  const ranges = updateClockRanges(update);
  for (const struct of decoded.structs) {
    for (const reference of [struct.origin, struct.rightOrigin, struct.parent]) {
      if (reference == null || typeof reference !== 'object') continue;
      const range = ranges.get(Number(reference.client));
      const clock = Number(reference.clock);
      if (!range || !(range.start <= clock && clock < range.end)) return null;
    }
  }
  const scratch = createDetachedYDoc(`live-preview:${state.documentId}:${randomClientId()}`);
  try {
    // The sender's earlier edits (lower clocks of its Yjs client) are not
    // needed (checked above), but Yjs integrates a client's structs in clock
    // order: stand in for them with one placeholder (GC) struct per client.
    Y.applyUpdate(scratch, clockPlaceholderUpdate(ranges), HYDRATE_ORIGIN);
    Y.applyUpdate(scratch, update, HYDRATE_ORIGIN);
    if (scratch.store.pendingStructs || scratch.store.pendingDs) return null;
    for (const [name, type] of scratch.share) {
      if (name === ANNOTATIONS_MAP) continue;
      if ((type?._map?.size || 0) > 0 || type?._start) return null;
    }
    const marks = getAnnotationsMap(scratch);
    const keys = [...marks.keys()];
    if (keys.length === 0) return null;
    const live = getAnnotationsMap(state.doc);
    if (keys.some((key) => live.has(key))) return null;
    // Two screens (or a forger) announcing the same new key: first one wins,
    // the row decides (w30 review B).
    for (const other of state.livePreviews.values()) {
      if (keys.some((key) => other.keys.includes(key))) return null;
    }
    const byPage = docToByPage(scratch);
    // Marked so that ANY copy of it (a clone, a cached page list, an Undo
    // snapshot, a re-keyed duplicate) is recognised and never written.
    for (const page of Object.values(byPage)) {
      if (Array.isArray(page?.objects)) {
        page.objects = page.objects.map((object) => ({ ...object, [LIVE_PREVIEW_FLAG]: true }));
      }
    }
    const ids = new Set(keys);
    for (const page of Object.values(byPage)) {
      for (const object of page?.objects || []) {
        const id = extractAnnotationId(object);
        if (id != null) ids.add(String(id));
      }
    }
    return { byPage, keys, ids };
  } finally {
    try { scratch.destroy(); } catch { /* */ }
  }
}

// A Yjs update (v1) holding, per client, one GC struct over clocks
// [0, start): what a fresh doc needs before structs that start later.
function clockPlaceholderUpdate(ranges) {
  const clients = [...ranges.entries()].filter(([, range]) => range.start > 0);
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, clients.length);
  for (const [client, range] of clients) {
    encoding.writeVarUint(encoder, 1);           // one struct
    encoding.writeVarUint(encoder, client);
    encoding.writeVarUint(encoder, 0);           // from clock 0
    encoding.writeUint8(encoder, 0);             // a GC struct
    encoding.writeVarUint(encoder, range.start); // its length
  }
  encoding.writeVarUint(encoder, 0);             // no deletions
  return encoding.toUint8Array(encoder);
}

// Receiver: validate, decode, show. Never touches the doc.
function onLivePreviewMessage(state, payload) {
  if (state.destroyed || state.closePromise || state.deleted) return;
  if (payload?.v === LIVE_EDIT_VERSION) {
    onLiveEditMessage(state, payload);
    return;
  }
  if (payload?.v === LIVE_MARKER_VERSION) {
    onLiveMarkerMessage(state, payload);
    return;
  }
  if (payload?.v === LIVE_STROKE_VERSION) {
    // w32: another screen's stroke while it is being drawn (a ghost line).
    if (typeof payload.w !== 'string' || payload.w === state.writerId) return;
    if (!livePreviewReceiveAllowed(state, payload.w)) return;
    if (getAnnotationsMap(state.doc).has(String(payload.g))) return; // already a mark here
    applyRemoteLiveStroke(state.documentId, payload, { ownWriterId: state.writerId });
    return;
  }
  if (payload?.v === LIVE_CURSOR_VERSION) {
    // KAL-399: where another screen is pointing (its own rate guard).
    applyRemoteLiveCursor(state.documentId, payload, { ownWriterId: state.writerId });
    return;
  }
  if (payload?.v === SPOTLIGHT_VERSION) {
    // Spotlight: someone presenting, following or stopping (own rate guard).
    applyRemoteSpotlight(state.documentId, payload, { ownWriterId: state.writerId });
    return;
  }
  if (!payload || payload.v !== 1) return;
  const writerId = typeof payload.w === 'string' ? payload.w : '';
  const clientSeq = Number(payload.s);
  if (!writerId || writerId.length > 256 || writerId === state.writerId) return;
  if (!Number.isSafeInteger(clientSeq) || clientSeq <= 0) return;
  if (typeof payload.u !== 'string' || payload.u.length > LIVE_PREVIEW_MAX_BYTES * 2) return;
  const key = livePreviewKey(writerId, clientSeq);
  if (state.confirmedPreviewKeys.has(key) || state.livePreviews.has(key)) return;
  if (state.livePreviews.size >= LIVE_PREVIEW_MAX_ENTRIES) return;
  if (!livePreviewReceiveAllowed(state, writerId)) return;
  let preview = null;
  try {
    preview = decodeLivePreview(state, base64ToBytes(payload.u));
  } catch {
    return; // malformed
  }
  if (!preview) return;
  syncTrace('preview-recv', { writer: writerId, clientSeq, marks: preview.keys.length });
  state.livePreviews.set(key, { ...preview, receivedAt: Date.now() });
  scheduleLivePreviewSweep(state);
  notifyLivePreviewListeners(state);
  // The finished stroke is on screen: its in-progress ghost can go.
  markLiveStrokesLanded(state.documentId, (id) => preview.keys.includes(id));
  syncTrace('preview-applied', { writer: writerId, clientSeq });
}

// w32 receiver: another screen's edit of existing marks, shown as an overlay
// until its row is applied. Never touches the doc.
function onLiveEditMessage(state, payload) {
  const parsed = parseLiveEditPayload(payload, { ownWriterId: state.writerId });
  if (!parsed) return;
  const { writerId, clientSeq, entries } = parsed;
  const key = livePreviewKey(writerId, clientSeq);
  if (state.confirmedPreviewKeys.has(key) || state.liveEdits.has(key)) return;
  // Its row (or a later one from the same screen) is already in.
  if ((state.appliedSeqByWriter.get(writerId) || 0) >= clientSeq) return;
  if (state.liveEdits.size >= LIVE_PREVIEW_MAX_ENTRIES) return;
  if (!livePreviewReceiveAllowed(state, writerId)) return;
  const shown = new Map();
  for (const [markKey, value] of entries) {
    if (!value) {
      shown.set(markKey, null);
      continue;
    }
    let drawn = value.object;
    if (value.patch) {
      // A delta against the SAME screen's previous message for this mark
      // (client_seq - 1). Without that message here, the row brings it.
      const previous = state.liveEditTokens.get(liveEditToken(writerId, clientSeq - 1, markKey));
      drawn = previous ? applyLiveEditPatch(previous.object, value.patch, markKey) : null;
      if (!drawn) continue;
    }
    // This screen's own copy of the mark as the overlay arrives (never a
    // preview): what an edit made on the overlay is rebuilt from, and what
    // "the other screen changed" is measured against.
    const arrivalBase = getAnnotationsMap(state.doc).has(markKey)
      ? (previousArrivalBase(state, markKey, writerId)
        || state.viewer?.lastDelivered?.get(markKey)
        || materializeAnnotationKeys(state.doc, [markKey]).get(markKey)?.object
        || null)
      : null;
    const token = liveEditToken(writerId, clientSeq, markKey);
    const object = { ...drawn, [LIVE_EDIT_FLAG]: token };
    rememberLiveEditToken(state, token, {
      key: markKey,
      object,
      page: value.page,
      base: arrivalBase,
      epoch: liveMarkEpoch(state, markKey),
    });
    shown.set(markKey, { page: value.page, object });
  }
  if (shown.size === 0) return;
  syncTrace('live-edit-recv', { writer: writerId, clientSeq, marks: shown.size });
  state.liveEdits.set(key, { writerId, clientSeq, receivedAt: Date.now(), entries: shown });
  scheduleLivePreviewSweep(state);
  notifyLivePreviewListeners(state);
}

// w53 receiver: another screen's Survey Marker / spaces change, held as an
// overlay until its row is applied. Never touches the doc.
function onLiveMarkerMessage(state, payload) {
  const parsed = parseLiveMarkerPayload(payload, { ownWriterId: state.writerId });
  if (!parsed) return;
  const { writerId, clientSeq } = parsed;
  const key = livePreviewKey(writerId, clientSeq);
  if (state.confirmedPreviewKeys.has(key) || state.liveMarkerEdits.has(key)) return;
  if ((state.appliedSeqByWriter.get(writerId) || 0) >= clientSeq) return;
  if (state.liveMarkerEdits.size >= LIVE_PREVIEW_MAX_ENTRIES) return;
  if (!livePreviewReceiveAllowed(state, writerId)) return;
  state.liveMarkerEdits.set(key, { ...parsed, receivedAt: Date.now() });
  syncTrace('live-marker-recv', { writer: writerId, clientSeq, markers: parsed.markers.size, spaces: Boolean(parsed.spaces) });
  scheduleLivePreviewSweep(state);
  notifyLivePreviewListeners(state);
}

// While an overlay of this mark is still showing, the next one of it is
// measured against the same own copy (the screen never showed the doc copy
// in between).
function liveMarkEpoch(state, markKey) {
  return state.liveMarkEpochs.has(markKey) ? state.liveMarkEpochs.get(markKey) : state.liveMarkEpochFloor;
}

function previousArrivalBase(state, markKey, writerId) {
  const epoch = liveMarkEpoch(state, markKey);
  for (const edit of state.liveEdits.values()) {
    if (edit.writerId !== writerId) continue; // same writer only (verify pass 2)
    const overlay = edit.entries.get(markKey);
    if (!overlay?.object) continue;
    const record = state.liveEditTokens.get(overlay.object[LIVE_EDIT_FLAG]);
    // A row that changed the mark since: the screen's own copy moved on.
    if (record?.base && record.epoch === epoch) return record.base;
  }
  return null;
}

function rememberLiveEditToken(state, token, record) {
  // The arrival base outlives the overlay object (an Undo much later may
  // still bring back a copy of this overlay: verify pass 2).
  if (record.base) {
    state.liveEditBases.delete(token);
    state.liveEditBases.set(token, { key: record.key, base: record.base });
    while (state.liveEditBases.size > LIVE_EDIT_BASES_MAX) {
      state.liveEditBases.delete(state.liveEditBases.keys().next().value);
    }
  }
  state.liveEditTokens.delete(token);
  state.liveEditTokens.set(token, record);
  if (state.liveEditTokens.size > LIVE_EDIT_TOKENS_MAX) {
    state.liveEditTokens.delete(state.liveEditTokens.keys().next().value);
  }
}

// Newest overlay per mark: the latest message received wins (a later one
// from the same screen always has a higher client_seq).
function activeLiveEdits(state) {
  if (state.liveEdits.size === 0) return null;
  const edits = new Map();
  const newest = new Map();
  for (const edit of state.liveEdits.values()) {
    for (const [markKey, overlay] of edit.entries) {
      const previous = newest.get(markKey);
      if (previous && (previous.receivedAt > edit.receivedAt
        || (previous.receivedAt === edit.receivedAt && previous.writerId === edit.writerId && previous.clientSeq > edit.clientSeq))) continue;
      newest.set(markKey, edit);
      edits.set(markKey, overlay);
    }
  }
  return edits.size > 0 ? edits : null;
}

// Marks an overlay hides that the document holds (deleted on another screen,
// row not here yet): the capture puts them back so hiding is never a delete.
function liveEditHiddenKeys(state, edits) {
  if (!edits) return null;
  const live = getAnnotationsMap(state.doc);
  const hidden = new Set();
  for (const [markKey, overlay] of edits) {
    if (!overlay && live.has(markKey)) hidden.add(markKey);
  }
  return hidden.size > 0 ? hidden : null;
}

function docPageOfMark(state, markKey) {
  const entry = readAnnotationEntry(state.doc, String(markKey));
  if (!entry || entry.p == null) return null;
  return Number(entry.p);
}

// The screen = document + other screens' in-flight new marks and edits.
function applyLiveOverlaysToByPage(state, byPage) {
  if (state.livePreviews.size === 0 && state.liveEdits.size === 0) return byPage;
  return mergeLiveOverlays(byPage, {
    previewsByPage: state.livePreviews.size > 0 ? livePreviewByPage(state) : null,
    edits: activeLiveEdits(state),
    docPageOf: (markKey) => docPageOfMark(state, markKey),
  });
}

// Capture side of w32: overlay copies out, the user's own changes on them in.
function stripLiveEdits(state, byPage, swaps = null, { translate = true } = {}) {
  const edits = activeLiveEdits(state);
  // Marks an eraser gesture on this list touched: never translated (see
  // stripLiveEditObjects), the erase of them is simply not applied.
  const noTranslateKeys = new Set();
  for (const page of Object.values(byPage || {})) {
    const mutation = page?.eraserMutation;
    if (!mutation) continue;
    for (const list of [mutation.touchedIds, mutation.changedIds, mutation.deletedIds]) {
      for (const id of Array.isArray(list) ? list : []) if (id != null) noTranslateKeys.add(String(id));
    }
    for (const entry of Array.isArray(mutation.objectMutations) ? mutation.objectMutations : []) {
      if (entry?.storageKey != null) noTranslateKeys.add(String(entry.storageKey));
      if (entry?.annotationId != null) noTranslateKeys.add(String(entry.annotationId));
    }
  }
  const result = stripLiveEditObjects(byPage, {
    resolveToken: (token) => {
      const record = state.liveEditTokens.get(token);
      if (record) return record;
      const kept = state.liveEditBases.get(token);
      if (!kept) return null;
      const { key, base } = kept;
      // The overlay object itself is gone: rebuild-only record (an edit on
      // it cannot be told apart, so only the base is ever written).
      return key ? { key, object: base, page: null, base, rebuildOnly: true } : null;
    },
    deliveredOf: (markKey) => (
      getAnnotationsMap(state.doc).has(String(markKey))
        ? state.viewer?.lastDelivered?.get(String(markKey)) || null
        : null
    ),
    docPageOf: (markKey) => docPageOfMark(state, markKey),
    hiddenKeys: liveEditHiddenKeys(state, edits),
    swaps,
    translate,
    noTranslateKeys: noTranslateKeys.size > 0 ? noTranslateKeys : null,
  });
  return result;
}

// The user changed a mark while another screen's edit of it was on the way:
// from now on this screen shows its own copy (the other edit shows when its
// row lands), so a repaint never hides the user's change behind the overlay.
function dropLiveEditsForMarks(state, markKeys) {
  if (!markKeys?.length || state.liveEdits.size === 0) return false;
  let removed = false;
  for (const [key, edit] of [...state.liveEdits]) {
    for (const markKey of markKeys) {
      if (edit.entries.delete(markKey)) removed = true;
    }
    if (edit.entries.size === 0) state.liveEdits.delete(key);
  }
  return removed;
}

// An eraser gesture whose plan was built on an overlay copy is not applied
// to that mark (its geometry is another screen's in-flight state).
function stripLiveEditEraserMutation(page) {
  const mutation = page?.eraserMutation;
  if (!mutation || !Array.isArray(mutation.objectMutations)) return page;
  const flagged = new Set();
  for (const entry of mutation.objectMutations) {
    if (typeof entry?.base?.[LIVE_EDIT_FLAG] === 'string' || typeof entry?.survivor?.[LIVE_EDIT_FLAG] === 'string') {
      if (entry?.storageKey != null) flagged.add(String(entry.storageKey));
      if (entry?.annotationId != null) flagged.add(String(entry.annotationId));
    }
  }
  if (flagged.size === 0) return page;
  return { ...page, eraserMutation: stripEraserMutation(mutation, flagged, new Set()) };
}

// Its WAL row was applied: the marks now come from the doc.
function confirmLivePreview(state, writerId, clientSeq) {
  if (writerId == null || clientSeq == null) return;
  const writer = String(writerId);
  const seq = Number(clientSeq);
  const key = livePreviewKey(writer, seq);
  rememberBounded(state.confirmedPreviewKeys, key);
  let changed = state.livePreviews.delete(key);
  if (Number.isSafeInteger(seq)) {
    if ((state.appliedSeqByWriter.get(writer) || 0) < seq) {
      state.appliedSeqByWriter.delete(writer);
      state.appliedSeqByWriter.set(writer, seq);
      if (state.appliedSeqByWriter.size > 256) {
        state.appliedSeqByWriter.delete(state.appliedSeqByWriter.keys().next().value);
      }
    }
    // This row's own overlay leaves. An OLDER overlay of the same screen
    // loses only the marks this row changed (this row is newer for them);
    // its other marks wait for their own row: one writer's rows are NOT
    // always applied in client_seq order (a failed append is replayed later
    // while the queue moves on; review B). If Yjs had to hold the row back
    // (a struct it depends on has not arrived), the overlay stays until the
    // document can show the change (or its expiry).
    const heldBack = Boolean(state.doc?.store?.pendingStructs || state.doc?.store?.pendingDs);
    const touched = state.lastAppliedTouched;
    for (const [editKey, edit] of state.liveEdits) {
      if (edit.writerId !== writer || edit.clientSeq > seq) continue;
      if (edit.clientSeq === seq) {
        if (heldBack) {
          edit.awaitingIntegration = true;
          continue;
        }
        state.liveEdits.delete(editKey);
        changed = true;
        continue;
      }
      if (!touched || heldBack) continue;
      for (const markKey of touched) {
        if (edit.entries.delete(markKey)) changed = true;
      }
      if (edit.entries.size === 0) state.liveEdits.delete(editKey);
    }
  }
  if (!state.doc?.store?.pendingStructs && !state.doc?.store?.pendingDs) {
    for (const [editKey, edit] of state.liveEdits) {
      if (edit.awaitingIntegration) {
        state.liveEdits.delete(editKey);
        changed = true;
      }
    }
  }
  // w53: a Survey Marker / spaces overlay leaves when its own row is in (the
  // document then holds the change); an OLDER overlay of the same screen
  // loses only the markers / spaces this row changed (one writer's rows are
  // not always applied in order). A row Yjs had to hold back keeps it.
  if (Number.isSafeInteger(seq) && state.liveMarkerEdits.size > 0) {
    const heldBackMarkers = Boolean(state.doc?.store?.pendingStructs || state.doc?.store?.pendingDs);
    const touchedMarkers = state.lastAppliedMarkerTouched;
    for (const [editKey, edit] of state.liveMarkerEdits) {
      // A NEWER overlay of this screen stays; another screen's overlay loses
      // what this row changed (the applied change is newer than what that
      // screen had when it sent).
      if (edit.writerId === writer && edit.clientSeq > seq) continue;
      if (edit.writerId === writer && edit.clientSeq === seq) {
        if (heldBackMarkers) {
          edit.awaitingIntegration = true;
          continue;
        }
        state.liveMarkerEdits.delete(editKey);
        changed = true;
        continue;
      }
      if (!heldBackMarkers && edit.awaitingIntegration) {
        state.liveMarkerEdits.delete(editKey);
        changed = true;
        continue;
      }
      if (!touchedMarkers || heldBackMarkers) continue;
      if (dropLiveMarkerKeys(edit, touchedMarkers.keys, touchedMarkers.spaces)) {
        changed = true;
        state.liveMarkerOverlayVersion += 1;
        if (edit.markers.size === 0 && !edit.spaces) state.liveMarkerEdits.delete(editKey);
      }
    }
  }
  if (changed) notifyLivePreviewListeners(state);
}

// Remove markers (and, with `spaces`, the spaces list) from one held overlay.
function dropLiveMarkerKeys(edit, keys, spaces) {
  let dropped = false;
  for (const key of keys || []) if (edit.markers.delete(key)) dropped = true;
  if (spaces && edit.spaces) { edit.spaces = null; dropped = true; }
  return dropped;
}

// w53: this screen just wrote these markers / the spaces list itself: its
// own newer change is what it must see, never another screen's older
// in-flight one laid over it.
function dropLiveMarkerOverlaysForLocalWrite(state, touched) {
  if (state.liveMarkerEdits.size === 0) return;
  if (touched.surveyMarkerKeys.size === 0 && !touched.spacesChanged) return;
  let changed = false;
  for (const [editKey, edit] of state.liveMarkerEdits) {
    if (dropLiveMarkerKeys(edit, touched.surveyMarkerKeys, touched.spacesChanged)) {
      changed = true;
      if (edit.markers.size === 0 && !edit.spaces) state.liveMarkerEdits.delete(editKey);
    }
  }
  if (changed) {
    state.liveMarkerOverlayVersion += 1;
    notifyLivePreviewListeners(state);
  }
}

// The overlay to show: every preview mark whose key the doc does not hold yet.
function livePreviewByPage(state) {
  const result = {};
  if (state.livePreviews.size === 0) return result;
  const live = getAnnotationsMap(state.doc);
  const seen = new Set();
  for (const preview of state.livePreviews.values()) {
    if (preview.keys.some((key) => live.has(key))) continue;
    for (const [pageNumber, page] of Object.entries(preview.byPage || {})) {
      for (const object of page?.objects || []) {
        const id = String(extractAnnotationId(object));
        if (seen.has(id)) continue;
        seen.add(id);
        if (!result[pageNumber]) result[pageNumber] = [];
        result[pageNumber].push(object);
      }
    }
  }
  return result;
}

function currentLivePreviewIds(state) {
  const ids = new Set();
  for (const preview of state.livePreviews.values()) {
    for (const id of preview.ids) ids.add(id);
  }
  return ids;
}

// The ids a capture must ignore: preview marks the doc does not hold.
// An expired preview's ids stay here too: an Undo can bring back a page list
// captured while it was on screen, and that must not write it either.
function livePreviewIdsToStrip(state) {
  if (state.livePreviews.size === 0 && state.expiredPreviewMarks.size === 0) return null;
  const live = getAnnotationsMap(state.doc);
  const ids = new Set();
  for (const preview of state.livePreviews.values()) {
    if (preview.keys.some((key) => live.has(key))) continue;
    for (const id of preview.ids) ids.add(id);
  }
  for (const [id, key] of [...state.expiredPreviewMarks]) {
    // Its row came late after all: from then on it is an ordinary mark.
    if (live.has(key)) state.expiredPreviewMarks.delete(id);
    else ids.add(id);
  }
  return ids.size > 0 ? ids : null;
}

// A capture never writes another screen's in-flight mark: not as a new mark of
// this screen, not with an edit made to it in the moment before its row
// arrives. Same byPage object back when there is nothing to drop.
function isLivePreviewCopy(object, ids) {
  if (!object || typeof object !== 'object') return false;
  if (object[LIVE_PREVIEW_FLAG] === true) return true;
  const id = extractAnnotationId(object);
  return id != null && Boolean(ids?.has(String(id)));
}

// A copy of a preview whose mark the doc now holds (its row landed, then an
// Undo or a cached list brought the preview copy back) stands for that mark
// as delivered: untouched, so nothing is written and nothing is deleted.
function deliveredCopyFor(state, object) {
  const id = extractAnnotationId(object);
  if (id == null || !getAnnotationsMap(state.doc).has(String(id))) return null;
  return state.viewer?.lastDelivered?.get(String(id)) || null;
}

function stripEraserMutation(mutation, ids, keepIds) {
  if (!mutation || typeof mutation !== 'object') return mutation;
  const droppedEntryIds = new Set();
  const dropId = (value) => value != null && (
    (ids.has(String(value)) && !keepIds.has(String(value)))
    || droppedEntryIds.has(String(value))
  );
  const objectMutations = Array.isArray(mutation.objectMutations)
    ? mutation.objectMutations.filter((entry) => {
      const drop = dropId(entry?.storageKey)
        || dropId(entry?.annotationId)
        || entry?.base?.[LIVE_PREVIEW_FLAG] === true
        || entry?.survivor?.[LIVE_PREVIEW_FLAG] === true;
      if (drop) {
        // Its ids must not fall back to a whole-mark erase either (review C).
        if (entry?.storageKey != null) droppedEntryIds.add(String(entry.storageKey));
        if (entry?.annotationId != null) droppedEntryIds.add(String(entry.annotationId));
      }
      return !drop;
    })
    : mutation.objectMutations;
  const filterIds = (list) => (Array.isArray(list) ? list.filter((value) => !dropId(value)) : list);
  return {
    ...mutation,
    objectMutations,
    touchedIds: filterIds(mutation.touchedIds),
    changedIds: filterIds(mutation.changedIds),
    deletedIds: filterIds(mutation.deletedIds),
  };
}

function stripLivePreviewObjects(state, byPage, swaps = null) {
  if (!byPage || typeof byPage !== 'object') return byPage;
  const ids = livePreviewIdsToStrip(state) || new Set();
  const liveIds = currentLivePreviewIds(state);
  let changed = false;
  const next = {};
  for (const [pageNumber, page] of Object.entries(byPage)) {
    const objects = Array.isArray(page?.objects) ? page.objects : null;
    if (!objects) {
      next[pageNumber] = page;
      continue;
    }
    let pageChanged = false;
    const kept = [];
    const flaggedIds = new Set();
    for (const object of objects) {
      if (!isLivePreviewCopy(object, ids)) {
        kept.push(object);
        continue;
      }
      pageChanged = true;
      const id = extractAnnotationId(object);
      if (id != null) flaggedIds.add(String(id));
      const delivered = deliveredCopyFor(state, object);
      if (delivered) kept.push(delivered);
      // The overlay copy of a preview still on its way stays on screen. Any
      // other copy (a stale one, or an edit made on a preview whose row has
      // landed since) is swapped for what the doc holds, or taken off the
      // screen: the screen must not show an edit that was never saved.
      if (swaps && !(id != null && liveIds.has(String(id)) && !delivered)) {
        swaps.push({ pageKey: pageNumber, from: object, to: delivered, toPage: pageNumber, key: id });
      }
    }
    let nextPage = pageChanged ? { ...page, objects: kept } : page;
    if (page?.eraserMutation && (ids.size > 0 || flaggedIds.size > 0)) {
      const all = new Set([...ids, ...flaggedIds]);
      const keepIds = new Set([...flaggedIds].filter((id) => getAnnotationsMap(state.doc).has(id)));
      const eraserMutation = stripEraserMutation(page.eraserMutation, all, keepIds);
      nextPage = { ...nextPage, eraserMutation };
      pageChanged = true;
    }
    if (pageChanged) changed = true;
    next[pageNumber] = nextPage;
  }
  return changed ? next : byPage;
}

function carriesLivePreviewFlag(value) {
  const stack = [value];
  let visited = 0;
  while (stack.length > 0 && visited < 200_000) {
    const node = stack.pop();
    visited += 1;
    if (!node || typeof node !== 'object') continue;
    if (Array.isArray(node)) {
      for (const item of node) if (item && typeof item === 'object') stack.push(item);
      continue;
    }
    if (node[LIVE_PREVIEW_FLAG] === true) return true;
    for (const child of Object.values(node)) if (child && typeof child === 'object') stack.push(child);
  }
  return false;
}

// An erase gesture that involves another screen's in-flight stroke (as a
// target, or inside its history/side effects) is cancelled as a conflict, as
// it was before previews existed: its plan and side effects were built from
// the screen, and they would carry the preview into the log (w30 review C).
function eraseIntentInvolvesLivePreview(state, intent) {
  const ids = livePreviewIdsToStrip(state);
  const live = getAnnotationsMap(state.doc);
  for (const target of intent?.targets || []) {
    const key = target?.storageKey == null ? null : String(target.storageKey);
    if (key && ids?.has(key) && !live.has(key)) return true;
  }
  // w32: a plan built on another screen's in-flight edit of a mark.
  return carriesLivePreviewFlag(intent) || carriesLiveEditFlag(intent);
}

function scheduleLivePreviewSweep(state) {
  if (state.livePreviewSweepTimer || state.destroyed || state.closePromise) return;
  if (state.livePreviews.size === 0 && state.liveEdits.size === 0 && state.liveMarkerEdits.size === 0) return;
  state.livePreviewSweepTimer = setTimeout(() => {
    state.livePreviewSweepTimer = null;
    sweepLivePreviews(state);
    scheduleLivePreviewSweep(state);
  }, state.livePreviewSweepMs);
}

// A preview whose row has not come (refused, or never sent) leaves the screen.
// If the row comes later after all, it is applied like any row.
function sweepLivePreviews(state) {
  if (state.destroyed || state.closePromise) return;
  if (state.livePreviews.size === 0 && state.liveEdits.size === 0 && state.liveMarkerEdits.size === 0) return;
  const now = Date.now();
  let removed = 0;
  // w53: a Survey Marker / spaces overlay whose row never came leaves too.
  for (const [key, edit] of state.liveMarkerEdits) {
    if (now - edit.receivedAt >= state.liveEditExpireMs) {
      state.liveMarkerEdits.delete(key);
      removed += 1;
    }
  }
  // w32: an edit overlay whose row has not come (refused, or never sent)
  // leaves the screen; the document's copy shows again.
  for (const [key, edit] of state.liveEdits) {
    if (now - edit.receivedAt >= state.liveEditExpireMs) {
      state.liveEdits.delete(key);
      removed += 1;
    }
  }
  for (const [key, preview] of state.livePreviews) {
    if (now - preview.receivedAt >= state.livePreviewExpireMs) {
      state.livePreviews.delete(key);
      const markKey = preview.keys[0];
      for (const id of preview.ids) {
        state.expiredPreviewMarks.delete(id);
        state.expiredPreviewMarks.set(id, preview.keys.includes(id) ? id : markKey);
        if (state.expiredPreviewMarks.size > LIVE_PREVIEW_KEYS_MAX) {
          state.expiredPreviewMarks.delete(state.expiredPreviewMarks.keys().next().value);
        }
      }
      removed += 1;
    }
  }
  if (removed > 0) notifyLivePreviewListeners(state);
}

function closeLivePreviews(state) {
  if (state.livePreviewSweepTimer) {
    clearTimeout(state.livePreviewSweepTimer);
    state.livePreviewSweepTimer = null;
  }
  try { state.liveBus?.release(); } catch { /* */ }
  state.liveBus = null;
  state.unregisterLiveStrokeSink?.();
  state.unregisterLiveStrokeSink = null;
  clearLiveStrokes(state.documentId);
  state.unregisterLiveCursorSink?.();
  state.unregisterLiveCursorSink = null;
  state.unregisterSpotlightSink?.();
  state.unregisterSpotlightSink = null;
  clearLiveCursors(state.documentId);
  if (state.livePreviews.size > 0 || state.liveEdits.size > 0 || state.liveMarkerEdits.size > 0) {
    state.livePreviews.clear();
    state.liveEdits.clear();
    state.liveMarkerEdits.clear();
    notifyLivePreviewListeners(state);
  }
}

function notifyChange(state) {
  const byPage = docToByPage(state.doc);
  state.lastByPage = byPage;
  recordViewerDelivery(state.viewer, byPage);
  for (const cb of state.changeListeners) {
    try { cb(byPage); } catch (err) { console.warn('[annotationDocSync] listener threw', err?.message); }
  }
}

function pendingEraseOutboxCount(doc, actorUserId) {
  let pending = 0;
  doc.getMap(ERASE_OUTBOX_MAP).forEach((entry) => {
    if (
      entry?.status !== 'acknowledged'
      && entry?.actorUserId === actorUserId
    ) pending += 1;
  });
  return pending;
}

function clearEraseOutboxRetry(state) {
  if (state.eraseOutboxRetryTimer) {
    clearTimeout(state.eraseOutboxRetryTimer);
    state.eraseOutboxRetryTimer = null;
  }
}

function scheduleEraseOutboxRetry(state) {
  if (
    state.destroyed
    || state.eraseOutboxClosing
    || !state.eraseEffectConsumer
    || state.eraseOutboxRetryTimer
    || pendingEraseOutboxCount(state.doc, state.actorUserId) === 0
  ) return;

  const attempt = Math.min(state.eraseOutboxRetryAttempt, 16);
  const delay = Math.min(
    state.eraseOutboxRetryMaxMs,
    state.eraseOutboxRetryBaseMs * (2 ** attempt),
  );
  state.eraseOutboxRetryAttempt += 1;
  state.eraseOutboxRetryTimer = setTimeout(() => {
    state.eraseOutboxRetryTimer = null;
    void queueEraseOutboxDrain(state);
  }, delay);
  state.eraseOutboxRetryTimer.unref?.();
}

// w35 (2026-09-25): measured on the combined w32/w33/w34 main, a whole-stroke
// erase on one screen made every other open screen of the same user (another
// tab or device) post the same History row and write its own ack WAL row.
// That work belongs to the screen that erased (entry.writerId). Entries found
// when this screen opened, entries without a writer (older builds) and
// entries still pending eraseOutboxTakeoverMs after this screen first saw
// them (their screen closed or went offline) run here as before; every effect
// is idempotent by key, so a late takeover at worst repeats a no-op upsert.
function deferForeignWriterEraseEntry(state, mutationId, entry) {
  const writerId = typeof entry?.writerId === 'string' ? entry.writerId : '';
  if (!writerId || writerId === state.writerId) return false;
  if (!state.eraseOutboxKnownAtOpen || state.eraseOutboxKnownAtOpen.has(mutationId)) return false;
  const now = Date.now();
  let seenAt = state.eraseOutboxForeignSeenAt.get(mutationId);
  if (seenAt == null) {
    seenAt = now;
    state.eraseOutboxForeignSeenAt.set(mutationId, seenAt);
  }
  return now - seenAt < state.eraseOutboxTakeoverMs;
}

function pruneForeignEraseSeen(state) {
  if (state.eraseOutboxForeignSeenAt.size === 0) return;
  const outbox = state.doc.getMap(ERASE_OUTBOX_MAP);
  for (const mutationId of [...state.eraseOutboxForeignSeenAt.keys()]) {
    if (outbox.get(mutationId)?.status !== 'pending') state.eraseOutboxForeignSeenAt.delete(mutationId);
  }
}

function queueEraseOutboxDrain(state, options = {}) {
  if (!state.eraseEffectConsumer || state.destroyed || state.eraseOutboxClosing) {
    return Promise.resolve({
      status: 'unavailable',
      acknowledged: 0,
      pending: pendingEraseOutboxCount(state.doc, state.actorUserId),
    });
  }
  state.eraseOutboxDrain = state.eraseOutboxDrain
    .catch(() => ({ status: 'failed', acknowledged: 0, pending: 0 }))
    .then(() => drainEraseOutboxOnDoc({
      ...options,
      doc: state.doc,
      executeEffect: state.eraseEffectConsumer,
      validateEntry: ({ mutationId, entry }) => {
        // No cloud means this actor-scoped document is itself authoritative.
        if (!state.supabase) return true;
        const acceptedEntry = state.acceptedDoc
          .getMap(ERASE_OUTBOX_MAP)
          .get(mutationId);
        return acceptedEntry !== undefined && mapValueEqual(acceptedEntry, entry);
      },
      actorUserId: state.actorUserId,
      origin: state.eraseOutboxOrigin,
      deferEntry: ({ mutationId, entry }) => deferForeignWriterEraseEntry(state, mutationId, entry),
    }))
    .then((result) => {
      pruneForeignEraseSeen(state);
      if (result.pending === 0) {
        state.eraseOutboxRetryAttempt = 0;
        clearEraseOutboxRetry(state);
      } else {
        scheduleEraseOutboxRetry(state);
      }
      return result;
    })
    .catch((error) => {
      console.warn('[annotationDocSync] erase outbox drain failed; pending effects will retry', error?.message);
      const failure = {
        status: 'failed',
        acknowledged: 0,
        pending: pendingEraseOutboxCount(state.doc, state.actorUserId),
        error,
      };
      scheduleEraseOutboxRetry(state);
      return failure;
    });
  return state.eraseOutboxDrain;
}

function annotationsByStorageKey(byPage) {
  const values = new Map();
  const resolveStorageKey = createAnnotationStorageKeyResolver();
  for (const [pageKey, page] of Object.entries(byPage || {})) {
    for (const object of page?.objects || []) {
        const embeddedId = extractAnnotationId(object);
        const storageKey = resolveStorageKey(object, Number(pageKey), embeddedId);
        values.set(String(storageKey), {
          pageNumber: Number(pageKey),
          object,
        });
    }
  }
  return values;
}

// The viewer's object for each eraser-lane-owned mark (one pass, no
// serialization — this runs on every capture of a document with lanes).
function laneOwnedViewerObjects(byPage, lanesByStorageKey) {
  const out = new Map();
  const resolveStorageKey = createAnnotationStorageKeyResolver();
  for (const [pageKey, page] of Object.entries(byPage || {})) {
    for (const object of page?.objects || []) {
      if (!object || typeof object !== 'object') continue;
      const storageKey = String(resolveStorageKey(object, Number(pageKey), extractAnnotationId(object)));
      if (!lanesByStorageKey.has(storageKey)) continue;
      out.set(storageKey, { pageNumber: Number(pageKey), object });
    }
  }
  return out;
}

const LANE_BASE_GEOMETRY_KEYS = new Set([
  'type',
  'path',
  'polygons',
  'cmds',
  'width',
  'height',
  'pathOffset',
  'inkGeometrySpace',
  'inkGeometryOrigin',
  'paperCenterline',
  'paperCenterlineRuns',
  'paperInkGeometry',
  'paperEraserGeometry',
  'paperSourceStroke',
  'paperEraserCuts',
  'sourceWidth',
  'strokeWidth',
]);
const LANE_BASE_IDENTITY_KEYS = new Set(['id', 'annotationId', 'pdfAnnotationId']);

function hasVisiblePaint(value) {
  const paint = String(value ?? '').trim().toLowerCase();
  return paint !== ''
    && paint !== 'none'
    && paint !== 'transparent'
    && paint !== 'rgba(0,0,0,0)'
    && paint !== 'rgba(0, 0, 0, 0)';
}

function laneVisibleGeometryMatches(previous, next, stableBase) {
  const geometry = (object) => Object.fromEntries(
    [...LANE_BASE_GEOMETRY_KEYS].map((key) => [key, object?.[key] ?? null]),
  );
  return mapValueEqual(geometry(previous), geometry(next))
    || (
      previous?.paperEraserGeometry === 'v1'
      && next?.paperEraserGeometry === 'v1'
    )
    || erasedPathSurvivorsShareGeometry(previous, next, stableBase);
}

/**
 * Apply an ordinary edit made against a materialized erased survivor to its
 * stable base. Unchanged baked erase geometry is never copied into the base;
 * lane survivors remain independently Undoable and affine-rebase on the new
 * base transform. A real geometry edit replaces the base and makes older
 * incompatible lanes dormant until that edit is undone.
 */
function mergeLaneOwnedNormalEdit(stableBase, previousVisible, desiredVisible) {
  if (!stableBase || !previousVisible || !desiredVisible) {
    return structuredClone(desiredVisible ?? stableBase);
  }
  if (!laneVisibleGeometryMatches(previousVisible, desiredVisible, stableBase)) {
    return structuredClone(desiredVisible);
  }

  const nextBase = structuredClone(stableBase);
  const keys = new Set([
    ...Object.keys(previousVisible),
    ...Object.keys(desiredVisible),
  ]);
  const previousBaseTransform = previousVisible.paperEraserBaseTransform;
  const desiredBaseTransform = desiredVisible.paperEraserBaseTransform;
  if (
    previousBaseTransform
    && desiredBaseTransform
    && !mapValueEqual(previousBaseTransform, desiredBaseTransform)
  ) {
    for (const key of [
      'left',
      'top',
      'scaleX',
      'scaleY',
      'angle',
      'skewX',
      'skewY',
      'flipX',
      'flipY',
      'originX',
      'originY',
      'pathOffset',
    ]) {
      if (Object.prototype.hasOwnProperty.call(desiredBaseTransform, key)) {
        nextBase[key] = structuredClone(desiredBaseTransform[key]);
      } else {
        delete nextBase[key];
      }
    }
  }
  for (const key of keys) {
    if (key === 'paperEraserBaseTransform') continue;
    if (LANE_BASE_GEOMETRY_KEYS.has(key) || LANE_BASE_IDENTITY_KEYS.has(key)) continue;
    const previousHas = Object.prototype.hasOwnProperty.call(previousVisible, key);
    const desiredHas = Object.prototype.hasOwnProperty.call(desiredVisible, key);
    const previousValue = previousHas ? previousVisible[key] : undefined;
    const desiredValue = desiredHas ? desiredVisible[key] : undefined;
    if (mapValueEqual(previousValue, desiredValue)) continue;

    // Filled eraser survivors paint with `fill`, even when their stable
    // centerline base paints with `stroke`. Route a color edit back to the
    // base's active paint channel so Undoing the erase still renders correctly.
    if (key === 'fill' && previousVisible.paperEraserGeometry === 'v1') {
      const paintKey = hasVisiblePaint(stableBase.fill) ? 'fill' : 'stroke';
      if (desiredHas) nextBase[paintKey] = structuredClone(desiredValue);
      else delete nextBase[paintKey];
      continue;
    }
    if (desiredHas) nextBase[key] = structuredClone(desiredValue);
    else delete nextBase[key];
  }
  return nextBase;
}

async function drainStateQueues(state) {
  for (;;) {
    await Promise.resolve();
    const flushQueue = state.flushQueue;
    const replayQueue = state.outboxReplayChain;
    const authoritativeQueue = state.authoritativeChain;
    const resendQueue = state.liveResendChain;
    const compactionQueue = state.compactionChain;
    const bulkQueue = state.bulkChain;
    await Promise.all([
      flushQueue.catch(() => {}),
      replayQueue.catch(() => {}),
      authoritativeQueue.catch(() => {}),
      resendQueue.catch(() => {}),
      compactionQueue.catch(() => {}),
      bulkQueue.catch(() => {}),
    ]);
    await Promise.resolve();
    if (
      flushQueue === state.flushQueue
      && replayQueue === state.outboxReplayChain
      && authoritativeQueue === state.authoritativeChain
      && resendQueue === state.liveResendChain
      && compactionQueue === state.compactionChain
      && bulkQueue === state.bulkChain
      && !state.outboxReplayScheduled
    ) return;
  }
}

// Handle -> state, for __test only.
const testStates = new WeakMap();

function makeHandle(state) {
  const handle = buildHandle(state);
  testStates.set(handle, state);
  return handle;
}

function buildHandle(state) {
  return {
    documentId: state.documentId,
    clientId: state.clientId,
    writerId: state.writerId,
    doc: state.doc,

    /** Current annotations in render shape (handed to the viewer). */
    getByPage() {
      const byPage = docToByPage(state.doc);
      state.lastByPage = byPage;
      recordViewerDelivery(state.viewer, byPage);
      if (state.writesWhole) holdDeliveredObjects(state.viewer, byPage);
      return byPage;
    },

    /**
     * w30: other screens' new marks that are on their way (broadcast, WAL row
     * not here yet), per page. Display only: merge onto getByPage() to show
     * them; applyByPage drops them again.
     */
    getLivePreviewByPage() { return livePreviewByPage(state); },

    /**
     * w32: `byPage` (read from this handle) as the screen shows it: other
     * screens' in-flight new marks added and in-flight edits (moves,
     * restyles, erases, deletes) applied. Display only; applyByPage takes
     * them back out.
     */
    withLiveOverlays(byPage) { return applyLiveOverlaysToByPage(state, byPage); },
    // w53: other screens' in-flight Survey Marker / spaces changes, to DRAW
    // only ({ markers: Map<id, record|null>, spaces: Array|null }).
    getLiveMarkerOverlay() {
      // Same object while nothing changed (the screen re-renders only when
      // the overlay does, not on every other screen's pen preview).
      const signature = `${state.liveMarkerOverlayVersion}:${[...state.liveMarkerEdits.keys()].join(',')}`;
      if (state.liveMarkerOverlayCache?.signature !== signature) {
        state.liveMarkerOverlayCache = { signature, overlay: collectLiveMarkerOverlay(state.liveMarkerEdits.values()) };
      }
      return state.liveMarkerOverlayCache.overlay;
    },

    /** Subscribe to live-preview arrivals/removals. Returns an unsubscribe fn. */
    onLivePreviewChange(cb) {
      state.livePreviewListeners.add(cb);
      return () => state.livePreviewListeners.delete(cb);
    },

    /** Imported PDF-native annotations intentionally removed in app state. */
    getDeletedPdfAnnotations() {
      return docToDeletedPdfAnnotations(state.doc);
    },

    /**
     * Push the viewer's render-shape state into the doc. Only the viewer's
     * own edits are written, field by field (state.viewer tracks what the
     * viewer held; see createViewerCaptureState). Returns `reconcile` swaps
     * when the viewer's copy of a mark is behind the document.
     */
    applyByPage(byPage, opts = {}) {
      assertHandleWritable(state);
      syncTrace('capture-start');
      const viewer = state.viewer;
      // Another screen's in-flight mark shown on this screen is never this
      // screen's edit (w30).
      const previewSwaps = [];
      byPage = stripLivePreviewObjects(state, byPage, previewSwaps);
      // ...nor is another screen's in-flight edit of a mark (w32): only the
      // user's own change on top of it is written.
      const liveEditStrip = stripLiveEdits(state, byPage, previewSwaps);
      byPage = liveEditStrip.byPage;
      if (byPage && typeof byPage === 'object') {
        for (const [pageNumber, page] of Object.entries(byPage)) {
          const stripped = stripLiveEditEraserMutation(page);
          if (stripped !== page) byPage = { ...byPage, [pageNumber]: stripped };
        }
      }
      const identityNormalization = normalizeByPageAnnotationIdentities(byPage);
      byPage = identityNormalization.byPage;
      const hasEraserMutation = Object.values(byPage || {}).some((page) => page?.eraserMutation?.id);
      const laneBaseChanges = { added: 0, updated: 0, removed: 0 };
      const arrivedLaneKeys = new Set(); // partly erased marks new to their page
      if (!hasEraserMutation) {
        const lanesByStorageKey = new Map();
        getEraserOpsMap(state.doc).forEach((lane) => {
          if (lane?.storageKey == null) return;
          const key = String(lane.storageKey);
          if (!lanesByStorageKey.has(key)) lanesByStorageKey.set(key, []);
          lanesByStorageKey.get(key).push(lane);
        });
        if (lanesByStorageKey.size > 0) {
          const desired = laneOwnedViewerObjects(byPage, lanesByStorageKey);
          const annotations = getAnnotationsMap(state.doc);
          const deletedPdfAnnotations = getDeletedPdfAnnotationsMap(state.doc);
          state.doc.transact(() => {
            for (const [storageKey, lanes] of lanesByStorageKey) {
              const desiredRecord = desired.get(storageKey);
              const previousVisible = viewer.base.get(storageKey)?.object || null;
              // Selection delete removes only the stable base. Lanes remain so
              // restoring that base naturally reveals the prior erased state.
              if (!desiredRecord) {
                // w35 (2026-09-25): a mark a delete LANE hides is not on any
                // screen, so its absence is never a user's delete. A
                // whole-stroke erase is such a lane over a kept stored mark
                // (so Undo and Revisions can bring it back); treating its
                // absence as a selection delete used to delete the stored
                // mark on the erasing screen AND on every other open screen
                // (one extra row each, Undo then restored nothing, imported
                // marks kept a tombstone). The lane itself names an imported
                // mark as deleted (docToDeletedPdfAnnotations).
                if (
                  !viewer.had.has(storageKey)
                  || !annotations.has(storageKey)
                  || lanes.some((lane) => lane?.deleted === true)
                ) continue;
                const stored = readAnnotationEntry(state.doc, storageKey);
                const nativeId = stored?.o?.pdfAnnotationId;
                if (nativeId) {
                  const pdfNativeAnnotationIdentity = stored.o?.data?.pdfNativeAnnotationIdentity;
                  deletedPdfAnnotations.set(
                    deletedPdfAnnotationStorageKey(stored.p, nativeId),
                    {
                      pdfAnnotationId: String(nativeId),
                      pageNumber: Number(stored.p || 1),
                      pdfAnnotationType: stored.o?.pdfAnnotationType || null,
                      ...(pdfNativeAnnotationIdentity
                        ? {
                          pdfNativeAnnotationIdentity: structuredClone(
                            pdfNativeAnnotationIdentity,
                          ),
                        }
                        : {}),
                    },
                  );
                }
                annotations.delete(storageKey);
                laneBaseChanges.removed += 1;
                continue;
              }
              // The viewer's own previous copy, or the materialized survivor
              // it was just handed, is not an edit.
              if (
                previousVisible === desiredRecord.object
                || viewer.lastDelivered.get(storageKey) === desiredRecord.object
              ) continue;
              const stored = readAnnotationEntry(state.doc, storageKey);
              if (!stored && previousVisible) continue; // deleted by someone else
              const fallbackBase = lanes.find((lane) => lane?.base)?.base || null;
              const stableBase = stored?.o || fallbackBase || desiredRecord.object;
              // The copy this edit was made from: the viewer's previous copy,
              // or a survivor it was handed since, whichever has the same
              // visible geometry (a restyle must never bake erase geometry
              // into the stable base).
              const echoVersions = getViewerEchoVersions(viewer, storageKey);
              const candidates = [
                previousVisible,
                ...[...(echoVersions || [])].reverse(),
              ].filter(Boolean);
              let madeFrom = candidates.find((candidate) => (
                laneVisibleGeometryMatches(candidate, desiredRecord.object, stableBase)
              )) || previousVisible;
              // w37: a mark coming back with no stored copy (Undo of a delete
              // on a mark someone else partly erased): the base is the lane's
              // old copy, so the edit is measured from how that copy shows
              // under the lanes. Before, the old copy was stored as it was and
              // the user's own later changes (a recolour) were lost; the next
              // Undo then had nothing to change.
              // A move / resize / width change the user made before deleting
              // is a geometry edit: mergeLaneOwnedNormalEdit then stores the
              // restored object itself, exactly like such an edit on a
              // partly erased mark always does.
              if (!madeFrom && !stored && fallbackBase) {
                const shown = materializeObjectUnderLanes(state.doc, storageKey, stableBase);
                if (shown) madeFrom = shown;
              }
              const nextBase = madeFrom
                ? mergeLaneOwnedNormalEdit(
                  stableBase,
                  madeFrom,
                  desiredRecord.object,
                )
                : structuredClone(stableBase);
              writeAnnotationMark(state.doc, storageKey, desiredRecord.pageNumber, nextBase, {
                base: stored ? stored.o : undefined,
                basePage: stored?.p,
                echoVersions,
              });
              const nativeId = nextBase?.pdfAnnotationId;
              if (nativeId) {
                const tombstoneKey = deletedPdfAnnotationStorageKey(desiredRecord.pageNumber, nativeId);
                if (deletedPdfAnnotations.has(tombstoneKey)) deletedPdfAnnotations.delete(tombstoneKey);
              }
              if (!stored || Number(stored.p) !== Number(desiredRecord.pageNumber)) {
                arrivedLaneKeys.add(storageKey);
              }
              if (stored) laneBaseChanges.updated += 1;
              else laneBaseChanges.added += 1;
            }
          }, opts.origin || 'local');
        }
      }
      // 2026-10-07: `opts.bulkKeys` names a PDF's own markup being imported;
      // its new marks take the bulk lane (one checkpoint, see BULK_ORIGIN).
      const { bulkKeys: requestedBulkKeys, ...syncOpts } = opts;
      const bulkKeys = state.supabase && requestedBulkKeys instanceof Set && requestedBulkKeys.size > 0
        ? requestedBulkKeys
        : null;
      const res = syncByPageToDoc(state.doc, byPage, {
        origin: 'local',
        eraserWriterId: state.writerId,
        viewer,
        stackOrderIgnoreKeys: liveEditStrip.appendedKeys,
        arrivedLaneKeys,
        ...syncOpts,
        ...(bulkKeys ? {
          bulkKeys,
          bulkOrigin: BULK_ORIGIN,
          bulkTransact: (run) => runBulkTransaction(state, run),
        } : {}),
      });
      state.lastByPage = byPage;
      syncTrace('capture-end', { added: res.added, updated: res.updated, removed: res.removed });
      for (const swap of res.reconcile || []) {
        if (swap.to) recordViewerObject(viewer, swap.key, swap.toPage ?? swap.pageKey, swap.to);
      }
      const reconcile = previewSwaps.length > 0
        ? [...(res.reconcile || []), ...previewSwaps]
        : res.reconcile;
      if (dropLiveEditsForMarks(state, liveEditStrip.editedKeys)) notifyLivePreviewListeners(state);
      return {
        ...res,
        ...(reconcile ? { reconcile } : {}),
        added: (Number(res.added) || 0) + laneBaseChanges.added,
        updated: (Number(res.updated) || 0) + laneBaseChanges.updated,
        removed: (Number(res.removed) || 0) + laneBaseChanges.removed,
        normalizedByPage: byPage,
        identityChanged: identityNormalization.changed || res.identityChanged,
      };
    },

    /**
     * Capture an immutable eraser intent before returning control to React.
     * This closes the render/effect window where a remote notification could
     * replace the local page before its writer-scoped survivor lane existed.
     */
    applyEraserMutation(pageNumber, pageAnnotations, eraserMutation) {
      assertHandleWritable(state);
      if (!eraserMutation?.id) return null;
      const current = state.lastByPage || docToByPage(state.doc);
      // Another screen's in-flight mark is neither erased nor written here,
      // not even as an eraser lane's base (w30 review B).
      const previewFree = stripLivePreviewObjects(
        state,
        { [pageNumber]: { ...(pageAnnotations || { objects: [] }), eraserMutation } },
      );
      // w32: nor on another screen's in-flight edit of a mark.
      const liveEditResult = stripLiveEdits(state, previewFree, null, { translate: false });
      const liveEditFree = liveEditResult.byPage;
      const preparedPage = stripLiveEditEraserMutation(liveEditFree[pageNumber]);
      const prepared = {
        ...current,
        [pageNumber]: preparedPage,
      };
      syncByPageToDoc(state.doc, prepared, {
        origin: 'local',
        eraserWriterId: state.writerId,
        viewer: state.viewer,
        onlyPages: [String(pageNumber)],
        stackOrderIgnoreKeys: liveEditResult.appendedKeys,
      });
      const materialized = docToByPage(state.doc);
      state.lastByPage = materialized;
      recordViewerDelivery(state.viewer, materialized);
      return materialized[pageNumber] || { objects: [] };
    },

    /** Read a document-level meta value (e.g. the callouts list). */
    getMeta(key) { return getMetaValue(state.doc, key); },

    /** Write a document-level meta value (idempotent; coarse whole-value). */
    setMeta(key, value) {
      assertHandleWritable(state);
      return setMetaValue(state.doc, key, value, 'local');
    },

    /** Current survey markers as { [annotationId]: marker }. */
    getSurveyMarkers() {
      const markers = docToSurveyMarkers(state.doc);
      recordSurveyMarkerDelivery(state.surveyMarkerViewer, markers);
      if (state.writesWhole) holdDeliveredSurveyMarkers(state.surveyMarkerViewer, markers);
      return markers;
    },

    /** Every device kept here, also one out of sight or on a page nobody sees. */
    getSurveyMarkerKeys() { return [...getSurveyMarkersMap(state.doc).keys()]; },

    /** Devices that went on to another drawing, as they are here now (src/suite/wentOn.js). */
    getMarkersGoneOn() {
      return docToMarkersGoneOn(state.doc);
    },
    setMarkersGoneOn(notes) {
      assertHandleWritable(state);
      setMarkersGoneOn(state.doc, notes);
    },

    /** Push the survey-marker dict into the doc (minimal per-field/line/part diff → ops). */
    applySurveyMarkers(markers, opts = {}) {
      assertHandleWritable(state);
      // survey-marker-fields: one Y.Map entry per field, with checklistResponses
      // per line/part and note per part (#1963). Only fields/lines/parts that
      // changed against what the screen last showed are written.
      const res = syncSurveyMarkersToDoc(state.doc, markers, {
        origin: 'local',
        fieldMaps: surveyMarkerFieldsOn(),
        viewer: state.surveyMarkerViewer,
        ...opts,
      });
      for (const swap of res.reconcile || []) {
        if (swap.to) recordSurveyMarkerObject(state.surveyMarkerViewer, swap.id, swap.to);
      }
      return res;
    },

    /**
     * Commit every domain touched by one eraser gesture in one Y.Doc
     * transaction, then recover non-core effects from the durable outbox.
     */
    async commitEraseIntent(intent, opts = {}) {
      assertHandleWritable(state);
      if (eraseIntentInvolvesLivePreview(state, intent)) {
        return { status: 'cancelled', reason: 'conflict', mutationId: intent?.mutationId };
      }
      const quarantineGeneration = state.historyQuarantineGeneration;
      const materializedByStorageKey = annotationsByStorageKey(docToByPage(state.doc));
      const result = await commitEraseIntentOnDoc({
        doc: state.doc,
        intent,
        ...opts,
        origin: {
          source: 'erase-local',
          historyTag: {
            historyKind: 'erase-commit',
            mutationId: String(intent.mutationId),
          },
        },
        actorUserId: state.actorUserId,
        eraserWriterId: state.writerId,
        materializePageTarget: (target) => (
          materializedByStorageKey.get(String(target.storageKey))?.object
        ),
      });
      if (state.historyQuarantineGeneration !== quarantineGeneration) {
        const surveyMarkers = docToSurveyMarkers(state.doc);
        recordSurveyMarkerDelivery(state.surveyMarkerViewer, surveyMarkers);
        return {
          status: 'cancelled',
          reason: 'authoritative-rollback',
          mutationId: intent.mutationId,
          historyQuarantineGeneration: state.historyQuarantineGeneration,
          byPage: docToByPage(state.doc),
          surveyMarkers,
        };
      }
      if (result.status !== 'committed' && result.status !== 'noop') return result;
      void queueEraseOutboxDrain(state);
      const byPage = docToByPage(state.doc);
      const surveyMarkers = docToSurveyMarkers(state.doc);
      state.lastByPage = byPage;
      recordViewerDelivery(state.viewer, byPage);
      recordSurveyMarkerDelivery(state.surveyMarkerViewer, surveyMarkers);
      return {
        ...result,
        outbox: {
          status: state.eraseEffectConsumer ? 'scheduled' : 'unavailable',
          acknowledged: 0,
          pending: pendingEraseOutboxCount(state.doc, state.actorUserId),
        },
        historyQuarantineGeneration: quarantineGeneration,
        byPage,
        surveyMarkers,
      };
    },

    /** Undo/Redo only one eraser gesture's writer lanes/counter fields. */
    applyEraseHistoryTransition(transition, direction) {
      assertHandleWritable(state);
      const quarantineGeneration = state.historyQuarantineGeneration;
      const result = applyEraseHistoryTransitionOnDoc({
        doc: state.doc,
        transition,
        direction,
        origin: {
          source: 'erase-history-local',
          historyTag: {
            historyKind: direction === 'undo'
              ? 'erase-history-undo'
              : 'erase-history-redo',
            mutationId: String(transition?.mutationId || ''),
          },
        },
      });
      if (state.historyQuarantineGeneration !== quarantineGeneration) {
        return { status: 'conflict', reason: 'authoritative-rollback' };
      }
      if (result.status !== 'applied' && result.status !== 'noop') return result;
      const byPage = docToByPage(state.doc);
      state.lastByPage = byPage;
      recordViewerDelivery(state.viewer, byPage);
      return {
        ...result,
        historyQuarantineGeneration: quarantineGeneration,
        byPage,
        deletedPdfAnnotations: docToDeletedPdfAnnotations(state.doc),
      };
    },

    /** Restore only the exact full-delete eraser lanes captured by Revisions. */
    restoreEraseDeletion(restoreActions, options = {}) {
      assertHandleWritable(state);
      const result = restoreEraseDeletionOnDoc({
        doc: state.doc,
        restoreActions,
        origin: 'erase-history-restore',
        ...options,
      });
      if (result.status !== 'applied' && result.status !== 'noop') return result;
      const byPage = docToByPage(state.doc);
      state.lastByPage = byPage;
      recordViewerDelivery(state.viewer, byPage);
      return {
        ...result,
        byPage,
        deletedPdfAnnotations: docToDeletedPdfAnnotations(state.doc),
      };
    },

    /** Replace the app-owned effect executor and recover pending work now. */
    setEraseEffectConsumer(consumer) {
      assertHandleWritable(state);
      state.eraseEffectConsumer = typeof consumer === 'function' ? consumer : null;
      if (!state.eraseEffectConsumer) {
        state.eraseOutboxRetryAttempt = 0;
        clearEraseOutboxRetry(state);
      }
      return queueEraseOutboxDrain(state);
    },

    /** Explicit diagnostic/manual retry seam. Normal failures retry themselves. */
    drainEraseOutbox(options = {}) {
      return queueEraseOutboxDrain(state, options);
    },

    /**
     * Remove exact stacked ink copies left by old import/sync races. The
     * transaction is observed by the WAL listener above, but local mutations
     * intentionally do not echo to React, so explicitly publish the clean
     * materialization when anything was removed.
     */
    repairStackedInkDuplicates({ notify = true, ...opts } = {}) {
      assertHandleWritable(state);
      const result = repairStackedInkDuplicates(state.doc, opts);
      if (result.removed > 0) {
        state.lastByPage = null;
        if (notify) notifyChange(state);
      }
      return result;
    },

    /**
     * w28: copy marks drawn on older builds (the old `annotations` map) into
     * `marks` once (legacyMarksCarryOver.js). Writes are 'local', so they go
     * through the WAL append path like any edit (split under 256 KB). Local
     * writes do not echo to React, so publish when anything was carried.
     */
    carryOverLegacyMarks({ notify = true } = {}) {
      assertHandleWritable(state);
      const result = carryOverLegacyMarks(state.doc, { origin: 'local' });
      if (legacyCarryOverChangedCount(result) > 0) {
        state.lastByPage = null;
        if (notify) notifyChange(state);
      }
      return result;
    },

    /**
     * w33: shrink what this document already stores (annotationStoreCompaction.js):
     * the old `annotations` map once the carry-over is done, and each mark's
     * dropped fields / derivable polygons. Ordinary 'local' edits (WAL append,
     * split under 256 KB); the next checkpoint of the live doc is then small.
     * Marks read back without the dropped provenance field, so the screen is
     * repainted from the store (an erase compares the screen's copy with it).
     */
    compactAnnotationStore({ notify = true } = {}) {
      assertHandleWritable(state);
      // The pass exists to shrink the checkpoint: its last row then writes
      // one (checkpointDue is acted on after each own append, see appendOp).
      const wasDue = state.checkpointDue;
      state.checkpointDue = true;
      // w35 review A: never a live message. The pass changes nothing anyone
      // sees, and as a v2 overlay (a small store fits the 64-mark / 32 KB
      // budget) other screens showed those marks as this screen's in-flight
      // edit: an erase of them was cancelled as a conflict and their own
      // unsaved change of them reverted until this row landed.
      state.liveSendSuppressed = true;
      let result;
      try {
        result = compactAnnotationStore(state.doc, { origin: 'local' });
      } finally {
        state.liveSendSuppressed = false;
      }
      if (result.batches === 0) state.checkpointDue = wasDue;
      // Another screen's recent checkpoint does not stand in for this one.
      else {
        state.checkpointMustWrite = true;
        // w35 review B: owed until a checkpoint whose bytes hold these rows
        // is accepted (a routine one already encoding does not count).
        state.compactionCheckpointEpoch = state.editEpoch;
      }
      if (result.marksCompacted > 0) {
        state.lastByPage = null;
        if (notify) notifyChange(state);
      }
      return result;
    },

    /** True once realtime is live and has caught up with rows written
     *  while it was connecting (always true without realtime). */
    isRealtimeReady() { return state.realtimePhase === 'ready'; },

    /** Subscribe to changes (local or remote). Returns an unsubscribe fn. */
    onChange(cb) { state.changeListeners.add(cb); return () => state.changeListeners.delete(cb); },

    /** True while durable op appends are succeeding; false after one fails until
     *  it recovers. Lets the viewer stop showing "saved" when writes are failing. */
    isSyncHealthy() { return state.syncHealthy; },

    /** Current durable-write state for user-facing status. */
    getSyncStatus() { return currentSyncStatus(state); },
    // This device's own store holds every edit (it survives a reload offline).
    hasLocalStore() { return !!state.idbProvider; },

    /** Actor-safe status for the shipped actorless IndexedDB recovery store. */
    getLegacyRecoveryStatus() {
      return {
        pending: state.legacyRecoveryPending,
        unresolvedEntries: state.legacyUnresolvedEntries,
      };
    },

    /** Subscribe to sync-health transitions ({ healthy, error }). Returns an
     *  unsubscribe fn. Fires only on an actual healthy⇄failing transition. */
    onSyncStatus(cb) { state.syncListeners.add(cb); return () => state.syncListeners.delete(cb); },

    /** Definitive accepted-state rollback events. Unlike sync health, this
     *  fires for every rollback even when the handle was already unhealthy. */
    onHistoryQuarantine(cb) {
      return subscribeHistoryQuarantine(state, cb);
    },

    getHistoryQuarantineGeneration() {
      return state.historyQuarantineGeneration;
    },

    /** Force a compacted snapshot now (e.g. on explicit save). */
    async flushSnapshot() {
      assertHandleWritable(state);
      await catchUpTail(state);
      await drainStateQueues(state);
      const result = await writeSnapshot(state, captureSnapshotOptions(state));
      await finalizeSnapshotResult(state, result);
      await drainStateQueues(state);
      return result?.ok === true;
    },

    /** Wait until all queued appends have hit the backend. */
    async drain() {
      assertStateWritable(state);
      await drainStateQueues(state);
      assertStateWritable(state);
    },

    /**
     * 2026-10-07: resolves true once every bulk import (applyByPage
     * `bulkKeys`) is in a stored checkpoint, false if this handle gave up on
     * it (closed first, or the document refused it). True when there is none.
     */
    whenBulkSaved() {
      if (state.bulk.pending.length === 0 && state.bulk.unaccepted.size === 0) return Promise.resolve(true);
      return state.bulk.waiter ? state.bulk.waiter.promise : Promise.resolve(false);
    },

    destroy() {
      if (state.closePromise) return state.closePromise;
      state.closePromise = (async () => {
      // closePromise gates the observer before any awaited work completes.
      // Already-queued edits and this writer's pending effect receipts drain;
      // new edits belong only to the next viewer of the shared registry doc.
      unregisterActiveState(state);
      state.eraseOutboxClosing = true;
      clearEraseOutboxRetry(state);
      closeLivePreviews(state);
      if (state.deleted) {
        state.destroyed = true;
      }
      if (state.snapshotTimer) { clearTimeout(state.snapshotTimer); state.snapshotTimer = null; }
      clearDueCheckpointTimer(state);
      if (state.outboxReplayTimer) {
        clearTimeout(state.outboxReplayTimer);
        state.outboxReplayTimer = null;
      }
      clearGapRepairTimer(state);
      clearTimeout(state.withoutLiveTimer);
      clearRealtimeCatchupRetry(state);
      state.realtimeSubscribed = false;
      clearRealtimeRowRecovery(state);
      if (state.onPageHide && typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('pagehide', state.onPageHide);
        state.onPageHide = null;
      }
      // An import checkpoint waiting to retry goes now (one last try).
      if (state.bulk.wake) state.bulk.wake();
      // Final checkpoint before teardown so the latest state is durable even if a
      // debounce was still pending. (Mark destroyed AFTER, so the write proceeds.)
      await drainStateQueues(state);
      await state.catchupChain.catch(() => {}); // let an in-flight catch-up page finish cleanly
      await state.authoritativeChain.catch(() => {});
      await state.eraseOutboxDrain.catch(() => {});
      // An effect that was already running can acknowledge after the first
      // drain. Include that exact receipt before taking the final checkpoint.
      await drainStateQueues(state);
      // w33: only when this screen wrote enough since its last checkpoint (or
      // a durability gap needs the repair checkpoint). A screen that only
      // watched, or wrote a few rows, leaves them to the WAL: a reopen reads
      // that short tail after the existing checkpoint.
      if (state.supabase && routineCheckpointWanted(state)) {
        try {
          await writeRoutineCheckpoint(state);
        } catch { /* */ }
      }
      // A final checkpoint can settle snapshot-only edits; give their live
      // re-send one attempt before the handle goes away.
      if (state.liveResendTimer) { clearTimeout(state.liveResendTimer); state.liveResendTimer = null; }
      scheduleLiveResend(state);
      await state.liveResendChain.catch(() => {});
      if (state.liveResendTimer) { clearTimeout(state.liveResendTimer); state.liveResendTimer = null; }
      state.destroyed = true;
      // Detach the local-mutation observer: registry docs survive destroy by
      // design (undo/state across reopen), so leaving the listener attached
      // would accumulate one dead observer per open/close cycle.
      if (state.onDocUpdate) { try { state.doc.off('update', state.onDocUpdate); } catch { /* */ } }
      state.stopRowNotes?.();
      state.stopOtherTabs?.();
      // A close soon after an open: write its receipt and fill the offline
      // copy first.
      await writeOpenReceipt(state);
      flushDeferredPersistence(state);
      destroyLocalPersistence(state);
      try { await state.outbox?.close?.(); } catch { /* */ }
      destroyAcceptedDoc(state);
      breakCheckpointMirror(state.checkpointMirror);
      try { state.stagedDocRaw?.destroy(); } catch { /* */ }
      releasePersistedCandidate(state);
      try { state.legacyPersistenceDoc?.destroy(); } catch { /* */ }
      // Release the registry doc (the registry never destroys — keeps undo/state
      // across reopen). Only destroy a doc we were explicitly handed (tests).
      if (state.ownsRegistryDoc) releaseYDoc(state.registryKey);
      else { try { state.doc.destroy(); } catch { /* */ } }
      })();
      return state.closePromise;
    },
  };
}

/**
 * Purge the LOCAL durable copy of a document's annotations (IndexedDB + the
 * in-memory registry doc). Call this when a document is hard-deleted so a
 * same-content re-upload (which dedups to the same id) cannot resurrect the old
 * marks from local storage. The cloud rows are removed by the documents-row
 * delete cascade.
 */
export async function purgeAnnotationDoc(documentId) {
  if (!documentId) return;
  const purgeError = deletedDocumentError(documentId);
  const activeStates = [...(ACTIVE_STATES.get(documentId) || [])];
  for (const state of activeStates) {
    state.deleted = true;
    state.destroyed = true;
    unregisterActiveState(state);
    if (state.snapshotTimer) {
      clearTimeout(state.snapshotTimer);
      state.snapshotTimer = null;
    }
    clearDueCheckpointTimer(state);
    if (state.outboxReplayTimer) {
      clearTimeout(state.outboxReplayTimer);
      state.outboxReplayTimer = null;
    }
    clearGapRepairTimer(state);
    clearTimeout(state.withoutLiveTimer);
    clearRealtimeCatchupRetry(state);
    state.realtimeSubscribed = false;
    clearRealtimeRowRecovery(state);
    if (state.onDocUpdate) {
      try { state.doc.off('update', state.onDocUpdate); } catch { /* already detached */ }
      state.onDocUpdate = null;
    }
    if (
      state.onPageHide
      && typeof window !== 'undefined'
      && typeof window.removeEventListener === 'function'
    ) {
      window.removeEventListener('pagehide', state.onPageHide);
      state.onPageHide = null;
    }
    state.doc.transact(() => {
      for (const mapName of DURABLE_MAP_NAMES) {
        const map = state.doc.getMap(mapName);
        for (const key of [...map.keys()]) map.delete(key);
      }
    }, PERMISSION_ROLLBACK_ORIGIN);
    state.lastByPage = null;
    markSyncHealth(state, false, purgeError);
    notifyChange(state);
    destroyLocalPersistence(state);
    state.stopRowNotes?.();
    state.stopOtherTabs?.();
    state.stopRowNotes = null;
  }

  // Exact legacy keys plus a delimiter-scoped actor prefix. `doc1` must never
  // purge `doc10`, and the old Phase-27 raw registry key must not survive.
  purgeYDoc(documentId);
  purgeYDoc(`${REGISTRY_PREFIX}${documentId}`);
  purgeYDocsByPrefix(`${REGISTRY_PREFIX}${documentId}:`);

  const generationPrefix = `annotationPersistenceGeneration:${documentId}:`;
  const actorsKey = persistenceActorsKey(documentId);
  const databaseNames = new Set([
    `anno-${documentId}`,
    documentId,
  ]);
  const generationKeys = [];
  const purgeErrors = [];
  try {
    if (typeof localStorage !== 'undefined') {
      const knownActors = JSON.parse(localStorage.getItem(actorsKey) || '[]');
      for (const actorScope of knownActors) {
        databaseNames.add(`anno-${documentId}-actor-${actorScope}-g0`);
      }
      for (let index = 0; index < localStorage.length; index += 1) {
        const key = localStorage.key(index);
        if (!key?.startsWith(generationPrefix)) continue;
        generationKeys.push(key);
        const actorScope = key.slice(generationPrefix.length);
        const generation = Math.max(0, Number(localStorage.getItem(key)) || 0);
        for (let value = 0; value <= generation; value += 1) {
          databaseNames.add(`anno-${documentId}-actor-${actorScope}-g${value}`);
        }
      }
    }
  } catch (error) {
    purgeErrors.push(error);
  }

  try {
    if (typeof indexedDB !== 'undefined') {
      if (typeof indexedDB.databases === 'function') {
        const databases = await indexedDB.databases();
        for (const entry of databases || []) {
          if (
            entry?.name === documentId
            || entry?.name === `anno-${documentId}`
            || entry?.name?.startsWith(`anno-${documentId}-actor-`)
          ) databaseNames.add(entry.name);
        }
      }
      const { clearDocument } = await import('y-indexeddb');
      const results = await Promise.allSettled(
        [...databaseNames].map((name) => clearDocument(name)),
      );
      for (const result of results) {
        if (result.status === 'rejected') purgeErrors.push(result.reason);
      }
    }
  } catch (error) {
    purgeErrors.push(error);
  }

  let outbox = null;
  try {
    outbox = await createAnnotationOutbox();
    await outbox.deleteDocument(documentId);
  } catch (error) {
    purgeErrors.push(error);
  } finally {
    try { await outbox?.close?.(); } catch (error) { purgeErrors.push(error); }
  }

  if (purgeErrors.length === 0) {
    try {
      if (typeof localStorage !== 'undefined') {
        for (const key of generationKeys) localStorage.removeItem(key);
        localStorage.removeItem(actorsKey);
        localStorage.removeItem(`cloudSyncQueue_${documentId}`);
      }
    } catch (error) {
      purgeErrors.push(error);
    }
  }

  if (purgeErrors.length > 0) {
    throw new AggregateError(
      purgeErrors,
      `annotation document ${documentId} local purge incomplete`,
    );
  }
}

export const __test = {
  causalDependenciesForUpdate,
  clockRangeDecodeCount: () => clockRangeDecodes,
  stagedBuildCount: () => stagedBuilds,
  acceptedBuildCount: () => acceptedBuilds,
  advanceStateVector,
  keptStagedUpdateCount: (handle) => testStates.get(handle)?.unbuiltStagedUpdates.length ?? null,
  bytesToPgHex,
  pgHexToBytes,
  emitHistoryQuarantine,
  subscribeHistoryQuarantine,
};
