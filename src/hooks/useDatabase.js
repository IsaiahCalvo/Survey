/**
 * useDatabase.js — Supabase-backed CRUD hooks for the app's core entities.
 *
 * Exports useUserSettings, useProjects, useDocuments (owned + collaborator rows,
 * provenance stamping), useTemplates, useSpaces, useStorage (file up/download),
 * useConnectedServices, and useDocumentToolPreferences (localStorage + Supabase),
 * plus getOtherSurveysUsingTemplate and DEFAULT_TOOL_PREFERENCES / tool capability
 * tables. Each hook returns data + loading/error + create/update/delete + refetch.
 */
import { newestTemplatesFirst } from '../services/templateMadeOrder.js';
import { annotationTools } from '../suite/annotationTools.js';
import { useMemo, useState, useEffect, useCallback, useRef } from 'react';
import { supabase, isSupabaseAvailable, isSchemaError, isConnectedServicesAvailable, setConnectedServicesAvailable } from '../supabaseClient';
import { useAuth } from '../contexts/AuthContext';
import { buildDocumentProvenance } from '../utils/documentProvenance.js';
import { createOrReuseDocumentRow } from '../services/documentRowDedupe.js';
import { coalesceRead } from './requestCoalescer.js';
import { resolveDocumentMetadata, invalidateDocumentMetadata } from '../services/documentMetadataResolver.js';
import { isScopedRequestCurrent } from './scopedRequestGuard.js';
import { subscribeLibraryChange, subscribeTemplatesChange } from './libraryChangeBus.js';
import { followDocumentPageCounts } from '../services/documentPageCount.js';
import { followDocumentEdits } from '../services/documentLastEdited.js';
import { documentNameSequence, renameRows, subscribeDocumentNames, withRenamesSince } from './documentNameBus.js';
import { mergeOwnAndSharedTemplateRows, isSharedTemplateRow } from '../services/sharedTemplates.js';
import { createTemplateRowSaver } from '../services/templateMerge.js';
import { storageDownloads } from '../services/storageDownloads.js';
import { replaceDocumentFile } from '../services/documentFileReplace.js';
import { pdfByteCache, readPdfThroughCache, bindPdfCacheToAuth, seedPdfCacheFromUpload, pdfCacheStamp, pdfCacheKey, pdfCacheInfoSize, isStorageRefusal } from '../services/pdfByteCache.js';
import { signedUrlCache, bindSignedUrlCacheToAuth } from '../services/signedUrlCache.js';
import { isDesktopApp, keepOpenedDocument } from '../services/keepOpenedDocuments.js';
import { isNetworkFailure, OFFLINE_DOCS_CHANGED_EVENT, offlineDocuments, readPdfWithOfflineCopy, bindOfflineDocumentsToAuth, isHeldOfflinePath, OFFLINE_COPY_OPENED_EVENT, CURRENT_SHA_TIMEOUT } from '../services/offlineDocuments.js';
import { isFeatureOn } from '../featureFlags.js';
import { noEditAccessError, writeRefusedError } from '../lib/writeRefused.js';
import { STREAM_SIGNED_URL_SECONDS, chooseCloudPdfOpenPath } from '../services/cloudPdfStream.js';
import { resolveOpenDocumentSource } from '../services/openDocumentStreamSource.js';
import { isPdfUploadPending, trackPdfUpload, waitForPdfUpload } from '../services/pendingPdfUploads.js';
import { openSourceHeadStarts, openSourceCacheStamp } from '../services/openSourceHeadStart.js';
import { requestR2PdfLink, downloadPdfFromR2 } from '../services/pdfR2Source.js';
import { fileNotWebPage, retryStorageRead } from '../services/storageRetry.js';
import { canReachServer, readUnlessServerGone } from '../utils/serverReachable.js';
import { readStoredAuthUser } from '../utils/storedAuthUser.js';
import { bindLibraryListCacheToAuth, readLibraryListCache } from './libraryListCache.js';
import { bindAccountTracesToAuth } from '../services/forgetAccountTraces.js';
import { bindLocalFileLinksToAuth } from '../services/localFileLink.js';
import { bindDesktopFileAccount } from '../services/desktopFileAccount.js';
import { pageThumbStore } from '../services/pageThumbStore.js';
import { useLibraryListCache } from './useLibraryListCache.js';
import { useSentRows, useWaitingLibrary } from './useWaitingLibrary.js';
import {
  isDocumentWaiting, isTemplateWaiting, patchWaitingDocument, queueProjectRename, queueTemplates,
  readWaiting, waitingDocumentByPath, withWaitingDocuments, withWaitingProjects, withWaitingTemplates,
} from '../services/offlineLibrary.js';
import { planEditsTemplates } from '../utils/templatePlan.js';
import { pendingUploadFiles } from '../services/pendingUploadFiles.js';
import { sendingDocumentByPath } from '../services/uploadsCutShort.js';
import { readLibraryRows, readLibraryIdChunks, sortLibraryRows } from './libraryPagination.js';

// The device PDF cache follows the signed-in account: emptied on sign-out,
// other accounts' entries dropped on sign-in. Bound once at startup so a
// signed-out start clears it even before anything is downloaded.
if (supabase) bindPdfCacheToAuth(supabase, pdfByteCache());
// Same rule for page previews kept on the device (pageThumbStore.js).
if (supabase) bindPdfCacheToAuth(supabase, pageThumbStore());
// Same rule for in-memory Storage / R2 signed URLs.
if (supabase) bindSignedUrlCacheToAuth(supabase, signedUrlCache());
// Nightly offline-docs: kept documents follow the same sign-out rule.
if (supabase) bindOfflineDocumentsToAuth(supabase, offlineDocuments());
// Same rule for the home lists' device copy (libraryListCache.js).
if (supabase) bindLibraryListCacheToAuth(supabase);
// Same rule for page pictures, the crash list and the open-time trace.
if (supabase) bindAccountTracesToAuth(supabase);
// Desktop file links (#2319) are kept per account; another account signing in clears them.
if (supabase) bindLocalFileLinksToAuth(supabase);
// Desktop: dialog-picked files stay trusted only for the signed-in account (#2339).
if (supabase) bindDesktopFileAccount(supabase);

const DOCUMENTS_BUCKET = 'documents';
const PDF_SIGNED_URL_MARGIN_SECONDS = 60;
const VERIFIED_STAMP_WINDOW_MS = 15_000;
const verifiedPdfStamps = new Map(); // filePath -> { stamp, at }
if (supabase?.auth?.onAuthStateChange) {
  let verifiedActor;
  supabase.auth.onAuthStateChange((event, session) => {
    const nextActor = session?.user?.id ?? null;
    const initial = event === 'INITIAL_SESSION' && verifiedActor === undefined;
    if (event === 'SIGNED_OUT' || (!initial && (event !== 'TOKEN_REFRESHED' || verifiedActor !== nextActor))) {
      verifiedPdfStamps.clear();
    }
    verifiedActor = nextActor;
  });
}

// Storage's metadata for one stored PDF, always from the server: the browser's
// HTTP cache must never answer the per-open access check (uploads are stored
// with max-age=3600, and the metadata answer can carry it). Same route and
// auth as storage-js's info() (the client's fetch adds the session token).
export function fetchStoredPdfInfo(filePath) {
  return retryStorageRead(() => fetchStoredPdfInfoOnce(filePath));
}
async function fetchStoredPdfInfoOnce(filePath) {
  const api = supabase.storage.from('documents');
  const objectPath = `documents/${String(filePath).replace(/^\/+/, '')}`;
  try {
    const response = await api.fetch(`${api.url}/object/info/${objectPath}`, {
      method: 'GET',
      headers: api.headers,
      cache: 'no-store',
    });
    if (!response.ok) {
      let message = `HTTP ${response.status}`;
      try { message = (await response.json())?.message || message; } catch { /* no body */ }
      if (isStorageRefusal({ status: response.status, message })) {
        verifiedPdfStamps.delete(filePath);
        signedUrlCache().invalidate(DOCUMENTS_BUCKET, filePath);
      }
      return { data: null, error: { status: response.status, message } };
    }
    const data = await response.json();
    const stamp = pdfCacheStamp(data);
    if (stamp) verifiedPdfStamps.set(filePath, { stamp, at: Date.now() });
    return { data, error: null };
  } catch (error) {
    return { data: null, error };
  }
}

// Download a cloud PDF through the access-checked device byte cache and R2
// mirror (used by secondary readers like survey reports and version compare so
// they never bypass pdfByteCache / R2 and burn Storage egress).
export async function downloadCachedCloudPdf(filePath, { actorId = undefined } = {}) {
  if (!filePath || !isSupabaseAvailable()) return null;
  await waitForPdfUpload(filePath);
  let resolvedActor = actorId;
  if (resolvedActor === undefined) {
    try {
      const { data } = await supabase.auth.getSession();
      resolvedActor = data?.session?.user?.id ?? null;
    } catch {
      resolvedActor = null;
    }
    // Offline for over an hour there is no session, but this device's own
    // copies still belong to the person signed in on it.
    resolvedActor ??= readStoredAuthUser(supabase.auth.storageKey)?.id ?? null;
  }
  const waitingPdf = await readWaitingPdf(resolvedActor, filePath);
  if (waitingPdf) return waitingPdf;
  return storageDownloads(supabase).read(resolvedActor, filePath, () => readPdfThroughCache({
    cache: pdfByteCache(),
    actorId: resolvedActor,
    path: filePath,
    fetchInfo: () => fetchStoredPdfInfo(filePath),
    download: async () => {
      const fromR2 = await downloadPdfFromR2(supabase, filePath);
      if (fromR2) return fromR2;
      const { data, error } = await retryStorageRead(() => supabase.storage
        .from('documents')
        .download(filePath, {}, { cache: 'no-store' }));
      if (error) throw error;
      return fileNotWebPage(data);
    },
  }));
}

// The short-lived signed URL a cloud PDF is streamed from (cloudPdfStream.js):
// its Cloudflare R2 copy when the 'pdf-r2' flag is on and the copy is ready
// (services/pdfR2Source.js), else Supabase Storage. When a caller already ran
// the per-open access check (`stamp` or a fresh fetchStoredPdfInfo answer),
// reuse a still-valid cached link for that exact object version instead of
// re-querying storage.objects / pdf-file-url.
const signOpenSource = async (filePath, { stamp = null } = {}) => {
  const recent = verifiedPdfStamps.get(filePath);
  const verifiedStamp = stamp || (recent && Date.now() - recent.at <= VERIFIED_STAMP_WINDOW_MS ? recent.stamp : null);
  if (verifiedStamp) {
    const cachedUrl = signedUrlCache().get(DOCUMENTS_BUCKET, filePath, { stamp: verifiedStamp });
    if (cachedUrl) return { data: { signedUrl: cachedUrl }, error: null };
  }
  const r2Url = await requestR2PdfLink(supabase, filePath);
  if (r2Url) return { data: { signedUrl: r2Url }, error: null };
  return retryStorageRead(() => supabase.storage
    .from('documents')
    .createSignedUrl(filePath, STREAM_SIGNED_URL_SECONDS));
};

const withTimeout = (promise, ms) => Promise.race([
  promise,
  new Promise((resolve) => setTimeout(resolve, ms)),
]);

// A write that should wait on this device when there is no connection
// (services/offlineLibrary.js): a Wi-Fi with no internet answers nothing, so
// it gives up as soon as the server is known to be out of reach. One that
// lands after all is harmless: what waits is matched by id and merged.
const orServerGone = (write) => (globalThis.navigator?.onLine === false
  ? Promise.reject(new TypeError('Failed to fetch'))
  : readUnlessServerGone(write, {
    check: (timeoutMs) => canReachServer(import.meta.env.VITE_SUPABASE_URL, { timeoutMs }),
  }));
const NO_ROOM = 'This device has no room to keep it until you’re back online.';

// A PDF added with no connection is only on this device until it is sent.
const readWaitingPdf = async (userId, filePath) => {
  const row = waitingDocumentByPath(userId, filePath) || sendingDocumentByPath(userId, filePath);
  const bytes = row ? await pendingUploadFiles().read(userId, row.id).catch(() => null) : null;
  return bytes ? new Blob([bytes], { type: 'application/pdf' }) : null;
};

const isSupabaseNotFoundError = (error) => {
  if (!error) return false;

  const code = String(error.code || '').toUpperCase();
  if (code === 'PGRST116') return true;

  if (error.status === 404 || error.statusCode === 404) return true;

  const message = String(error.message || '').toLowerCase();
  if (message.includes('no rows') || message.includes('not found')) return true;

  return false;
};

// ============================================
// PROJECTS HOOKS
// ============================================

export const useProjects = ({ listCache = false } = {}) => {
  const { user, restoringStoredSession } = useAuth();
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const projectScopeKey = user?.id || 'anonymous';
  const [loadedProjectScopeKey, setLoadedProjectScopeKey] = useState(null);
  const initialLoading = loadedProjectScopeKey !== projectScopeKey;
  const projectScopeKeyRef = useRef(projectScopeKey);
  const projectRequestRef = useRef(0);
  projectScopeKeyRef.current = projectScopeKey;
  const [error, setError] = useState(null);
  const showingCached = useLibraryListCache({
    enabled: listCache, userId: user?.id, kind: 'projects', scopeKey: projectScopeKey,
    loadedScopeKey: loadedProjectScopeKey, rows: projects, setRows: setProjects, failed: Boolean(error),
  });
  // `projects` is what the server gave; what still waits to be sent is laid
  // over it (KAL-997).
  const waiting = useWaitingLibrary(user?.id);
  const visibleProjects = useMemo(() => withWaitingProjects(projects, waiting), [projects, waiting]);
  useSentRows(user?.id, 'projects', setProjects);

  useEffect(() => {
    if (restoringStoredSession) return;
    if (!user || !isSupabaseAvailable()) {
      projectRequestRef.current += 1;
      setProjects([]);
      setError(null);
      setLoading(false);
      setLoadedProjectScopeKey(projectScopeKey);
      return;
    }

    void fetchProjects({ initialScopeKey: projectScopeKey }).catch(() => undefined);
  }, [user, restoringStoredSession]);

  // KAL-280 — restoring a project from Archive puts it back in this list. The
  // Archive screen is a sibling of the hub, not a parent, so it announces the
  // change rather than pushing rows down: subscribers simply refetch.
  useEffect(() => {
    if (!user || !isSupabaseAvailable()) return undefined;
    return subscribeLibraryChange(() => {
      fetchProjects({ initialScopeKey: projectScopeKeyRef.current }).catch(() => {});
    });
  }, [user, restoringStoredSession]);

  const fetchProjects = async ({ initialScopeKey = null } = {}) => {
    if (restoringStoredSession) return [];
    const requestScopeKey = initialScopeKey || projectScopeKey;
    const requestId = ++projectRequestRef.current;
    const isCurrentRequest = () => isScopedRequestCurrent({
      requestId,
      latestRequestId: projectRequestRef.current,
      requestScopeKey,
      currentScopeKey: projectScopeKeyRef.current,
    });
    try {
      setLoading(true);
      // The last error stays until a read succeeds (2026-10-07): a retry that
      // cleared it up front flashed the empty list between two error screens.
      // KAL-285 — explicit column list instead of select('*'). Dashboard.jsx
      // and this hook consume id/name/user_id directly and sort/display off
      // created_at/updated_at. The last five are project settings (cover,
      // company access, closed; migration 20261114130000_project_access.sql).
      const projectColumns = 'id, user_id, name, description, color, archived, created_at, updated_at, cover_path, company_access, company_id, closed_at, closed_by';
      const [ownedResult, collaboratorResult] = await Promise.all([
        readLibraryRows(() => supabase
          .from('projects')
          .select(projectColumns)
          .eq('user_id', user.id)
          // KAL-280 — user-archived projects live in Archive, not the library.
          // Separate column from `archived` (the Free-tier downgrade flag).
          .is('user_archived_at', null)),
        readLibraryRows(() => supabase
          .from('project_collaborators')
          .select('project_id')
          .eq('user_id', user.id)
          .eq('status', 'active'), { cursorColumn: 'project_id' }),
      ]);

      if (ownedResult.error) throw ownedResult.error;
      const ownedProjects = ownedResult.data || [];
      let collaboratorProjects = [];
      if (collaboratorResult.error) {
        console.warn('Error fetching collaborator projects:', collaboratorResult.error);
      } else {
        const ownedIds = new Set(ownedProjects.map((project) => project.id));
        const missingIds = [...new Set((collaboratorResult.data || [])
          .map((row) => row.project_id)
          .filter(Boolean))]
          .filter((id) => !ownedIds.has(id));
        if (missingIds.length > 0) {
          const sharedResult = await readLibraryIdChunks(missingIds, (ids) => supabase
            .from('projects')
            .select(projectColumns)
            .in('id', ids)
            .is('user_archived_at', null));
          if (sharedResult.error) throw sharedResult.error;
          collaboratorProjects = sharedResult.data || [];
        }
      }

      const projectsData = [...new Map(
        [...ownedProjects, ...collaboratorProjects].map((project) => [project.id, project]),
      ).values()].sort((a, b) => (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0));
      if (!isCurrentRequest()) return [];
      setProjects(projectsData);
      setError(null);
      return withWaitingProjects(projectsData, readWaiting(user.id)); // Return the data so callers can use it immediately
    } catch (err) {
      if (!isCurrentRequest()) return [];
      setError(err.message);
      throw err; // Re-throw so callers can handle errors
    } finally {
      if (isCurrentRequest()) {
        setLoading(false);
        setLoadedProjectScopeKey(requestScopeKey);
      }
    }
  };

  const createProject = async (projectData) => {
    if (!user || !isSupabaseAvailable()) return;

    try {
      const { data, error } = await orServerGone(() => supabase
        .from('projects')
        .insert({ user_id: user.id, ...projectData })
        .select()
        .single());

      if (error) throw error;
      setProjects((current) => [data, ...current]);
      return data;
    } catch (err) {
      setError(err.message);
      throw err;
    }
  };

  // `expectedName`: write only if the row still has the name this screen
  // showed, so a stale tab can't silently undo a rename made elsewhere
  // (tester report #1889). No row back means the name moved on.
  // With no connection a rename waits on this device; so does one of a
  // project that still has work waiting, which it would otherwise overtake.
  const updateProject = async (id, updates, { expectedName } = {}) => {
    const renameLater = () => {
      if (!queueProjectRename(user.id, { id, name: updates.name, base: expectedName })) throw new Error(NO_ROOM);
      return { id, name: updates.name, waiting_to_send: true };
    };
    const canWait = Boolean(user?.id) && typeof expectedName === 'string' && typeof updates?.name === 'string';
    if (canWait && (globalThis.navigator?.onLine === false || readWaiting(user.id).projects[id])) return renameLater();
    try {
      return await (canWait ? orServerGone(() => writeProject(id, updates, { expectedName })) : writeProject(id, updates, { expectedName }));
    } catch (err) {
      if (canWait && isNetworkFailure(err)) return renameLater();
      setError(err.message);
      throw err;
    }
  };

  const writeProject = async (id, updates, { expectedName }) => {
    let query = supabase
      .from('projects')
      .update(updates)
      .eq('id', id);
    if (typeof expectedName === 'string') query = query.eq('name', expectedName);
    const answer = typeof expectedName === 'string'
      ? await query.select().maybeSingle()
      : await query.select().single();
    const { data, error } = answer;

    if (error) throw writeRefusedError(answer);
    if (!data && typeof expectedName === 'string') {
      // No row back: either the name moved on, or the row rules refused
      // this person's write (a viewer, #2492). The name still matching
      // means it was refused.
      const { data: current } = await supabase.from('projects').select('name').eq('id', id).maybeSingle();
      if (current && current.name === expectedName) throw noEditAccessError('project');
    }
    if (!data) {
      const changed = new Error('This project was renamed somewhere else.');
      changed.code = 'PROJECT_NAME_CHANGED';
      throw changed;
    }
    setProjects((current) => current.map((p) => (p.id === id ? data : p)));
    return data;
  };

  const deleteProject = async (id) => {
    try {
      const { error } = await supabase.from('projects').delete().eq('id', id);

      if (error) throw error;
      setProjects((current) => current.filter((p) => p.id !== id));
    } catch (err) {
      setError(err.message);
      throw err;
    }
  };

  return {
    projects: visibleProjects,
    loading,
    initialLoading,
    showingCached,
    error,
    createProject,
    updateProject,
    deleteProject,
    // With no connection a read only sits in retries: the list here stands.
    refetch: () => (globalThis.navigator?.onLine === false && user?.id
      ? Promise.resolve(withWaitingProjects(projects, readWaiting(user.id))) : fetchProjects()),
  };
};

// ============================================
// DOCUMENTS HOOKS
// ============================================

// Mutation-only consumers can opt out of library reads and invalidation events.
// Existing callers retain the full query behavior by default.
export const useDocuments = (projectId = null, { enabled = true, listCache = false } = {}) => {
  const { user, tier, restoringStoredSession } = useAuth();
  const [documents, setDocuments] = useState([]);
  const [loading, setLoading] = useState(enabled);
  const documentScopeKey = `${user?.id || 'anonymous'}:${projectId ?? 'all'}:${enabled ? 'enabled' : 'disabled'}`;
  const [loadedDocumentScopeKey, setLoadedDocumentScopeKey] = useState(null);
  const initialLoading = enabled && loadedDocumentScopeKey !== documentScopeKey;
  const documentScopeKeyRef = useRef(documentScopeKey);
  const documentRequestRef = useRef(0);
  documentScopeKeyRef.current = documentScopeKey;
  const [error, setError] = useState(null);
  const showingCached = useLibraryListCache({
    enabled: enabled && listCache, userId: user?.id, kind: `documents:${projectId ?? 'all'}`,
    scopeKey: documentScopeKey, loadedScopeKey: loadedDocumentScopeKey,
    rows: documents, setRows: setDocuments, failed: Boolean(error),
  });

  useEffect(() => {
    if (restoringStoredSession) return;
    if (!enabled || !user || !isSupabaseAvailable()) {
      documentRequestRef.current += 1;
      setDocuments([]);
      setError(null);
      setLoading(false);
      setLoadedDocumentScopeKey(documentScopeKey);
      return;
    }

    // Boot/dep-change load goes through the coalescer so the simultaneous burst
    // from the live library consumers collapses to ONE round-trip. See KAL-251.
    // PDFViewer uses mutation-only mode and never starts this read.
    // The loader records the failure in hook state, then rejects so explicit
    // refetch callers can react to it. This boot-only caller has no awaiter,
    // so consume that rejection after state is updated instead of leaking an
    // unhandled promise rejection into Expo/WebView.
    void loadDocuments({ coalesce: true, initialScopeKey: documentScopeKey }).catch(() => undefined);
  }, [user, projectId, enabled, restoringStoredSession]);

  const [kept, setKept] = useState(null);
  const [networkUnavailable, setNetworkUnavailable] = useState(false);
  const useKeptRows = enabled && listCache && user?.id
    && (initialLoading || networkUnavailable) && isFeatureOn('offline-docs');

  useEffect(() => {
    if (!useKeptRows) return undefined;
    let active = true;
    const refresh = () => {
      offlineDocuments().list(user.id).then((rows) => {
        if (active) setKept({ scope: documentScopeKey, rows });
      }).catch(() => {});
    };
    refresh();
    window.addEventListener(OFFLINE_DOCS_CHANGED_EVENT, refresh);
    return () => {
      active = false;
      window.removeEventListener(OFFLINE_DOCS_CHANGED_EVENT, refresh);
    };
  }, [useKeptRows, documentScopeKey]);

  const keptRows = useKeptRows && kept?.scope === documentScopeKey ? kept.rows : null;
  const waiting = useWaitingLibrary(enabled ? user?.id : null);
  useSentRows(enabled ? user?.id : null, 'documents', setDocuments, (row) => !projectId || row.project_id === projectId);
  const visibleDocuments = useMemo(() => {
    const rows = withWaitingDocuments(documents, waiting, projectId);
    if (!keptRows?.length) return rows;
    const listed = new Set(rows.map(({ id }) => id));
    // One that waits to be sent is above, or on its way to Archive.
    return [...rows, ...keptRows.filter((row) =>
      !listed.has(row.id) && !waiting.documents[row.id] && (!projectId || row.project_id === projectId))];
  }, [documents, keptRows, projectId, waiting]);

  // KAL-280 — same as projects: a document restored from Archive reappears
  // here without waiting for a remount. Not coalesced, because the archive
  // mutation has already landed and this read must see it.
  useEffect(() => {
    if (!enabled || !user || !isSupabaseAvailable()) return undefined;
    return subscribeLibraryChange(() => {
      void loadDocuments({ initialScopeKey: documentScopeKeyRef.current }).catch(() => undefined);
    });
  }, [user, projectId, enabled, restoringStoredSession]);

  // A rename made anywhere (another list, a tab menu, another screen) shows
  // in this list at once (documentNameBus.js).
  useEffect(() => {
    if (!enabled) return undefined;
    return subscribeDocumentNames((rename) => {
      setDocuments((current) => renameRows(current, rename));
    });
  }, [enabled]);

  // A page added or deleted in the viewer changes the count shown here.
  useEffect(() => (enabled ? followDocumentPageCounts(setDocuments, supabase) : undefined), [enabled]);

  // Marks made in the viewer move "Last edited" here.
  useEffect(() => (enabled ? followDocumentEdits(setDocuments) : undefined), [enabled]);

  // Pure query worker: runs the owned + collaborator-probe + conditional id=in
  // sequence as ONE unit and RETURNS the merged array (no setState here), so it
  // can be shared verbatim across instances by the coalescer.
  const runDocumentsQuery = async () => {
    const ownedQuery = () => {
      let query = supabase
        .from('documents')
        .select('*')
        .eq('user_id', user.id)
        .eq('archived', false)
        // KAL-280 — user-archived documents live in Archive, not the library.
        // This is a SEPARATE column from `archived` above: that one is the
        // Free-tier downgrade flag, this one is the 30-day recoverable Archive.
        .is('user_archived_at', null)
        // Version history: an older version of a document is reached from
        // its newest copy, not listed on its own.
        .is('superseded_by', null);

      if (projectId) query = query.eq('project_id', projectId);
      return query;
    };

    // The owned-documents read and the collaborator probe are independent —
    // run them concurrently instead of as a 2-step waterfall. Supabase resolves
    // (never rejects) with {data,error}, so the throw-on-owned-error semantics
    // below are preserved (the dependent missingIds query stays sequential).
    const [ownedRes, memberRows, guestRows, projectMemberRows, ownedProjectRows] = await Promise.all([
      readLibraryRows(ownedQuery),
      readLibraryRows(() => supabase
        .from('document_collaborators')
        .select('document_id, role')
        .eq('user_id', user.id)
        .eq('status', 'active'), { cursorColumn: 'document_id' }),
      // Guest links reach documents too, for a guest and for an account that
      // opened one signed in (#2547); the documents read below drops any
      // whose link has ended.
      readLibraryRows(() => supabase
        .from('document_guests')
        .select('id, document_id')
        .eq('user_id', user.id)),
      // A project member reaches every file in the project (the server's
      // user_can_access_document allows it); without this read a viewer or
      // editor of a shared project saw "Files 0" (deep test 2026-11-10).
      readLibraryRows(() => supabase
        .from('project_collaborators')
        .select('project_id, role')
        .eq('user_id', user.id)
        .eq('status', 'active'), { cursorColumn: 'project_id' }),
      // ...and an owner sees files a teammate uploaded into their project.
      user.is_anonymous
        ? Promise.resolve({ data: [], error: null })
        : readLibraryRows(() => supabase
          .from('projects')
          .select('id')
          .eq('user_id', user.id)),
    ]);
    const collaboratorRows = memberRows.error ? memberRows : {
      // Guest rows first: a role given to the person wins over a link.
      data: [...(guestRows.data || []).map((row) => ({ document_id: row.document_id, role: 'guest' })), ...(memberRows.data || [])],
      error: null,
    };
    const { data, error } = ownedRes;
    if (error) throw error;

    let collaboratorDocuments = [];

    if (!collaboratorRows.error) {
      const collaboratorIds = [...new Set((collaboratorRows.data || [])
        .map((row) => row.document_id)
        .filter(Boolean))];
      const ownIds = new Set((data || []).map((doc) => doc.id));
      const missingIds = collaboratorIds.filter((id) => !ownIds.has(id));
      if (missingIds.length > 0) {
        const collaboratorResult = await readLibraryIdChunks(missingIds, (ids) => {
          let collaboratorQuery = supabase
            .from('documents')
            .select('*')
            .in('id', ids)
            .eq('archived', false)
            // KAL-280 — an archived document disappears for collaborators too.
            // The database enforces this as well (user_can_access_document
            // resolves only for the permanent owner while archived); filtering
            // here keeps the shared document out of the list in the first place.
            .is('user_archived_at', null)
            .is('superseded_by', null);
          if (projectId) collaboratorQuery = collaboratorQuery.eq('project_id', projectId);
          return collaboratorQuery;
        });
        if (collaboratorResult.error) throw collaboratorResult.error;
        // Tag shared rows with the caller's role so the library can grey out
        // owner-only actions (rename, delete, share) instead of letting them
        // fail with a raw database error.
        const roleById = new Map((collaboratorRows.data || []).map((row) => [row.document_id, row.role]));
        collaboratorDocuments = (collaboratorResult.data || []).map((doc) => ({
          ...doc,
          my_role: roleById.get(doc.id) || null,
        }));
      }
    } else {
      console.warn('Error fetching collaborator documents:', collaboratorRows.error);
    }

    let projectDocuments = [];
    // Either read may fail on its own; the other still counts.
    if (projectMemberRows.error) console.warn('Error fetching project memberships:', projectMemberRows.error);
    if (ownedProjectRows.error) console.warn('Error fetching owned projects:', ownedProjectRows.error);
    const roleByProject = new Map([
      ...(projectMemberRows.error ? [] : (projectMemberRows.data || []).map((row) => [row.project_id, row.role])),
      ...(ownedProjectRows.error ? [] : (ownedProjectRows.data || []).map((row) => [row.id, 'owner'])),
    ].filter(([id]) => id && (!projectId || id === projectId)));
    if (roleByProject.size > 0) {
      const projectResult = await readLibraryIdChunks([...roleByProject.keys()], (ids) => supabase
        .from('documents')
        .select('*')
        .in('project_id', ids)
        .neq('user_id', user.id)
        .eq('archived', false)
        .is('user_archived_at', null)
        .is('superseded_by', null));
      if (projectResult.error) {
        console.warn('Error fetching project documents:', projectResult.error);
      } else {
        projectDocuments = (projectResult.data || []).map((doc) => ({
          ...doc,
          my_role: roleByProject.get(doc.project_id) || null,
        }));
      }
    }

    // A document shared to you on its own keeps that role over the project's
    // (it comes last, so it wins).
    // Each says what this person may do in the project it is in, too: a copy of
    // it can only go there if they may add to it.
    const byId = new Map();
    for (const doc of [
      ...sortLibraryRows(data || [], 'updated_at'),
      ...sortLibraryRows(projectDocuments, 'updated_at'),
      ...sortLibraryRows(collaboratorDocuments, 'updated_at'),
    ]) {
      if (doc.my_role === 'guest' && byId.has(doc.id)) continue;
      byId.set(doc.id, doc);
    }
    return [...byId.values()].map((doc) => (roleByProject.has(doc.project_id)
      ? { ...doc, project_role: roleByProject.get(doc.project_id) }
      : doc));
  };

  // Loader owns this instance's loading/error/state. `coalesce:true` shares the
  // in-flight read across instances (boot burst); the exposed `refetch` calls
  // with `coalesce:false` so a deliberate post-mutation refetch ALWAYS hits the
  // network and is never served a coalesced promise that predates the mutation.
  const loadDocuments = async ({ coalesce = false, initialScopeKey = null } = {}) => {
    if (restoringStoredSession) return [];
    if (!enabled || !user || !isSupabaseAvailable()) return [];
    const requestScopeKey = initialScopeKey || documentScopeKey;
    const requestId = ++documentRequestRef.current;
    const isCurrentRequest = () => isScopedRequestCurrent({
      requestId,
      latestRequestId: documentRequestRef.current,
      requestScopeKey,
      currentScopeKey: documentScopeKeyRef.current,
    });
    // A rename shown while this read is in flight must survive it: the read
    // may have left the database before the rename was saved.
    const renameSeqAtStart = documentNameSequence();
    try {
      setLoading(true);
      // The last error stays until a read succeeds (2026-10-07): a retry that
      // cleared it up front flashed the empty list between two error screens.
      const key = `documents:${user.id}:${projectId ?? 'null'}`;
      const read = coalesce
        ? await coalesceRead(key, runDocumentsQuery)
        : await runDocumentsQuery();
      if (!isCurrentRequest()) return [];
      const merged = withRenamesSince(read, renameSeqAtStart);
      setDocuments(merged);
      setError(null);
      setNetworkUnavailable(false);
      return withWaitingDocuments(merged, readWaiting(user.id), projectId);
    } catch (err) {
      if (!isCurrentRequest()) return [];
      setError(err.message);
      setNetworkUnavailable(isNetworkFailure(err));
      throw err;
    } finally {
      if (isCurrentRequest()) {
        setLoading(false);
        setLoadedDocumentScopeKey(requestScopeKey);
      }
    }
  };

  const createDocument = async (documentData) => {
    if (!user || !isSupabaseAvailable()) return;

    // 2026-04-30 — stamp provenance metadata into every new document row:
    // device the upload happened on (mac / windows / web / dev / mobile),
    // the user's tier at upload time (free / pro / enterprise), and the app
    // version that produced this row. Columns added by the
    // 20260430000001_add_document_provenance migration. Caller-supplied
    // documentData keys WIN if they collide (rare; mostly used for tests).
    const provenance = buildDocumentProvenance({ subscriptionTier: tier });

    try {
      // Content-addressed dedup (KAL-267): the same bytes in the same project
      // are ONE document — reuse it (un-archiving as needed) instead of
      // spawning a duplicate/blank copy. One shared rule for every path that
      // creates a row (services/documentRowDedupe.js).
      const { row, reused } = await createOrReuseDocumentRow({
        supabase,
        userId: user.id,
        documentData,
        provenance,
        isNotFoundError: isSupabaseNotFoundError,
      });
      setDocuments((current) => (reused
        ? [row, ...current.filter((d) => d.id !== row.id)]
        : [row, ...current]));
      return row;
    } catch (err) {
      setError(err.message);
      throw err;
    }
  };

  const updateDocument = async (id, updates) => {
    // Not on the server yet: the change goes along with it.
    if (user?.id && isDocumentWaiting(user.id, id)) {
      const row = patchWaitingDocument(user.id, id, updates);
      if (!row) throw new Error(NO_ROOM);
      return row;
    }
    try {
      const answer = await supabase
        .from('documents')
        .update(updates)
        .eq('id', id)
        .select()
        .single();
      const { data } = answer;
      // No row back: the row rules refused it (#2492).
      const refused = writeRefusedError(answer, { thing: 'document' });
      if (refused) throw refused;
      setDocuments((current) => current.map((d) => (d.id === id ? data : d)));
      return data;
    } catch (err) {
      setError(err.message);
      throw err;
    }
  };

  const deleteDocument = async (id) => {
    try {
      const { error } = await supabase
        .from('documents')
        .update({ archived: true, updated_at: new Date().toISOString() })
        .eq('id', id);

      if (error && !isSupabaseNotFoundError(error)) throw error;
      setDocuments((current) => current.filter((d) => d.id !== id));
    } catch (err) {
      setError(err.message);
      throw err;
    }
  };

  const updateLastOpened = async (id) => {
    try {
      await supabase
        .from('documents')
        .update({ last_opened_at: new Date().toISOString() })
        .eq('id', id);
    } catch (err) {
      console.error('Error updating last opened:', err);
    }
  };

  return {
    documents: visibleDocuments,
    loading,
    initialLoading,
    showingCached: showingCached || visibleDocuments.length > documents.length,
    error,
    createDocument,
    updateDocument,
    deleteDocument,
    updateLastOpened,
    refetch: () => (globalThis.navigator?.onLine === false && user?.id
      ? Promise.resolve(withWaitingDocuments(documents, readWaiting(user.id), projectId)) : loadDocuments({ coalesce: false })),
  };
};

// ============================================
// TEMPLATES HOOKS
// ============================================

export const useTemplates = ({ listCache = false } = {}) => {
  const { user, tier, restoringStoredSession } = useAuth();
  const [templates, setTemplates] = useState([]);
  const templatesStateRef = useRef(templates);
  templatesStateRef.current = templates;
  const [loading, setLoading] = useState(true);
  const templateScopeKey = user?.id || 'anonymous';
  const [loadedTemplateScopeKey, setLoadedTemplateScopeKey] = useState(null);
  const initialLoading = loadedTemplateScopeKey !== templateScopeKey;
  const templateScopeKeyRef = useRef(templateScopeKey);
  const templateRequestRef = useRef(0);
  const templateRowSaverRef = useRef(null);
  templateScopeKeyRef.current = templateScopeKey;
  const [error, setError] = useState(null);
  const showingCached = useLibraryListCache({
    enabled: listCache, userId: user?.id, kind: 'templates', scopeKey: templateScopeKey,
    loadedScopeKey: loadedTemplateScopeKey, rows: templates, setRows: setTemplates, failed: Boolean(error),
  });
  const waiting = useWaitingLibrary(user?.id);
  const visibleTemplates = useMemo(() => withWaitingTemplates(templates, waiting, user?.id), [templates, waiting, user?.id]);
  // A template shared with me keeps its "shared with me" mark.
  useSentRows(user?.id, 'templates', setTemplates);

  useEffect(() => {
    if (restoringStoredSession) return;
    if (!user || !isSupabaseAvailable()) {
      templateRequestRef.current += 1;
      setTemplates([]);
      setError(null);
      setLoading(false);
      setLoadedTemplateScopeKey(templateScopeKey);
      return;
    }

    // Coalesced so the always-mounted Dashboard + AppShell (+ per-tab) template
    // consumers share one boot read. See KAL-251.
    // Preserve loadTemplates' rejecting refetch contract while consuming the
    // boot-only rejection after it has populated the hook's error state.
    void loadTemplates({ coalesce: true, initialScopeKey: templateScopeKey }).catch(() => undefined);
  }, [user, restoringStoredSession]);

  // KAL-280 — a template restored from (or permanently deleted in) Archive has
  // to leave/rejoin this list without a reload, same as documents and projects.
  useEffect(() => {
    if (!user || !isSupabaseAvailable()) return undefined;
    const offLibrary = subscribeLibraryChange(() => {
      void loadTemplates({ initialScopeKey: templateScopeKeyRef.current }).catch(() => undefined);
    });
    // A template shared with me through a document can land while I work.
    const offTemplates = subscribeTemplatesChange(() => {
      void loadTemplates({ initialScopeKey: templateScopeKeyRef.current }).catch(() => undefined);
    });
    return () => { offLibrary(); offTemplates(); };
  }, [user, restoringStoredSession]);

  // My own templates, then the ones shared with me (owner 2026-10-07: people
  // a document is shared with get its survey template). Same shape as the
  // documents read: own rows + a probe of my collaborator rows + the missing
  // rows by id. The database decides what I may see (RLS); a failed probe
  // leaves my own list intact.
  const runTemplatesQuery = async () => {
    const [ownedRes, collaboratorRows] = await Promise.all([
      readLibraryRows(() => supabase
        .from('templates')
        .select('*')
        .eq('user_id', user.id)
        // KAL-280 — user-archived templates live in Archive, not the library.
        .is('user_archived_at', null)),
      readLibraryRows(() => supabase
        .from('template_collaborators')
        .select('template_id, role, status')
        .eq('user_id', user.id)
        .eq('status', 'active'), { cursorColumn: 'template_id' }),
    ]);
    const { data, error } = ownedRes;
    if (error) throw error;
    const ownRows = newestTemplatesFirst(data || []);
    if (collaboratorRows.error) {
      console.warn('Error fetching shared templates:', collaboratorRows.error);
      return ownRows;
    }
    const ownIds = new Set(ownRows.map((row) => row.id));
    const missingIds = [...new Set((collaboratorRows.data || [])
      .map((row) => row.template_id)
      .filter((id) => id && !ownIds.has(id)))];
    if (missingIds.length === 0) return ownRows;
    const sharedResult = await readLibraryIdChunks(missingIds, (ids) => supabase
      .from('templates')
      .select('*')
      .in('id', ids)
      .is('user_archived_at', null));
    if (sharedResult.error) {
      console.warn('Error fetching shared templates:', sharedResult.error);
      return ownRows;
    }
    return mergeOwnAndSharedTemplateRows({
      ownRows,
      sharedRows: sortLibraryRows(sharedResult.data || [], 'created_at'),
      collaboratorRows: collaboratorRows.data || [],
      userId: user.id,
    });
  };

  const loadTemplates = async ({ coalesce = false, initialScopeKey = null } = {}) => {
    if (restoringStoredSession) return [];
    if (!user || !isSupabaseAvailable()) return [];
    const requestScopeKey = initialScopeKey || templateScopeKey;
    const requestId = ++templateRequestRef.current;
    const isCurrentRequest = () => isScopedRequestCurrent({
      requestId,
      latestRequestId: templateRequestRef.current,
      requestScopeKey,
      currentScopeKey: templateScopeKeyRef.current,
    });
    try {
      setLoading(true);
      // The last error stays until a read succeeds (2026-10-07): a retry that
      // cleared it up front flashed the empty list between two error screens.
      const key = `templates:${user.id}`;
      const rows = coalesce
        ? await coalesceRead(key, runTemplatesQuery)
        : await runTemplatesQuery();
      if (!isCurrentRequest()) return [];
      setTemplates(rows);
      setError(null);
      return withWaitingTemplates(rows, readWaiting(user.id), user.id);
    } catch (err) {
      if (!isCurrentRequest()) return [];
      setError(err.message);
      throw err;
    } finally {
      if (isCurrentRequest()) {
        setLoading(false);
        setLoadedTemplateScopeKey(requestScopeKey);
      }
    }
  };

  // Template saves with no connection wait on this device and go on top of
  // what the server holds by then (KAL-997). A template that already has work
  // waiting keeps going that way, so a newer edit never overtakes an older one.
  // `entries`: [{ id, name, config, base, raw }]. Answers the list as it now
  // reads.
  // The viewer's own copy of this list is empty after a start with no
  // connection; the one Home keeps on the device is not.
  const templatesHere = () => (templatesStateRef.current?.length
    ? templatesStateRef.current : readLibraryListCache(user?.id, 'templates') || []);
  const waitingTemplatesNow = () => withWaitingTemplates(templatesHere(), readWaiting(user?.id), user?.id);
  const saveTemplatesLater = (entries) => {
    const shared = new Set(templatesHere().filter(isSharedTemplateRow).map((row) => row.id));
    const kept = queueTemplates(user.id, entries.map((entry) => ({ ...entry, shared: shared.has(entry.id) })));
    if (!kept) throw new Error(NO_ROOM);
    return waitingTemplatesNow();
  };
  const templatesMustWait = (ids) => globalThis.navigator?.onLine === false
    || ids.some((id) => isTemplateWaiting(user?.id, id));

  const createTemplate = async (templateData) => {
    if (!user || !isSupabaseAvailable()) return;

    // The id is made here, so a create whose answer was lost is never made twice.
    const row = { id: crypto.randomUUID(), user_id: user.id, ...templateData };
    try {
      const { data, error } = await orServerGone(() => supabase
        .from('templates')
        .insert(row)
        .select()
        .single());

      if (error) throw error;
      setTemplates((current) => [data, ...current]);
      return data;
    } catch (err) {
      if (isNetworkFailure(err) && row.config && planEditsTemplates(tier)) {
        return saveTemplatesLater([row]).find(({ id }) => id === row.id);
      }
      setError(err.message);
      throw err;
    }
  };

  // `base`: the config this edit started from. With it, only what changed
  // since then is written, on top of what the row holds now, so an edit made
  // meanwhile by someone else stays (services/templateMerge.js).
  const updateTemplate = async (id, updates, { base = null } = {}) => {
    const canWait = Boolean(user?.id && base && updates?.config);
    const later = () => {
      const entry = { id, name: updates.name || updates.config.name, config: updates.config, base };
      return saveTemplatesLater([entry]).find((row) => row.id === id) || { ...entry, updated_at: updates.updated_at };
    };
    if (canWait && templatesMustWait([id])) return later();
    try {
      let data;
      if (base && updates?.config) {
        if (!templateRowSaverRef.current) templateRowSaverRef.current = createTemplateRowSaver();
        data = await orServerGone(() => templateRowSaverRef.current({ client: supabase, id, updates, base }));
      } else {
        const { data: row, error } = await supabase
          .from('templates')
          .update(updates)
          .eq('id', id)
          .select()
          .single();
        if (error) throw error;
        data = row;
      }
      // A template shared with me keeps its "shared with me" mark. The ref is
      // patched at once so a snapshot save right behind this edit keeps it.
      const patch = (list) => list.map((t) => {
        if (t.id !== id) return t;
        return isSharedTemplateRow(t) ? { ...data, shared_role: t.shared_role } : data;
      });
      templatesStateRef.current = patch(templatesStateRef.current || []);
      setTemplates((current) => patch(current));
      return data;
    } catch (err) {
      if (canWait && isNetworkFailure(err)) return later();
      setError(err.message);
      throw err;
    }
  };

  const deleteTemplate = async (id) => {
    try {
      const { error } = await supabase.from('templates').delete().eq('id', id);

      if (error) throw error;
      setTemplates((current) => current.filter((t) => t.id !== id));
    } catch (err) {
      setError(err.message);
      throw err;
    }
  };

  const replaceTemplates = async (templateRows) => {
    if (!user || !isSupabaseAvailable()) return [];
    if (!Array.isArray(templateRows)) {
      throw new TypeError('Template snapshot must be an array.');
    }
    try {
      setError(null);
      const { data, error } = await orServerGone(() => supabase.rpc('replace_my_templates', {
        p_templates: templateRows,
      }));
      if (error) throw error;
      // The snapshot holds only MY templates; the ones shared with me stay.
      const ownRows = newestTemplatesFirst(Array.isArray(data) ? data : []);
      const merged = [...ownRows, ...(templatesStateRef.current || []).filter(isSharedTemplateRow)];
      setTemplates(merged);
      return merged;
    } catch (err) {
      setError(err.message);
      throw err;
    }
  };

  // What the database holds now for these rows of mine, for a save to build on.
  const readTemplateRows = async (ids) => {
    const { data, error } = await orServerGone(() => readLibraryIdChunks(ids, (chunk) => supabase
      .from('templates').select('id, name, config, updated_at').in('id', chunk)));
    if (error) throw error;
    return data || [];
  };

  return {
    templates: visibleTemplates,
    loading,
    initialLoading,
    showingCached,
    error,
    readTemplateRows,
    createTemplate,
    updateTemplate,
    deleteTemplate,
    replaceTemplates,
    templatesMustWait,
    saveTemplatesLater,
    // With no connection the list on this device is the newest there is.
    refetch: () => (globalThis.navigator?.onLine === false && user?.id
      ? Promise.resolve(waitingTemplatesNow())
      : loadTemplates({ coalesce: false })),
  };
};

// ============================================
// TEMPLATE UTILITY FUNCTIONS
// ============================================

/**
 * Get all documents (surveys) using a specific template, excluding the current survey
 * Used to check if a template can be modified or if it's shared with other surveys
 * @param {string} templateId - The template ID to check
 * @param {string} currentSurveyId - The current survey/document ID to exclude
 * @returns {Promise<Array<{id: string, name: string}>>} - Array of other surveys using this template
 */
export async function getOtherSurveysUsingTemplate(templateId, currentSurveyId) {
  // Local template ids (tpl-...) have no shared database row.
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!templateId || !uuidRegex.test(templateId)) return [];

  // Both callers use an empty list to authorize editing in place.
  if (!isSupabaseAvailable()) throw new Error('Template usage is unavailable.');

  // KAL-285: only the first few names are shown in the dialog.
  let query = supabase
    .from('documents')
    .select('id, name')
    .eq('template_id', templateId)
    .limit(100);
  if (currentSurveyId && uuidRegex.test(currentSurveyId)) {
    query = query.neq('id', currentSurveyId);
  }

  const { data, error } = await query;
  if (error) throw error;
  if (!Array.isArray(data)) throw new Error('Could not check template usage.');
  return data;
}

// ============================================
// STORAGE HOOKS
// ============================================

// The desktop app keeps a cloud document this person opened here, whether its
// bytes came from the server or went up from this computer.
function keepOnThisComputer(actorId, filePath, blob) {
  if (!isDesktopApp() || !isFeatureOn('offline-docs')) return;
  void keepOpenedDocument({
    actorId,
    path: filePath,
    blob,
    fetchRow: async () => (await supabase.from('documents').select('*').eq('file_path', filePath)
      .is('superseded_by', null).limit(1).maybeSingle()).data,
    fetchStamp: async () => {
      const { data, error } = await fetchStoredPdfInfo(filePath);
      return error ? null : pdfCacheStamp(data);
    },
  });
}

export const useStorage = () => {
  const { user } = useAuth();

  const uploadDocument = useCallback(async (file, projectId, onProgress, contentSha = null, { objectPath = null, opened = false } = {}) => {
    if (!user || !isSupabaseAvailable()) {
      throw new Error('User not authenticated or Supabase not available');
    }

    // `objectPath`: the documents row's own object, `<user>/<document id>.pdf`
    // (every new upload and every copy — the row is created first, KAL-443 /
    // #812). Each document gets its own object because two rows sharing one
    // let a page edit on one rewrite the other (documentFileReplace.js).
    // Without it: `<user>/<contentSha>.pdf` (the old content-addressed shape),
    // else a legacy timestamp path. Re-uploading the same bytes to the same
    // path is an idempotent upsert.
    let filePath;
    let upsert = false;
    if (objectPath) {
      if (!String(objectPath).startsWith(`${user.id}/`)) throw new Error('Upload path must be in your own folder');
      filePath = objectPath;
      upsert = true;
    } else if (contentSha) {
      filePath = `${user.id}/${contentSha}.pdf`;
      upsert = true;
    } else {
      const fileExt = file.name.split('.').pop();
      const fileName = `${Date.now()}.${fileExt}`;
      filePath = `${user.id}/${projectId}/${fileName}`;
    }

    // Opens of this path wait for these bytes (services/pendingPdfUploads.js).
    const { data, error } = await trackPdfUpload(filePath, supabase.storage
      .from('documents')
      .upload(filePath, file, {
        upsert,
        onUploadProgress: onProgress,
      }));

    if (error) throw error;
    storageDownloads(supabase).invalidate(filePath);
    verifiedPdfStamps.delete(filePath);
    signedUrlCache().invalidate(DOCUMENTS_BUCKET, filePath);
    // w36: the path names these bytes (content hash, or a fresh unique path),
    // so this device keeps them: its first reopen downloads nothing. Awaited
    // (one small metadata read + a local write; uploads already run in the
    // background) so a read the finished upload triggers finds the copy.
    // Capped at 2 s (w36 review A): a stuck IndexedDB must not hold what
    // follows an upload; losing the race costs one download later.
    await withTimeout((async () => {
      await pdfByteCache().removePath(filePath);
      await seedPdfCacheFromUpload({
        cache: pdfByteCache(),
        actorId: user.id,
        path: filePath,
        file,
        fetchInfo: () => fetchStoredPdfInfo(filePath),
      });
    })().catch(() => { /* cache only: the upload itself succeeded */ }), 2_000);
    if (opened) keepOnThisComputer(user.id, filePath, file);
    return filePath;
  }, [user]);

  // Page edits: never overwrite an object another document still reads, and
  // keep the row's content_sha256 equal to its bytes (documentFileReplace.js).
  // Returns { filePath, contentSha256, forked }.
  const replaceDocument = useCallback(async (file, filePath, { documentId = null, onProgress } = {}) => {
    if (!user || !isSupabaseAvailable()) {
      throw new Error('User not authenticated or Supabase not available');
    }
    const saved = await replaceDocumentFile({
      client: supabase,
      userId: user.id,
      documentId,
      filePath,
      file,
      onProgress,
    });
    storageDownloads(supabase).invalidate(saved.filePath);
    verifiedPdfStamps.delete(saved.filePath);
    signedUrlCache().invalidate(DOCUMENTS_BUCKET, saved.filePath);
    if (filePath && filePath !== saved.filePath) {
      storageDownloads(supabase).invalidate(filePath);
      verifiedPdfStamps.delete(filePath);
      signedUrlCache().invalidate(DOCUMENTS_BUCKET, filePath);
    }
    // Re-seed this device's verified byte cache with the newly uploaded page-edit
    // bytes (same 2 s cap as uploadDocument) so the next reopen downloads nothing.
    await withTimeout((async () => {
      await pdfByteCache().removePath(saved.filePath);
      if (filePath && filePath !== saved.filePath) {
        await pdfByteCache().removePath(filePath);
      }
      await seedPdfCacheFromUpload({
        cache: pdfByteCache(),
        actorId: user.id,
        path: saved.filePath,
        file,
        fetchInfo: () => fetchStoredPdfInfo(saved.filePath),
      });
    })().catch(() => { /* cache only: the replacement itself succeeded */ }), 2_000);
    return saved;
  }, [user]);

  // `opened`: the viewer is opening this document, not a list or an export.
  const downloadDocument = useCallback(async (filePath, { opened = false } = {}) => {
    if (!isSupabaseAvailable()) {
      throw new Error('Supabase not available');
    }
    const waitingPdf = await readWaitingPdf(user?.id, filePath);
    if (waitingPdf) return waitingPdf;

    // w36: an unchanged PDF is served from this device's cache after Storage
    // confirms (a metadata read under the same access rules) that this account
    // may still read it and that it is the cached version. See
    // services/pdfByteCache.js for why that keeps the #802 "every open passes
    // the server's access check" rule.
    await waitForPdfUpload(filePath);
    const actorId = user?.id ?? null;
    const readStored = () => storageDownloads(supabase).read(actorId, filePath, () => readPdfThroughCache({
      cache: pdfByteCache(),
      actorId,
      path: filePath,
      fetchInfo: () => fetchStoredPdfInfo(filePath),
      download: async () => {
        const fromR2 = await downloadPdfFromR2(supabase, filePath);
        if (fromR2) return fromR2;
        // no-store: never the browser's HTTP copy (it could be an older
        // version than the one the check just named, and it outlives sign-out).
        const { data, error } = await retryStorageRead(() => supabase.storage
          .from('documents')
          .download(filePath, {}, { cache: 'no-store' }));
        if (error) throw error;
        return fileNotWebPage(data);
      },
    }));
    // A kept document has its copy to open, so one unanswered check will do.
    const kept = isFeatureOn('offline-docs') && Boolean(offlineDocuments().pinnedPathEntry(actorId, filePath));
    const readOnline = async () => {
      const blob = await readUnlessServerGone(readStored, {
        check: (timeoutMs) => canReachServer(import.meta.env.VITE_SUPABASE_URL, { timeoutMs }),
        ...(kept ? { checksMs: [4000] } : {}),
      });
      if (opened) keepOnThisComputer(actorId, filePath, blob);
      return blob;
    };
    // Nightly offline-docs: a document the user made available offline opens
    // from its kept copy when there is no network (offlineDocuments.js).
    if (!isFeatureOn('offline-docs')) return readOnline();
    return readPdfWithOfflineCopy({
      store: offlineDocuments(),
      actorId,
      path: filePath,
      read: readOnline,
      refusal: isStorageRefusal,
      fetchStamp: async () => {
        const { data, error } = await fetchStoredPdfInfo(filePath);
        return error ? null : pdfCacheStamp(data);
      },
      // The database may answer while Storage does not: never open a kept
      // copy of a file the document has since replaced.
      currentSha: async (documentId) => {
        if (!documentId) return null;
        const answer = supabase.from('documents').select('content_sha256').eq('id', documentId).maybeSingle();
        const timeout = new Promise((resolve) => { setTimeout(() => resolve({ timedOut: true }), 5_000); });
        const reply = await Promise.race([answer, timeout]);
        if (reply?.timedOut) throw Object.assign(new Error('document version check timed out'), { code: CURRENT_SHA_TIMEOUT });
        return reply?.error ? null : (reply?.data?.content_sha256 || null);
      },
      onOfflineCopy: (detail) => {
        try { globalThis.dispatchEvent?.(new CustomEvent(OFFLINE_COPY_OPENED_EVENT, { detail })); } catch { /* no DOM */ }
      },
    });
  }, [user?.id]);

  // Open speed: a source pdf.js can stream with range requests
  // (services/cloudPdfStream.js). Same per-open access check as
  // downloadDocument; a cached copy is returned as bytes (instant), otherwise
  // a short-lived signed URL plus onBytes, which keeps the streamed file in
  // the device cache exactly as a download would. null = use downloadDocument.
  const openDocumentStream = useCallback(async (filePath) => {
    if (!isSupabaseAvailable()) return null;
    // No network: nothing can stream; the download path opens a kept copy.
    if (globalThis.navigator?.onLine === false) return null;
    if (waitingDocumentByPath(user?.id, filePath)) return null;
    // #1997 (Codex, PR 2004): held offline marks were drawn on the kept copy,
    // not on the newer file the server streams; the download path opens it.
    // The hold may name only the document, so the kept copy's path counts too.
    if (isFeatureOn('offline-docs') && await isHeldOfflinePath(user?.id ?? null, filePath)) return null;
    await waitForPdfUpload(filePath);
    const actorId = user?.id ?? null;
    const cache = pdfByteCache();
    const since = cache?.generation;
    const epoch = cache?.pathEpoch?.(filePath);
    const key = pdfCacheKey(actorId, filePath);
    // The same two requests, already asked when the tab opened (startOpenSource).
    const early = openSourceHeadStarts().take(key, openSourceCacheStamp(cache, filePath));
    // Open speed: read this device's copy while the access check is out, not
    // after it. Its bytes are served only if the check names their version.
    const copy = early?.cached ?? ((key && cache && !cache.isDisabled) ? cache.peek(key) : null);
    const deferSign = Boolean(
      (key && cache && !cache.isDisabled && cache.hasKnownKey?.(key))
      || signedUrlCache().hasFresh(DOCUMENTS_BUCKET, filePath),
    );
    const source = await resolveOpenDocumentSource({
      fetchInfo: () => early?.info ?? fetchStoredPdfInfo(filePath),
      readCached: async (data) => {
        const stamp = pdfCacheStamp(data);
        if (!stamp || !key || !cache || cache.isDisabled) return null;
        const held = await copy;
        if (held?.stamp !== stamp) return null;
        cache.use(key);
        return held.bytes;
      },
      sign: () => early?.signing ?? signOpenSource(filePath),
      deferSign,
    });
    if (!source) return null;
    const info = { data: source.info };
    const stamp = pdfCacheStamp(info.data);
    if (source.cached) return { blob: new Blob([source.cached], { type: 'application/pdf' }) };
    const signed = { signedUrl: source.signedUrl };
    if (stamp && signed.signedUrl) {
      signedUrlCache().set(DOCUMENTS_BUCKET, filePath, signed.signedUrl, {
        ttlSeconds: STREAM_SIGNED_URL_SECONDS,
        marginSeconds: PDF_SIGNED_URL_MARGIN_SECONDS,
        stamp,
      });
    }
    return {
      url: signed.signedUrl,
      size: pdfCacheInfoSize(info.data),
      onBytes: (bytes) => {
        if (!stamp || !key || !cache || cache.isDisabled) return;
        if (bytes?.byteLength !== pdfCacheInfoSize(info.data)) return;
        const buffer = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
          ? bytes.buffer
          : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
        void cache.put({ actorId, path: filePath, stamp, bytes: buffer, since, epoch }).catch(() => {});
      },
    };
  }, [user?.id]);

  // Open speed: called when a cloud document's tab is created, so the access
  // check and signed URL openDocumentStream needs are asked for while the
  // viewer chunk loads (services/openSourceHeadStart.js). A path this device
  // is still uploading is left to openDocumentStream, which waits for it, and
  // an open that will not stream (desktop file:// build, offline) asks nothing.
  const startOpenSource = useCallback((filePath) => {
    if (!filePath || !isSupabaseAvailable() || isPdfUploadPending(filePath)) return false;
    if (chooseCloudPdfOpenPath({ pdfFile: { filePath } }).path !== 'stream') return false;
    if (waitingDocumentByPath(user?.id, filePath)) return false;
    const cache = pdfByteCache();
    const key = pdfCacheKey(user?.id ?? null, filePath);
    const deferSign = Boolean(
      (key && cache && !cache.isDisabled && cache.hasKnownKey?.(key))
      || signedUrlCache().hasFresh(DOCUMENTS_BUCKET, filePath),
    );
    return openSourceHeadStarts().start(key, {
      stamp: openSourceCacheStamp(cache, filePath),
      fetchInfo: () => fetchStoredPdfInfo(filePath),
      sign: () => signOpenSource(filePath),
      readCached: (key && cache && !cache.isDisabled) ? () => cache.peek(key) : null,
      deferSign,
    });
  }, [user?.id]);

  const deleteDocumentFile = useCallback(async (filePath) => {
    if (!isSupabaseAvailable()) {
      throw new Error('Supabase not available');
    }

    const { error } = await supabase.storage
      .from('documents')
      .remove([filePath]);

    if (error) throw error;
    storageDownloads(supabase).invalidate(filePath);
    verifiedPdfStamps.delete(filePath);
    signedUrlCache().invalidate(DOCUMENTS_BUCKET, filePath);
    void pdfByteCache().removePath(filePath);
  }, []);

  // The stored file's version stamp (pdfCacheStamp), or null: what a kept
  // offline copy is compared with (offlineDocuments.js).
  const fileStamp = useCallback(async (filePath) => {
    if (!filePath || !isSupabaseAvailable()) return null;
    const { data, error } = await fetchStoredPdfInfo(filePath);
    return error ? null : pdfCacheStamp(data);
  }, []);

  return {
    uploadDocument,
    replaceDocument,
    downloadDocument,
    openDocumentStream,
    startOpenSource,
    deleteDocumentFile,
    fileStamp,
  };
};

// ============================================
// CONNECTED SERVICES HOOKS
// ============================================

/**
 * Hook for managing connected external services (Microsoft, Google, etc.)
 * Persists connection status to Supabase so services stay connected across sessions
 */
export const useConnectedServices = () => {
  const { user } = useAuth();
  const [services, setServices] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const serviceScopeKey = user?.id ?? null;
  const serviceScopeRef = useRef(serviceScopeKey);
  const serviceRequestRef = useRef(0);
  serviceScopeRef.current = serviceScopeKey;

  useEffect(() => {
    serviceRequestRef.current += 1;
    setServices({});
    setError(null);
    if (!user || !isSupabaseAvailable()) {
      setLoading(false);
      return;
    }

    fetchServices();
    return () => { serviceRequestRef.current += 1; };
  }, [serviceScopeKey]);

  const fetchServices = async () => {
    if (!user || !isSupabaseAvailable()) return;
    const requestId = ++serviceRequestRef.current;
    const isCurrentRequest = () => isScopedRequestCurrent({
      requestId,
      latestRequestId: serviceRequestRef.current,
      requestScopeKey: serviceScopeKey,
      currentScopeKey: serviceScopeRef.current,
    });

    // Skip if we already know the table isn't available
    if (isConnectedServicesAvailable() === false) {
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      const { data, error } = await supabase
        .from('connected_services')
        .select('*')
        .eq('user_id', user.id);
      if (!isCurrentRequest()) return;

      // Silently handle 406 errors (schema cache not ready)
      if (error) {
        console.error('[useConnectedServices] Error fetching:', error);
        if (isSchemaError(error)) {
          // Mark table as unavailable to prevent repeated requests
          setConnectedServicesAvailable(false);
          setLoading(false);
          return;
        }
        throw error;
      }

      // Table is available
      setConnectedServicesAvailable(true);


      // Convert array to object keyed by service_name for easier access
      const servicesMap = {};
      (data || []).forEach(service => {
        servicesMap[service.service_name] = service;
      });
      setServices(servicesMap);
    } catch (err) {
      if (!isCurrentRequest()) return;
      console.error('[useConnectedServices] Error fetching connected services:', err);
      setError(err.message);
    } finally {
      if (isCurrentRequest()) setLoading(false);
    }
  };

  const connectService = async (serviceName, accountData) => {
    if (!user || !isSupabaseAvailable()) return null;

    try {
      const serviceData = {
        user_id: user.id,
        service_name: serviceName,
        is_connected: true,
        account_id: accountData.accountId || null,
        account_email: accountData.email || null,
        account_name: accountData.name || null,
        metadata: accountData.metadata || {},
        connected_at: new Date().toISOString(),
        last_used_at: new Date().toISOString(),
      };

      const { data, error } = await supabase
        .from('connected_services')
        .upsert(serviceData, { onConflict: 'user_id,service_name' })
        .select()
        .single();

      if (error) throw error;

      if (serviceScopeRef.current !== serviceScopeKey) return data;
      setServices(prev => ({
        ...prev,
        [serviceName]: data
      }));

      return data;
    } catch (err) {
      console.error('Error connecting service:', err);
      if (serviceScopeRef.current === serviceScopeKey) setError(err.message);
      throw err;
    }
  };

  const disconnectService = async (serviceName) => {
    if (!user || !isSupabaseAvailable()) return;

    try {
      const { error } = await supabase
        .from('connected_services')
        .delete()
        .eq('user_id', user.id)
        .eq('service_name', serviceName);

      if (error) throw error;

      if (serviceScopeRef.current !== serviceScopeKey) return;
      setServices(prev => {
        const updated = { ...prev };
        delete updated[serviceName];
        return updated;
      });
    } catch (err) {
      console.error('Error disconnecting service:', err);
      if (serviceScopeRef.current === serviceScopeKey) setError(err.message);
      throw err;
    }
  };

  const updateServiceLastUsed = async (serviceName) => {
    if (!user || !isSupabaseAvailable()) return;

    try {
      await supabase
        .from('connected_services')
        .update({ last_used_at: new Date().toISOString() })
        .eq('user_id', user.id)
        .eq('service_name', serviceName);
    } catch (err) {
      console.error('Error updating service last used:', err);
    }
  };

  const isServiceConnected = (serviceName) => {
    return services[serviceName]?.is_connected === true;
  };

  const getServiceInfo = (serviceName) => {
    return services[serviceName] || null;
  };

  return {
    services,
    loading,
    error,
    connectService,
    disconnectService,
    updateServiceLastUsed,
    isServiceConnected,
    getServiceInfo,
    refetch: fetchServices,
  };
};

// ============================================
// DOCUMENT TOOL PREFERENCES HOOKS
// ============================================

// Default preferences for each tool type
const DEFAULT_TOOL_PREFERENCES = {
  ...annotationTools,
  'text-highlight': { strokeColor: '#ffff00', strokeOpacity: 50 },
  // Tape (beta 'tape-tool'): Drawboard's lilac band, 20 pt, fully opaque.
  tape: { strokeColor: '#ddc3ff', strokeWidth: 20, strokeOpacity: 100 },
  eraser: { strokeWidth: 10 },
  // Counter (Shottr-style numbered badge) — the pin takes the FILL (fillColor);
  // strokeWidth is repurposed as the badge radius (px in page-space) so it shares the bottom toolbar Size input wiring
  // with all other shape tools. The fill must be set here: without it the pin
  // kept the fill left behind by Rectangle (white, the Shapes group's first
  // tool), so a fresh Shapes > Counter dropped white pins with white numbers -
  // invisible on a white page.
  // No fillOpacity on purpose: the pin ignores it.
  counter: { strokeColor: '#ef4444', strokeWidth: 14, strokeOpacity: 100, fillColor: '#ef4444' },
  // Owner 2026-10-27 (pinned tools "all follow the same rules"): the Text
  // box's Width box showed the last tool's width (Counter's 14) and a pinned
  // Text box kept none. 1 is the border a new text box is drawn with.
  text: { strokeColor: '#000000', strokeWidth: 1, strokeOpacity: 100, fillColor: '#ffffff', fillOpacity: 0 },
  note: { strokeColor: '#ffff00', fillColor: '#ffff00', strokeOpacity: 100, fillOpacity: 100 },
  underline: { strokeColor: '#ff0000', strokeOpacity: 100 },
  strikeout: { strokeColor: '#ff0000', strokeOpacity: 100 },
  squiggly: { strokeColor: '#ff0000', strokeOpacity: 100 },
  surveyMarker: { strokeColor: '#ffff00', strokeOpacity: 50 },
};

/**
 * Hook for managing per-document, per-tool preferences
 * Stores preferences in localStorage keyed by document ID
 * Optionally syncs to Supabase if user is authenticated and document exists in DB
 */
export const useDocumentToolPreferences = (documentId, supabaseDocId = null) => {
  const { user } = useAuth();
  const preferenceScope = JSON.stringify([user?.id ?? null, documentId, supabaseDocId]);
  const preferenceScopeRef = useRef(preferenceScope);
  const preferenceRequestRef = useRef(0);
  preferenceScopeRef.current = preferenceScope;
  const [toolPreferences, setToolPreferences] = useState(() => {
    // Initialize from localStorage if available
    if (documentId) {
      try {
        const saved = localStorage.getItem(`toolPrefs_${documentId}`);
        if (saved) {
          return JSON.parse(saved);
        }
      } catch (e) {
        console.error('Error loading tool preferences from localStorage:', e);
      }
    }
    return { ...DEFAULT_TOOL_PREFERENCES };
  });
  const [loading, setLoading] = useState(false);

  // Load preferences when documentId changes
  useEffect(() => {
    preferenceRequestRef.current += 1;
    setLoading(false);
    if (!documentId) {
      setToolPreferences({ ...DEFAULT_TOOL_PREFERENCES });
      return;
    }

    // Load from localStorage first
    try {
      const saved = localStorage.getItem(`toolPrefs_${documentId}`);
      if (saved) {
        setToolPreferences(JSON.parse(saved));
      } else {
        setToolPreferences({ ...DEFAULT_TOOL_PREFERENCES });
      }
    } catch (e) {
      console.error('Error loading tool preferences:', e);
      setToolPreferences({ ...DEFAULT_TOOL_PREFERENCES });
    }

    // If we have a Supabase document ID and user, fetch from DB
    if (supabaseDocId && user && isSupabaseAvailable()) {
      fetchFromSupabase();
    }
    return () => { preferenceRequestRef.current += 1; };
  }, [preferenceScope]);

  const fetchFromSupabase = async () => {
    if (!supabaseDocId || !user || !isSupabaseAvailable()) return;
    const requestId = ++preferenceRequestRef.current;
    const isCurrentRequest = () => isScopedRequestCurrent({
      requestId,
      latestRequestId: preferenceRequestRef.current,
      requestScopeKey: preferenceScope,
      currentScopeKey: preferenceScopeRef.current,
    });

    try {
      setLoading(true);
      const meta = await resolveDocumentMetadata(supabaseDocId);
      if (!isCurrentRequest()) return;

      if (meta.toolPreferences) {
        // Merge with defaults to ensure all tools have preferences
        const merged = { ...DEFAULT_TOOL_PREFERENCES, ...meta.toolPreferences };
        setToolPreferences(merged);
        // Also save to localStorage for offline access
        if (documentId) {
          localStorage.setItem(`toolPrefs_${documentId}`, JSON.stringify(merged));
        }
      }
    } catch (err) {
      console.error('Error fetching tool preferences:', err);
    } finally {
      if (isCurrentRequest()) setLoading(false);
    }
  };

  // Update preferences for a specific tool
  const updateToolPreference = useCallback((toolId, updates) => {
    // A read begun before this local edit must not overwrite it when it lands.
    preferenceRequestRef.current += 1;
    setLoading(false);
    setToolPreferences(prev => {
      const currentToolPrefs = prev[toolId] || DEFAULT_TOOL_PREFERENCES[toolId] || {};
      const newPrefs = {
        ...prev,
        [toolId]: { ...currentToolPrefs, ...updates }
      };

      // Save to localStorage
      if (documentId) {
        try {
          localStorage.setItem(`toolPrefs_${documentId}`, JSON.stringify(newPrefs));
        } catch (e) {
          console.error('Error saving tool preferences to localStorage:', e);
        }
      }

      // Debounced save to Supabase
      if (supabaseDocId && user && isSupabaseAvailable()) {
        // Use a timeout to debounce rapid updates
        clearTimeout(updateToolPreference._saveTimeout);
        updateToolPreference._saveTimeout = setTimeout(async () => {
          try {
            const { error } = await supabase
              .from('documents')
              .update({ tool_preferences: newPrefs })
              .eq('id', supabaseDocId);
            if (error) throw error;
            invalidateDocumentMetadata(supabaseDocId);
          } catch (err) {
            console.error('Error saving tool preferences to Supabase:', err);
          }
        }, 500);
      }

      return newPrefs;
    });
  }, [documentId, supabaseDocId, user]);

  // Get preferences for a specific tool (with defaults)
  // A tool saved before one of its defaults existed (Polyline's width, Text
  // box's width) still gets that default, rather than whatever the last tool
  // left in the settings row.
  const getToolPreference = useCallback((toolId) => {
    const saved = toolPreferences[toolId];
    const defaults = DEFAULT_TOOL_PREFERENCES[toolId];
    if (!saved) return defaults || {};
    return defaults ? { ...defaults, ...saved } : saved;
  }, [toolPreferences]);

  return {
    toolPreferences,
    updateToolPreference,
    getToolPreference,
    loading,
    refetch: fetchFromSupabase,
  };
};
