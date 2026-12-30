// src/hooks/useAnnotationDoc.js
//
// Connects the viewer's React annotation state to the durable Yjs store
// (annotationDocSync). This is the rebuild's app-side seam: a thin capture +
// hydrate layer that sits AROUND the existing `annotationsByPage` state
// (which, post-R2.2-flip, carries callouts as projected data.type==='callout'
// groups), so everything that already produces that state — draw, erase, edit,
// callout create/move/delete, undo/redo, embedded import — becomes durable
// automatically, with no changes to any of that logic.
//
// How it stays loop-free without flags: pushing state into the store is a
// minimal diff (syncByPageToDoc / setMeta produce ZERO ops when nothing
// changed), so re-capturing store-originated state is a harmless no-op. Local
// edits do NOT echo back from the store (the sync layer only notifies on REMOTE
// ops), so the viewer's per-page render metadata is never clobbered.

import { useEffect, useLayoutEffect, useRef, useState, useCallback } from 'react';
import { flushAnnotationDoc } from '../utils/flushAnnotationDoc.js';
import { supabase } from '../supabaseClient.js';
import { openAnnotationDoc, getClientId } from '../services/annotationDocSync.js';
import {
  META_MAP,
  getAnnotationsMap,
  preserveTransientPagePresentationState,
  getMetaValue,
  metaKeyChanged,
  setMetaValue as setMetaValueOnDoc,
} from '../services/annotationDocStore.js';
import { withFileMarks, withoutFileMarks } from '../utils/fileMarks.js';
import { applyReconcileSwaps, applySurveyMarkerReconcile } from '../utils/annotationReconcile.js';
import {
  bulkImportSliceSize,
  heldImportMarksGone,
  keepHeldImportMarks,
  meterBulkImport,
  nextImportTurn,
} from '../utils/bulkImportMeter.js';
import { viewMotionWait } from '../utils/viewMotion.js';
import {
  ANNOTATION_HYDRATION_PREVIEW_SOURCE,
  ANNOTATION_HYDRATION_UNAVAILABLE_SOURCE,
} from '../utils/annotationHydrationGate.js';
import { claimBodyReadOnly } from '../utils/readOnlyBodyReasons.js';
import {
  mergeOpeningKeyedEdits,
  mergeOpeningListEdits,
  mergeOpeningMarkEdits,
  noteOpeningPaint,
  openingBaselineAt,
} from '../utils/openingEditsMerge.js';
import { syncTrace, syncTraceEnabled } from '../services/syncTrace.js';
import {
  migrateCalloutsMetaToAnnotationsMap,
  getUnmigratedMetaCallouts,
} from '../services/calloutMetaMigration.js';
import {
  projectCalloutsIntoByPage as projectCalloutsIntoByPageShared,
  deriveCalloutsFromByPage,
} from '../utils/calloutAnnotationBridge.js';
import {
  legacyCarryOverWaitsForEmbeddedImport,
  legacyMarksCarryOverPending,
} from '../services/legacyMarksCarryOver.js';
import {
  EMBEDDED_IMPORT_INCOMPLETE_KEY,
  EMBEDDED_IMPORT_MARKER_KEY,
} from '../utils/embeddedImportGate.js';
import {
  annotationStoreCompactionPending,
  annotationStoreCompactionReady,
} from '../services/annotationStoreCompaction.js';
import { isFeatureOn } from '../featureFlags.js';
import { showToast } from '../utils/toast';
import { offlineDocuments, isNetworkFailure, openedFromUnverifiedCopy, unverifiedCopySha, forgetUnverifiedCopy, holdOfflineCopy, heldOfflineCopy, heldOfflineCopySha, releaseOfflineCopy, OFFLINE_COPY_OPENED_EVENT } from '../services/offlineDocuments.js';
import { isDeviceDocumentId } from '../services/deviceFiles.js';
import { isDocumentWaiting, readWaiting, subscribeWaiting } from '../services/offlineLibrary.js';
import { noteUnsentMarks, noteOfflineCopyOpen, forgetUnsentMarks, noteWorkGoneOn } from '../services/offlineMarksSender.js';
import { sealCutoverIfCovered } from '../services/legacyCutoverSeal.js';
import { loadAllNonSurveyMarkerAnnotations } from '../services/annotationCloudSync.js';
import { invalidateDocumentMetadata, resolveDocumentMetadata } from '../services/documentMetadataResolver.js';
import { presentEditBlocked } from '../utils/viewOnlyRefusal.js';
import { announceRemoteAnswers } from '../utils/remoteAnswerChanges.js';
import { onServerBack } from '../utils/serverReachable.js';

const SPACES_KEY = 'spaces';
function livePreviewPublicChannelInDev() {
  if (!import.meta.env?.DEV) return false;
  try { return globalThis.localStorage?.getItem('survey:livePreviewPublicChannel') === '1'; } catch { return false; }
}

// w30: add other screens' in-flight new marks (handle.getLivePreviewByPage)
// to a page list read from the document. A mark the document already holds
// wins; the page list is returned unchanged when there is nothing to add.
const EMPTY_LIVE_MARKER_OVERLAY = Object.freeze({ markers: new Map(), spaces: null });

function withLivePreviews(byPage, handle) {
  // w32: the handle also applies other screens' in-flight EDITS (a move,
  // restyle, erase or delete shows before its WAL row) — display only, the
  // handle's applyByPage takes them back out of every capture.
  if (typeof handle?.withLiveOverlays === 'function') return handle.withLiveOverlays(byPage);
  const overlay = handle?.getLivePreviewByPage?.();
  if (!overlay || Object.keys(overlay).length === 0) return byPage;
  const next = { ...(byPage || {}) };
  for (const [pageNumber, objects] of Object.entries(overlay)) {
    const page = next[pageNumber] || { objects: [] };
    const present = new Set((page.objects || []).map((object) => (
      object?.data?.id ?? object?.id ?? null
    )).filter((id) => id != null).map(String));
    const added = objects.filter((object) => {
      const id = object?.data?.id ?? object?.id ?? null;
      return id == null || !present.has(String(id));
    });
    if (added.length > 0) next[pageNumber] = { ...page, objects: [...(page.objects || []), ...added] };
  }
  return next;
}

// w28: how long a writable open waits for the PDF's own embedded import
// before carrying old marks anyway (see the carry-over effect below).
const LEGACY_CARRY_WAIT_MS = 60_000;
// ...and the random spread before carrying, so two screens that open at once
// rarely carry at once.
const LEGACY_CARRY_JITTER_MS = 1_500;
// w33: the one-time store compaction runs this long after realtime is ready
// (plus a random spread): after the carry-over and away from the open's own
// work (first paint, embedded import).
const STORE_COMPACTION_DELAY_MS = 6_000;
const STORE_COMPACTION_JITTER_MS = 3_000;
// Failed-open retry (w26): 2 s, 4 s, 8 s ... capped at 60 s, 8 tries per document.
const OPEN_RETRY_BASE_DELAY_MS = 2_000;
const OPEN_RETRY_MAX_DELAY_MS = 60_000;
const OPEN_RETRY_MAX_ATTEMPTS = 8;
// Opened from the device copy while the device says it is online (the server
// was unreachable): ask the server again after 30 s, 60 s, then every 2 min.
const OFFLINE_RETRY_BASE_MS = 30_000;
const OFFLINE_RETRY_MAX_MS = 120_000;
const SERVER_ANSWER_TIMEOUT_MS = 8_000;

/* Is the server back? A tiny read of the document row must come back clean.
   A failed fetch, no reply in time, a 5xx or an auth error all mean "not
   yet": the device copy stays open, because reopening on a sick server would
   tear down a working copy for an open that fails. */
async function serverAnswers(supabase, documentId) {
  if (!supabase?.from) return null;
  try {
    const ask = supabase.from('documents').select('id, content_sha256').eq('id', documentId).limit(1);
    const timeout = new Promise((resolve) => setTimeout(() => resolve({ timedOut: true }), SERVER_ANSWER_TIMEOUT_MS));
    const reply = await Promise.race([ask, timeout]);
    if (!reply || reply.timedOut || reply.error) return null;
    const row = Array.isArray(reply.data) ? reply.data[0] : reply.data;
    return { sha: row?.content_sha256 ? String(row.content_sha256).toLowerCase() : null };
  } catch {
    return null;
  }
}
/* The PDF on screen came from a kept copy nobody vouched for: server marks
   may join it only once the server shows it still has that very file (both
   hashes known and equal). 'stale' when it has another file; 'unknown' when
   either hash is missing (a page save can clear the server's), which is
   treated like 'stale': stay on the device copy until the tab reopens. */
function unverifiedCopyVerdict(documentId, answer) {
  // A held copy (#1997) is checked against the file its offline marks were
  // drawn on, in every tab, however the PDF on screen was opened.
  const held = heldOfflineCopy(documentId);
  if (!held && !openedFromUnverifiedCopy(documentId)) return 'ok';
  const mine = (held && heldOfflineCopySha(documentId)) || unverifiedCopySha(documentId);
  if (!answer?.sha || !mine) return 'unknown';
  return answer.sha === String(mine).toLowerCase() ? 'ok' : 'stale';
}
// A deleted document or a permission denial: no retry and no device copy.
function isPermanentOpenFailure(err) {
  const code = String(err?.code || '');
  return code === 'ANNOTATION_DOCUMENT_DELETED'
    || code === '42501'
    || /permission denied|row.level security/i.test(err?.message || '');
}
// An erase made while the store opens waits at most this long for it.
const OPEN_WAIT_MAX_MS = 20_000;

function pageCount(byPage) {
  let n = 0;
  for (const k of Object.keys(byPage || {})) n += (byPage[k]?.objects?.length || 0);
  return n;
}

// ---------------------------------------------------------------------------
// Callout-unification Slice 6 (2026-07-17) — callouts ride the annotations map.
//
// `useAnnotationDoc` is the LIVE cloud hydration seam (the legacy
// `useAnnotationCloudSync` hydrate effect is dead — invoked with
// hydrateEnabled=false). Callouts persist per-annotation in the flat Y.Doc
// `annotations` map like every other type: the projected callout group
// (data.type==='callout', with the verbatim normalized payload embedded as
// data.legacyCallout) IS the durable record. The coarse `calloutsList` META
// blob is retired — this hook no longer writes it, and legacy docs are
// converted on open by migrateCalloutsMetaToAnnotationsMap (one-time, then the
// meta is tombstoned to null).
//
// Read path: handle.getByPage() already returns the callout groups inside the
// normal byPage shape, so setAnnotationsByPage delivers them to the shared
// dispatch (PDFViewer derives callouts[] from annotationsByPage — R2.2 flip).
//
// Geometry/device-independence: group children are stored in UNSCALED PDF
// page-pixel units (intrinsic PDF dims — identical on every client), and the
// exact normalized fractions travel inside data.legacyCallout. On hydrate,
// when local page dims are already measured we normalize the callout layer
// through the shared projector (lossless, idempotent — a steady-state re-open
// re-produces byte-identical JSON, so the capture below emits ZERO ops). When
// dims are NOT yet measured we paint the stored geometry verbatim; PDFViewer's
// pageSizes-measure effect (the reactive re-projection keyed on [pageSizes])
// rebuilds the callout children from legacyCallout the moment real dims land —
// which is why the old BLOCKER-2 re-projection apparatus in this hook was
// removed in Slice 6 (pageSizes always transitions on a fresh open: it is
// reset + re-measured per document).
//
// Thin alias kept so the call-site shape matches the rest of the keystone code
// (the old calloutsInSharedStore() gate was permanently ON and has been inlined
// away; the bridge stays dependency-free so it is importable in Node --test).
function projectCalloutsIntoByPage(byPage, calloutsList, pageSizes, options) {
  return projectCalloutsIntoByPageShared(byPage, calloutsList, pageSizes, options);
}

// ---------------------------------------------------------------------------
// Slice 6 hardening (2026-07-17) — viewer-safe migration + read-only fallback.
//
// The meta→map migration WRITES (map entries + tombstone), and the durable log
// (annotation_updates INSERT) is RLS-gated to editors. Running it on a
// viewer-tier open put the sync layer into a permanent error state (every RLS
// rejection → BL-24 eager snapshot → also rejected) on nearly every legacy doc.
// So:
//   * the migration only runs when the resolved document role is confirmed
//     writable ('owner'/'editor' from get_my_document_role via YDocProvider);
//   * viewer / not-yet-resolved roles get a READ-ONLY fallback instead: the
//     unmigrated meta callouts are projected into the LOCAL byPage so they
//     still render, with zero Y.Doc ops, and their ids are stripped back out
//     of every capture (below) so the local projection can never become the
//     first diff the capture pushes;
//   * the next confirmed-writable open (or this session, the moment the role
//     resolves writable) performs the real migration.
// ---------------------------------------------------------------------------

function isWritableDocRole(role) {
  return role === 'owner' || role === 'editor';
}

// Remove the read-only-fallback callout projections (identified by id) from a
// byPage before it is pushed into the doc. There is NO role gate anywhere in
// the capture path — server-side RLS is the only write enforcement — so the
// hook's own local projection must stay capture-invisible. Pages without a
// fallback callout keep their bucket by reference (preserves the per-page
// fast diff in applyByPage).
function stripMetaFallbackCallouts(byPage, fallbackIds) {
  if (!fallbackIds || fallbackIds.size === 0) return byPage;
  const src = byPage || {};
  const isFallbackCallout = (o) =>
    o?.data?.type === 'callout' && o?.data?.id != null && fallbackIds.has(String(o.data.id));
  let changed = false;
  const out = {};
  for (const key of Object.keys(src)) {
    const page = src[key];
    const objects = Array.isArray(page?.objects) ? page.objects : null;
    if (objects && objects.some(isFallbackCallout)) {
      changed = true;
      out[key] = { ...page, objects: objects.filter((o) => !isFallbackCallout(o)) };
    } else {
      out[key] = page;
    }
  }
  return changed ? out : byPage;
}

// Shared by the open path (role already resolved) and the late-resolution
// effect (role resolves after hydrate). Returns true when the migration ran
// (including a verified-nothing-to-do run); false only when it threw.
function runDurableCalloutMigration(handle, pageSizes, documentId) {
  try {
    const migration = migrateCalloutsMetaToAnnotationsMap(handle.doc, {
      pageSizes: pageSizes || {},
    });
    if (migration.migrated || migration.tombstoned || migration.droppedCount > 0) {
      console.log('[useAnnotationDoc] calloutsList meta migration', {
        documentId,
        migrated: migration.migrated,
        tombstoned: migration.tombstoned,
        calloutCount: migration.calloutCount,
        migratedCount: migration.migratedCount,
        droppedCount: migration.droppedCount,
        source: migration.source,
      });
    }
    return true;
  } catch (err) {
    // Never let a migration failure block hydration — legacy meta callouts
    // simply stay in the meta (and render via the fallback) until a later
    // writable open retries.
    console.error('[useAnnotationDoc] calloutsList meta migration failed', err?.message);
    return false;
  }
}

function runDurableStackedInkRepair(handle, documentId, opts = {}) {
  try {
    const result = handle.repairStackedInkDuplicates?.(opts);
    if (result?.removed > 0) {
      console.warn('[useAnnotationDoc] removed stacked duplicate ink', {
        documentId,
        scanned: result.scanned,
        duplicateGroups: result.duplicateGroups,
        removed: result.removed,
      });
    }
    return result || {};
  } catch (err) {
    // Never block hydration. An exact repair can safely retry on the next
    // confirmed-writable open if local storage or persistence is unavailable.
    console.error('[useAnnotationDoc] stacked ink repair failed', err?.message);
    return null;
  }
}

// w28 (2026-09-24): marks drawn on older builds live in the old `annotations`
// map, which the per-field store does not read. The owner wants them shown,
// so the first writable open of each document copies them into `marks` once
// (legacyMarksCarryOver.js: old ids, never overwrites, marker last). Viewers
// and an unresolved role never write. Returns the result, or null on error
// (never blocks hydration; the next writable open retries).
function runLegacyMarksCarryOver(handle, documentId, { notify, reason }) {
  if (typeof handle?.carryOverLegacyMarks !== 'function') return null;
  try {
    const result = handle.carryOverLegacyMarks({ notify });
    if (result?.status === 'done') {
      console.log('[useAnnotationDoc] carried marks from older builds', {
        documentId,
        reason,
        carried: result.carried,
        alreadyPresent: result.alreadyPresent,
        alreadyCarried: result.alreadyCarried,
        editedPdfReplaced: result.editedPdfReplaced,
        editedPdfCreated: result.editedPdfCreated,
        editedPdfSkipped: result.editedPdfSkipped,
        editedPdfDeferred: result.editedPdfDeferred,
        markerWritten: result.markerWritten,
        eligible: result.eligible,
        skippedPdfImported: result.skippedPdf,
        skippedUnreadable: result.skippedInvalid,
        batches: result.batches,
      });
    }
    return result;
  } catch (err) {
    console.error('[useAnnotationDoc] carrying marks from older builds failed', err?.message);
    return null;
  }
}

export function useAnnotationDoc({
  documentId,
  userId,
  enabled,
  isActive = true,
  annotationsByPage,
  setAnnotationsByPage,
  spaces,
  setSpaces,
  surveyMarkers,
  setSurveyMarkers,
  // The unscaled per-page PDF pixel sizes ({ [page]: { width, height } }) the
  // SVG layer inverts callouts with. Passed as a ref so the hydrate-time callout
  // normalization and the meta migration read the latest measured sizes (sizes
  // may arrive after the doc opens; unmeasured pages are handled — see the
  // Slice 6 module comment above).
  pageSizesRef,
  // The resolved document role ('owner'|'editor'|'viewer'|null) from
  // YDocProvider's get_my_document_role fetch. Gates the meta→map migration:
  // only a confirmed-writable role may run it (see the Slice 6 hardening
  // comment above). Resolves async, so it is read through a ref at open time
  // and a dedicated effect re-checks when it lands late.
  docRole = null,
  eraseEffectConsumer = null,
  onHistoryQuarantine = null,
  // Optional { current: { until } }: while Date.now() < until the capture
  // below skips writing. PDFViewer holds it during a colour-slider drag so
  // only the released value reaches the document (UX 2026-09-23, smooth
  // sliders); it always lifts on release or after 1.5s and then re-renders,
  // so the next capture writes the full current state.
  capturePauseRef = null,
  // w33: a locked document refuses every write (WAL lock gate); the one-time
  // store compaction below never runs while it is locked.
  documentLocked = false,
  // Open speed (round 5): () => Promise that settles once the viewer has drawn
  // a page of this PDF (see whenFirstPageDrawn in annotationDocSync).
  whenFirstPageDrawn = null,
  onPreviewLayers = null,
  // Called just before the store's live marker changes are set (not the
  // opening load), so the viewer mirrors them to document_annotations (#1917).
  onLiveSurveyMarkers = null,
}) {
  const handleRef = useRef(null);
  const whenFirstPageDrawnRef = useRef(whenFirstPageDrawn);
  whenFirstPageDrawnRef.current = whenFirstPageDrawn;
  const onPreviewLayersRef = useRef(onPreviewLayers);
  onPreviewLayersRef.current = onPreviewLayers;
  const onLiveSurveyMarkersRef = useRef(onLiveSurveyMarkers);
  onLiveSurveyMarkersRef.current = onLiveSurveyMarkers;
  const eraseEffectConsumerRef = useRef(eraseEffectConsumer);
  const eraseEffectConsumerProxyRef = useRef(null);
  const onHistoryQuarantineRef = useRef(onHistoryQuarantine);
  eraseEffectConsumerRef.current = eraseEffectConsumer;
  onHistoryQuarantineRef.current = onHistoryQuarantine;
  if (!eraseEffectConsumerProxyRef.current) {
    eraseEffectConsumerProxyRef.current = (...args) => {
      const consumer = eraseEffectConsumerRef.current;
      if (typeof consumer !== 'function') {
        throw new Error('erase effect consumer is not ready');
      }
      return consumer(...args);
    };
  }
  const readyRef = useRef(false);
  const byPageRef = useRef(annotationsByPage);
  const spacesRef = useRef(spaces);
  const surveyMarkersRef = useRef(surveyMarkers);
  const docRoleRef = useRef(docRole);
  // Ids of legacy meta callouts projected LOCALLY by the read-only fallback —
  // stripped out of every capture until the durable migration lands.
  const metaFallbackIdsRef = useRef(new Set());
  // Marks that came inside the PDF, shown here before any editor's open
  // stored them (utils/fileMarks.js): { pageNumber: marks } or null. On
  // screen only: every capture leaves them out, as the fallback above.
  const fileMarksRef = useRef(null);
  // documentId whose durable migration already ran this mount (idempotence is
  // the module's job; this just avoids re-running on unrelated re-renders).
  const migrationDoneRef = useRef(null);
  const inkRepairDoneRef = useRef(null);
  // 2026-10-07 (first-open save): ids of the PDF's own marks being imported
  // (beginBulkImport). The capture hands them to the store as a bulk import:
  // saved as one checkpoint, never ahead of (or in the way of) the user's
  // own edits. Each id leaves the set once the store has it.
  const bulkImportKeysRef = useRef(new Set());
  // 2026-10-28: the capture stores those marks a few dozen at a time
  // (bulkImportMeter.js): the keys the last capture held back, what storing
  // one cost, the next share's turn (if one is scheduled), and who waits for
  // the last share (whenBulkImportSaved).
  const heldImportKeysRef = useRef(new Set());
  // The screen the held marks were last seen on.
  const heldScreenRef = useRef(null);
  const importMsPerMarkRef = useRef(0);
  const importTurnRef = useRef(null);
  const importHeldSinceRef = useRef(null);
  const importDrainWaitersRef = useRef([]);
  const captureIntoStoreRef = useRef(null);
  // w29 preview: what the viewer held before the first early paint for this
  // document (byPage null = no preview shown since the last successful
  // hydrate). Kept across failed-open retries of the same document, so marks
  // painted by a failed attempt are never taken for the viewer's own. The
  // early paint is display-only: an empty store is never seeded from it.
  const prePreviewRef = useRef({ documentId: null, byPage: null });
  // Owner 2026-11-02: every tool works the moment the PDF shows, while the
  // store is still opening. What the store last put on the screen
  // (`byPage`/`spaces`/`surveyMarkers`; null until the user first touches the
  // document) is the baseline each later load compares the screen with, so
  // the user's own edits are laid on top of it instead of painted over
  // (openingEditsMerge.js). `done` once the open finished.
  const openingEditsRef = useRef({ documentId: null, byPage: null, spaces: null, surveyMarkers: null, done: false });
  // The last paint asked for while opening (noteOpeningPaint).
  const openingPaintRef = useRef(null);
  // Callers that need the open store (an erase) wait here instead of failing
  // during the opening second: resolve(true) once hydrated, false otherwise.
  const openWaitersRef = useRef([]);
  const openInProgressRef = useRef(false);
  // True once the hydrate has been committed to the screen and captured.
  const hydratedRef = useRef(false);
  const [initialHydration, setInitialHydration] = useState({ ready: false, source: 'pending', count: 0, documentId: null });
  // A failed open (e.g. the WAL tail read timing out) is retried with backoff
  // instead of leaving the page covered forever (w26). Bumping the tick re-runs
  // the open effect; the failure count is per document.
  const [openRetryTick, setOpenRetryTick] = useState(0);
  const openFailuresRef = useRef({ documentId: null, count: 0 });
  // Available offline (beta flag offline-docs, 2026-11-10): a document this
  // user keeps on the device opens its marks from the device copy when the
  // server cannot be asked. Edits go to that copy; the next open with signal
  // sends them (reconcilePersistedLocalState). True while this open is local.
  const [offlineCopy, setOfflineCopy] = useState(false);
  // 'gone' | 'locked' | 'denied' once the server turns an edit down (42501):
  // the document was moved to Archive or deleted, locked, or this person's
  // access was lowered. The viewer then stops the tools and says why.
  const [editBlocked, setEditBlocked] = useState(null);
  const offlineOpenRef = useRef({ documentId: null, networkFailed: false });
  const clearEditBlockedRef = useRef(null);
  const [deletedPdfAnnotations, setDeletedPdfAnnotations] = useState([]);
  const [syncStatus, setSyncStatus] = useState({ stage: 'idle', healthy: true, error: null });
  // The handle opened from the device copy (offline-docs / device-files), if any.
  const localOpenRef = useRef(null);
  // w53: other screens' in-flight Survey Marker / spaces changes, DRAWN only
  // (never written to surveyMarkers / spaces, so the capture never saves
  // them): { markers: Map<id, record|null>, spaces: Array|null }.
  const [liveMarkerOverlay, setLiveMarkerOverlay] = useState(EMPTY_LIVE_MARKER_OVERLAY);
  const [syncQueueSize, setSyncQueueSize] = useState(0);

  byPageRef.current = annotationsByPage;
  spacesRef.current = spaces;
  surveyMarkersRef.current = surveyMarkers;
  docRoleRef.current = docRole;

  // Open the durable doc on documentId; hydrate from it (authoritative) or seed
  // it with whatever the viewer already has (covers marks drawn/imported before
  // the id resolved).
  useEffect(() => {
    if (!enabled || !documentId || !userId) {
      openInProgressRef.current = false;
      hydratedRef.current = false;
      settleOpenWaiters(false);
      setSyncStatus({ stage: 'idle', healthy: true, error: null });
      setSyncQueueSize(0);
      setDeletedPdfAnnotations([]);
      return undefined;
    }
    let cancelled = false;
    let unsubscribeSync = null;
    let unsubscribeHistoryQuarantine = null;
    let unsubscribeLivePreview = null;
    let retryTimer = null;
    readyRef.current = false;
    metaFallbackIdsRef.current = new Set();
    fileMarksRef.current = null;
    migrationDoneRef.current = null;
    inkRepairDoneRef.current = null;
    bulkImportKeysRef.current = new Set();
    heldImportKeysRef.current = new Set();
    heldScreenRef.current = null;
    importTurnRef.current = null;
    settleImportDrain(false);
    if (prePreviewRef.current.documentId !== documentId) {
      prePreviewRef.current = { documentId, byPage: null };
    }
    // A failed-open retry keeps the edits made so far (same document).
    if (openingEditsRef.current.documentId !== documentId || openingEditsRef.current.done) {
      openingEditsRef.current = { documentId, byPage: null, spaces: null, surveyMarkers: null, done: false };
    }
    openInProgressRef.current = true;
    hydratedRef.current = false;
    if (openFailuresRef.current.documentId !== documentId) {
      openFailuresRef.current = { documentId, count: 0 };
    }
    // A retry keeps the 'unavailable' state: the PDF stays visible while the
    // marks are fetched again (see annotationHydrationGate.js).
    setInitialHydration((previous) => (
      previous?.source === ANNOTATION_HYDRATION_UNAVAILABLE_SOURCE && previous.documentId === documentId
        ? previous
        : { ready: false, source: 'pending', count: 0, documentId }
    ));
    setDeletedPdfAnnotations([]);
    setSyncStatus({ stage: 'hydrating', healthy: true, error: null });
    setSyncQueueSize(0);

    if (offlineOpenRef.current.documentId !== documentId) {
      offlineOpenRef.current = { documentId, networkFailed: false, retries: 0 };
    }
    // Back online: reopen with the server, which sends the device edits. The
    // listener goes on before the open starts, because the signal can come
    // back while the device copy is still opening; it then reopens as soon as
    // that open is done (the 'online' event fires only once).
    let openedLocal = false;
    let backOnline = false;
    let offlineRetryTimer = null;
    const reopenOnline = () => {
      if (cancelled) return;
      offlineOpenRef.current = { ...offlineOpenRef.current, documentId, networkFailed: false, reopening: true };
      forgetUnverifiedCopy(documentId);
      releaseOfflineCopy(documentId);
      setOpenRetryTick((tick) => tick + 1);
    };
    // Ask the server; reconnect only once it answers (and, for an unverified
    // copy, once it shows the same file). Out of reach: try again with
    // backoff. Each try is a tiny question, so the open copy is only torn
    // down once the server answers and marks being drawn are not interrupted.
    let copyNoticeShown = false;
    let scheduleOfflineRetry = null;
    // The person's own choice to put held offline marks on the server's
    // current file (#1997, Codex PR 2004). Until then nothing is sent. A
    // reload opens that file and sends the marks; erasing marks first drops
    // them.
    // Set when the held copy is gone and the marks are hidden (read-only):
    // nothing can be erased then, so the ask must not say to erase first.
    let heldMarksHidden = false;
    const askMoveHeldMarks = () => {
      if (cancelled) return;
      showToast(heldMarksHidden
        ? 'Put your offline marks on the newer version for everyone on this document? They are hidden here, so you can erase any you don’t want once they are on.'
        : 'Put your offline marks on the newer version for everyone on this document? Erase any you don’t want first.', 'warn', {
        duration: 0,
        action: {
          label: 'Put them on',
          onClick: () => {
            forgetUnverifiedCopy(documentId);
            releaseOfflineCopy(documentId);
            try { globalThis.location?.reload(); } catch { setOpenRetryTick((tick) => tick + 1); }
          },
        },
      });
    };
    const tryServerAgain = () => {
      serverAnswers(supabase, documentId).then((answer) => {
        if (cancelled) return undefined;
        if (!answer) return scheduleOfflineRetry();
        const verdict = unverifiedCopyVerdict(documentId, answer);
        if (verdict !== 'ok') {
          // Server marks must not land on a PDF that may be old, and the
          // offline marks must not land on a newer PDF's sheets, now or after
          // a reopen (#1997): hold the copy they were drawn on, on this device.
          holdOfflineCopy(documentId, heldOfflineCopySha(documentId) || unverifiedCopySha(documentId));
          if (!copyNoticeShown) {
            copyNoticeShown = true;
            showToast(verdict === 'stale'
              ? 'A newer version of this document is on the server. Your offline marks stay on this device with the version they were drawn on. Nothing was sent.'
              : 'This offline copy couldn’t be checked against the server. Your offline marks stay with it on this device. Nothing was sent.', 'warn', {
              duration: 15_000,
              action: { label: 'Move them…', onClick: askMoveHeldMarks },
            });
          }
          return undefined;
        }
        return reopenOnline();
      });
    };
    scheduleOfflineRetry = () => {
      if (cancelled || offlineRetryTimer || waitsToBeSent()) return;
      const retries = offlineOpenRef.current.retries || 0;
      offlineOpenRef.current = { ...offlineOpenRef.current, retries: retries + 1 };
      offlineRetryTimer = setTimeout(() => {
        offlineRetryTimer = null;
        tryServerAgain();
      }, Math.min(OFFLINE_RETRY_MAX_MS, OFFLINE_RETRY_BASE_MS * (2 ** retries)));
    };
    // Added with no connection and not on the server yet (KAL-997): its marks
    // stay here until it is; the send says when (below).
    const waitsToBeSent = () => isDocumentWaiting(userId, documentId);
    const reconnectNow = () => {
      if (waitsToBeSent()) return;
      // Held: only the server showing the held file again releases it.
      if (openedFromUnverifiedCopy(documentId) || heldOfflineCopy(documentId)) tryServerAgain();
      else reopenOnline();
    };
    let blockedReason = null;
    let onBackOnline = null;
    let unwatchServer = null;
    if (!isDeviceDocumentId(documentId) && supabase && isFeatureOn('offline-docs')
      && typeof globalThis.addEventListener === 'function') {
      onBackOnline = () => {
        backOnline = true;
        if (openedLocal) reconnectNow();
      };
      globalThis.addEventListener('online', onBackOnline);
      unwatchServer = onServerBack(() => {
        if (cancelled || !openedLocal || waitsToBeSent()) return;
        clearTimeout(offlineRetryTimer);
        offlineOpenRef.current = { ...offlineOpenRef.current, retries: 0 };
        offlineRetryTimer = null;
        tryServerAgain();
      });
    }
    // The PDF opened from a kept copy the database could not vouch for: if
    // these marks opened from the server meanwhile, reopen them on the device
    // copy so nothing new lands on what may be an old PDF.
    let onUnverifiedCopy = null;
    if (onBackOnline) {
      onUnverifiedCopy = (event) => {
        const detail = event?.detail;
        if (cancelled || !detail?.unverified || detail.documentId !== documentId) return;
        if (handleRef.current && !localOpenRef.current) setOpenRetryTick((tick) => tick + 1);
      };
      globalThis.addEventListener(OFFLINE_COPY_OPENED_EVENT, onUnverifiedCopy);
    }

    let stopWaitingWatch = null;
    if (onBackOnline && waitsToBeSent()) {
      stopWaitingWatch = subscribeWaiting(() => {
        if (cancelled || waitsToBeSent()) return;
        stopWaitingWatch?.();
        stopWaitingWatch = null;
        onBackOnline();
      });
    }

    (async () => {
      let handle;
      // Only a kept document, with the flag on, and only once the server
      // could not be asked (device offline, or this open just failed that way).
      // A device file (opened with no account) is only ever on this device.
      const deviceOnly = isDeviceDocumentId(documentId);
      let openLocal = deviceOnly;
      if (!deviceOnly && supabase && isFeatureOn('offline-docs')) {
        try {
          await offlineDocuments().load(userId);
          // A hold opens on the device even with the copy gone (removed, or
          // cleared by a sign-out): its offline marks must never be sent
          // onto the newer file until the person chooses to move them.
          openLocal = waitsToBeSent() || heldOfflineCopy(documentId)
            || (offlineDocuments().isPinned(userId, documentId)
              && (globalThis.navigator?.onLine === false || offlineOpenRef.current.networkFailed
                || openedFromUnverifiedCopy(documentId)));
        } catch { openLocal = false; }
        if (cancelled) return;
        // #1997 (Codex recheck3): held, but the copy the marks were drawn on
        // is gone from this device (removed, or cleared by a sign-out). The PDF
        // on screen is then the newer file, so the held marks must not paint
        // on it. Open nothing: the store stays unavailable (read-only, nothing
        // sent), the notice says why, and Move them… or the server showing the
        // held file again ends it.
        let heldCopyGone = false;
        try {
          heldCopyGone = heldOfflineCopy(documentId) && !offlineDocuments().isPinned(userId, documentId);
        } catch { heldCopyGone = false; }
        if (heldCopyGone) {
          heldMarksHidden = true;
          openInProgressRef.current = false;
          settleOpenWaiters(false);
          setAnnotationsByPage({});
          setInitialHydration({
            ready: false,
            source: ANNOTATION_HYDRATION_UNAVAILABLE_SOURCE,
            count: 0,
            documentId,
            error: 'held offline marks: the version they were drawn on is not on this device',
          });
          if (!copyNoticeShown) {
            copyNoticeShown = true;
            showToast('A newer version of this document is on the server. Your offline marks were drawn on an older version that is no longer on this device, so they are hidden here. Nothing was sent.', 'warn', {
              duration: 15_000,
              action: { label: 'Move them…', onClick: askMoveHeldMarks },
            });
          }
          openedLocal = true;
          if (globalThis.navigator?.onLine !== false) tryServerAgain();
          return;
        }
      }
      try {
        handle = await openAnnotationDoc({
          documentId,
          supabase: openLocal ? null : supabase,
          clientId: getClientId(),
          actorUserId: userId,
          // UX (w30, 2026-09-24): a mark drawn on one screen shows on every
          // other screen with the document open in a few hundred ms, the way
          // Figma and Drawboard feel, instead of after its database round
          // trip (~1 s, several seconds on a big document). Each small edit
          // is also broadcast; the log still decides what is saved.
          livePreview: !openLocal,
          enableRealtime: !openLocal,
          // Private channel (document members only). A dev build can use a
          // public topic for measuring before the channel policies exist:
          // localStorage 'survey:livePreviewPublicChannel' = '1'.
          livePreviewPrivate: !livePreviewPublicChannelInDev(),
          eraseEffectConsumer: typeof eraseEffectConsumerRef.current === 'function'
            ? eraseEffectConsumerProxyRef.current
            : null,
          // UX (w29, open speed): the document's marks paint as soon as this
          // device's saved copy (or the cloud snapshot) is read, instead of
          // after the whole open (seconds on a big document). Display only:
          // hydration stays not-ready, so nothing is written or imported
          // until the real hydrate below replaces this with the same marks.
          // The document stays editable meanwhile: edits made since the
          // user's first touch are laid on top of each load (owner
          // 2026-11-02, openingEditsMerge.js).
          whenFirstPageDrawn: () => (
            cancelled ? null : whenFirstPageDrawnRef.current?.()
          ),
          // Flag 'open-visible-first': a first open on this device also lets
          // the PDF draw its first page before the accepted shadow's decode.
          coldOpenWaitsForFirstPage: isFeatureOn('open-visible-first'),
          lazyAcceptedShadow: isFeatureOn('lazy-accepted-shadow'),
          onPreview: (previewByPage, { surveyMarkers: previewSurvey = null, spaces: previewSpaces = null, annotationLayers: previewLayers = null } = {}) => {
            if (cancelled) return;
            if (prePreviewRef.current.byPage === null) {
              prePreviewRef.current = { documentId, byPage: byPageRef.current || {} };
            }
            // What the viewer held before the early paint first showed each
            // document-level kind (the hydrate puts it back when the store
            // no longer has it, and never seeds the store from the paint).
            if (previewSurvey && !('surveyMarkers' in prePreviewRef.current)) {
              prePreviewRef.current = { ...prePreviewRef.current, surveyMarkers: surveyMarkersRef.current };
            }
            if (previewSpaces && !('spaces' in prePreviewRef.current)) {
              prePreviewRef.current = { ...prePreviewRef.current, spaces: spacesRef.current };
            }
            const calloutList = deriveCalloutsFromByPage(previewByPage);
            const projected = calloutList.length > 0
              ? projectCalloutsIntoByPage(
                previewByPage,
                calloutList,
                pageSizesRef?.current || {},
                { preserveUnmeasured: true },
              )
              : previewByPage;
            const openingBaseline = openingBaselineFor(documentId);
            noteOpeningPaintNow(documentId, { byPage: projected, surveyMarkers: previewSurvey, spaces: previewSpaces });
            setAnnotationsByPage((previousByPage) => (
              preserveTransientPagePresentationState(
                previousByPage,
                openingBaseline
                  ? mergeOpeningMarkEdits({ next: projected, baseline: openingBaseline.byPage, current: previousByPage })
                  : projected,
              )
            ));
            // #1766: hydrate saved layer visibility in the same React batch as
            // the preview marks so hidden layers never flash during Syncing.
            if (previewLayers && typeof onPreviewLayersRef.current === 'function') {
              onPreviewLayersRef.current(previewLayers);
            }
            // Owner 2026-11-03: Survey markers and spaces paint in the same
            // frame as the other marks (same opening-edits merge as below).
            if (previewSurvey) {
              setSurveyMarkers((previousMarkers) => (
                openingBaseline
                  ? mergeOpeningKeyedEdits({ next: previewSurvey, baseline: openingBaseline.surveyMarkers, current: previousMarkers })
                  : previewSurvey
              ));
            }
            if (previewSpaces) {
              setSpaces((previousSpaces) => (
                openingBaseline
                  ? mergeOpeningListEdits({ next: previewSpaces, baseline: openingBaseline.spaces, current: previousSpaces })
                  : previewSpaces
              ));
            }
            if (openingBaseline) {
              openingEditsRef.current = {
                ...openingBaseline,
                byPage: projected,
                ...(previewSurvey ? { surveyMarkers: previewSurvey } : {}),
                ...(previewSpaces ? { spaces: previewSpaces } : {}),
              };
            }
            setInitialHydration((previous) => (
              previous?.ready && previous.documentId === documentId
                ? previous
                : {
                  ready: false,
                  source: ANNOTATION_HYDRATION_PREVIEW_SOURCE,
                  count: pageCount(projected),
                  documentId,
                }
            ));
          },
        });
      } catch (err) {
        console.error('[useAnnotationDoc] open failed', err?.message);
        if (
          !cancelled
          && !openLocal
          && supabase
          && isFeatureOn('offline-docs')
          // Leaving the device copy for the server and that open fails for
          // any passing reason (a 5xx, a timeout): go back to the copy
          // instead of a read-only page.
          && (isNetworkFailure(err) || (offlineOpenRef.current.reopening && !isPermanentOpenFailure(err)))
          && offlineDocuments().isPinned(userId, documentId)
        ) {
          // No signal and the document is kept: open the device copy now.
          offlineOpenRef.current = { ...offlineOpenRef.current, documentId, networkFailed: true };
          return void setOpenRetryTick((tick) => tick + 1);
        }
        if (!cancelled) {
          setSyncStatus({ stage: 'error', healthy: false, error: err?.message || 'sync failed', marksNotLoaded: true });
          setSyncQueueSize(0);
          // UX (w26, 2026-09-24): a document whose marks cannot be read right
          // now (a database timeout, the network) still shows its PDF: the
          // hydration becomes 'unavailable' (not ready — nothing imports into
          // or writes to the store, the sync status shows the error) and the
          // first-page cover lifts. The open is retried with backoff and the
          // marks appear when it succeeds. Before, the page sat on loading
          // dots forever. A deleted document or a permission denial is final.
          openInProgressRef.current = false;
          settleOpenWaiters(false);
          const failures = openFailuresRef.current;
          failures.count += 1;
          setInitialHydration({
            ready: false,
            source: ANNOTATION_HYDRATION_UNAVAILABLE_SOURCE,
            count: 0,
            documentId,
            error: err?.message || 'annotation store unavailable',
            failure: err || null,
          });
          const permanent = isPermanentOpenFailure(err);
          if (!permanent && failures.count <= OPEN_RETRY_MAX_ATTEMPTS) {
            const delayMs = Math.min(
              OPEN_RETRY_MAX_DELAY_MS,
              OPEN_RETRY_BASE_DELAY_MS * (2 ** (failures.count - 1)),
            );
            retryTimer = setTimeout(() => {
              retryTimer = null;
              if (!cancelled) setOpenRetryTick((tick) => tick + 1);
            }, delayMs);
          }
        }
        return;
      }
      openFailuresRef.current = { documentId, count: 0 };
      if (!openLocal && offlineOpenRef.current.reopening) {
        offlineOpenRef.current = { ...offlineOpenRef.current, reopening: false };
      }
      if (!openLocal && !cancelled && openedFromUnverifiedCopy(documentId)) {
        try { await handle.destroy(); } catch { /* */ }
        return void setOpenRetryTick((tick) => tick + 1);
      }
      if (cancelled) { try { await handle.destroy(); } catch { /* */ } return; }
      handleRef.current = handle;
      localOpenRef.current = openLocal ? handle : null;
      setOfflineCopy(openLocal && !deviceOnly);
      if (openLocal && !deviceOnly) {
        openedLocal = true;
        // Sent from Home too, if this document is not opened again online.
        void noteOfflineCopyOpen(userId, documentId, undefined,
          readWaiting(userId).documents[documentId]?.row.content_sha256);
        if (backOnline) {
          reconnectNow();
        } else if (globalThis.navigator?.onLine !== false) {
          // The device says it is online but the server could not be reached:
          // no 'online' event will come, so try the server again with backoff.
          // (Device offline: the 'online' listener above starts the tries.)
          scheduleOfflineRetry();
        }
      } else if (!deviceOnly) {
        offlineOpenRef.current = { ...offlineOpenRef.current, retries: 0 };
      }
      const updateSyncStatus = (next) => {
        if (cancelled || !next) return;
        if (blockedReason) return; // stays "Not saved" (stage 'blocked')
        if (openLocal) {
          // Opened from the device copy: never "Up to date" until the server
          // has the edits (syncStatusViewModel 'offline-copy' / 'device-only').
          setSyncStatus({ stage: deviceOnly ? 'device-only' : 'offline-copy', healthy: true, error: null, notOnDevice: Number(next.notOnDevice) || 0 });
          setSyncQueueSize(0);
          return;
        }
        // Edits the server doesn't have yet are noted, so they are sent even
        // if the app quits first and this document is not opened again.
        const unsent = Number(next.queueSize) > 0;
        if (unsent) noteUnsentMarks(userId, documentId);
        else if (next.stage === 'idle' && next.healthy !== false) { forgetUnsentMarks(userId, documentId); noteWorkGoneOn(userId, documentId, handle); }
        setSyncStatus({
          stage: next.stage || (next.healthy === false ? 'error' : 'idle'),
          healthy: next.healthy !== false,
          error: next.error || null,
          notOnDevice: Number(next.notOnDevice) || 0,
        });
        setSyncQueueSize(Math.max(0, Number(next.queueSize) || 0));
      };
      updateSyncStatus(handle.getSyncStatus?.());
      unsubscribeSync = handle.onSyncStatus?.(updateSyncStatus) || null;
      // Unlocked, or brought back from Archive (the viewer sees it live):
      // the tools come back. A refusal that still stands blocks again on the
      // next edit.
      clearEditBlockedRef.current = () => {
        if (cancelled || !blockedReason) return;
        blockedReason = null;
        setEditBlocked(null);
        updateSyncStatus(handle.getSyncStatus?.());
      };
      unsubscribeHistoryQuarantine = handle.onHistoryQuarantine?.((event) => {
        if (cancelled) return;
        onHistoryQuarantineRef.current?.(event);
        // Deep test 2026-11-10: a mark made after the owner archived or locked
        // the document vanished with only "your changes are safe on this
        // device". Ask why the server said no, then say so.
        if (String(event?.code || '') === '42501' && supabase && !openLocal && !blockedReason) {
          // The server refused: the tools stop either way. If the reason can't
          // be read, the plain "can no longer edit" message is used.
          const block = (reason) => {
            if (cancelled || blockedReason) return;
            blockedReason = reason;
            setEditBlocked(blockedReason);
            setSyncStatus({ stage: 'blocked', healthy: false, error: null, reason: blockedReason });
            setSyncQueueSize(0);
          };
          supabase.from('documents').select('id, locked_at').eq('id', documentId).maybeSingle()
            .then(({ data, error }) => {
              block(error ? 'denied' : (!data ? 'gone' : (data.locked_at ? 'locked' : 'denied')));
            }, () => block('denied'));
        }
      }) || null;

      // Remote ops (other devices) → reflect into React state.
      handle.onChange((byPage) => {
        if (cancelled) return;
        syncTrace('onchange');
        noteWorkGoneOn(userId, documentId, handle);
        // Slice 6: callout groups ride INSIDE `byPage` (they live in the same
        // `annotations` Y.Map as every other object), carrying their verbatim
        // data.legacyCallout payloads. PDFViewer derives callouts[] from
        // annotationsByPage (R2.2 flip), so this single set delivers them —
        // no meta-list projection, no dual write.
        //
        // A duplicate can land in the hydrate→realtime subscribe gap, after
        // the one-time first-paint repair. Re-run the exact-only repair on
        // every remote materialization while writable. Suppress its nested
        // notification; the read below picks up the cleaned state.
        if (isWritableDocRole(docRoleRef.current)) {
          runDurableStackedInkRepair(handle, documentId, { notify: false });
        }
        // Read-only fallback upkeep: while unmigrated legacy meta callouts are
        // being rendered from a LOCAL projection, re-merge them so a remote op
        // doesn't wipe them from view. When a remote editor's migration lands
        // (map entries + tombstone arrive as remote ops), the recompute
        // empties naturally and the fallback ends.
        const fallback = metaFallbackIdsRef.current.size > 0
          ? getUnmigratedMetaCallouts(handle.doc)
          : null;
        if (fallback) metaFallbackIdsRef.current = new Set(fallback.ids);
        setAnnotationsByPage((previousByPage) => {
          if (cancelled) return previousByPage;
          // Per-field sync (2026-09-24): read the document when React applies
          // this update, not when the notification fired. A local edit
          // captured in between is then part of what the screen shows instead
          // of being painted over by an older copy.
          syncTrace('react-update-start');
          let nextByPage = byPage;
          try { nextByPage = handle.getByPage(); } catch { /* closed handle: keep the notified copy */ }
          syncTrace('react-update-read');
          nextByPage = withLivePreviews(nextByPage, handle);
          if (fallback && fallback.callouts.length > 0) {
            nextByPage = projectCalloutsIntoByPage(
              nextByPage,
              [...deriveCalloutsFromByPage(nextByPage), ...fallback.callouts],
              pageSizesRef?.current || {},
              { preserveUnmeasured: true },
            );
          }
          // The store lacks marks the capture still holds: keep them shown.
          nextByPage = keepHeldImportMarks(previousByPage, nextByPage, heldImportKeysRef.current);
          nextByPage = layFileMarks(nextByPage, handle);
          return preserveTransientPagePresentationState(previousByPage, nextByPage);
        });
        const s = handle.getMeta(SPACES_KEY);
        if (Array.isArray(s)) setSpaces(s);
        const sm = handle.getSurveyMarkers();
        if (sm && typeof sm === 'object') {
          // Round 5 #15: the open Survey Marker says when an answer changed.
          // A live change, not the opening load: the viewer mirrors it to
          // document_annotations for connector reads (#1917).
          onLiveSurveyMarkersRef.current?.();
          announceRemoteAnswers(surveyMarkersRef.current, sm);
          setSurveyMarkers(sm);
        }
        setDeletedPdfAnnotations(handle.getDeletedPdfAnnotations?.() || []);
      });

      // w30: another screen's new mark, broadcast before its WAL row, shows
      // at once (display only; the handle drops it again from every capture)
      // and leaves when its row brings the real mark or it never comes.
      unsubscribeLivePreview = handle.onLivePreviewChange?.(() => {
        if (cancelled) return;
        const markerOverlay = handle.getLiveMarkerOverlay?.();
        setLiveMarkerOverlay((previous) => {
          const empty = !markerOverlay || (markerOverlay.markers.size === 0 && !markerOverlay.spaces);
          if (empty) return previous === EMPTY_LIVE_MARKER_OVERLAY ? previous : EMPTY_LIVE_MARKER_OVERLAY;
          return markerOverlay; // the handle returns the same object while unchanged
        });
        // Same read-only fallback upkeep as a remote change (above).
        const fallback = metaFallbackIdsRef.current.size > 0
          ? getUnmigratedMetaCallouts(handle.doc)
          : null;
        if (fallback) metaFallbackIdsRef.current = new Set(fallback.ids);
        setAnnotationsByPage((previousByPage) => {
          if (cancelled) return previousByPage;
          let nextByPage = previousByPage;
          try { nextByPage = withLivePreviews(handle.getByPage(), handle); } catch { return previousByPage; }
          if (fallback && fallback.callouts.length > 0) {
            nextByPage = projectCalloutsIntoByPage(
              nextByPage,
              [...deriveCalloutsFromByPage(nextByPage), ...fallback.callouts],
              pageSizesRef?.current || {},
              { preserveUnmeasured: true },
            );
          }
          // The store lacks marks the capture still holds: keep them shown.
          nextByPage = keepHeldImportMarks(previousByPage, nextByPage, heldImportKeysRef.current);
          nextByPage = layFileMarks(nextByPage, handle);
          return preserveTransientPagePresentationState(previousByPage, nextByPage);
        });
      }) || null;

      // Old import/sync races could save one path repeatedly under fresh ids.
      // After partial erase those copies become identical hairline fragments:
      // erasing one reveals the next and looks like regeneration. Repair the
      // authoritative flat Y.Doc after hydrate + listener wiring, but before
      // the first read/paint. It is a durable write, so viewers and unresolved
      // roles must stay read-only.
      if (isWritableDocRole(docRoleRef.current)) {
        if (runDurableStackedInkRepair(handle, documentId)) {
          inkRepairDoneRef.current = documentId;
        }
      }

      // Slice 6 — one-time migration for docs authored under the legacy
      // contract (callouts as a coarse `calloutsList` META blob). Converts the
      // meta list into per-id annotations-map groups, then tombstones the meta
      // (null). Idempotent + atomic (map writes + verification + tombstone in
      // one transaction; the tombstone only lands when every meta entry is
      // verified in the map). Runs BEFORE the getByPage() read below so the
      // migrated groups hydrate through the exact same path as natively-written
      // ones. The transaction origin is 'local', so annotationDocSync persists
      // the migration durably — which is exactly why it is WRITE-GATED: only a
      // confirmed-writable role runs it (viewer-tier RLS would reject every op
      // and wedge the sync status in error). Viewer / unresolved roles take the
      // zero-op read-only fallback below; if the role resolves writable later
      // this session, the late-resolution effect runs the migration then.
      if (isWritableDocRole(docRoleRef.current)) {
        if (runDurableCalloutMigration(handle, pageSizesRef?.current, documentId)) {
          migrationDoneRef.current = documentId;
        }
      }

      const storeByPage = handle.getByPage();
      setDeletedPdfAnnotations(handle.getDeletedPdfAnnotations?.() || []);
      const storeSpaces = handle.getMeta(SPACES_KEY);
      const storeSurvey = handle.getSurveyMarkers();
      const count = pageCount(storeByPage);
      const hasSpaces = Array.isArray(storeSpaces) && storeSpaces.length > 0;
      const hasSurvey = storeSurvey && Object.keys(storeSurvey).length > 0;

      // Read-only fallback (viewer role, or role not resolved yet): legacy meta
      // callouts that are NOT in the annotations map still render — projected
      // into the local byPage below — with ZERO Y.Doc ops. Their ids are
      // remembered so the capture effect strips them back out before every
      // applyByPage. After a writable-role migration above this is empty.
      const metaFallback = getUnmigratedMetaCallouts(handle.doc);
      metaFallbackIdsRef.current = new Set(metaFallback.ids);
      const hasMetaCallouts = metaFallback.callouts.length > 0;

      // Edits the user made while the store opened go on top of what it
      // holds (owner 2026-11-02; openingEditsMerge.js). null: none possible.
      const openingBaseline = openingBaselineFor(documentId);
      const withOpeningMarks = (next, current) => (
        openingBaseline
          ? mergeOpeningMarkEdits({ next, baseline: openingBaseline.byPage, current })
          : next
      );
      // The early paint may have shown Survey markers / spaces the store no
      // longer has (deleted meanwhile): put back what the viewer held before
      // that paint (plus the user's edits since) and seed only that.
      const surveyMarkersBeforePreview = () => {
        if (!('surveyMarkers' in prePreviewRef.current)) return surveyMarkersRef.current;
        const before = prePreviewRef.current.surveyMarkers || {};
        const next = openingBaseline
          ? mergeOpeningKeyedEdits({ next: before, baseline: openingBaseline.surveyMarkers, current: surveyMarkersRef.current })
          : before;
        surveyMarkersRef.current = next;
        setSurveyMarkers(next);
        return next;
      };
      const spacesBeforePreview = () => {
        if (!('spaces' in prePreviewRef.current)) return spacesRef.current;
        const before = prePreviewRef.current.spaces || [];
        const next = openingBaseline
          ? mergeOpeningListEdits({ next: before, baseline: openingBaseline.spaces, current: spacesRef.current })
          : before;
        spacesRef.current = next;
        setSpaces(next);
        return next;
      };
      if (count > 0 || hasMetaCallouts || hasSpaces || hasSurvey) {
        // Durable store wins — paint from it. Callout groups arrive inside
        // storeByPage (and count toward `count`) like every other object.
        if (count > 0 || hasMetaCallouts) {
          // Slice 6 geometry normalization: rebuild the callout layer from each
          // group's verbatim data.legacyCallout at the locally measured dims
          // (lossless + idempotent — on a steady-state reopen this reproduces
          // byte-identical JSON, so the capture effect below emits ZERO Yjs
          // ops). preserveUnmeasured keeps STORED geometry verbatim on pages
          // whose dims have not landed yet (no US-Letter displacement flicker);
          // PDFViewer's [pageSizes]-keyed re-projection effect corrects those
          // the moment measurement lands (pageSizes is reset + re-measured on
          // every document open, so that effect always fires after this
          // hydrate). Unmigrated meta callouts ride the same projection.
          const sizesNow = pageSizesRef?.current || {};
          const storeCalloutList = deriveCalloutsFromByPage(storeByPage);
          const combinedCalloutList = hasMetaCallouts
            ? [...storeCalloutList, ...metaFallback.callouts]
            : storeCalloutList;
          const projectedByPage =
            combinedCalloutList.length > 0
              ? projectCalloutsIntoByPage(storeByPage, combinedCalloutList, sizesNow, { preserveUnmeasured: true })
              : storeByPage;
          if (openingBaseline) {
            // The capture learns the screen held the store's marks, so a
            // mark the user deleted while opening is deleted in the store
            // too (a mark the viewer never held is never deleted). Writes
            // nothing: it is the store's own copy.
            handle.applyByPage(stripMetaFallbackCallouts(projectedByPage, metaFallbackIdsRef.current));
          }
          if (count > 0 || projectedByPage !== storeByPage) {
            setAnnotationsByPage((previousByPage) => (
              preserveTransientPagePresentationState(
                previousByPage,
                withOpeningMarks(projectedByPage, previousByPage),
              )
            ));
          }
        } else if (prePreviewRef.current.byPage !== null) {
          // w29: an early paint showed marks that are gone from the store now.
          const prePreview = prePreviewRef.current.byPage;
          setAnnotationsByPage((previousByPage) => withOpeningMarks(prePreview, previousByPage));
        }
        if (hasSpaces) {
          setSpaces((previousSpaces) => (
            openingBaseline
              ? mergeOpeningListEdits({ next: storeSpaces, baseline: openingBaseline.spaces, current: previousSpaces })
              : storeSpaces
          ));
        }
        if (hasSurvey) {
          if (openingBaseline) {
            handle.applySurveyMarkers(storeSurvey);
          }
          setSurveyMarkers((previousMarkers) => (
            openingBaseline
              ? mergeOpeningKeyedEdits({ next: storeSurvey, baseline: openingBaseline.surveyMarkers, current: previousMarkers })
              : storeSurvey
          ));
        }
        // Document-level kinds: if the store has SOME state but not this kind yet
        // (first open after each kind's migration shipped), seed it from the
        // per-device state the viewer already loaded so nothing is dropped.
        if (!hasSpaces) {
          const curSpaces = spacesBeforePreview();
          if (Array.isArray(curSpaces) && curSpaces.length > 0) handle.setMeta(SPACES_KEY, curSpaces);
        }
        if (!hasSurvey) {
          const curSurvey = surveyMarkersBeforePreview();
          if (curSurvey && Object.keys(curSurvey).length > 0) handle.applySurveyMarkers(curSurvey);
        }
      } else {
        // Empty store: seed it with whatever the viewer already holds so a mark
        // drawn (or imported) before this point is captured durably. Callout
        // groups already ride inside byPage (post-flip in-memory truth), so
        // applyByPage seeds them per-id too — no separate callout seed.
        // w29: marks shown by an early paint came from the store itself and are
        // gone from it now (deleted meanwhile); take them off the screen and
        // seed only what the viewer held before that paint.
        const prePreview = prePreviewRef.current.byPage;
        const curByPage = prePreview !== null
          ? withOpeningMarks(prePreview, byPageRef.current)
          : byPageRef.current;
        if (prePreview !== null) setAnnotationsByPage(curByPage);
        if (curByPage && pageCount(curByPage) > 0) {
          const result = handle.applyByPage(curByPage);
          if (result?.identityChanged && result.normalizedByPage) {
            setAnnotationsByPage(result.normalizedByPage);
          }
        }
        const curSpaces = spacesBeforePreview();
        if (Array.isArray(curSpaces) && curSpaces.length > 0) handle.setMeta(SPACES_KEY, curSpaces);
        const curSurvey = surveyMarkersBeforePreview();
        if (curSurvey && Object.keys(curSurvey).length > 0) handle.applySurveyMarkers(curSurvey);
      }

      readyRef.current = true;
      prePreviewRef.current = { documentId, byPage: null };
      openingEditsRef.current = { documentId, byPage: null, spaces: null, surveyMarkers: null, done: true };
      // Drives the existing "import embedded marks when empty" effect: a
      // never-imported PDF hydrates empty (count 0) → that effect runs the
      // importer → its marks flow back through capture below → durable.
      setInitialHydration({ ready: true, source: 'annotation-doc', count, documentId });
    })();

    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
      if (offlineRetryTimer) clearTimeout(offlineRetryTimer);
      if (onBackOnline) globalThis.removeEventListener?.('online', onBackOnline);
      unwatchServer?.();
      stopWaitingWatch?.();
      if (onUnverifiedCopy) globalThis.removeEventListener?.(OFFLINE_COPY_OPENED_EVENT, onUnverifiedCopy);
      setOfflineCopy(false);
      setEditBlocked(null);
      clearEditBlockedRef.current = null;
      openInProgressRef.current = false;
      hydratedRef.current = false;
      settleOpenWaiters(false);
      const h = handleRef.current;
      handleRef.current = null;
      readyRef.current = false;
      unsubscribeSync?.();
      unsubscribeHistoryQuarantine?.();
      unsubscribeLivePreview?.();
      setLiveMarkerOverlay(EMPTY_LIVE_MARKER_OVERLAY);
      // Marks of an import still held are not stored: the import's marker is
      // not written, and the next open imports them again (stable ids).
      importTurnRef.current = null;
      heldImportKeysRef.current = new Set();
      heldScreenRef.current = null;
      settleImportDrain(false);
      if (h) { h.destroy().catch(() => {}); }
    };
  }, [enabled, documentId, userId, setAnnotationsByPage, setSpaces, setSurveyMarkers, openRetryTick]);

  // UX (w26 review, 2026-09-24): while the store is 'unavailable' the PDF
  // shows but nothing can be saved, and a later successful open would paint
  // the stored marks over anything drawn meanwhile. So the document is
  // read-only until the open succeeds — the same body[data-readonly] layer a
  // viewer or a locked document gets (toolbar dimmed, drawing keys and page
  // hit targets off). The sync status shows why.
  const storeUnavailable = initialHydration?.source === ANNOTATION_HYDRATION_UNAVAILABLE_SOURCE
    && initialHydration?.documentId === documentId;
  useEffect(() => {
    if (!storeUnavailable || !isActive) return undefined;
    return claimBodyReadOnly(`annotation-store-unavailable:${documentId}`);
  }, [storeUnavailable, documentId, isActive]);

  // Cmd/Ctrl+S → drain pending appends + write a fresh snapshot.
  const forceFlush = useCallback(async () => {
    const h = handleRef.current;
    if (!h) return;
    await flushAnnotationDoc(h, {
      // A store opened from the device copy has no server to flush to; its
      // status stays "Offline copy" / "Only on this device", never an error
      // (the 30 s autosave flushes too).
      onStatus: (next) => { if (localOpenRef.current !== h) setSyncStatus(next); },
      onQueueSize: setSyncQueueSize,
      isCurrent: () => handleRef.current === h,
    });
  }, []);

  // KAL-1044: the page looked empty and only the dot on the picture said why.
  // MarksNotLoadedChip says it over the page, and Try again opens the store now.
  const marksNotLoaded = storeUnavailable && isActive ? initialHydration : null;
  const retryOpenOrFlush = useCallback(async () => {
    if (!storeUnavailable) return forceFlush();
    if (openInProgressRef.current) return undefined;
    openFailuresRef.current = { documentId, count: 0 };
    return void setOpenRetryTick((tick) => tick + 1);
  }, [storeUnavailable, documentId, forceFlush]);

  // While the store opens (early-painted marks showing, or nothing yet) the
  // document stays fully editable (owner 2026-11-02: "as soon as the PDF
  // loads, everything should be available"). The user's first touch fixes the
  // baseline the hydrate merges their edits against (openingEditsMerge.js).
  // It replaced a read-only layer that dimmed the toolbar for that second.
  const opening = Boolean(enabled && documentId && userId)
    && !(initialHydration?.ready === true && initialHydration?.documentId === documentId);
  useEffect(() => {
    if (!opening || !isActive || typeof window === 'undefined') return undefined;
    const takeBaseline = () => {
      const current = openingEditsRef.current;
      if (current.documentId !== documentId || current.done || current.byPage) return;
      const at = openingBaselineAt(openingPaintRef.current, documentId, openingScreen());
      openingEditsRef.current = {
        ...at,
        byPage: at.byPage || {},
        documentId,
        done: false,
      };
    };
    window.addEventListener('pointerdown', takeBaseline, true);
    window.addEventListener('keydown', takeBaseline, true);
    return () => {
      window.removeEventListener('pointerdown', takeBaseline, true);
      window.removeEventListener('keydown', takeBaseline, true);
    };
  }, [opening, isActive, documentId]);

  // The viewer paints its own display copy of the marks while the store opens
  // (the cloud render cache). A touch before that paint fixed the baseline on
  // the empty screen, so every painted mark would count as one the user added
  // and be written back: marks deleted last session came back (#1658). Move
  // the baseline to what the viewer painted; edits count from there.
  const rebaseOpeningEdits = useCallback((forDocumentId, byPage) => {
    if (forDocumentId) noteOpeningPaintNow(forDocumentId, { byPage: byPage || {} });
    const current = openingEditsRef.current;
    if (!forDocumentId || current.documentId !== forDocumentId || current.done || !current.byPage) return;
    openingEditsRef.current = { ...current, byPage: byPage || {} };
  }, []);

  // The executor closes over document/template/user state and can legitimately
  // change after the durable handle opened. Reinstalling it also triggers an
  // immediate recovery attempt for work that was waiting on that context.
  useEffect(() => {
    const consumer = typeof eraseEffectConsumer === 'function'
      ? eraseEffectConsumerProxyRef.current
      : null;
    const cloudHandle = handleRef.current;
    if (cloudHandle?.setEraseEffectConsumer) {
      void cloudHandle.setEraseEffectConsumer(consumer);
    }
  }, [eraseEffectConsumer, initialHydration.ready]);

  // Capture annotation changes into the durable store (no-op when unchanged).
  // Slice 6: this single capture now carries callouts too — projected callout
  // groups sync per-id into the `annotations` Y.Map exactly like every other
  // object (the syncByPageToDoc callout skip and the coarse whole-list meta
  // capture are both retired). The read-only fallback's locally-projected
  // legacy callouts are STRIPPED first: there is no role gate in this capture
  // path (server RLS is the only write enforcement), so the local projection
  // must never become the first diff a viewer-tier client pushes.
  // w30 latency trace (opt-in, see syncTrace.js): when React put a new page
  // list in the DOM, and the start of the frame that paints it.
  useLayoutEffect(() => {
    if (!syncTraceEnabled()) return;
    syncTrace('react-commit');
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => syncTrace('paint-frame'));
    }
  }, [annotationsByPage]);

  // A share of a PDF's own markup still to store (bulkImportMeter.js): stored
  // in a task of its own, from whatever the screen shows by then.
  function scheduleImportTurn() {
    if (importTurnRef.current) return;
    const turn = {};
    importTurnRef.current = turn;
    nextImportTurn().then(() => {
      if (importTurnRef.current !== turn) return; // another document, or none
      const pause = capturePauseRef?.current;
      // A share takes 40 to 60 ms: it waits while the page scrolls or zooms.
      const moving = viewMotionWait(importHeldSinceRef.current);
      if (moving > 0) importHeldSinceRef.current ??= performance.now();
      const pausedFor = Math.max(moving, pause?.held ? 1500 : (pause?.until || 0) - Date.now());
      if (pausedFor > 0) {
        setTimeout(() => {
          if (importTurnRef.current !== turn) return;
          importTurnRef.current = null;
          if (heldImportKeysRef.current.size > 0) scheduleImportTurn();
        }, pausedFor + 1);
        return;
      }
      importTurnRef.current = null;
      importHeldSinceRef.current = null;
      captureIntoStoreRef.current?.(byPageRef.current, { importTurn: true });
    });
  }

  // An erase, and its undo or redo, reads the store back as the whole screen,
  // and an erase must find its marks there: store the held marks first.
  function storeHeldImportMarks() {
    if (heldImportKeysRef.current.size === 0) return;
    captureIntoStoreRef.current?.(byPageRef.current, { drain: true });
  }

  function openingScreen() {
    return { byPage: byPageRef.current, spaces: spacesRef.current, surveyMarkers: surveyMarkersRef.current };
  }

  // Called right before the paint is handed to React (openingEditsMerge.js).
  function noteOpeningPaintNow(documentId, painted) {
    openingPaintRef.current = noteOpeningPaint(openingPaintRef.current, documentId, openingScreen(), painted);
  }

  // The opening baseline for this document once the user has touched it, or
  // null (nothing to merge; the store's copy simply replaces the screen).
  function openingBaselineFor(documentId) {
    const current = openingEditsRef.current;
    if (current.documentId !== documentId || current.done || !current.byPage) return null;
    return current;
  }

  function settleOpenWaiters(ok) {
    const waiters = openWaitersRef.current;
    openWaitersRef.current = [];
    for (const resolve of waiters) resolve(ok);
  }

  // Resolves true once the store is open and the screen's opening edits are
  // stored (at once when that is already so), false when it is not opening
  // or does not open in time.
  function whenStoreOpen(timeoutMs = OPEN_WAIT_MAX_MS) {
    if (hydratedRef.current && handleRef.current && readyRef.current) return Promise.resolve(true);
    if (!openInProgressRef.current) return Promise.resolve(false);
    return new Promise((resolve) => {
      let settled = false;
      const finish = (ok) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        openWaitersRef.current = openWaitersRef.current.filter((waiter) => waiter !== finish);
        resolve(ok);
      };
      const timer = setTimeout(() => finish(false), timeoutMs);
      openWaitersRef.current.push(finish);
    });
  }

  function settleImportDrain(ok) {
    const waiters = importDrainWaitersRef.current;
    importDrainWaitersRef.current = [];
    for (const resolve of waiters) resolve(ok);
  }

  captureIntoStoreRef.current = (screenByPage, { importTurn = false, drain = false } = {}) => {
    const h = handleRef.current;
    if (!h || !readyRef.current) return;
    const annotationsByPage = fileMarksRef.current
      ? withoutFileMarks(screenByPage, fileMarksRef.current, (key) => getAnnotationsMap(h.doc).has(key))
      : screenByPage;
    const pause = capturePauseRef?.current;
    if (!drain && (pause?.held || Date.now() < (pause?.until || 0))) {
      if (importTurn && heldImportKeysRef.current.size > 0) scheduleImportTurn();
      return;
    }
    const capturedByPage = stripMetaFallbackCallouts(
      annotationsByPage,
      metaFallbackIdsRef.current,
    );
    const hasEraserMutation = Object.values(capturedByPage || {}).some(
      (page) => page?.eraserMutation?.id,
    );
    const bulkKeys = bulkImportKeysRef.current.size > 0 ? bulkImportKeysRef.current : null;
    // A held mark left the screen (deleted or cut before its share was
    // stored): store the import first, so taking it out below leaves the PDF
    // deletion tombstone a stored mark gets (a reopen must not bring it back).
    const gone = bulkKeys ? heldImportMarksGone(capturedByPage, heldImportKeysRef.current) : null;
    if (gone?.size > 0 && heldScreenRef.current) {
      const drained = h.applyByPage(keepHeldImportMarks(heldScreenRef.current, capturedByPage, gone), { bulkKeys });
      for (const key of drained?.bulkWritten || []) bulkKeys.delete(key);
    }
    // An erase gets every mark it may touch stored first, as before.
    const storedMarks = bulkKeys ? getAnnotationsMap(h.doc) : null;
    const metered = bulkKeys
      ? meterBulkImport(
        capturedByPage,
        bulkKeys,
        hasEraserMutation || drain ? Infinity : bulkImportSliceSize(importMsPerMarkRef.current),
        { isStored: (key) => storedMarks.has(key) },
      )
      : { byPage: capturedByPage, held: null };
    const startedAt = performance.now();
    const result = h.applyByPage(metered.byPage, bulkKeys ? { bulkKeys } : undefined);
    const bulkWritten = result?.bulkWritten || [];
    if (bulkKeys) for (const key of bulkWritten) bulkKeys.delete(key);
    if (bulkWritten.length > 0) importMsPerMarkRef.current = (performance.now() - startedAt) / bulkWritten.length;
    heldImportKeysRef.current = metered.held || new Set();
    heldScreenRef.current = heldImportKeysRef.current.size > 0 ? capturedByPage : null;
    if (heldImportKeysRef.current.size > 0) scheduleImportTurn();
    else if (importDrainWaitersRef.current.length > 0) settleImportDrain(true);
    // A share of the import changes no tombstones (the import leaves deleted
    // ones out): no new list, no re-render for it.
    if (!importTurn || result?.removed > 0) setDeletedPdfAnnotations(h.getDeletedPdfAnnotations?.() || []);
    // The store saw the screen minus the held marks: its normalized copy is
    // not the screen (the share that holds none puts identities right).
    const identityUpdate = Boolean(result?.identityChanged && result.normalizedByPage)
      && metered.byPage === capturedByPage;
    if (hasEraserMutation) {
      // eraserMutation is a one-render transport envelope, not page content.
      // Replace it immediately with the operation-materialized Y.Doc view so
      // localStorage/export never retain the raw gesture payload.
      const materialized = withLivePreviews(h.getByPage(), h);
      setAnnotationsByPage((previousByPage) => (
        preserveTransientPagePresentationState(previousByPage, materialized)
      ));
    } else if (identityUpdate || result?.reconcile) {
      setAnnotationsByPage((previousByPage) => {
        let nextByPage = previousByPage;
        if (identityUpdate) {
          nextByPage = preserveTransientPagePresentationState(
            previousByPage,
            layFileMarks(withLivePreviews(result.normalizedByPage, h), h),
          );
        }
        // The screen was behind the document for some marks (see
        // applyReconcileSwaps): show the document's copy.
        return applyReconcileSwaps(nextByPage, result.reconcile);
      });
    }
  };

  useEffect(() => {
    captureIntoStoreRef.current(annotationsByPage);
  }, [annotationsByPage]);

  // After the capture above stored any opening edits, let waiting callers
  // (an erase started while the store opened) go on.
  useEffect(() => {
    if (
      initialHydration?.ready === true
      && initialHydration?.documentId === documentId
      && readyRef.current
    ) {
      hydratedRef.current = true;
      openInProgressRef.current = false;
      settleOpenWaiters(true);
    }
    // settleOpenWaiters only reads refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialHydration, documentId]);

  // Late role resolution: get_my_document_role is fetched async by YDocProvider
  // and often resolves AFTER the doc opened (docRole starts null = not yet
  // confirmed writable). The moment it resolves to a writable role, run the
  // durable migration the open path skipped, then end the read-only fallback
  // (the entries are now the doc's own, so the capture strip must stop hiding
  // them — future edits to those callouts persist normally). A role that stays
  // null (RPC failure — the documentRole fail-open contract covers UI only)
  // never migrates this session; the next confirmed-writable open does.
  useEffect(() => {
    if (!isWritableDocRole(docRole)) return;
    if (!initialHydration.ready || initialHydration.documentId !== documentId) return;
    const h = handleRef.current;
    if (!h || !readyRef.current) return;
    if (inkRepairDoneRef.current !== documentId) {
      if (runDurableStackedInkRepair(h, documentId)) {
        inkRepairDoneRef.current = documentId;
      }
    }
    if (migrationDoneRef.current === documentId) return;
    if (runDurableCalloutMigration(h, pageSizesRef?.current, documentId)) {
      migrationDoneRef.current = documentId;
      metaFallbackIdsRef.current = new Set();
    }
    // pageSizesRef is a ref (stable identity) — intentionally not a dep.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docRole, initialHydration, documentId]);

  // w28: carry marks drawn on older builds into the per-field store, once per
  // document (legacyMarksCarryOver.js), on a writable open that is ready.
  // UX: the old marks appear a moment after the document opens, looking
  // exactly as they did.
  // When (review A, w28): two screens that carry the same document at the
  // same moment each create the marks; Yjs keeps one copy, so an edit made on
  // the other copy in that short window is lost. To keep that window small:
  //   * wait until realtime has caught up after subscribing (so another
  //     screen's carry-over that already landed is seen first), plus a random
  //     0-1.5 s, then re-check;
  //   * if the PDF's own embedded import has not run yet, wait for THIS
  //     screen's import pass (its local marker or "incomplete" record): the
  //     import saves whole pages built from what the screen held a moment
  //     earlier and would paint over a carry-over published meanwhile. A
  //     marker written by another screen is not a trigger (that screen
  //     carries right after its own import; triggering here too would make
  //     every open screen carry at once). After LEGACY_CARRY_WAIT_MS without
  //     a local pass, carry if still needed.
  // The carried marks reach the screen through the normal change path.
  useEffect(() => {
    if (!isWritableDocRole(docRole)) return undefined;
    if (!initialHydration.ready || initialHydration.documentId !== documentId) return undefined;
    const h = handleRef.current;
    if (!h || !readyRef.current || typeof h.carryOverLegacyMarks !== 'function') return undefined;
    if (!legacyMarksCarryOverPending(h.doc)) return undefined;
    let finished = false;
    let observing = false;
    let unsubscribeStatus = null;
    const timers = new Set();
    const later = (fn, ms) => {
      const timer = setTimeout(() => { timers.delete(timer); fn(); }, ms);
      timers.add(timer);
    };
    const meta = h.doc.getMap(META_MAP);
    const stop = () => {
      finished = true;
      if (observing) meta.unobserve(onMeta);
      observing = false;
      unsubscribeStatus?.();
      unsubscribeStatus = null;
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
    };
    const run = (reason) => {
      if (finished) return;
      stop();
      if (handleRef.current !== h || !readyRef.current) return;
      if (!legacyMarksCarryOverPending(h.doc)) return;
      runLegacyMarksCarryOver(h, documentId, { notify: true, reason });
    };
    // Observers run inside Yjs's transaction cleanup: write from a fresh task.
    let importPassSeen = false;
    function onMeta(event) {
      if (finished || importPassSeen || !event.transaction.local) return;
      if (
        !event.keysChanged.has(EMBEDDED_IMPORT_MARKER_KEY)
        && !event.keysChanged.has(EMBEDDED_IMPORT_INCOMPLETE_KEY)
      ) return;
      importPassSeen = true;
      later(() => run('after-embedded-import'), Math.floor(Math.random() * LEGACY_CARRY_JITTER_MS));
    }
    let begun = false;
    const begin = () => {
      if (finished || begun) return;
      begun = true;
      unsubscribeStatus?.();
      unsubscribeStatus = null;
      if (!legacyCarryOverWaitsForEmbeddedImport(h.doc)) {
        later(() => run('open'), Math.floor(Math.random() * LEGACY_CARRY_JITTER_MS));
        return;
      }
      meta.observe(onMeta);
      observing = true;
      later(() => run('wait-timeout'), LEGACY_CARRY_WAIT_MS);
    };
    if (typeof h.isRealtimeReady !== 'function' || h.isRealtimeReady()) {
      begin();
    } else {
      unsubscribeStatus = h.onSyncStatus?.(() => {
        if (h.isRealtimeReady()) later(begin, 0);
      }) || null;
    }
    return stop;
  }, [docRole, initialHydration.ready, initialHydration.documentId, documentId]);

  // w33 (2026-09-25): shrink what this document already stores, once
  // (annotationStoreCompaction.js): delete the old `annotations` map after the
  // w28 carry-over finished, and rewrite marks still holding the dropped
  // provenance field or derivable polygons. Writable, unlocked opens only,
  // after the embedded import and the carry-over (it re-checks both, and
  // waits on meta changes when either is not done yet). Idempotent: a second
  // screen doing the same converges; with nothing to shrink nothing is
  // written. The next checkpoint of the live doc is then small, so every
  // later open downloads less.
  const documentLockedRef = useRef(documentLocked);
  documentLockedRef.current = documentLocked;
  useEffect(() => {
    if (!isWritableDocRole(docRole) || documentLocked) return undefined;
    if (!initialHydration.ready || initialHydration.documentId !== documentId) return undefined;
    const h = handleRef.current;
    if (!h || !readyRef.current || typeof h.compactAnnotationStore !== 'function') return undefined;
    let finished = false;
    let timer = null;
    let unsubscribeStatus = null;
    // Only unobserve what begin() observed: stop() runs again on unmount after
    // run() already stopped (or before begin), and Yjs logs an error for an
    // unknown handler ("[yjs] Tried to remove event handler that doesn't exist").
    let observing = false;
    const meta = h.doc.getMap(META_MAP);
    const stop = () => {
      finished = true;
      if (observing) meta.unobserve(onMeta);
      observing = false;
      unsubscribeStatus?.();
      unsubscribeStatus = null;
      if (timer) clearTimeout(timer);
      timer = null;
    };
    // The check decodes every stored mark (tens of ms on a marked set): run
    // it when the page is idle, not in the middle of a scroll or a toggle
    // the timer happened to land on (phone Spaces toggle, 2026-11-09).
    const runWhenIdle = () => {
      if (finished) return;
      if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(() => run(), { timeout: 3_000 });
      } else {
        run();
      }
    };
    const schedule = (ms) => {
      if (finished || timer) return;
      timer = setTimeout(() => { timer = null; runWhenIdle(); }, ms);
    };
    function onMeta() {
      // Observers run inside Yjs's transaction cleanup: act from a fresh task.
      schedule(Math.floor(Math.random() * STORE_COMPACTION_JITTER_MS));
    }
    function run() {
      if (finished) return;
      if (handleRef.current !== h || !readyRef.current || documentLockedRef.current) { stop(); return; }
      // Not yet: the embedded import or the carry-over is still to come.
      // A meta change (their markers) brings us back here.
      if (!annotationStoreCompactionReady(h.doc) || legacyMarksCarryOverPending(h.doc)) return;
      let pending = false;
      try { pending = annotationStoreCompactionPending(h.doc); } catch { pending = false; }
      stop();
      if (!pending) return;
      try {
        const result = h.compactAnnotationStore({ notify: true });
        console.log('[useAnnotationDoc] compacted the stored annotations', { documentId, ...result });
      } catch (err) {
        console.error('[useAnnotationDoc] compacting the stored annotations failed', err?.message);
      }
    }
    let begun = false;
    const begin = () => {
      if (finished || begun) return;
      begun = true;
      unsubscribeStatus?.();
      unsubscribeStatus = null;
      meta.observe(onMeta);
      observing = true;
      schedule(STORE_COMPACTION_DELAY_MS + Math.floor(Math.random() * STORE_COMPACTION_JITTER_MS));
    };
    if (typeof h.isRealtimeReady !== 'function' || h.isRealtimeReady()) {
      begin();
    } else {
      unsubscribeStatus = h.onSyncStatus?.(() => {
        if (h.isRealtimeReady()) setTimeout(begin, 0);
      }) || null;
    }
    return stop;
  }, [docRole, documentLocked, initialHydration.ready, initialHydration.documentId, documentId]);

  // legacy-collab-retired: the old layer's backfill no longer seals
  // documents.cutover_completed_at, so seal here once this doc holds every
  // legacy row (legacyCutoverSeal.js; a missing row leaves it unsealed).
  // Writable opens only, after the embedded import and the carry-over.
  const [legacyCollabRetired] = useState(() => isFeatureOn('legacy-collab-retired'));
  useEffect(() => {
    if (!legacyCollabRetired || !isWritableDocRole(docRole)) return undefined;
    if (!initialHydration.ready || initialHydration.documentId !== documentId) return undefined;
    const h = handleRef.current;
    if (!h || !readyRef.current) return undefined;
    let finished = false;
    let timer = null;
    let observing = false;
    const meta = h.doc.getMap(META_MAP);
    const stop = () => {
      finished = true;
      if (observing) meta.unobserve(onMeta);
      observing = false;
      if (timer) clearTimeout(timer);
      timer = null;
    };
    const schedule = (ms) => {
      if (finished || timer) return;
      timer = setTimeout(() => { timer = null; run(); }, ms);
    };
    function onMeta() { schedule(STORE_COMPACTION_JITTER_MS); }
    function run() {
      if (finished) return;
      if (handleRef.current !== h || !readyRef.current) { stop(); return; }
      if (!annotationStoreCompactionReady(h.doc) || legacyMarksCarryOverPending(h.doc)) return;
      stop();
      sealCutoverIfCovered({
        supabase,
        documentId,
        doc: h.doc,
        resolveMetadata: resolveDocumentMetadata,
        loadLegacyRows: loadAllNonSurveyMarkerAnnotations,
        invalidateMetadata: invalidateDocumentMetadata,
      }).then((result) => {
        if (result.status === 'sealed' || result.status === 'legacy-marks-missing') {
          console.log('[useAnnotationDoc] cutover seal', { documentId, status: result.status, missing: result.missing?.length || 0 });
        }
      }).catch(() => {});
    }
    meta.observe(onMeta);
    observing = true;
    schedule(STORE_COMPACTION_DELAY_MS);
    return stop;
  }, [legacyCollabRetired, docRole, initialHydration.ready, initialHydration.documentId, documentId]);

  // Capture space changes (document-level; coarse whole-array, no-op when
  // unchanged). Spaces + their region polygons now live durably in the Y.Doc
  // instead of the localStorage/Storage-sidecar pair.
  useEffect(() => {
    const h = handleRef.current;
    if (!h || !readyRef.current) return;
    h.setMeta(SPACES_KEY, spaces);
  }, [spaces]);

  // Capture survey-marker (highlight) changes into their keyed map (minimal
  // per-field/line/part diff against what the screen last showed; no-op when
  // unchanged). If the doc holds merged fields/answers the screen had not
  // painted yet, reconcile swaps the screen's stale marker with the merged copy.
  useEffect(() => {
    const h = handleRef.current;
    if (!h || !readyRef.current) return;
    const result = h.applySurveyMarkers(surveyMarkers);
    if (result?.reconcile?.length) {
      setSurveyMarkers((previousMarkers) => applySurveyMarkerReconcile(previousMarkers, result.reconcile));
    }
  }, [surveyMarkers]);

  const commitEraserMutation = useCallback(({
    pageNumber,
    pageAnnotations,
    eraserMutation,
  } = {}) => {
    const h = handleRef.current;
    if (!h || !readyRef.current || !eraserMutation?.id) return null;
    const materializedPage = h.applyEraserMutation(
      pageNumber,
      pageAnnotations,
      eraserMutation,
    );
    if (!materializedPage) return null;
    return {
      ...materializedPage,
      eraserPresentationRevision: eraserMutation.id,
    };
  }, []);

  // KAL-309: expose the durable Y.Doc META map to the Excel-sync cutover so the
  // single `excelSyncFrontier:${templateId}` cursor + the durable review set live
  // in the same source-of-truth doc as the markers. `metaSet` takes an explicit
  // origin (the handle's setMeta hardcodes 'local'); 'excel-import' keeps these
  // writes additive + durable without tripping the survey-marker deletion gate.
  const metaGet = useCallback((key) => {
    const h = handleRef.current;
    return h ? h.getMeta(key) : undefined;
  }, []);
  const metaSet = useCallback((key, value, origin = 'excel-import') => {
    const h = handleRef.current;
    if (!h || !h.doc) return false;
    return setMetaValueOnDoc(h.doc, key, value, origin);
  }, []);

  // Every entry whose key passes `test`, as { key: value }.
  const metaEntries = useCallback((test) => {
    const entries = {};
    handleRef.current?.doc?.getMap(META_MAP).forEach((value, key) => { if (test(key)) entries[key] = value; });
    return entries;
  }, []);
  // Several entries in one update.
  const metaSetMany = useCallback((entries, origin = 'local') => {
    const doc = handleRef.current?.doc;
    if (!doc) return false;
    doc.transact(() => Object.entries(entries).forEach(([key, value]) => setMetaValueOnDoc(doc, key, value, origin)), origin);
    return true;
  }, []);

  // `key` is one key, or a function that picks keys.
  const metaSubscribe = useCallback((key, listener) => {
    const doc = handleRef.current?.doc;
    if (!doc || typeof listener !== 'function') return () => {};
    const meta = doc.getMap(META_MAP);
    const observe = (event) => {
      if (typeof key === 'function' ? [...event.keysChanged].some(key) : metaKeyChanged(event.keysChanged, key)) {
        listener(typeof key === 'function' ? undefined : getMetaValue(doc, key));
      }
    };
    meta.observe(observe);
    return () => meta.unobserve(observe);
  }, []);

  // 2026-10-07: the embedded import names its marks before saving them (see
  // bulkImportKeysRef), then waits for them to be stored in the cloud before
  // writing its once-only marker: true once they are, false if this screen
  // could not store them (the next open tries again; ids are stable).
  const beginBulkImport = useCallback((keys) => {
    for (const key of keys || []) if (key != null) bulkImportKeysRef.current.add(String(key));
  }, []);
  const whenBulkImportSaved = useCallback(async () => {
    const h = handleRef.current;
    if (!h || typeof h.whenBulkSaved !== 'function') return true;
    try {
      // The capture's last share first (bulkImportMeter.js).
      if (heldImportKeysRef.current.size > 0) {
        const drained = await new Promise((resolve) => { importDrainWaitersRef.current.push(resolve); });
        if (!drained || handleRef.current !== h) return false;
      }
      return await h.whenBulkSaved();
    } finally {
      if (handleRef.current === h) bulkImportKeysRef.current.clear();
    }
  }, []);

  // This device's own store holds every edit (it survives a reload offline).
  const hasLocalStore = useCallback(() => handleRef.current?.hasLocalStore?.() === true, []);

  // The PDF's own marks over what the store holds, until an editor's import
  // stored them for everyone (its marker is in, so what is missing was deleted).
  function layFileMarks(byPage, handle) {
    if (!fileMarksRef.current) return byPage;
    if (handle.getMeta(EMBEDDED_IMPORT_MARKER_KEY)) { fileMarksRef.current = null; return byPage; }
    return withFileMarks(byPage, fileMarksRef.current, handle.getDeletedPdfAnnotations?.() || []);
  }

  // Shows the PDF's own marks without storing them; null takes them away.
  const showFileMarks = useCallback((marksByPage) => {
    const h = handleRef.current;
    if (!h || !readyRef.current) return;
    const before = fileMarksRef.current;
    if (!before && !marksByPage) return;
    setAnnotationsByPage((previousByPage) => {
      const own = withoutFileMarks(previousByPage, before, (key) => getAnnotationsMap(h.doc).has(key));
      return marksByPage && !h.getMeta(EMBEDDED_IMPORT_MARKER_KEY)
        ? withFileMarks(own, marksByPage, h.getDeletedPdfAnnotations?.() || [])
        : own;
    });
    fileMarksRef.current = marksByPage || null;
  }, [setAnnotationsByPage]);

  // True when every key is stored in the durable mark map, or is a mark the
  // capture holds for a later share (bulkImportMeter.js; whenBulkImportSaved
  // waits for those). The embedded import writes its once-only marker only
  // after its marks landed.
  const hasStoredMarks = useCallback((keys) => {
    const h = handleRef.current;
    if (!h || !h.doc) return false;
    const map = getAnnotationsMap(h.doc);
    const held = heldImportKeysRef.current;
    return (keys || []).every((key) => map.has(String(key)) || held.has(String(key)));
  }, []);

  const commitEraseIntent = useCallback(async (intent, options = {}) => {
    // An erase made while the store opens waits for it (a second or two)
    // instead of being dropped (owner 2026-11-02).
    if (!hydratedRef.current) await whenStoreOpen();
    const cloudHandle = handleRef.current;
    if (!cloudHandle || !readyRef.current) {
      return {
        status: 'cancelled',
        reason: 'sync-not-ready',
        mutationId: intent?.mutationId || null,
      };
    }

    const ownerHandle = cloudHandle;

    storeHeldImportMarks();
    const result = await ownerHandle.commitEraseIntent(intent, options);
    if (handleRef.current !== ownerHandle || !readyRef.current) {
      return {
        status: 'cancelled',
        reason: 'stale-handle',
        mutationId: intent?.mutationId || null,
      };
    }
    if (
      ['committed', 'noop'].includes(result.status)
      && result.historyQuarantineGeneration !== ownerHandle.getHistoryQuarantineGeneration?.()
    ) {
      return {
        status: 'cancelled',
        reason: 'authoritative-rollback',
        mutationId: intent?.mutationId || null,
        historyQuarantineGeneration: ownerHandle.getHistoryQuarantineGeneration?.() ?? null,
        byPage: ownerHandle.getByPage(),
        surveyMarkers: ownerHandle.getSurveyMarkers(),
      };
    }
    if (result.status !== 'committed' && result.status !== 'noop') {
      return {
        ...result,
        byPage: ownerHandle.getByPage(),
        surveyMarkers: ownerHandle.getSurveyMarkers(),
      };
    }

    let nextByPage = result.byPage || ownerHandle.getByPage();
    if (intent?.presentationRevision && intent?.pageNumber) {
      const pageKey = String(intent.pageNumber);
      nextByPage = {
        ...nextByPage,
        [pageKey]: {
          ...(nextByPage[pageKey] || { objects: [] }),
          eraserPresentationRevision: intent.presentationRevision,
        },
      };
    }
    nextByPage = preserveTransientPagePresentationState(
      byPageRef.current,
      withLivePreviews(nextByPage, ownerHandle),
    );
    const nextSurveyMarkers = result.surveyMarkers || ownerHandle.getSurveyMarkers();
    setDeletedPdfAnnotations(ownerHandle.getDeletedPdfAnnotations?.() || []);
    byPageRef.current = nextByPage;
    surveyMarkersRef.current = nextSurveyMarkers;
    setAnnotationsByPage(nextByPage);
    setSurveyMarkers(nextSurveyMarkers, { mirror: true });
    return {
      ...result,
      byPage: nextByPage,
      surveyMarkers: nextSurveyMarkers,
    };
  }, [
    setAnnotationsByPage,
    setSurveyMarkers,
  ]);

  const applyEraseHistoryTransition = useCallback((transition, direction) => {
    const ownerHandle = handleRef.current;
    if (!ownerHandle || !readyRef.current) {
      return { status: 'conflict', reason: 'sync-not-ready' };
    }
    storeHeldImportMarks();
    const result = ownerHandle.applyEraseHistoryTransition(transition, direction);
    if (result.status !== 'applied' && result.status !== 'noop') return result;
    const nextByPage = preserveTransientPagePresentationState(
      byPageRef.current,
      withLivePreviews(result.byPage || ownerHandle.getByPage(), ownerHandle),
    );
    byPageRef.current = nextByPage;
    setDeletedPdfAnnotations(
      result.deletedPdfAnnotations
        || ownerHandle.getDeletedPdfAnnotations?.()
        || [],
    );
    setAnnotationsByPage(nextByPage);
    return { ...result, byPage: nextByPage };
  }, [setAnnotationsByPage]);

  const restoreEraseDeletion = useCallback((restoreActions, options = {}) => {
    const ownerHandle = handleRef.current;
    if (!ownerHandle || !readyRef.current) {
      return { status: 'conflict', reason: 'sync-not-ready' };
    }
    storeHeldImportMarks();
    const result = ownerHandle.restoreEraseDeletion(restoreActions, options);
    if (result.status !== 'applied' && result.status !== 'noop') return result;
    const nextByPage = preserveTransientPagePresentationState(
      byPageRef.current,
      withLivePreviews(result.byPage || ownerHandle.getByPage(), ownerHandle),
    );
    byPageRef.current = nextByPage;
    setDeletedPdfAnnotations(
      result.deletedPdfAnnotations
        || ownerHandle.getDeletedPdfAnnotations?.()
        || [],
    );
    setAnnotationsByPage(nextByPage);
    return { ...result, byPage: nextByPage };
  }, [setAnnotationsByPage]);

  const getHistoryQuarantineGeneration = useCallback(() => (
    handleRef.current?.getHistoryQuarantineGeneration?.() ?? null
  ), []);

  const clearEditBlocked = useCallback(() => { clearEditBlockedRef.current?.(); }, []);
  const shown = presentEditBlocked({ editBlocked, syncStatus, docRole });

  return {
    initialHydration,
    deletedPdfAnnotations,
    commitEraseIntent,
    applyEraseHistoryTransition,
    restoreEraseDeletion,
    getHistoryQuarantineGeneration,
    forceFlush,
    retryOpenOrFlush,
    marksNotLoaded,
    commitEraserMutation,
    metaGet,
    metaSet,
    metaSubscribe,
    metaEntries,
    metaSetMany,
    hasStoredMarks,
    showFileMarks,
    hasLocalStore,
    beginBulkImport,
    whenBulkImportSaved,
    status: shown.syncStatus,
    queueSize: syncQueueSize,
    liveMarkerOverlay,
    offlineCopy,
    editBlocked: shown.editBlocked,
    clearEditBlocked,
    rebaseOpeningEdits,
  };
}
