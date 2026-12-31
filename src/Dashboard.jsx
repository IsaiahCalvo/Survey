// Dashboard — the application home screen (project tree, document grid,
// template management, SurveyHub). Extracted from src/viewerShared.js so it can be
// developed independently of the PDF viewer monolith. Communicates with the
// app shell purely through props + a forwarded ref. (The template-modal ref
// methods are entities-only stubs since KAL-82 slice 2 — the modal UI itself
// was removed in the home redesign.)
//
// pdfjs worker is configured once at App.jsx module load; pdfjsLib is a shared
// singleton in the Vite module graph, so no re-init is needed here.

import { stampNewTemplates } from './services/templateMadeOrder';
import { requestItemLink } from './projectItems/itemLink.js';
import { clearSuiteTransferLink, readSuiteTransferLink, downloadSuiteTransfer, uploadSuiteTransfer } from './suite/suiteTransfer.js';
import { sendToSuiteApp } from './suite/suiteTransferTab.js';
import { downloadPlotJob, listPlotImports } from './suite/plotImports.js';
import { findImportedTransfer, rememberImportedTransfer, rememberJobProject } from './suite/jobProjects.js';
import { loadPdfjs } from './utils/pdfWorkerConfig';
import { resolveIncomingUpload, shouldOfferAlias, nextAvailableName } from './utils/incomingFileResolver';
import DuplicateUploadModal from './components/DuplicateUploadModal';
import UploadCheckModal from './components/UploadCheckModal.jsx';
import LockedPdfDialog from './home/LockedPdfDialog.jsx';
import UploadReviewModal from './components/UploadReviewModal.jsx';
import Icon from './Icons';
import DismissBarrier from './components/DismissBarrier';
import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { lateDialog, warmLater } from './utils/lateWindow.js';
import SurveyHub from './home/SurveyHub';
import SuiteImportModal from './home/SuiteImportModal.jsx';
import PaperTemplatesDialog from './home/PaperTemplatesDialog.jsx';
import { useOtherAppWork } from './home/useOtherAppWork.js';
import SuiteSendDialog from './components/SuiteSendDialog.jsx';
import CreateProjectModal from './home/CreateProjectModal';
import { failureWords } from './utils/failureWords.js';
import { DOCUMENT_NAME_MAX, DOCUMENT_NAME_TOO_LONG, renamedDocumentName } from './home/documentNameRules.js';
import { archiveTrouble, cleanProjectName, documentRenameProblem, freeCopyName, isNameTooLongError, projectNameProblem, projectNameTaken, PROJECT_NAME_TAKEN, PROJECT_NAME_TOO_LONG, undoRestoreToast } from './home/projectNameRules.js';
import BodyPortal from './components/BodyPortal';

// Renders closed until someone opens a PDF tool, so it stays off the first
// load; the chunk is fetched once the dashboard mounts.
// Picking a PDF needs these; with them here it also works with no internet.
warmLater(() => import('./home/uploadCheck.js'), () => import('./home/uploadReview.js'), () => import('./home/readUploadTitleBlock.js'), loadPdfjs);
const PdfToolsDialog = lateDialog(() => import('./components/PdfToolsDialog'), 'PDF tools').Component;
const DriveFilePicker = lateDialog(() => import('./components/DriveFilePicker.jsx'), 'your files').Component;
const DriveConnectDialog = lateDialog(() => import('./components/DriveFilePicker.jsx'), 'Google Drive', (m) => m.DriveConnectDialog).Component;
const WalkthruHandoffDialog = lateDialog(() => import('./home/WalkthruHandoffDialog.jsx'), 'this').Component;
import { resolveHubInitialLoading } from './home/hubInitialLoadingState.js';
import { retryCompensatingCleanup, runCompensatingBatch } from './home/compensatingBatch.js';
import { readPdfPageCount, mapUploadsBounded } from './home/pdfUploadWork.js';
import { carryUnlocked, fileToOpen, isSkipped, isUnlocked, readableBytes } from './home/lockedPdfUpload.js';
import { checkPickedPdfs, createProjectOutcomeNote, hasPdfHeader, PDF_READER_ERROR, isDamagedPdfError, isPasswordError, makeAliasSaver, refusedFilesMessage, STORED_PDF_SIZE_ERROR, tooBigToStore, unreadablePdfReason } from './home/pdfPickCheck.js';
import { SHEET_DETAILS_SAVED_EVENT } from './home/sheetRegisterData.js';
import { DOCUMENT_VERSIONS_CHANGED_EVENT, supersedeDocument } from './services/documentVersionService.js';
import { isNetworkFailure } from './services/offlineDocuments.js';
import { uploadUntilStored } from './services/uploadUntilStored.js';
import { exportFailureMessage, isModuleLoadFailure } from './utils/exportFailureMessage.js';
import { isNoEditAccessError } from './lib/writeRefused.js';
import { isFeatureOn, releaseChannel } from './featureFlags.js';
import { linkTemplatesForSave, suiteLibraryStore } from './library/suiteLibrary.js';
import { OPEN_FILE_EVENT, takeOpenedFiles } from './mobile/nativeOpenFile.js';
import { PHOTO_ACCEPT, isPhotoFile, photoToPdfFile, photosAsPdfs } from './home/photoToPdf.js';
import { deviceFilesOn, keepFileOnDevice, openDeviceFile, saveDeviceFileToAccount } from './home/deviceFileActions.js';
import { deviceFiles } from './services/deviceFiles.js';
import { copyHomeDetails } from './home/copyHomeDetails.js';
import { moveOrCopyDocumentsAtomically, parseDocumentBatchRecovery } from './home/documentBatchOperations.js';
import { isTemplatePlanError, mapAuthoritativeTemplateRows, persistTemplateSnapshot, templatePlanError } from './home/templatePersistence.js';
import { recordDocumentOpened } from './home/homeLibraryData.js';
import { readLibraryRows } from './home/homeLibrary.js';
import { sameTemplateContent } from './services/templateMerge.js';
import { ownerDisplayName, parkForeignLocalExcelPath, sharedFromRow, splitTemplatesForSave, stripSharedFields } from './services/sharedTemplates.js';
import { useAuth } from './contexts/AuthContext';
import { useMSGraph } from './contexts/MSGraphContext';
import OfficeDriveImportDialog from './components/OfficeDriveImportDialog.jsx';
import { OFFICE_IMPORT_ACCEPT, officeImportKind, officeImportPdf, openOfficeDriveFile } from './services/officeDriveImport.js';
import { useDocuments, useProjects, useStorage, useTemplates } from './hooks/useDatabase';
import { beginLocalRename, confirmLocalRename, failLocalRename } from './hooks/documentNameBus.js';
import { useSubscriptionLimits } from './hooks/useSubscriptionLimits';
import { planEditsTemplates } from './utils/templatePlan.js';
import { getSupabaseSession, supabase } from './supabaseClient';
import { isStorageFileNotFoundError, isSupabaseRowNotFoundError } from './utils/storageErrors';
import { countSurveyMarkersReferencingChecklistItem } from './services/documentAnnotationService';
import { computeContentSha256 } from './services/contentHash';
import { createHomeDownloadGate, HOME_DOWNLOAD_EVENT } from './utils/homeDownload.js';
import { ownDocumentObjectPath } from './services/documentFileReplace.js';
import { cloneDocumentIntoProject, describeReusedCopies, isReusedCopy } from './home/cloneDocument.js';
import { purgeAnnotationDoc } from './services/annotationDocPurge.js';
import { lockDocument, unlockDocument } from './services/documentLockService.js';
import { resolveDocumentMetadata } from './services/documentMetadataResolver.js';
import { perfUpload } from './utils/performanceLogger';
import { dismissToast, showToast } from './utils/toast';
import { isNativeApp } from './utils/proLock.js';
import { isElectronApp } from './utils/layoutMode.js';
import { isPurchaseUiHidden } from './utils/accountPlatform';
import { announcePlan, takeCheckoutReturn } from './utils/checkoutReturn.js';
import { documentCreateFailure, jobRoomText } from './utils/documentCreateFailure.js';
import { OPEN_SETTINGS_EVENT } from './home/openSettings.js';
import { showTemplatesProNote } from './home/useTemplatesNeedPro.js';
import { addingWords, drawingCount } from './home/addingWords.js';
import { openWithSurvey, rememberLastSurveyTemplate } from './utils/surveyLastTemplate.js';
import { announceDriveLinkChanged, chooseGoogleDrivePdf, driveCall, fetchDrivePdf, googlePickerApiKey } from './services/driveFilesClient.js';
import { findLinkedDocument } from './services/driveLinkedDocument.js';
import { drivePlace } from './utils/driveLinks.js';
import { archiveItems, restoreArchiveItems } from './services/archiveService';
import { useUndoToast } from './hooks/useUndoToast.js';
import { UndoToast } from './components/collab/UndoToast.jsx';
import { archivedMessage } from './home/documentSelection.js';
import { notifyLibraryChanged, notifyLibraryChangedInOtherTabs } from './hooks/libraryChangeBus';
import { readAgainOnReturn } from './utils/readAgainOnReturn.js';
import { deviceTemplatesToOffer, keepDeviceTemplates, markDeviceTemplatesAsked, readDeviceTemplates } from './services/deviceTemplates.js';
import { useConfirmDialog, usePromptDialog } from './components/dialogPrompts';
import { readBlobAsArrayBuffer } from './utils/blobArrayBuffer.js';
import { addedToProjectMessage, asPdfFile, isUploadableProjectId, rejectedFilesMessage, splitDroppedFiles } from './utils/fileDrop.js';
import { freeDocumentName } from './tools/inApp.js';
import { canReachServer } from './utils/serverReachable.js';
import { joinSameFiles, KEPT_HERE, keepNewWork, NO_ROOM_ON_DEVICE } from './home/addOffline.js';
import { readWaiting, settleEntry } from './services/offlineLibrary.js';
import { pendingUploadFiles } from './services/pendingUploadFiles.js';
import { holdUploadWhileSending } from './services/uploadsCutShort.js';
import { ToolError } from './tools/errors.js';
import { LOCAL_FILE_REOPEN_EVENT, linkPickedFile } from './services/localFileLink.js';
import { FONT_FAMILY, hexToRgba, hasNameConflict } from './viewerShared.js';

// Stable for the dialog's effects; the work module loads on first use.
// #2434: the import stands alone so Vite's preload wrapper covers only the
// chunk load. Chained inside it, a failed walk-list read counted as a chunk
// error and main.jsx reloaded the page instead of the dialog showing it.
const loadWalkthruHandoff = () => import('./suite/walkthruHandoffRun.js');
const listWalkthruWalks = (client) => loadWalkthruHandoff().then((m) => m.listWalks(client));
const readWalkthruWalk = (client, id) => loadWalkthruHandoff().then((m) => m.readWalk(client, id));

// --- helpers --------------------------------------------------------------
// FONT_FAMILY (the one UI font), hexToRgba and hasNameConflict come from
// viewerShared.js; this file used to keep its own copies of all three.

const serializeError = (error) => {
  if (!error) return null;
  return {
    name: error.name || null,
    message: error.message || String(error),
    code: error.code || null,
    status: error.status || error.statusCode || null,
    details: error.details || null,
    hint: error.hint || null,
  };
};

// #2425: shown while an open document's upload waits for the signal.

const Dashboard = forwardRef(function Dashboard({ onDocumentSelect, onDocumentOpenStart, onDocumentOpenEnd, onBack, documents, setDocuments, onLibraryUserChange = null, templates: externalTemplates = [], onTemplatesChange, onShowAuthModal, onContinueWithoutAccount = null, entities, setEntities }, ref) {
  const fileInputRef = useRef();
  const projectFileInputRef = useRef();
  // Destination project for the next browser-input upload. The browser file
  // picker fires `handleFileUpload` separately, so the project id chosen in
  // the Projects tab is stashed here for that handler to read.
  const uploadTargetProjectRef = useRef(null);
  // KAL-23: dashboard-level error toast for upload/create/save flows. Replaces
  // the noisy browser alerts that used to interrupt the user when an upload or
  // project save failed asynchronously. Click the close × on the toast to
  // dismiss; toast auto-clears after the next successful action.
  const [dashboardError, setDashboardError] = useState('');
  const [uploadInFlight, setUploadInFlight] = useState(false);
  const createProjectInFlightRef = useRef(false);
  // #2461: files picked in Create project are checked first. The page count
  // that check read is kept for the upload; the session number drops a check
  // that ends after the dialog was closed and opened again.
  const projectPageCountsRef = useRef(new WeakMap());
  const projectPickSessionRef = useRef(0);
  // KAL-73: count of background document uploads still writing to storage, so
  // the hub's Upload button can show 'Uploading…' while bytes are in flight.
  const [activeUploads, setActiveUploads] = useState(0);
  // KAL-23 verification hook: expose setter on window in development only so
  // automated UAT can force the toast without needing a real upload failure.
  // The user-visible upload/create paths still drive setDashboardError normally.
  useEffect(() => {
    if (typeof window !== 'undefined' && import.meta.env?.DEV) {
      window.__kal23_setDashboardError = setDashboardError;
    }
  }, []);
  const [isProjectModalOpen, setIsProjectModalOpen] = useState(false);
  // KAL-57: themed replacements for the native confirm()/prompt() dialogs that
  // used to gate document/project deletion and the document lock toggle. Both
  // are promise-based so each caller keeps its original `if (!answer) return;`
  // control flow — nothing runs until the user actually answers.
  const [askConfirm, confirmDialogElement] = useConfirmDialog();
  const [askPrompt, promptDialogElement] = usePromptDialog();
  // "Moved to Archive · Undo" after a document delete (hubDeleteDocuments).
  const {
    toast: archiveUndoToast,
    enqueue: enqueueArchiveUndo,
    dismiss: dismissArchiveUndo,
  } = useUndoToast();
  // Auth state and user dropdown menu
  const { user, isAuthenticated, signOut, signInWithGoogle, features, tierUserId, refreshSubscriptionTier, loading: authLoading } = useAuth();
  const { graphClient, ensureFreshToken, isAuthenticated: isMSAuthenticated, login: msLogin, logout: msLogout, account: msAccount, needsReconnect: msNeedsReconnect } = useMSGraph();
  const [showUserDropdown, setShowUserDropdown] = useState(false);
  const [showAccountSettings, setShowAccountSettings] = useState(false);
  const userDropdownRef = useRef(null);
  const documentMoveCopyRecoveryRef = useRef(null);
  const duplicateDocumentsRecoveryRef = useRef(null);
  const duplicateProjectsRecoveryRef = useRef(null);
  const userDropdownInsideRefs = useMemo(() => [userDropdownRef], []);
  const documentMoveCopyRecoveryKey = `survey-document-move-copy-recovery:${user?.id || 'guest'}`;
  useEffect(() => {
    try {
      documentMoveCopyRecoveryRef.current = parseDocumentBatchRecovery(
        localStorage.getItem(documentMoveCopyRecoveryKey),
      );
    } catch {
      documentMoveCopyRecoveryRef.current = null;
    }
  }, [documentMoveCopyRecoveryKey]);
  const persistDocumentMoveCopyRecovery = useCallback((recovery) => {
    documentMoveCopyRecoveryRef.current = recovery;
    try {
      if (recovery) localStorage.setItem(documentMoveCopyRecoveryKey, JSON.stringify(recovery));
      else localStorage.removeItem(documentMoveCopyRecoveryKey);
    } catch { /* durable retry is best effort when storage is unavailable */ }
  }, [documentMoveCopyRecoveryKey]);
  const duplicateDocumentsRecoveryKey = `survey-duplicate-documents-recovery:${user?.id || 'guest'}`;
  const duplicateProjectsRecoveryKey = `survey-duplicate-projects-recovery:${user?.id || 'guest'}`;
  useEffect(() => {
    const readPending = (key) => {
      try {
        const parsed = JSON.parse(localStorage.getItem(key) || 'null');
        return Array.isArray(parsed?.pending) ? parsed : null;
      } catch { return null; }
    };
    duplicateDocumentsRecoveryRef.current = readPending(duplicateDocumentsRecoveryKey);
    duplicateProjectsRecoveryRef.current = readPending(duplicateProjectsRecoveryKey);
  }, [duplicateDocumentsRecoveryKey, duplicateProjectsRecoveryKey]);
  const persistPendingCleanup = useCallback((key, ref, recovery) => {
    ref.current = recovery;
    try {
      if (recovery?.pending?.length) localStorage.setItem(key, JSON.stringify(recovery));
      else localStorage.removeItem(key);
    } catch { /* cleanup retry remains live in memory */ }
  }, []);
  const projectPreferencesKey = `survey-project-preferences:${user?.id || 'guest'}`;
  const [projectPreferences, setProjectPreferences] = useState({});
  useEffect(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(projectPreferencesKey) || '{}');
      setProjectPreferences(stored && typeof stored === 'object' ? stored : {});
    } catch {
      setProjectPreferences({});
    }
  }, [projectPreferencesKey]);
  const hubProjectPreferencesChange = useCallback((nextPreferences) => {
    setProjectPreferences((current) => {
      const next = typeof nextPreferences === 'function'
        ? nextPreferences(current)
        : { ...current, ...(nextPreferences || {}) };
      try { localStorage.setItem(projectPreferencesKey, JSON.stringify(next)); } catch { /* preference persistence is best effort */ }
      return next;
    });
  }, [projectPreferencesKey]);

  // Supabase hooks for data persistence
  const {
    projects: supabaseProjects,
    initialLoading: projectsInitialLoading,
    showingCached: projectsShowingCached,
    error: projectsLoadError,
    createProject: createSupabaseProject,
    updateProject: updateSupabaseProject,
    deleteProject: deleteSupabaseProject,
    refetch: refetchProjects
  } = useProjects({ listCache: true });

  const {
    templates: supabaseTemplates,
    initialLoading: templatesInitialLoading,
    showingCached: templatesShowingCached,
    error: templatesLoadError,
    createTemplate: createSupabaseTemplate,
    updateTemplate: updateSupabaseTemplate,
    deleteTemplate: deleteSupabaseTemplate,
    replaceTemplates: replaceSupabaseTemplates,
    readTemplateRows: readSupabaseTemplateRows,
    templatesMustWait,
    saveTemplatesLater,
    refetch: refetchTemplates
  } = useTemplates({ listCache: true });

  const { uploadDocument: uploadToStorage, deleteDocumentFile: deleteFromStorage, downloadDocument: downloadFromStorage } = useStorage();

  // Subscription limits and usage tracking
  const {
    canCreateProject,
    canUploadDocument,
    canCreateTemplate,
    canCreateRegion,
    hasFeatureAccess,
    usage,
    limits,
    refetch: refetchUsage,
    tier: subscriptionTier,
  } = useSubscriptionLimits();

  // Back from Stripe's checkout: say that the trial or the plan has started.
  const checkoutReturnRef = useRef(undefined);
  useEffect(() => {
    const userId = user?.is_anonymous ? null : user?.id;
    if (!userId) return undefined;
    if (checkoutReturnRef.current === undefined) checkoutReturnRef.current = takeCheckoutReturn();
    if (checkoutReturnRef.current !== 'success') return undefined;
    let left = false;
    void announcePlan({
      readPlan: async () => {
        const { data } = await supabase.from('user_subscriptions').select('tier, status').eq('user_id', userId).maybeSingle();
        return data;
      },
      refreshTier: () => refreshSubscriptionTier(),
      say: (text, kind) => { checkoutReturnRef.current = null; showToast(text, kind, { duration: 10000 }); },
      isCancelled: () => left,
    });
    return () => { left = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once per account, not per refresh function
  }, [user?.id, user?.is_anonymous]);

  // The plans link on a plan-limit toast (none where store rules hide purchases).
  const seePlansAction = () => (isPurchaseUiHidden() ? {} : {
    action: {
      label: 'See plans',
      onClick: () => {
        setSuiteImport(null); // New / Import would cover Settings
        window.dispatchEvent(new CustomEvent(OPEN_SETTINGS_EVENT, { detail: { tab: 'subscription' } }));
      },
    },
  });
  // A refused document row at the plan's limit says so, with the plans link,
  // like the project limit; never the server's row-rule text (r4d #11).
  const reportDocumentCreateFailure = async (createErr, onError = null, projectId = null) => {
    const project = projectId ? (supabaseProjects || []).find((row) => row.id === projectId) : null;
    const { text, limit } = await documentCreateFailure(createErr, {
      client: supabase, userId: user?.id, tier: subscriptionTier,
      sharedProject: Boolean(projectId) && project?.user_id !== user?.id,
    });
    if (onError) onError(text, { limit });
    if (limit) {
      showToast(text, 'info', { duration: 10000, ...seePlansAction() });
      refetchUsage();
      return;
    }
    if (!onError) setDashboardError(text);
  };

  const [projectName, setProjectName] = useState('');
  const [projectFiles, setProjectFiles] = useState([]);
  const [projectFilesChecking, setProjectFilesChecking] = useState(0);
  const [isDragOver, setIsDragOver] = useState(false);
  const [sortConfig, setSortConfig] = useState({ key: 'uploadedAt', direction: 'desc' });
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState('grid'); // 'grid' or 'table'
  const [activeSection, setActiveSection] = useState('documents'); // 'documents' | 'projects' | 'templates'
  // Use Supabase projects instead of local state
  const projects = supabaseProjects || [];
  // Normalize Supabase templates and merge with local-only templates for optimistic UI
  const templates = useMemo(() => {
    // Templates created before the "Ball in Court" -> "Entity" rename store the
    // entity roster under the legacy key `ballInCourtEntities`. Convert it to
    // `entities` (and drop the stale key) so the rest of the app only ever sees
    // the current name; the next template save then persists the corrected shape.
    const normalizeTemplateEntities = (tpl) => {
      if (!tpl || typeof tpl !== 'object' || tpl.ballInCourtEntities === undefined) {
        return tpl;
      }
      const { ballInCourtEntities, ...rest } = tpl;
      return { ...rest, entities: rest.entities ?? ballInCourtEntities ?? [] };
    };
    // First, normalize Supabase templates
    const supabaseNormalized = (supabaseTemplates || []).map((templateRow) => {
      const config = templateRow?.config && typeof templateRow.config === 'object'
        ? templateRow.config
        : {};
      const templateId = config.id || templateRow.id;
      const { sharedFrom: _storedSharedFrom, ...storedConfig } = config;
      // A template shared with me (through a document or a template invite)
      // carries its owner and my role; it saves through its own row.
      const sharedFrom = sharedFromRow(templateRow);
      return parkForeignLocalExcelPath({
        ...storedConfig,
        ...(sharedFrom ? { sharedFrom } : {}),
        id: templateId,
        supabaseId: templateRow.id,
        name: config.name || templateRow.name || 'Untitled Template',
        createdAt: config.createdAt || templateRow.created_at || templateRow.updated_at || new Date().toISOString(),
        updatedAt: config.updatedAt || templateRow.updated_at || config.createdAt || templateRow.created_at || new Date().toISOString()
      });
    });

    // Get IDs of templates that exist in Supabase
    const supabaseIds = new Set(supabaseNormalized.map(t => t.id));

    // Find local-only templates (exist in externalTemplates but not yet in Supabase)
    // These are templates that were just created and haven't been synced yet
    const localOnlyTemplates = (externalTemplates || []).filter(t =>
      t && t.id && !supabaseIds.has(t.id) && !t.supabaseId
    );

    // Merge: local-only templates first (for immediate visibility), then Supabase templates
    return [...localOnlyTemplates, ...supabaseNormalized].map(normalizeTemplateEntities);
  }, [supabaseTemplates, externalTemplates]);

  // Track previous supabaseTemplates to detect actual Supabase changes
  const prevSupabaseTemplatesRef = useRef(supabaseTemplates);

  const resolveSupabaseTemplateId = useCallback((templateOrId) => {
    if (!templateOrId) return null;
    if (typeof templateOrId === 'object' && templateOrId.supabaseId) {
      return templateOrId.supabaseId;
    }
    const templateId = typeof templateOrId === 'string' ? templateOrId : templateOrId.id;
    if (!templateId) return null;
    const match = templates.find(t => t.id === templateId);
    if (match?.supabaseId) return match.supabaseId;
    // BL-23: search the freshest rows (ref), not just this render's state — a
    // queued save must resolve rows its predecessor created moments ago.
    const supabaseMatch = (supabaseRowsRef.current || supabaseTemplates || []).find(t =>
      t.id === templateId || (t.config && t.config.id === templateId)
    );
    return supabaseMatch?.id || null;
  }, [templates, supabaseTemplates]);

  const sanitizeTemplateConfig = (template) => {
    if (!template || typeof template !== 'object') return template;
    const { supabaseId, sharedFrom, ...rest } = template;
    return rest;
  };

  // Read templates from a ref so this callback stays stable across template
  // changes (it was being rebuilt on every edit, churning everything that
  // depends on it). The ref is written during render so it is always current.
  const templatesRef = useRef(templates);
  templatesRef.current = templates;
  // BL-23: the newest known Supabase template rows. Render-synced like
  // templatesRef, but ALSO advanced synchronously from each persist's refetch
  // result — a save queued behind another save starts before React re-renders
  // with the refetched state, and diffing against the pre-save rows would
  // re-create rows the earlier save just persisted (duplicates).
  const supabaseRowsRef = useRef(supabaseTemplates);
  supabaseRowsRef.current = supabaseTemplates;
  const updateTemplates = useCallback((updater) => {
    const currentTemplates = templatesRef.current;
    const nextValue = typeof updater === 'function' ? updater(currentTemplates) : updater;
    const next = Array.isArray(nextValue) ? nextValue : [];
    // Use setTimeout to avoid setState during render
    setTimeout(() => onTemplatesChange?.(next), 0);
  }, [onTemplatesChange]);

  const listShownForRef = useRef(null); // whose list (and which project's) has shown rows
  const [createdProjectId, setCreatedProjectId] = useState(null);
  const [selectedProjectId, setSelectedProjectId] = useState(null);

  // Documents hook - must be called after selectedProjectId is declared
  const {
    documents: supabaseDocuments,
    initialLoading: documentsInitialLoading,
    showingCached: documentsShowingCached,
    error: documentsLoadError,
    createDocument: createSupabaseDocument,
    updateDocument: updateSupabaseDocument,
    deleteDocument: deleteSupabaseDocument,
    refetch: refetchDocuments
  } = useDocuments(selectedProjectId, { listCache: true });
  // Delete one version (Nightly 'version-delete') changes which copy is
  // current: the lists show the new current copy at once.
  useEffect(() => {
    const onChanged = (e) => { if (e?.detail?.removed || e?.detail?.restored) refetchDocuments(); };
    window.addEventListener(DOCUMENT_VERSIONS_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(DOCUMENT_VERSIONS_CHANGED_EVENT, onChanged);
  }, [refetchDocuments]);

  // Fetch all documents for file count display in project list
  const {
    documents: allDocuments,
    refetch: refetchAllDocuments
  } = useDocuments(null);

  // Duplicate-upload ASK flows (decision 6). One modal, promise-shaped so the
  // upload paths can simply `await` the user's answer mid-flow. If a second
  // ask ever lands while one is open (two concurrent upload flows), the first
  // resolves as a cancel instead of hanging its awaiting upload forever.
  const [duplicateModal, setDuplicateModal] = useState(null);
  const duplicateModalRef = useRef(null);
  const askDuplicateUpload = (mode, incomingName, existingName, knownDifferent = true, sheet = null, willOpen = true) =>
    new Promise((resolve) => {
      duplicateModalRef.current?.resolve?.(duplicateModalRef.current.mode === 'alias' ? 'skip-alias' : 'cancel');
      const next = { mode, incomingName, existingName, knownDifferent, sheet, willOpen, resolve };
      duplicateModalRef.current = next;
      setDuplicateModal(next);
    });
  const settleDuplicateModal = (choice) => {
    duplicateModalRef.current?.resolve?.(choice);
    duplicateModalRef.current = null;
    setDuplicateModal(null);
  };

  // KAL-1001: a PDF with a password is added with it, asked for one file at a
  // time. `readPicked` gives the bytes to read its pages from.
  const [lockedPdf, setLockedPdf] = useState(null);
  const lockedAskRef = useRef(Promise.resolve());
  const askPdfPassword = (file, bytes) => {
    const answer = lockedAskRef.current.then(() => new Promise((resolve) => {
      setLockedPdf({ id: crypto.randomUUID(), name: file.name, bytes, resolve: (copy) => { setLockedPdf(null); resolve(copy); } });
    }));
    lockedAskRef.current = answer;
    return answer;
  };
  const countPdfPages = (bytes) => readPdfPageCount(bytes, { readBlobAsArrayBuffer: (data) => data, loadPdfjs });
  const readPicked = (file, bytes) => readableBytes(file, bytes, { countPages: countPdfPages, ask: askPdfPassword });

  // Upload check (Nightly, flag 'upload-check'; components/UploadCheckModal.jsx):
  // after the pick, each PDF shows the name, sheet number and revision read
  // from its title block, to fix before it uploads. Resolves to
  // [{ file, sheet }] (file renamed when the name changed), or null on Cancel.
  const [uploadCheck, setUploadCheck] = useState(null);
  const uploadCheckRef = useRef(null);
  // Upload review (Nightly, flag 'upload-review'; UploadReviewModal.jsx): the
  // same step as Drawboard's "Review & Publish" grid, with a title-block
  // picture per sheet, discipline, bulk edits, Remove and "One document per
  // page". It may hand back more entries than files (a split) or fewer (a
  // removed row). `projectId` (null = no project) turns on the "already
  // uploaded" revision warning; undefined skips it.
  const uploadCheckOn = () => isFeatureOn('upload-check') || isFeatureOn('upload-review');
  const readReviewRows = (session, targets) => import('./home/readUploadTitleBlock.js')
    .then(({ readUploadPage, UPLOAD_REVIEW_MAX_BYTES, UPLOAD_REVIEW_SIZE_ERROR }) => mapUploadsBounded(targets, async ({ key, fileIndex, page }) => {
      let reading = null;
      try {
        const file = session.files[fileIndex];
        if (file.size > UPLOAD_REVIEW_MAX_BYTES) {
          reading = { error: UPLOAD_REVIEW_SIZE_ERROR };
        } else {
          if (!session.bytes.has(fileIndex)) session.bytes.set(fileIndex, readBlobAsArrayBuffer(file).then((buf) => readPicked(file, new Uint8Array(buf))));
          const bytes = await session.bytes.get(fileIndex);
          // "Skip this file" takes it off the list; left on it, it held
          // Upload back for the files beside it (KAL-1053).
          if (session.allowRemove && isSkipped(file)) {
            if (uploadCheckRef.current !== session) return;
            session.skipped.add(fileIndex);
            if (session.files.every((_, index) => session.skipped.has(index))) settleUploadCheck(null);
            else setUploadCheck((current) => (current ? { ...current, rows: current.rows.filter((row) => row.fileIndex !== fileIndex) } : current));
            return;
          }
          reading = await readUploadPage({ bytes, fileName: file.name, loadPdfjs, page: page || 1 });
          // Its pages can't be cut out without losing the password.
          if (isUnlocked(file)) reading.pageCount = 1;
          // Too big as one file; one document per page may still fit.
          if (!page && !reading.error && tooBigToStore(file)) reading.error = STORED_PDF_SIZE_ERROR;
        }
      } catch (err) {
        console.warn('[upload-review] could not read the title block:', err?.message || err);
      }
      if (uploadCheckRef.current !== session) return;
      setUploadCheck((current) => (current ? {
        ...current,
        rows: current.rows.map((row) => (row.key === key ? session.review.withEarlierSheet(session.review.withReviewReading(row, reading), current.existing) : row)),
      } : current));
    }))
    .catch(() => {
      if (uploadCheckRef.current !== session) return;
      const keys = new Set(targets.map((t) => t.key));
      setUploadCheck((current) => (current ? { ...current, rows: current.rows.map((row) => (keys.has(row.key) && row.reading ? session.review.withReviewReading(row, { error: PDF_READER_ERROR }) : row)) } : current));
    });
  const askUploadCheck = async (files, { projectId, allowSplit = true, allowRemove = true } = {}) => {
    // Its code can't come down (no internet yet): go on without the review.
    const [kit, review] = await Promise.all([import('./home/uploadCheck.js'), import('./home/uploadReview.js')]).catch(() => []);
    if (!kit) return files.map((file) => ({ file }));
    uploadCheckRef.current?.resolve?.(null);
    if (isFeatureOn('upload-review')) {
      return new Promise((resolve) => {
        const session = { files, resolve, kit, review, bytes: new Map(), allowRemove, skipped: new Set() };
        uploadCheckRef.current = session;
        const rows = review.reviewRows(files);
        setUploadCheck({ rows, review: true, existing: [], allowSplit, allowRemove });
        readReviewRows(session, rows);
        if (projectId !== undefined && user?.id) {
          readLibraryRows(() => {
            const q = supabase.from('documents').select('id, name, sheet_number, sheet_revision')
              .eq('archived', false).is('superseded_by', null).not('sheet_number', 'is', null).order('id');
            return projectId ? q.eq('project_id', projectId) : q.is('project_id', null).eq('user_id', user.id);
          }).then(({ data, error }) => {
            if (error || uploadCheckRef.current !== session) return;
            setUploadCheck((current) => (current ? { ...current, existing: data || [], rows: current.rows.map((row) => review.withEarlierSheet(row, data)) } : current));
          }, () => {});
        }
      });
    }
    return new Promise((resolve) => {
      const session = { files, resolve, kit };
      uploadCheckRef.current = session;
      setUploadCheck({ rows: kit.uploadCheckRows(files) });
      import('./home/readUploadTitleBlock.js').then(({ readUploadSheet }) => mapUploadsBounded(files, async (file, index) => {
        let reading = null;
        try {
          const bytes = await readPicked(file, new Uint8Array(await readBlobAsArrayBuffer(file)));
          reading = await readUploadSheet({ bytes, fileName: file.name, loadPdfjs });
        } catch (err) {
          console.warn('[upload-check] could not read the title block:', err?.message || err);
        }
        if (uploadCheckRef.current !== session) return;
        setUploadCheck((current) => (current ? {
          rows: current.rows.map((row, k) => (k === index ? kit.withSheetReading(row, reading) : row)),
        } : current));
      })).catch(() => {
        if (uploadCheckRef.current !== session) return;
        setUploadCheck((current) => (current ? { rows: current.rows.map((row) => kit.withSheetReading(row, null)) } : current));
      });
    });
  };
  // "One document per page" on, or off again: new rows, each read anew.
  const splitUploadFile = (fileIndex, join = false) => {
    const session = uploadCheckRef.current;
    if (!session?.review || !uploadCheck) return;
    const rows = join ? session.review.joinRows(uploadCheck.rows, fileIndex) : session.review.splitRows(uploadCheck.rows, fileIndex);
    setUploadCheck((current) => (current ? { ...current, rows } : current));
    readReviewRows(session, rows.filter((row) => row.fileIndex === fileIndex && row.reading));
  };
  const settleUploadCheck = (rows) => {
    const session = uploadCheckRef.current;
    if (session?.review && rows && (rows.some((row) => row.reading)
      || Object.keys(session.review.reviewProblems(rows).errors).length)) return;
    uploadCheckRef.current = null;
    setUploadCheck(null);
    if (!session) return;
    if (!rows) { session.resolve(null); return; }
    if (session.review) {
      // A split page becomes its own PDF; a removed row uploads nothing.
      const picked = session.review.reviewResult(rows);
      session.resolve(Promise.all(picked.map(async (entry, index) => {
        const file = session.files[entry.fileIndex];
        if (entry.page) {
          const { pdfPageFile } = await import('./home/splitPdfPages.js');
          return { file: await pdfPageFile(file, entry.page, entry.fileName || file.name), sheet: entry.sheet };
        }
        return { file: session.kit.renamedFile(file, rows[index]), sheet: entry.sheet };
      })).catch((err) => {
        console.error('[upload-review] could not split the PDF:', err);
        showToast('Survey could not split that PDF into pages. Nothing was uploaded.', 'error');
        return null;
      }));
      return;
    }
    session.resolve(session.files.map((file, index) => ({
      file: session.kit.renamedFile(file, rows[index]),
      sheet: session.kit.uploadSheet(rows[index]),
    })));
  };

  // Same name + different (or unknown) contents must PAUSE and ask before any
  // row is created (decision 6). Candidates come from a FRESH owner-scoped
  // query — the client-side lists can be stale, scoped to another project, or
  // include collaborator-owned rows this user must never archive.
  // Never throws. Returns:
  //   { proceed: true, archiveDocId? }  — continue; archive that id AFTER the
  //                                       new row is created (never before,
  //                                       so a failed create can't hide the
  //                                       old document)
  //   { proceed: false, opened? }       — handled here (opened existing) or canceled
  // Sheet revisions (Nightly): no same-name copy, but the title block (or
  // the file name) reads the same sheet number as an open document in the
  // same place -> offer it as that sheet's new version. Never throws and never
  // stops the upload on its own failure: it only ever adds an offer.
  //   { proceed, archiveDocId?, sheet? } with sheet = the reading to save.
  const confirmSameSheet = async ({ fileName, bytes, contentSha, projectId, checkedSheet = null }) => {
    let sheet = checkedSheet;
    try {
      // The upload check already asked: its answer stands, even "no sheet".
      if (!checkedSheet) {
        const { readUploadSheet } = await import('./home/readUploadTitleBlock.js');
        sheet = await readUploadSheet({ bytes, fileName, loadPdfjs });
      }
      if (!sheet?.sheetNumber) return { proceed: true, sheet: sheet?.revision || sheet?.discipline ? sheet : null };
      const query = (columns, sheetNumber = null) => {
        let q = supabase
          .from('documents')
          .select(columns)
          .eq('user_id', user.id)
          .eq('archived', false)
          .is('superseded_by', null);
        // The saved readings are matched exactly on the server (no cap); the
        // newest 500 are also checked by file name in the browser.
        q = sheetNumber ? q.eq('sheet_number', sheetNumber) : q.order('created_at', { ascending: false }).limit(500);
        return projectId ? q.eq('project_id', projectId) : q.is('project_id', null);
      };
      const withSheet = 'id, name, content_sha256, archived, superseded_by, created_at, sheet_number, sheet_revision';
      let { data: docs, error } = await query(withSheet);
      if (!error) {
        const saved = await query(withSheet, sheet.sheetNumber);
        if (!saved.error && saved.data?.length) {
          const seen = new Set((docs || []).map((d) => d.id));
          docs = [...(docs || []), ...saved.data.filter((d) => !seen.has(d.id))];
        }
      }
      // A server without the sheet columns yet: match on file names alone.
      if (error) ({ data: docs, error } = await query('id, name, content_sha256, archived, superseded_by, created_at'));
      if (error) throw error;
      const { pickSameSheetDocument } = await import('./utils/titleBlock.js');
      const match = pickSameSheetDocument({ sheetNumber: sheet.sheetNumber, sha: contentSha, name: fileName }, docs || []);
      if (!match) return { proceed: true, sheet };
      const choice = await askDuplicateUpload('sheet', fileName, match.doc.name, true, {
        label: sheet.sheetLabel,
        revision: sheet.revision,
        existingRevision: match.revision,
      });
      if (choice === 'new-version') return { proceed: true, archiveDocId: match.doc.id, sheet };
      if (choice === 'keep-both') return { proceed: true, sheet };
      return { proceed: false }; // Escape/backdrop = cancel, like the same-name ask
    } catch (err) {
      console.warn('[sheet-revisions] sheet check skipped:', err?.message || err);
      return { proceed: true, sheet };
    }
  };

  // Save the sheet reading on the new row (Nightly). Best effort: an older
  // server without the columns just answers an error.
  // `replacedId`: nobody was asked for a sheet (a job sent again from Plot or
  // Walkthru), so the new version keeps the old copy's number (#2616).
  const saveSheetReading = async (documentId, sheet, replacedId = null) => {
    if (!sheet && documentId && replacedId) {
      const { data } = await supabase.from('documents').select('sheet_number').eq('id', replacedId).maybeSingle();
      if (data?.sheet_number) sheet = { sheetNumber: data.sheet_number, revision: null };
    }
    // Upload review: a discipline picked there (sheet register's column).
    const writes = [];
    if (documentId && sheet?.discipline) {
      writes.push(supabase.rpc('set_document_discipline', { p_document_id: documentId, p_discipline: sheet.discipline })
        .then(({ error }) => { if (error) console.warn('[upload-review] could not save the discipline:', error.message); }, () => {}));
    }
    // A revision typed without a sheet number is saved too (upload check).
    if (documentId && (sheet?.sheetNumber || sheet?.revision)) {
      writes.push(supabase
        .from('documents')
        .update({ sheet_number: sheet.sheetNumber ? sheet.sheetNumber.slice(0, 40) : null, sheet_revision: sheet.revision ? String(sheet.revision).slice(0, 12) : null })
        .eq('id', documentId)
        .then(({ error }) => { if (error) console.warn('[sheet-revisions] could not save the sheet number:', error.message); }, () => {}));
    }
    if (!writes.length) return;
    // The new row was listed before these were saved: show them now, not after a reload.
    Promise.all(writes).then(() => {
      window.dispatchEvent(new Event(SHEET_DETAILS_SAVED_EVENT));
      return refetchDocuments();
    }).catch(() => {});
  };

  const confirmSameNameDifferentContent = async ({ fileName, contentSha, projectId, bytes = null, checkedSheet = null, diskPath = null, onError = null }) => {
    try {
      let query = supabase
        .from('documents')
        .select('id, name, file_path, content_sha256, archived, project_id, user_id, created_at')
        .eq('user_id', user.id)
        .eq('name', fileName)
        .eq('archived', false)
        .is('superseded_by', null)
        .limit(50);
      query = projectId ? query.eq('project_id', projectId) : query.is('project_id', null);
      const { data: candidates, error } = await query;
      if (error) throw error;

      const decision = resolveIncomingUpload(
        { name: fileName, sha: contentSha, projectId: projectId || null },
        candidates || []
      );
      if (decision.kind !== 'version-ask') {
        if (bytes && isFeatureOn('sheet-revisions')) return confirmSameSheet({ fileName, bytes, contentSha, projectId, checkedSheet });
        return { proceed: true, sheet: checkedSheet };
      }
      const choice = await askDuplicateUpload('version', fileName, decision.doc.name, decision.knownDifferent);
      if (choice === 'open-existing') {
        // Desktop (#2319): the existing document takes the picked file as its
        // own, so Cmd/Ctrl+S saves back to it as before.
        if (diskPath && isFeatureOn('outside-edits')) linkPickedFile(decision.doc.id, diskPath, { userId: user?.id });
        // They pressed Open existing, so it opens, also from a project (#2450).
        await handleDocumentClick(decision.doc);
        return { proceed: false, opened: true };
      }
      if (choice !== 'new-version') return { proceed: false }; // Escape/backdrop = cancel
      return { proceed: true, archiveDocId: decision.doc.id, sheet: checkedSheet };
    } catch (err) {
      // Fail SAFE: cancel the upload rather than risk a silent duplicate or a
      // stuck file input further down the path.
      console.error('Duplicate check failed:', err);
      const message = 'Couldn’t check for duplicates. Please try again.';
      if (onError) onError(message);
      else showToast(message);
      return { proceed: false };
    }
  };

  const storedPageSizes = async (pdf) => {
    if (!pdf) throw new Error('Could not download the drawing.');
    const { readPdfPageSizes } = await import('./suite/walkthruHandoffRun.js');
    return readPdfPageSizes(pdf, loadPdfjs);
  };
  const pagesForNewSheet = async (list, sent, oldId, newDoc, file) => {
    const { pageRecordsForNewFile } = await import('./suite/sourcePages.js');
    const { data: old, error } = await supabase.from('documents').select('file_path, content_sha256').eq('id', oldId).maybeSingle();
    if (error) throw error;
    if (!old || list?.base?.sha !== old.content_sha256) return null;
    const [oldSize, newSize] = await Promise.all([downloadFromStorage(old.file_path).then(storedPageSizes), storedPageSizes(file)]);
    return pageRecordsForNewFile(list, { fromSha: old.content_sha256, sha: newDoc.content_sha256, path: newDoc.file_path, oldSize, newSize, sent });
  };

  // "Upload as new version": bring the old copy's marks and survey markers
  // across to the same page and spot, before the viewer opens the new
  // document so they are there on first paint. Returns whether the old copy
  // may be archived: if the copy fails it stays in the list with its marks.
  const carryMarksToReplacement = async (archiveDocId, newDoc, newDocId, sheetFile = null) => {
    if (archiveDocId && replacesWithOlderVersion(newDoc)) return false;
    // The same PDF was in the Project already. A job's sheet brings the marks to that one too (KAL-1055).
    const reused = newDoc?.id !== newDocId;
    if (!archiveDocId || archiveDocId === newDoc?.id || (reused && !sheetFile)) return true;
    try {
      // Fetched here, not on the first load: it brings the mark store and its
      // geometry, which Home never needs until a new version is uploaded.
      const { carryMarksToNewVersion } = await import('./services/documentVersionMarks.js');
      let turnedPages = false;
      const { total } = await carryMarksToNewVersion({
        client: supabase,
        fromDocumentId: archiveDocId,
        toDocumentId: newDoc.id,
        // A job's own sheet sent again: the pages stay as the crew left them (KAL-1055).
        pagesFor: sheetFile ? async (list, sent) => {
          const pages = await pagesForNewSheet(list, sent, archiveDocId, newDoc, sheetFile);
          turnedPages = Boolean(pages?.turnedFrom);
          return pages;
        } : null,
      });
      // Opening it lays the marks again on a turned page that changed size.
      if (turnedPages) await (await openMarks(newDoc.id)).destroy?.();
      // Comment threads follow the marks (Nightly, 'mark-comments').
      // A job's sheet gets them at the end of the send, when its plan is where Plot has it (finishArrival).
      const later = sheetFile && isFeatureOn('document-versions');
      const comments = isFeatureOn('mark-comments') && !later ? await carryCommentsToReplacement(archiveDocId, newDoc.id) : 0;
      const parts = [];
      if (total > 0) parts.push(`${total} mark${total === 1 ? '' : 's'}`);
      if (comments > 0) parts.push(`${comments} comment${comments === 1 ? '' : 's'}`);
      if (parts.length) showToast(`Brought ${parts.join(' and ')} across from the old version`, 'success');
      return true;
    } catch (err) {
      console.error('Could not bring the marks across to the new version:', err);
      // They came across in a send that was cut off after it; what was drawn since follows by itself (lateVersionWork.js).
      if (reused) return true;
      showToast('The new version was added, but its marks couldn’t come across, so the old copy stays in your list.');
      return false;
    }
  };

  // Best effort: the marks already came across, so a failed comment copy only
  // says so; the old copy keeps its threads either way.
  const carryCommentsToReplacement = async (fromDocumentId, toDocumentId) => {
    try {
      const { carryMarkComments } = await import('./services/markComments.js');
      return await carryMarkComments(supabase, fromDocumentId, toDocumentId);
    } catch (err) {
      console.error('Could not bring the comments across to the new version:', err);
      showToast('The comments couldn’t come across. They are still on the old version.');
      return 0;
    }
  };

  // The picked file's bytes matched an older version (version history,
  // Nightly): it opens as that version and the current copy stays as it is.
  const replacesWithOlderVersion = (doc) => {
    if (!doc?.superseded_by) return false;
    showToast('This file is an older version already kept in version history, so nothing was replaced.');
    return true;
  };

  // After the new row exists: archive the old same-name copy the user chose to
  // replace. Non-fatal on failure (both copies stay visible — recoverable).
  // Version history (Nightly): the old copy is kept as an older version of the
  // new one instead, which also takes it out of the lists.
  const archiveReplacedDocument = async (archiveDocId, replacementId = null) => {
    // Same bytes came back as the very document being replaced: nothing to archive.
    if (!archiveDocId || archiveDocId === replacementId) return;
    if (replacementId && replacementId !== archiveDocId && isFeatureOn('document-versions')) {
      try {
        if (await supersedeDocument(supabase, archiveDocId, replacementId) === 'superseded') {
          // What somebody did on the old copy between the marks' copy and now (KAL-1055).
          await import('./services/lateVersionWork.js')
            .then(({ carryLateVersionWork }) => carryLateVersionWork({ client: supabase, documentId: archiveDocId }))
            .catch(async (err) => {
              console.error('Could not bring the last marks across yet:', err);
              const { noteLateVersionWork } = await import('./services/lateVersionNotes.js');
              noteLateVersionWork(user?.id, archiveDocId);
            })
            .catch(() => {});
          setDocuments((current) => current.filter((d) => d.id !== archiveDocId));
          refetchDocuments().catch(() => {}); // the server's list still held the old copy
          return;
        }
      } catch (err) {
        // Keep the current copy: archiving it here could leave neither copy
        // in the list.
        console.error('Could not keep the previous version:', err);
        showToast('The new version was added, but it couldn’t be linked to the old copy, so both stay in your list.');
        return;
      }
    }
    try {
      await deleteSupabaseDocument(archiveDocId);
    } catch (err) {
      console.error('Could not archive the previous version:', err);
      showToast('The new version was added, but the old copy could not be archived.');
    }
  };

  // Same contents came back deduped under a DIFFERENT name -> offer to keep the
  // new name as an alias (decision 6 / KAL-290). Non-destructive either way.
  const maybeOfferAlias = async (resolvedDoc, incomingName, contentSha, willOpen) => {
    if (!shouldOfferAlias(resolvedDoc, { name: incomingName, sha: contentSha })) return;
    const choice = await askDuplicateUpload('alias', incomingName, resolvedDoc.name, true, null, willOpen);
    if (choice !== 'add-alias') return;
    try {
      await updateSupabaseDocument(resolvedDoc.id, {
        name_aliases: [...(resolvedDoc.name_aliases || []), incomingName],
      });
      showToast(`Also keeping the name “${incomingName}”`, 'success');
    } catch (err) {
      console.error('Could not save the extra name:', err);
      showToast('Couldn’t save the extra name for this document.');
    }
  };

  const navIconWrapperStyle = {
    width: '20px',
    height: '20px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  };

  const navLabelStyle = {
    fontSize: '14px',
    fontWeight: '500',
    lineHeight: '20px'
  };


  // View mode dropdown state
  const [isViewDropdownOpen, setIsViewDropdownOpen] = useState(false);
  const viewDropdownRef = useRef(null);
  const viewDropdownInsideRefs = useMemo(() => [viewDropdownRef], []);

  // Load view mode from localStorage (only UI preference, not data)
  useEffect(() => {
    try {
      const storedView = localStorage.getItem('dashboardViewMode');
      if (storedView === 'grid' || storedView === 'table') setViewMode(storedView);
    } catch { }
  }, []);

  // Sync Supabase templates with parent component (only when Supabase data changes)
  useEffect(() => {
    if (!Array.isArray(templates)) return;
    // Only sync to parent when supabaseTemplates actually changed
    // This prevents circular updates when externalTemplates change
    if (prevSupabaseTemplatesRef.current !== supabaseTemplates) {
      prevSupabaseTemplatesRef.current = supabaseTemplates;
      setTimeout(() => {
        onTemplatesChange?.(templates);
      }, 0);
    }
  }, [templates, supabaseTemplates, onTemplatesChange]);

  // Coming back to the app reads the lists again, so a file or a name changed
  // on another device or in another app shows without a reload. Rows on screen
  // stay put while the read runs.
  useEffect(() => (user ? readAgainOnReturn(notifyLibraryChanged) : undefined), [user]);

  // Sync Supabase documents with parent component state. A layout effect so
  // a list painted from the device cache never shows one skeleton frame
  // between the cached rows arriving and this copy catching up.
  useLayoutEffect(() => {
    if (!Array.isArray(supabaseDocuments)) return;
    // Convert Supabase documents to the format expected by the UI.
    // Spread the real Supabase row FIRST so the true shape survives —
    // project_id, file_size, created_at, updated_at, user_id, shared,
    // page_count. The Survey Hub keys off project_id to group a project's
    // files; the old mapping dropped it (kept only camelCase projectId),
    // so files never showed inside their project. The camelCase keys below
    // are legacy aliases the pre-redesign UI still reads.
    const formattedDocs = supabaseDocuments.map(doc => ({
      ...doc,
      id: doc.id,
      name: doc.name,
      size: doc.file_size || 0,
      uploadedAt: doc.created_at || doc.updated_at,
      type: 'application/pdf',
      filePath: doc.file_path,
      projectId: doc.project_id,
      cutoverCompletedAt: doc.cutover_completed_at || null
    }));
    setDocuments(prev => {
      // Keep temporary documents that haven't been replaced by real ones yet
      const tempDocs = prev.filter(d =>
        d.id.startsWith('temp-') &&
        !formattedDocs.some(fd => fd.name === d.name && fd.size === d.size)
      );
      return [...tempDocs, ...formattedDocs];
    });
    // Whose library this is (the open-tabs restore waits for the signed-in
    // user's own). Runs only when a new list lands - never on the render where
    // `user` changes but the old account's list is still here - so `user` is
    // deliberately not a dependency.
    // Only the WHOLE library counts: inside a project this list is that
    // project's documents alone, and restoring against it would skip saved
    // tabs from other projects and then save the shortened set over the
    // user's session (Bugbot, #817). Report "not the full library" instead.
    if (documentsInitialLoading && formattedDocs.length === 0) return;
    onLibraryUserChange?.(selectedProjectId ? null : (user?.id || null));
  }, [supabaseDocuments]); // eslint-disable-line react-hooks/exhaustive-deps

  // An EMPTY library is a loaded library too (Codex, #817): the list above
  // does not change when the signed-in user's load returns no documents, so
  // stamp when that user's first load finishes. initialLoading is keyed by
  // user, so when it is false the list is the current user's.
  useEffect(() => {
    if (documentsInitialLoading || selectedProjectId) return;
    onLibraryUserChange?.(user?.id || null);
  }, [documentsInitialLoading]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    try { localStorage.setItem('dashboardViewMode', viewMode); } catch { }
  }, [viewMode]);


  // UX 2026-04-22: File menu → "Open PDF…" fires the same flow as clicking
  // the Upload PDF card. Wires Cmd/Ctrl+O and the Open PDF… menu item.
  useEffect(() => {
    if (typeof window === 'undefined' || !window.electronAPI?.onOpenPdfMenu) {
      return undefined;
    }
    const unsubscribe = window.electronAPI.onOpenPdfMenu(() => {
      // Through the ref: this listener lives as long as Home, and the first
      // draw has nobody signed in yet, so the plain function kept the file as
      // a guest's, on this device only.
      handleUploadClickRef.current?.();
    });
    return () => {
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, []);

  // An open document's file changed in another app and the person chose to
  // open the changed file: the same flow as picking it in the dialog, so a
  // same-name file asks "Upload as new version" (localFileLink.js).
  const handleUploadClickRef = useRef(null);
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onReopen = (event) => {
      const picked = event?.detail;
      if (!picked?.filePath || !picked?.data) return;
      handleUploadClickRef.current?.(undefined, { picked: { canceled: false, ...picked } });
    };
    window.addEventListener(LOCAL_FILE_REOPEN_EVENT, onReopen);
    return () => window.removeEventListener(LOCAL_FILE_REOPEN_EVENT, onReopen);
  }, []);

  // Handle file upload via Electron dialog (preserves file path).
  // `explicitProjectId` — when the Projects tab's "Add files" / "Upload files"
  // triggers this, it passes the destination project id so the uploaded file
  // is saved INTO that project (and persists). Other callers pass nothing.
  // `options.open` — defaults true (open the PDF after upload, like the
  // Documents-tab Upload). The Projects tab passes false: a file added to a
  // project should just be saved into it, not opened.
  const handleUploadClick = async (explicitProjectId, options = {}) => {
    const openAfterUpload = options.open !== false;
    // In Electron, use dialog to get file path
    if (window.electronAPI && window.electronAPI.openFile) {
      try {
        perfUpload.start('electron-dialog');
        // options.picked: a file already read from disk (an open document's
        // file changed in another app, services/localFileLink.js) takes the
        // same path as one picked in the dialog.
        const result = options.picked || await window.electronAPI.openFile({
          title: 'Open document',
          filters: [{ name: 'Documents', extensions: ['pdf', 'vsdx', 'xlsx', 'xlsm'] }]
        });
        perfUpload.mark('electron-dialog', 'Dialog closed');

        if (result.canceled) {
          perfUpload.end('electron-dialog');
          return;
        }

        if (['excel', 'visio'].includes(officeImportKind(result.fileName))) {
          perfUpload.end('electron-dialog');
          const pdf = await officeImportPdf(new File([new Uint8Array(result.data)], result.fileName));
          const projectId = explicitProjectId || (activeSection === 'projects' ? selectedProjectId : null);
          await uploadBrowserPdf(pdf, { projectId: isUploadableProjectId(projectId) ? projectId : null, openAfterUpload });
          return;
        }

        if (!user) {
          if (deviceFilesOn() && await openOnDevice(new File([new Uint8Array(result.data)], result.fileName, { type: 'application/pdf' }), { filePath: result.filePath })) return;
          setDashboardError('Please sign in to upload documents.');
          onShowAuthModal();
          return;
        }

        // Create File object
        perfUpload.mark('electron-dialog', 'Creating File object');
        const fileData = new Uint8Array(result.data);
        let file = new File([fileData], result.fileName, { type: 'application/pdf' });
        // 2026-04-30 fix: stamp the uploader's identity onto the in-memory File
        // so the per-user delete authority gate can resolve documentOwnerId
        // before the Supabase row's id round-trips back. Without this, a quick
        // delete after upload silently failed.
        if (user?.id) file.user_id = user.id;
        // Store the file path separately (File.path is read-only)
        const filePath = result.filePath;
        perfUpload.mark('electron-dialog', 'File object created');
        perfUpload.end('electron-dialog');

        // Determine Project ID. An explicit id from the Projects tab wins;
        // a `local-` id is a not-yet-saved project, so it falls back to null.
        let projectId = (typeof explicitProjectId === 'string' && !explicitProjectId.startsWith('local-'))
          ? explicitProjectId
          : null;
        if (!projectId && selectedProjectId && activeSection === 'projects') {
          projectId = selectedProjectId;
        }

        // Upload check (Nightly): fix the name, sheet number and revision first.
        let checkedSheet = null;
        if (uploadCheckOn()) {
          // One picked file here (its path is kept): no split, no remove. The
          // project lets the review warn on a sheet + revision already there.
          const checked = await askUploadCheck([file], { projectId, allowSplit: false, allowRemove: false });
          if (!checked?.length) return;
          file = checked[0].file;
          checkedSheet = checked[0].sheet;
          if (user?.id) file.user_id = user.id;
        }

        // Start upload timing for this specific file
        perfUpload.start(file.name);

        // Content fingerprint of the bytes → resolve the document's identity
        // BEFORE opening it. This is the keystone of the rebuild: the viewer
        // always opens with a real document id (so the save shortcut and durable
        // annotation store work on a brand-new upload), and identical bytes dedup
        // to one document instead of spawning a duplicate/blank copy.
        if (tooBigToStore(file)) {
          setDashboardError(STORED_PDF_SIZE_ERROR);
          perfUpload.end(file.name);
          return;
        }
        let contentSha;
        try {
          contentSha = await computeContentSha256(fileData);
        } catch (hashErr) {
          console.error('Content hashing failed:', hashErr);
          setDashboardError('Couldn’t read that file for upload. Please try again.');
          perfUpload.end(file.name);
          return;
        }

        let openError = null;
        const shownBytes = await readPicked(file, fileData);
        const pageCount = await countPdfPages(shownBytes)
          .catch((error) => { openError = error; return null; });
        if (!pageCount) {
          setDashboardError(unreadablePdfReason(fileData, openError));
          perfUpload.end(file.name);
          return;
        }

        const keepHere = (id) => keepPdfHere(file, {
          id, bytes: fileData, sha: contentSha, pageCount, projectId, filePath, wantsOpen: () => openAfterUpload, report: setDashboardError,
        });
        if (await mustKeepHere(projectId)) {
          await keepHere();
          perfUpload.end(file.name);
          return;
        }

        // Decision 6 gate: same name + different contents -> ask first.
        const duplicateGate = await confirmSameNameDifferentContent({
          fileName: file.name,
          contentSha,
          projectId,
          bytes: shownBytes,
          checkedSheet,
          diskPath: filePath,
        });
        if (!duplicateGate.proceed) {
          perfUpload.end(file.name);
          return;
        }

        let resolvedDoc;
        const newDocId = crypto.randomUUID();
        const held = holdUpload({ id: newDocId, file, sha: contentSha, pageCount, projectId });
        try {
          // Own object per row, named by the row id: a page edit on this
          // document must never rewrite another document's bytes.
          resolvedDoc = await createSupabaseDocument({
            id: newDocId,
            name: file.name,
            file_path: ownDocumentObjectPath(user.id, newDocId),
            file_size: file.size,
            page_count: pageCount,
            project_id: projectId || null,
            content_sha256: contentSha,
          });
        } catch (createErr) {
          console.error('Could not create/resolve document before open:', createErr);
          if (isNetworkFailure(createErr) && !duplicateGate.archiveDocId) await keepHere(newDocId);
          else await reportDocumentCreateFailure(createErr, null, projectId);
          held.end();
          perfUpload.end(file.name);
          return;
        }
        if (resolvedDoc?.id === newDocId) saveSheetReading(newDocId, duplicateGate.sheet, duplicateGate.archiveDocId);
        else held.end();

        // Decision 6: identical bytes deduped to a doc with a different name ->
        // offer to keep the new name as an alias, then open the EXISTING
        // document by its own identity. Opening the picked File here would
        // spawn a second tab of the same document under the new name (the
        // tab-matcher keys on the name), double-mounting the viewer.
        if (resolvedDoc.content_sha256 === contentSha && resolvedDoc.name !== file.name) {
          // The extra-name question first, before the slow re-upload (#1636).
          await maybeOfferAlias(resolvedDoc, file.name, contentSha, openAfterUpload);
          // A deduped row does not GUARANTEE a durable object (a prior failed
          // upload can leave a row whose object is missing). We hold identical
          // bytes — store them AT THE ROW'S OWN file_path (which is what the
          // open below reads; it may still be a legacy pre-rekey path) so the
          // open can't hit file-not-found and cascade into deleting the very
          // row we're reusing. Idempotent upsert: same bytes, same key.
          try {
            const { error: healErr } = await supabase.storage
              .from('documents')
              .upload(resolvedDoc.file_path, file, { upsert: true, contentType: 'application/pdf' });
            if (healErr) throw healErr;
          } catch (upErr) {
            console.error('Could not store the file bytes:', upErr);
            setDashboardError(failureWords('Couldn’t save the document to the cloud', upErr, { alwaysSay: true }));
            perfUpload.end(file.name);
            return; // nothing archived, nothing opened — safe retry
          }
          if (!(duplicateGate.archiveDocId && replacesWithOlderVersion(resolvedDoc))) {
            await archiveReplacedDocument(duplicateGate.archiveDocId, resolvedDoc.id);
          }
          // The picked bytes are this document's own: link it to the file (#2319).
          if (isFeatureOn('outside-edits')) linkPickedFile(resolvedDoc.id, filePath, { userId: user?.id, pickedSha: contentSha });
          if (openAfterUpload) await handleDocumentClick(resolvedDoc);
          refetchAllDocuments();
          perfUpload.end(file.name);
          return;
        }

        if (!(await carryMarksToReplacement(duplicateGate.archiveDocId, resolvedDoc, newDocId))) {
          duplicateGate.archiveDocId = null;
        }

        // Stamp the resolved identity onto the in-memory File so the viewer opens
        // with it (no null-id window).
        file.id = resolvedDoc.id;
        file.projectId = resolvedDoc.project_id ?? projectId ?? null;
        file.supabaseFilePath = resolvedDoc.file_path ?? null;
        // The list's thumbnail cache key prefers content_sha256; carry it so the
        // viewer refreshes the same cached thumbnail the list shows.
        file.contentSha256 = resolvedDoc.content_sha256 ?? null;
        file.uploadStartTime = performance.now();
        if (openAfterUpload) { recordDocumentOpened(resolvedDoc.id, { userId: user?.id }); onDocumentSelect(fileToOpen(file), filePath); }

        // OPTIMISTIC LIST UPDATE — carry both key spellings so the file shows
        // immediately in the project-grouped views (which read project_id).
        const tempDoc = {
          id: resolvedDoc.id,
          name: file.name,
          size: file.size,
          uploadedAt: new Date().toISOString(),
          created_at: resolvedDoc.created_at || new Date().toISOString(),
          updated_at: new Date().toISOString(),
          type: 'application/pdf',
          filePath: filePath,
          projectId: projectId,
          project_id: projectId,
          file: file
        };
        setDocuments(prev => [tempDoc, ...prev.filter(d => d.id !== tempDoc.id)]);

        // Background: store the bytes at the row's own file_path (idempotent — a
        // re-upload of the same file into this project dedups to this row and
        // overwrites its object with the same bytes).
        (async () => {
          setActiveUploads((count) => count + 1);
          try {
            perfUpload.mark(file.name, 'Starting cloud upload');
            await storeUploadedBytes(() => uploadToStorage(file, projectId || 'general', undefined, contentSha, { objectPath: resolvedDoc.file_path, opened: openAfterUpload }), { keepTrying: openAfterUpload, file, row: resolvedDoc, sha: contentSha, pageCount });
            perfUpload.mark(file.name, 'Cloud upload complete');

            // "Upload as new version": archive the replaced copy only now that
            // the new bytes are DURABLE in storage — a failed upload must never
            // leave the old document hidden and the new row pointing at nothing.
            await archiveReplacedDocument(duplicateGate.archiveDocId, resolvedDoc.id);

            if (pageCount && pageCount !== resolvedDoc.page_count) {
              try { await updateSupabaseDocument(resolvedDoc.id, { page_count: pageCount }); } catch { /* non-fatal */ }
            }
            refetchAllDocuments();
            perfUpload.end(file.name);
          } catch (err) {
            perfUpload.end(file.name);
            console.error('Error uploading file in background:', err);
            setDashboardError(`${failureWords('Couldn’t save the document to the cloud', err, { alwaysSay: true })} Your file is still on this device.`);
          } finally {
            held.end();
            setActiveUploads((count) => count - 1);
          }
        })();

      } catch (error) {
        console.error('Error opening file:', error);
        setDashboardError(failureWords('Couldn’t open that file', error, { alwaysSay: true }));
      }
    } else {
      // Fallback to browser file input. Stash the destination project id and
      // the open-after flag so the separate `handleFileUpload` change-handler
      // saves the file into the right project and honors the silent-add flag.
      uploadTargetProjectRef.current = {
        projectId: (typeof explicitProjectId === 'string' && !explicitProjectId.startsWith('local-'))
          ? explicitProjectId
          : null,
        open: openAfterUpload,
      };
      fileInputRef.current?.click();
    }
  };
  handleUploadClickRef.current = handleUploadClick;

  // Stores an upload's bytes. `keepTrying`: a tab has the file open, so its
  // bytes are here to send again when the signal is back (#2425).
  // The bytes stay on this device until they are stored: a page closed in the
  // middle left an empty document behind (services/uploadsCutShort.js).
  const holdUpload = ({ file, name = file.name, ...rest }) => holdUploadWhileSending({ userId: user.id, name, bytes: file, ...rest });
  const storeUploadedBytes = async (store, { keepTrying, file, row, sha, pageCount }) => {
    if (!keepTrying) {
      await store();
      return;
    }
    let said = '';
    const waited = await uploadUntilStored(store, {
      isNetworkFailure,
      documentId: row.id,
      // A new document's bytes wait on this device too, in the queue for work
      // made offline, so a phone that ends the app loses nothing (KAL-1018).
      keep: async () => {
        if (!file.createdNew || row.file_path !== ownDocumentObjectPath(user.id, row.id)) return false;
        try {
          const bytes = new Uint8Array(await readBlobAsArrayBuffer(file));
          await keepNewWork({ userId: user.id, items: [{ id: row.id, name: row.name, bytes, sha, pageCount, projectId: row.project_id }] });
          return true;
        } catch { return false; }
      },
      onWaiting: (words) => { said = words; setDashboardError(words); },
    });
    if (!waited) return;
    setDashboardError((shown) => (shown === said ? '' : shown));
    settleEntry(user.id, 'documents', row.id, null, () => null);
    pendingUploadFiles().remove(user.id, row.id).catch(() => {});
  };

  // No connection, or a project that itself still waits to be sent: a new PDF
  // stays on this device and goes along later (services/offlineLibrary.js).
  const mustKeepHere = async (projectId) => readWaiting(user?.id).projects[projectId]?.kind === 'create'
    || !(await canReachServer(import.meta.env.VITE_SUPABASE_URL));
  const myRowCount = (rows) => (rows || []).filter((row) => row.user_id === user?.id && !row.device_file).length;
  const keepPdfHere = async (file, { id = crypto.randomUUID(), bytes, sha, pageCount, projectId = null, filePath = null, wantsOpen, report, onDocument = null }) => {
    const here = new Map([...(documents || []), ...(allDocuments || [])]
      .filter((row) => row.user_id === user.id && (row.project_id || null) === (projectId || null))
      .map((row) => [row.id, row]));
    const same = [...here.values()].find((row) => row.content_sha256 && row.content_sha256 === sha);
    if (same) {
      file.id = same.id;
      try { onDocument?.(same); } catch { /* caller's own */ }
      if (wantsOpen()) await handleDocumentClick(same);
      return 'existing';
    }
    const check = canUploadDocument(bytes.byteLength, { known: myRowCount(allDocuments) });
    if (!check.allowed) {
      report(check.reason);
      return 'failed';
    }
    let row;
    try {
      // The "same name" question needs the server's list; a free name does not.
      const name = nextAvailableName(file.name, new Set([...here.values()].map((doc) => doc.name)));
      [row] = await keepNewWork({ userId: user.id, items: [{ id, name, bytes, sha, pageCount, projectId }] });
    } catch (err) {
      report(err.message);
      return 'failed';
    }
    const kept = row.name === file.name ? file : new File([bytes], row.name, { type: 'application/pdf' });
    for (const target of new Set([file, kept])) {
      Object.assign(target, { id, user_id: user.id, projectId, supabaseFilePath: row.file_path, contentSha256: sha, createdNew: true });
    }
    try { onDocument?.(row); } catch { /* caller's own */ }
    showToast(KEPT_HERE, 'info', { duration: 8000 });
    if (wantsOpen()) {
      recordDocumentOpened(id, { userId: user.id });
      onDocumentSelect(fileToOpen(carryUnlocked(file, kept)), filePath);
    }
    return 'added';
  };

  // The one upload path for a browser File: the Upload button's file picker
  // and (owner request 2026-10-13) PDFs dropped in from the computer. Same
  // dedupe ask, same errors, same background store as before; only the
  // file-input bookkeeping stays in handleFileUpload. Resolves to what
  // happened: 'added' | 'existing' (deduped to a document already there) |
  // 'opened' (they chose Open existing, so nothing was added) | 'skipped'
  // (the user canceled the duplicate ask) | 'failed'.
  const uploadBrowserPdf = async (file, { projectId = null, openAfterUpload = true, waitForStorage = false, askDuplicates = true, checkedSheet = null, onDocument = null, onError = null, replaceDocId = null } = {}) => {
    const report = onError || setDashboardError;
    if (!user) {
      const here = deviceFilesOn() && await openOnDevice(file, { open: openAfterUpload, ...(onError ? { report: onError } : {}) });
      if (here) return here === 'refused' ? 'failed' : 'added';
      report('Please sign in to upload documents.');
      if (!onError) onShowAuthModal();
      return 'failed';
    }
    if (tooBigToStore(file)) {
      report(STORED_PDF_SIZE_ERROR);
      return 'failed';
    }

    // 2026-04-30 fix: stamp the uploader's identity onto the in-memory File
    // so the per-user delete authority gate can resolve documentOwnerId
    // before the Supabase row's id round-trips back. Without this, a quick
    // delete right after browser-input upload silently failed.
    file.user_id = user.id;
    // `openAfterUpload` may be a question asked at the end: New's dialog
    // closed with Back or Cancel while it was still making the file.
    const wantsOpen = () => (typeof openAfterUpload === 'function' ? Boolean(openAfterUpload()) : Boolean(openAfterUpload));

    // Content fingerprint → resolve the document's identity BEFORE opening, so
    // the viewer opens with a real id (durable store + save shortcut work on a
    // fresh upload) and identical bytes dedup to one document.
    let contentSha;
    let bytes = null;
    try {
      bytes = new Uint8Array(await readBlobAsArrayBuffer(file));
      contentSha = await computeContentSha256(bytes);
    } catch (hashErr) {
      console.error('Content hashing failed:', hashErr);
      report('Couldn’t read that file for upload. Please try again.');
      return 'failed';
    }

    let openError = null;
    const shownBytes = await readPicked(file, bytes);
    const pageCount = await countPdfPages(shownBytes)
      .catch((error) => { openError = error; return null; });
    if (!pageCount) {
      report(unreadablePdfReason(bytes, openError));
      return 'failed';
    }

    const keepHere = (id) => keepPdfHere(file, { id, bytes, sha: contentSha, pageCount, projectId, wantsOpen, report, onDocument });
    if (!replaceDocId && await mustKeepHere(projectId)) return keepHere();

    // Decision 6 gate: same name + different contents -> ask first.
    // replaceDocId: the caller already knows this file is that document's
    // new version (a job sent again from Plot or Walkthru, #2632).
    const duplicateGate = !askDuplicates ? { proceed: true, sheet: checkedSheet, archiveDocId: replaceDocId || undefined } : await confirmSameNameDifferentContent({
      fileName: file.name,
      contentSha,
      projectId,
      bytes: shownBytes,
      checkedSheet,
      onError,
    });
    if (!duplicateGate.proceed) return duplicateGate.opened ? 'opened' : 'skipped';

    let resolvedDoc;
    const newDocId = crypto.randomUUID();
    const held = holdUpload({ id: newDocId, file, sha: contentSha, pageCount, projectId });
    try {
      // Own object per row (see the Electron picker upload above).
      resolvedDoc = await createSupabaseDocument({
        id: newDocId,
        name: file.name,
        file_path: ownDocumentObjectPath(user.id, newDocId),
        file_size: file.size,
        page_count: pageCount,
        project_id: projectId || null,
        content_sha256: contentSha,
      });
    } catch (createErr) {
      console.error('Could not create/resolve document before open:', createErr);
      try {
        if (isNetworkFailure(createErr) && !duplicateGate.archiveDocId) return await keepHere(newDocId);
        await reportDocumentCreateFailure(createErr, onError, projectId);
        return 'failed';
      } finally { held.end(); }
    }
    if (resolvedDoc?.id === newDocId) saveSheetReading(newDocId, duplicateGate.sheet, duplicateGate.archiveDocId);
    else held.end();
    // Whether this upload made the row (false when same bytes came back as an
    // existing document), so a caller's rollback never deletes someone's file.
    file.createdNew = resolvedDoc?.id === newDocId;
    // The caller learns the document before it opens (drive-sync-back links it).
    try { onDocument?.(resolvedDoc); } catch { /* caller's own */ }

    // Decision 6: identical bytes deduped to a doc with a different name ->
    // offer to keep the new name as an alias, then open the EXISTING document
    // by its own identity (a second same-document tab under the new name
    // double-mounts the viewer — see the Electron path note).
    if (resolvedDoc.content_sha256 === contentSha && resolvedDoc.name !== file.name) {
      // Ask about the extra name first, before the bytes go back up: the
      // upload below can take seconds, and the question came only after it,
      // so Upload looked like it did nothing (tester #1636).
      if (askDuplicates) await maybeOfferAlias(resolvedDoc, file.name, contentSha, wantsOpen());
      // A deduped row does not GUARANTEE a durable object (a prior failed
      // upload can leave a row whose object is missing). We hold identical
      // bytes — store them AT THE ROW'S OWN file_path (which is what the
      // open below reads; it may still be a legacy pre-rekey path) so the
      // open can't hit file-not-found and cascade into deleting the very
      // row we're reusing. Idempotent upsert: same bytes, same key.
      try {
        const { error: healErr } = await supabase.storage
          .from('documents')
          .upload(resolvedDoc.file_path, file, { upsert: true, contentType: 'application/pdf' });
        if (healErr) throw healErr;
      } catch (upErr) {
        console.error('Could not store the file bytes:', upErr);
        report(failureWords('Couldn’t save the document to the cloud', upErr, { alwaysSay: true }));
        return 'failed'; // nothing archived, nothing opened — safe retry
      }
      if (await carryMarksToReplacement(duplicateGate.archiveDocId, resolvedDoc, newDocId, replaceDocId ? file : null)) {
        await archiveReplacedDocument(duplicateGate.archiveDocId, resolvedDoc.id);
      }
      if (wantsOpen()) await handleDocumentClick(resolvedDoc);
      refetchAllDocuments();
      file.id = resolvedDoc.id; // device-files: the caller carries marks into it
      return 'existing';
    }

    if (!(await carryMarksToReplacement(duplicateGate.archiveDocId, resolvedDoc, newDocId, replaceDocId ? file : null))) {
      duplicateGate.archiveDocId = null;
    }

    file.id = resolvedDoc.id;
    file.projectId = resolvedDoc.project_id ?? projectId ?? null;
    file.supabaseFilePath = resolvedDoc.file_path ?? null;
    file.contentSha256 = resolvedDoc.content_sha256 ?? null; // thumbnail cache key
    file.uploadStartTime = performance.now();
    // Home's Last opened (#1380) notes the open; Back or Cancel during New stops both.
    const openUploaded = () => {
      if (!wantsOpen()) return;
      recordDocumentOpened(resolvedDoc.id, { userId: user?.id });
      onDocumentSelect(fileToOpen(file));
    };
    const openWhenStored = waitForStorage && onError;
    // #2425: whether a tab opens it now, before its bytes are stored.
    const openedBeforeStored = !openWhenStored && wantsOpen();
    if (!openWhenStored) openUploaded();

    // OPTIMISTIC LIST UPDATE — carry both key spellings so the file shows
    // immediately in the project-grouped views (which read project_id).
    const tempDoc = {
      id: resolvedDoc.id,
      name: file.name,
      size: file.size,
      uploadedAt: new Date().toISOString(),
      created_at: resolvedDoc.created_at || new Date().toISOString(),
      updated_at: new Date().toISOString(),
      type: 'application/pdf',
      filePath: null,
      projectId: projectId,
      project_id: projectId,
      file: file
    };
    setDocuments(prev => [tempDoc, ...prev.filter(d => d.id !== tempDoc.id)]);

    // Background: store the bytes at the row's own file_path. PDF tools
    // hold the only copy of their output, so they wait for the stored result.
    const stored = (async () => {
      setActiveUploads((count) => count + 1);
      try {
        await storeUploadedBytes(() => uploadToStorage(file, projectId || 'general', undefined, contentSha, { objectPath: resolvedDoc.file_path, opened: openedBeforeStored }), { keepTrying: openedBeforeStored, file, row: resolvedDoc, sha: contentSha, pageCount });

        // "Upload as new version": archive the replaced copy only now that
        // the new bytes are DURABLE in storage — a failed upload must never
        // leave the old document hidden and the new row pointing at nothing.
        await archiveReplacedDocument(duplicateGate.archiveDocId, resolvedDoc.id);

        if (pageCount !== resolvedDoc.page_count) {
          try { await updateSupabaseDocument(resolvedDoc.id, { page_count: pageCount }); } catch (err) { console.error('Error updating page count:', err); }
        }

        refetchAllDocuments();
        return true;
      } catch (err) {
        console.error('Error uploading file in background:', err);
        // #2425: the row went in before its bytes. If this upload made the
        // row and nothing has it open, take the empty row back out, so a cut
        // upload never leaves a normal-looking file that then opens as
        // "corrupted". An open tab keeps its row: it holds the bytes and its
        // marks save to that row.
        if (file.createdNew && !openedBeforeStored) {
          setDocuments((prev) => prev.filter((d) => d.id !== resolvedDoc.id));
          try {
            await deleteDocumentEverywhere({ docId: resolvedDoc.id, filePath: resolvedDoc.file_path, source: 'upload-cut-rollback' });
          } catch (cleanupErr) {
            console.warn('[upload] could not take back the empty row after a cut upload', cleanupErr?.message || cleanupErr);
          }
          refetchDocuments().catch(() => {});
          refetchAllDocuments();
          report(`${failureWords('Couldn’t save the document to the cloud, so it was not added', err, { alwaysSay: true })} Your file is still on this device.`);
          return false;
        }
        report(`${failureWords('Couldn’t save the document to the cloud', err, { alwaysSay: true })} Your file is still on this device.`);
        return false;
      } finally {
        held.end();
        setActiveUploads((count) => count - 1);
      }
    })();
    if (waitForStorage) {
      if (!(await stored)) return 'failed';
      if (openWhenStored) openUploaded();
    }
    return 'added';
  };

  const [photoUploadOn] = useState(() => isFeatureOn('photo-upload'));

  const handleFileUpload = async (event) => {
    let file = event.target.files?.[0];
    const pendingUpload = uploadTargetProjectRef.current || {};
    uploadTargetProjectRef.current = null;
    if (file && officeImportKind(file.name)) {
      try {
        file = await officeImportPdf(file);
      } catch (error) {
        showToast(failureWords('Could not import the document.', error), 'error');
        event.target.value = '';
        return;
      }
    }
    // Photo or camera (flag 'photo-upload'): the photo becomes a one-page PDF.
    if (file && photoUploadOn && isPhotoFile(file)) {
      try {
        file = await photoToPdfFile(file);
      } catch (err) {
        showToast(failureWords('Survey could not turn that photo into a PDF.', err), 'error');
        event.target.value = '';
        return;
      }
    }
    if (file && file.type === 'application/pdf') {

      if (!user && !deviceFilesOn()) {
        setDashboardError('Please sign in to upload documents.');
        onShowAuthModal();
        event.target.value = '';
        return;
      }

      // Determine Project ID + open-after flag. A request stashed by the
      // Projects-tab upload wins; consume-and-clear it so a later plain upload
      // doesn't reuse it.
      let projectId = pendingUpload.projectId || null;
      const openAfterUpload = pendingUpload.open !== false;
      if (!projectId && selectedProjectId && activeSection === 'projects') {
        projectId = selectedProjectId;
      }

      // Signed out the file stays on this device and opens at once, like a
      // dropped file: the sheet review only fills in upload details.
      if (uploadCheckOn() && user) {
        event.target.value = '';
        const checked = await askUploadCheck([file], { projectId });
        if (!checked?.length) return;
        // Upload review's "One document per page" can turn one file into many;
        // only the first opens.
        for (const [index, entry] of checked.entries()) {
          await uploadBrowserPdf(entry.file, { projectId, openAfterUpload: openAfterUpload && index === 0, checkedSheet: entry.sheet });
        }
        return;
      }
      await uploadBrowserPdf(file, { projectId, openAfterUpload });
    } else if (file) {
      // A picker can still hand back another kind of file (a .kvjob, or "All
      // files" chosen in the dialog). Say where it goes instead of doing nothing.
      const isJobFile = /\.kvjob$/i.test(String(file.name || ''));
      showToast(
        isJobFile && suiteOn
          ? 'A job file goes into a Project: open a Project, then choose From a job file.'
          : `Choose a PDF, Excel workbook, Visio drawing${photoUploadOn ? ', or photo' : ''}.`,
        'error',
      );
    }
    // Reset input
    event.target.value = '';
  };

  // Use the same upload path for drops and the file picker.
  const handleDroppedFiles = async (dropped, { projectId = null, projectName = null, open = false, sample = false, newDocument = false, skipCheck = false, onError = null } = {}) => {
    // New shows a refusal in its own window, so the name typed there stays and
    // Create is the way to try again (KAL-1018). A plan limit keeps its message
    // with See plans. Anything that fails after New closed gets the card.
    let refusal = '';
    let closed = false;
    const onRefused = onError || (!newDocument ? null : (text, { limit = false } = {}) => {
      if (closed) setDashboardError(text);
      else if (!limit) refusal = text;
    });
    const report = onRefused || ((message, level = 'error') => showToast(message, level));
    let failed = 0;
    let files = [];
    for (const file of dropped) {
      try {
        files.push(officeImportKind(file.name) ? await officeImportPdf(file) : file);
      } catch (error) {
        failed += 1;
        report(failureWords(`Couldn’t turn “${file.name}” into a PDF`, error));
      }
    }
    if (photoUploadOn) {
      const turned = await photosAsPdfs(files);
      files = turned.files;
      failed += turned.failed.length;
      for (const message of turned.failed) report(message);
    }
    const { pdfs, rejected } = splitDroppedFiles(files);
    const skipped = rejectedFilesMessage(rejected);
    if (skipped) report(skipped, 'info');
    if (pdfs.length === 0) return { added: 0, skipped: failed + rejected.length };
    // Signed out, the sample is kept on this device like any PDF, so its
    // marks last (visitor walk, Nov 17: as a try-out its status spun on
    // "Syncing..." for ever, and a refresh lost the marks).
    if (!user && deviceFilesOn()) {
      let kept = 0;
      let refused = 0;
      for (const pdf of pdfs) {
        const here = await openOnDevice(pdf, { open, report });
        if (here === 'refused') refused += 1;
        else if (here) kept += 1;
      }
      if (newDocument && refusal && !kept) throw new Error(refusal);
      if (kept > 0 || refused > 0) return { added: kept, skipped: failed + rejected.length + refused };
    }
    // When device storage is off, guests can still try the bundled drawing.
    if (!user && sample) {
      onDocumentSelect(asPdfFile(pdfs[0]));
      showToast('This is a try-out. Sign in to save your marks.', 'info', {
        duration: 12000,
        action: { label: 'Sign in', onClick: () => onShowAuthModal?.() },
      });
      return { added: 0, skipped: failed + rejected.length };
    }
    if (!user) {
      if (onError) {
        // The New / Import card shows the words; sign-in opens as on the
        // old Upload path (#2419).
        onError('Sign in to save this document to Survey.');
        onShowAuthModal?.();
      } else {
        setDashboardError('Please sign in to upload documents.');
        onShowAuthModal();
      }
      return { added: 0, skipped: failed + rejected.length };
    }
    const targetProjectId = isUploadableProjectId(projectId) ? projectId : null;
    let checked = null;
    // A blank document made with New skips the upload check and the sheet
    // ask: it is never a new revision of a sheet (R4-C S1). skipCheck: a PDF
    // opened from another app opens at once, with no review step. The sample
    // drawing is Survey's own, so it opens at once too.
    if (uploadCheckOn() && !newDocument && !skipCheck && !sample) {
      // At the plan's document limit, say so before the review, not after it
      // (#2590). The server has the last word: a plan still loading here
      // reads as Free.
      if (!canUploadDocument(0).allowed) {
        const full = await documentCreateFailure({ code: '42501' }, { client: supabase, userId: user.id, tier: subscriptionTier });
        if (full.limit) {
          onError?.(full.text);
          showToast(full.text, 'info', { duration: 10000, ...seePlansAction() });
          return { added: 0, skipped: failed + rejected.length + pdfs.length };
        }
      }
      checked = await askUploadCheck(pdfs.map(asPdfFile), { projectId: targetProjectId });
      if (!checked) return { added: 0, skipped: failed + rejected.length + pdfs.length, cancelled: true };
    }
    // Upload review may split a file into pages or drop rows: upload what it
    // handed back, in its order.
    const queue = checked || pdfs.map((pdf) => ({ file: asPdfFile(pdf), sheet: null }));
    let added = 0;
    let opened = 0;
    let cancelled = 0;
    // Shows 'Uploading…' on the Upload button for the whole batch.
    setActiveUploads((count) => count + 1);
    try {
      for (const entry of queue) {
        const status = await uploadBrowserPdf(entry.file, {
          projectId: targetProjectId,
          openAfterUpload: open,
          checkedSheet: entry.sheet,
          onError: onRefused,
          waitForStorage: Boolean(onError),
          // A blank document made with New is never a new revision of a
          // sheet, and New already checked its name (R4-C S1).
          askDuplicates: !newDocument,
        });
        if (status === 'added' || status === 'existing') added += 1;
        if (status === 'opened') opened += 1;
        if (status === 'skipped') cancelled += 1;
      }
    } finally {
      setActiveUploads((count) => count - 1);
      closed = true;
    }
    if (newDocument && refusal) {
      if (added + opened === 0) throw new Error(refusal);
      setDashboardError(refusal);
    }
    if (targetProjectId && added > 0) showToast(addedToProjectMessage(added, projectName), 'success');
    return { added, opened, skipped: failed + rejected.length, cancelled: queue.length > 0 && cancelled === queue.length };
  };

  // "Open in Survey" (flag 'open-in-survey'): a PDF opened from Files, Mail or
  // Teams on a phone is parked by src/mobile/nativeOpenFile.js until this
  // screen knows who is here, then uploaded like a dropped PDF and opened. With
  // no account it opens as a file kept on this phone, and the sign-in card
  // that covers a first start steps aside for it.
  const droppedFilesRef = useRef(handleDroppedFiles);
  droppedFilesRef.current = handleDroppedFiles;
  useEffect(() => {
    // Only the phone apps fill the queue (src/mobile/nativeDeepLinks.js).
    if (authLoading || typeof window === 'undefined') return undefined;
    const drain = async () => {
      const entries = takeOpenedFiles();
      if (entries.length === 0) return;
      if (!isFeatureOn('open-in-survey')) {
        showToast('Survey cannot open files from other apps yet. Use Upload on Home.', 'info');
        return;
      }
      for (const entry of entries) {
        if (entry.disabled) continue;
        if (entry.error) showToast(entry.error, 'error');
        else {
          const { added = 0 } = await droppedFilesRef.current([entry.file], { open: true, skipCheck: true }) || {};
          if (!user && added > 0) onContinueWithoutAccount?.();
        }
      }
    };
    const onOpened = () => { drain().catch((err) => console.warn('[Dashboard] open file failed', err)); };
    onOpened();
    window.addEventListener(OPEN_FILE_EVENT, onOpened);
    return () => window.removeEventListener(OPEN_FILE_EVENT, onOpened);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, authLoading]);

  // Create Project flow
  const handleCreateProjectClick = () => {
    // At the plan's project limit, say so now, not after a name and PDFs are
    // picked and Create is pressed (tester walk, Nov 17).
    const projectCheck = canCreateProject(myRowCount(supabaseProjects));
    if (!projectCheck.allowed) {
      // A plan limit is news, not an error: a calm toast with a way to the
      // plans, not the red card that stayed on screen until closed (polish
      // pass, KAL-652). No plans link where store rules hide purchases.
      showToast(projectCheck.reason, 'info', {
        duration: 10000,
        ...(isPurchaseUiHidden() ? {} : {
          action: { label: 'See plans', onClick: () => window.dispatchEvent(new CustomEvent(OPEN_SETTINGS_EVENT, { detail: { tab: 'subscription' } })) },
        }),
      });
      return;
    }
    // Projects live in an account. Say so before the form, not after a name
    // is typed and Create fails (round 4 audit, r4d #3).
    if (!user) {
      showToast('Projects need a free account. Sign in or create one to make a project.', 'info', {
        duration: 10000,
        action: { label: 'Sign in', onClick: () => onShowAuthModal?.() },
      });
      return;
    }
    setProjectName('');
    setProjectFiles([]);
    projectPickSessionRef.current += 1;
    setProjectFilesChecking(0);
    setDashboardError('');
    setIsDragOver(false);
    setIsProjectModalOpen(true);
  };

  // #2461: a picked file joins the list only if New / Import would take it:
  // not empty, a real PDF, not password-protected, and readable. Every file
  // left out is named in the dialog with its reason; none is dropped silently.
  const addProjectFiles = async (picked) => {
    const files = Array.from(picked || []);
    if (!files.length) return;
    const session = projectPickSessionRef.current;
    setProjectFilesChecking((count) => count + 1);
    try {
      const { accepted, refused } = await checkPickedPdfs(files, {
        readBytes: readBlobAsArrayBuffer,
        countPages: async (bytes, file) => countPdfPages(await readPicked(file, bytes)),
      });
      if (session !== projectPickSessionRef.current) return;
      for (const { file, pageCount } of accepted) projectPageCountsRef.current.set(file, pageCount);
      if (accepted.length) setProjectFiles((prev) => [...prev, ...accepted.map((entry) => entry.file)]);
      if (refused.length) setDashboardError(refusedFilesMessage(refused));
    } finally {
      if (session === projectPickSessionRef.current) setProjectFilesChecking((count) => Math.max(0, count - 1));
    }
  };

  const handleProjectFilesSelected = (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    void addProjectFiles(files);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    void addProjectFiles(Array.from(e.dataTransfer?.files || []));
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
  };

  // With no connection the project and its PDFs are kept on this device, show
  // at once, and go to the account later. `id`: a try that dropped halfway
  // may have reached the server under it.
  const persistProjectHere = async (name, files, outcome, id = crypto.randomUUID()) => {
    const refuse = (check, code) => { if (!check.allowed) throw Object.assign(new Error(check.reason), { code }); };
    refuse(canCreateProject(myRowCount(supabaseProjects)), 'PROJECT_LIMIT_REACHED');
    if (files.length) {
      refuse(canUploadDocument(files.reduce((sum, file) => sum + file.size, 0), {
        known: myRowCount(allDocuments), adding: files.length,
      }), 'UPLOAD_LIMIT_REACHED');
    }
    const usedNames = new Set();
    const picked = [];
    for (const file of files) {
      const bytes = new Uint8Array(await readBlobAsArrayBuffer(file));
      const fileName = nextAvailableName(file.name, usedNames);
      usedNames.add(fileName);
      picked.push({
        id: crypto.randomUUID(), name: fileName, bytes, sha: await computeContentSha256(bytes),
        pageCount: projectPageCountsRef.current.get(file) ?? null, projectId: id,
      });
    }
    const { items, merged } = joinSameFiles(picked);
    const project = { id, name };
    await keepNewWork({ userId: user.id, project, items });
    outcome.merged = merged;
    outcome.keptHere = true;
    return project;
  };

  // `outcome` collects what the person should hear once the project exists:
  // files that did not upload, and picked files with identical bytes that
  // became an extra name of another one (#2461).
  const persistProject = async (name, files, outcome = {}) => {
    if (!user) {
      const error = new Error('User not authenticated');
      error.code = 'NOT_AUTHENTICATED';
      throw error;
    }

    const trimmedName = cleanProjectName(name);
    const nameProblem = projectNameProblem(trimmedName);
    if (nameProblem) {
      const error = new Error(nameProblem);
      error.code = 'PROJECT_NAME_INVALID';
      throw error;
    }

    // Check subscription limits BEFORE attempting to create project
    const projectCheck = canCreateProject(myRowCount(supabaseProjects));
    if (!projectCheck.allowed) {
      const error = new Error(projectCheck.reason);
      error.code = 'PROJECT_LIMIT_REACHED';
      throw error;
    }

    // Check file upload limits for each file
    // (none for an empty project: a full document count must not stop it).
    const totalFileSize = files.reduce((sum, file) => sum + file.size, 0);
    const documentCheck = files.length ? canUploadDocument(totalFileSize, { adding: files.length }) : { allowed: true };
    if (!documentCheck.allowed) {
      const error = new Error(documentCheck.reason);
      error.code = 'UPLOAD_LIMIT_REACHED';
      throw error;
    }

    // Refetch projects to ensure we have the latest data
    const latestProjects = await refetchProjects() || supabaseProjects || [];

    if (hasNameConflict(latestProjects, trimmedName, { getName: (project) => cleanProjectName(project?.name) })) {
      const duplicateError = new Error(PROJECT_NAME_TAKEN);
      duplicateError.code = 'DUPLICATE_PROJECT_NAME';
      throw duplicateError;
    }

    let newProject = null;
    const newProjectId = crypto.randomUUID();
    try {
      // Create project in Supabase first
      newProject = await createSupabaseProject({
        id: newProjectId,
        name: trimmedName
      });
    } catch (err) {
      if (isNetworkFailure(err)) return persistProjectHere(trimmedName, files, outcome, newProjectId);
      console.error('Error creating project in database:', err);
      const error = new Error(failureWords('Couldn’t create the project', err, { alwaysSay: true }));
      error.code = 'PROJECT_CREATE_FAILED';
      error.originalError = err;
      throw error;
    }

    // Upload files to Supabase Storage and create document records
    const uploadErrors = [];
    let successCount = 0;

    // Bound file jobs so large batches do not start every upload/parser at once.
    // Decision 6, bulk flavor: the project is brand-new so there's nothing to
    // collide WITH, but two picked files can share a NAME between themselves —
    // number the later ones like a desktop OS instead of silently creating
    // twin same-name rows. (Identical BYTES in the batch still dedup server-side.)
    const usedNames = new Set();
    const saveAlias = makeAliasSaver(updateSupabaseDocument,
      (aliasErr, aliasName) => console.warn(`Could not record alias "${aliasName}":`, aliasErr?.message));
    const batchEntries = files.map((file) => {
      const name = nextAvailableName(file.name, usedNames);
      usedNames.add(name);
      // The pick check (#2461) already read the page count: no second parse.
      return { file, name, knownPageCount: projectPageCountsRef.current.get(file) };
    });
    const settledFiles = await mapUploadsBounded(batchEntries, async ({ file, name, knownPageCount }) => {
      let pageCountPromise;
      let contentSha = null;
      const newDocId = crypto.randomUUID();
      let held = null;
      try {
        // Fingerprint for dedup (decision 6). The bytes go to the row's own
        // object, {user}/{row id}.pdf, never one shared with another document.
        contentSha = await computeContentSha256(new Uint8Array(await file.arrayBuffer()));

        held = holdUpload({ id: newDocId, file, name, sha: contentSha, pageCount: knownPageCount ?? null, projectId: newProject.id });
        // Start upload and page count in parallel
        const uploadPromise = uploadToStorage(file, newProject.id, undefined, contentSha, { objectPath: ownDocumentObjectPath(user.id, newDocId) });
        pageCountPromise = Number.isInteger(knownPageCount)
          ? Promise.resolve(knownPageCount)
          : readPdfPageCount(file, { readBlobAsArrayBuffer, loadPdfjs })
            .catch((err) => {
              console.error(`Error getting page count for ${file.name}:`, err);
              return null;
            });

        // Wait for upload to complete first
        const filePath = await uploadPromise;

        // Create document record immediately after upload
        // Use null for page_count initially, will update in background
        let doc;
        try {
          doc = await createSupabaseDocument({
            id: newDocId,
            name,
            file_path: filePath,
            file_size: file.size,
            page_count: null,
            project_id: newProject.id,
            content_sha256: contentSha,
          });
        } catch (createErr) {
          // No row points at the object (its path is this attempt's own id,
          // so a retry never reuses it): remove it (best effort).
          deleteFromStorage(filePath).catch((err) => console.warn(`Could not remove unused upload ${filePath}:`, err?.message));
          throw createErr;
        }

        // Deduped to another picked file's row: nothing reads the object we
        // just stored, so remove it (best effort).
        if (doc && doc.file_path !== filePath) {
          deleteFromStorage(filePath).catch((err) => console.warn(`Could not remove unused upload ${filePath}:`, err?.message));
        }

        // Two picked files with identical bytes dedup to ONE row — keep the
        // second file's name as an alias automatically (decision 6; bulk flow
        // has no room for the ask-modal, and adding a name is non-destructive).
        // Said out loud after Create (#2461), but only when the extra name
        // is really saved (already there, or the write went through).
        // One write at a time per row, so names saved side by side all stay.
        const aliasSaved = !!(doc && doc.content_sha256 === contentSha && doc.name !== name
          && 'name_aliases' in doc && await saveAlias(doc, name));
        const mergedInto = aliasSaved && doc.id !== newDocId ? doc.name : null;

        // Keep this slot until the parser releases its worker and buffers.
        const pageCount = await pageCountPromise;
        if (pageCount !== null) {
          try {
            await updateSupabaseDocument(doc.id, { page_count: pageCount });
          } catch (err) {
            console.error(`Error updating page count for ${file.name}:`, err);
          }
        }

        return { success: true, file: file.name, ...(mergedInto ? { name, mergedInto } : {}) };
      } catch (err) {
        console.error(`Error uploading file ${file.name}:`, err);
        // The connection dropped: this file waits here and follows later.
        if (contentSha && isNetworkFailure(err)) {
          try {
            await keepNewWork({
              userId: user.id,
              items: [{
                id: newDocId, name, bytes: new Uint8Array(await file.arrayBuffer()), sha: contentSha,
                pageCount: knownPageCount ?? null, projectId: newProject.id,
              }],
            });
            outcome.keptHere = true;
            return { success: true, file: file.name };
          } catch (keepErr) { err = keepErr; }
        }
        return {
          success: false,
          file: file.name,
          error: err.message || err.toString()
        };
      } finally {
        await pageCountPromise;
        held?.end();
      }
    });

    const results = settledFiles.map((result, index) => result.status === 'fulfilled'
      ? result.value
      : { success: false, file: batchEntries[index].file.name, error: result.reason?.message || String(result.reason) });

    // Count successes and collect errors
    results.forEach(result => {
      if (result.success) {
        successCount++;
        if (result.mergedInto) outcome.merged = [...(outcome.merged || []), { name: result.name, into: result.mergedInto }];
      } else {
        uploadErrors.push({ fileName: result.file, error: result.error });
      }
    });

    // If no files were successfully uploaded, throw an error
    if (files.length > 0 && successCount === 0) {
      const errorMessages = uploadErrors.map(e => `${e.fileName}: ${e.error}`).join('; ');
      const error = new Error(`Failed to upload any files. Errors: ${errorMessages}`);
      error.code = 'NO_FILES_UPLOADED';
      error.uploadErrors = uploadErrors;

      // Try to clean up the project if no files were uploaded
      try {
        await deleteSupabaseProject(newProject.id);
      } catch (cleanupErr) {
        console.error('Error cleaning up project:', cleanupErr);
      }

      throw error;
    }

    // Refresh global document list to update counts
    refetchAllDocuments();

    // Warn if some files failed but others succeeded
    if (uploadErrors.length > 0) {
      console.warn('Some files failed to upload:', uploadErrors);
      outcome.failed = uploadErrors;
    }

    try {
      // Refetch projects and documents
      await refetchProjects();
      await refetchDocuments();
      // Refetch usage to update subscription limits
      await refetchUsage();
    } catch (err) {
      console.error('Error refetching data:', err);
      // Don't throw here - the project was created successfully, just refresh failed
    }
    return newProject;
  };

  // A second click or Enter can land before React re-renders with busy=true,
  // and the name check below awaits a refetch first, so guard with a ref that
  // flips at once (tester report #1888: a double-click made two projects).
  const handleConfirmCreateProject = async () => {
    if (createProjectInFlightRef.current) return;
    // #2487: the name's length is checked here, in plain words, not by the
    // database's own error.
    const nameProblem = projectNameProblem(projectName);
    if (nameProblem) {
      setDashboardError(nameProblem);
      return;
    }
    const trimmedProjectName = cleanProjectName(projectName);
    createProjectInFlightRef.current = true;
    setUploadInFlight(true);
    try {
      await createProjectOnce(trimmedProjectName);
    } finally {
      createProjectInFlightRef.current = false;
      setUploadInFlight(false);
    }
  };

  const createProjectOnce = async (trimmedProjectName) => {
    // With no connection the requests below sit in retries for about 40 s
    // behind "Creating project…"; the project is made on this device instead.
    const offline = Boolean(user) && !(await canReachServer(import.meta.env.VITE_SUPABASE_URL));

    // Refetch projects to ensure we have the latest data before checking for conflicts
    let latestProjects = supabaseProjects || [];
    try {
      const refetched = offline ? null : await refetchProjects();
      latestProjects = refetched || latestProjects;
    } catch (err) {
      console.error('Error refetching projects:', err);
    }

    if (hasNameConflict(latestProjects, trimmedProjectName, { getName: (project) => cleanProjectName(project?.name) })) {
      setDashboardError(PROJECT_NAME_TAKEN);
      return;
    }
    try {
      const outcome = {};
      const project = await (offline ? persistProjectHere : persistProject)(trimmedProjectName, projectFiles, outcome);
      setCreatedProjectId(project.id);
      // #2461: nothing picked goes missing without a word.
      const createNote = [outcome.keptHere && KEPT_HERE, createProjectOutcomeNote(outcome)].filter(Boolean).join(' ');
      if (createNote) showToast(createNote, outcome.failed?.length ? 'warn' : 'info', { duration: 10000 });
      else showToast(`Created “${project.name || trimmedProjectName}”`, 'info');
      setIsProjectModalOpen(false);
      setProjectName('');
      setProjectFiles([]);
      setDashboardError('');
    } catch (err) {
      console.error('Error creating project:', err);

      if (err?.code === 'DUPLICATE_PROJECT_NAME' || err?.code === 'PROJECT_NAME_INVALID') {
        setDashboardError(err.message);
        return;
      }

      if (isNameTooLongError(err)) {
        setDashboardError(PROJECT_NAME_TOO_LONG);
        return;
      }

      if (err?.code === 'NOT_AUTHENTICATED') {
        setDashboardError('Please sign in to create projects.');
        onShowAuthModal();
        return;
      }

      if (err?.code === 'PROJECT_LIMIT_REACHED' || err?.code === 'NO_ROOM_HERE') {
        setDashboardError(err.message);
        return;
      }

      if (err?.code === 'UPLOAD_LIMIT_REACHED') {
        setDashboardError(err.message);
        return;
      }

      if (err?.code === 'NO_FILES_UPLOADED') {
        const errorDetails = err.uploadErrors?.map(e => `\n• ${e.fileName}: ${e.error}`).join('') || '';
        setDashboardError(`Couldn’t upload your files:${errorDetails}\n\nCheck file sizes and try again.`);
        return;
      }

      if (err?.code === 'PROJECT_CREATE_FAILED' || err?.code === 'PROJECT_UPDATE_FAILED') {
        if (err.originalError?.code === '23505') {
          setDashboardError(PROJECT_NAME_TAKEN);
          return;
        }
        setDashboardError(failureWords('Couldn’t save the project', err.originalError || err, { alwaysSay: true }));
        return;
      }

      setDashboardError(failureWords('Couldn’t create the project', err, { alwaysSay: true }));
    }
  };

  const handleCancelCreateProject = () => {
    // A pick check still running belongs to the closed dialog: drop its result
    // and its refusal text so neither lands on the dashboard.
    projectPickSessionRef.current += 1;
    setProjectFilesChecking(0);
    setDashboardError('');
    setIsProjectModalOpen(false);
  };

  // Legacy hub selection mode was removed (KAL-82 slice 1 — see
  // .planning/optimization/SELECT-MODE-AUDIT.md). AppShell still calls
  // dashboardRef.current.exitSelectionMode(); keep a no-op until that caller
  // is cleaned up separately.
  const exitSelectionMode = useCallback(() => {}, []);


  // Save the changes made to templates shared with me, each to its own row
  // (the database lets an editor collaborator update it; useTemplates keeps
  // the saved row marked as shared).
  const persistSharedTemplateEdits = async (sharedTemplates, bases = {}) => {
    const viewOnlyChanged = [];
    for (const template of sharedTemplates || []) {
      const row = (supabaseRowsRef.current || []).find((r) => r?.id === template.supabaseId);
      if (!row) continue;
      const storedConfig = row.config && typeof row.config === 'object' ? row.config : {};
      const nextConfig = { ...storedConfig, ...stripSharedFields(template) };
      // What my edit started from: only my changes since then are written, so
      // the owner's work in the meantime stays.
      const base = bases[template.id]?.base ? { ...storedConfig, ...stripSharedFields(bases[template.id].base) } : storedConfig;
      if (sameTemplateContent(base, nextConfig)) continue;
      if (!template.sharedFrom?.canEdit) {
        viewOnlyChanged.push(template.name || 'A shared template');
        continue;
      }
      await updateSupabaseTemplate(row.id, {
        name: template.name || row.name,
        config: nextConfig,
        updated_at: new Date().toISOString(),
      }, { base });
    }
    if (viewOnlyChanged.length) {
      showToast(
        viewOnlyChanged.length === 1
          ? `${viewOnlyChanged[0]} is shared with you to use only, so your changes to it were not saved.`
          : `${viewOnlyChanged.length} templates are shared with you to use only, so your changes to them were not saved.`,
        'warn'
      );
    }
  };

  // Persist templates to Supabase. `editBases`: what each template was when
  // the editor started from it ({ [id]: { base, raw } }); a caller that builds
  // on the list on screen passes none and that list is the base.
  const persistTemplates = async (templatesToSave, editBases = null) => {
    if (!user) {
      return;
    }

    try {
      // Owner 2026-10-07 (shared templates): a template shared with me never
      // goes into MY snapshot (the snapshot function refuses another
      // person's row). An editor's changes to it save to its own row; a
      // use-only template's changes are not saved (and say so).
      // The snapshot's answer keeps the shared rows (useTemplates), with any
      // edit saved just above already in them.
      const { own, shared } = splitTemplatesForSave(templatesToSave);
      const bases = {
        ...Object.fromEntries(mapAuthoritativeTemplateRows(supabaseRowsRef.current).map((t) => [t.id, { base: t }])),
        ...editBases,
      };
      await persistSharedTemplateEdits(shared, bases);
      // The people I share a template with see my name on it.
      const ownerName = ownerDisplayName(user);
      const withResolvedRows = own.map((template) => ({
        ...template,
        ...(ownerName ? { ownerName } : {}),
        supabaseId: template.supabaseId || resolveSupabaseTemplateId(template) || undefined,
      }));
      const freshRows = await persistTemplateSnapshot({
        ownerId: user.id,
        templates: withResolvedRows,
        persist: replaceSupabaseTemplates,
        bases,
        readRows: readSupabaseTemplateRows,
        offline: {
          mustWait: templatesMustWait,
          // The server is not there to say it, so the plan is checked here.
          queue: (entries) => {
            if (!canCreateTemplate().allowed) throw templatePlanError();
            return saveTemplatesLater(entries);
          },
        },
        onMerged: (names) => showToast(names.length === 1
          ? `Someone else changed ${names[0]} too. Both changes are kept.`
          : `Someone else changed ${names.length} of these templates too. All the changes are kept.`, 'info'),
      }) || supabaseRowsRef.current || [];
      supabaseRowsRef.current = freshRows;
      return freshRows;
    } catch (err) {
      console.error('Error persisting templates:', err);
      // Templates are Pro-only in the database, so on Free the snapshot is
      // turned down. The server said "does not belong" until the
      // 20261117190000 migration; both now read as the plan limit.
      const message = String(err?.message || '');
      if (/needs the Pro plan/.test(message)
        || (/does not belong to the signed-in user/.test(message) && !canCreateTemplate().allowed)) {
        throw templatePlanError();
      }
      throw err;
    }
  };

  const deleteDocumentEverywhere = async ({
    docId,
    filePath = null,
    source = 'unknown',
    requireStorageCleanup = false,
  }) => {
    if (!docId) throw new Error('Missing document id');
    if (!supabase) throw new Error('Supabase is not available');

    console.log('[DocumentDelete] start', JSON.stringify({ docId, filePath, source }));

    // Rebuild: delete means DELETE. Hard-delete the documents row so the ON
    // DELETE CASCADE clears its annotation log, snapshot, and legacy rows — the
    // marks are actually removed, not orphaned. Then drop the stored bytes and
    // purge the local durable copy so a same-content re-upload (which dedups to
    // the same id) can't resurrect the old marks.
    const { data: existing } = await supabase
      .from('documents')
      .select('id,name,file_path,user_id')
      .eq('id', docId)
      .maybeSingle();
    const storagePath = existing?.file_path || filePath || null;

    const { error: deleteError } = await supabase
      .from('documents')
      .delete()
      .eq('id', docId);

    if (deleteError && !isSupabaseRowNotFoundError(deleteError)) {
      console.error('[DocumentDelete] delete:error', JSON.stringify({
        docId, source, error: serializeError(deleteError),
      }));
      throw deleteError;
    }

    // Remove the stored PDF bytes (best effort — never blocks the delete).
    // Content-addressed storage means the SAME object can back several rows
    // (same bytes in two projects share one {user}/{sha}.pdf) — only remove it
    // when no other row still points at it.
    let storageCleanupError = null;
    if (storagePath) {
      try {
        const { data: sharer, error: sharerErr } = await supabase
          .from('documents')
          .select('id')
          .eq('file_path', storagePath)
          .neq('id', docId)
          .limit(1)
          .maybeSingle();
        if (sharerErr) {
          // Can't PROVE the object is unshared -> keep it. An orphaned object
          // is GC territory later; a deleted shared object is another
          // document's bytes gone.
          console.warn('[DocumentDelete] sharer check failed — keeping storage object', sharerErr.message);
          storageCleanupError = sharerErr;
        } else if (sharer) {
          console.log('[DocumentDelete] storage kept — object shared with', sharer.id);
        } else {
          await deleteFromStorage(storagePath);
        }
      } catch (storageErr) {
        storageCleanupError = storageErr;
        console.warn('[DocumentDelete] storage remove failed', storageErr?.message);
      }
    }

    // Purge the local durable copy (IndexedDB + in-memory doc).
    try { await purgeAnnotationDoc(docId); }
    catch (purgeErr) { console.warn('[DocumentDelete] local purge failed', purgeErr?.message); }

    // Verify the row is gone.
    const { data: remaining, error: verifyError } = await supabase
      .from('documents')
      .select('id')
      .eq('id', docId)
      .maybeSingle();

    if (verifyError && !isSupabaseRowNotFoundError(verifyError)) {
      console.error('[DocumentDelete] verify:error', JSON.stringify({
        docId, source, error: serializeError(verifyError),
      }));
      throw verifyError;
    }

    if (remaining) {
      const blocked = new Error('Document delete did not remove the database row');
      console.error('[DocumentDelete] verify:still-present', JSON.stringify({ docId, source, remaining }));
      throw blocked;
    }

    if (storageCleanupError && requireStorageCleanup) throw storageCleanupError;

    console.log('[DocumentDelete] verify:removed', JSON.stringify({ docId, source }));
  };

  const formatFileSize = (bytes) => {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + ' ' + sizes[i];
  };

  const formatDate = (dateString) => {
    const date = new Date(dateString);
    const now = new Date();
    const diffTime = Math.abs(now - date);
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

    if (diffDays < 1) {
      const hours = Math.floor(diffTime / (1000 * 60 * 60));
      if (hours < 1) {
        const minutes = Math.floor(diffTime / (1000 * 60));
        return minutes < 1 ? 'Just now' : `${minutes} min ago`;
      }
      return `${hours} hour${hours > 1 ? 's' : ''} ago`;
    } else if (diffDays < 7) {
      return `${diffDays} day${diffDays > 1 ? 's' : ''} ago`;
    }
    return date.toLocaleDateString();
  };

  const handleSort = (key) => {
    setSortConfig(prevConfig => ({
      key,
      direction: prevConfig.key === key && prevConfig.direction === 'asc' ? 'desc' : 'asc'
    }));
  };

  const filteredDocuments = useMemo(() => {
    if (!searchQuery) return documents;
    const lq = searchQuery.toLowerCase();
    return documents.filter(doc =>
      doc.name.toLowerCase().includes(lq) ||
      (doc.name_aliases || []).some((a) => String(a).toLowerCase().includes(lq))
    );
  }, [documents, searchQuery]);

  const sortedDocuments = useMemo(() => {
    return [...filteredDocuments].sort((a, b) => {
      if (!sortConfig.key) return 0;

      let aVal = a[sortConfig.key];
      let bVal = b[sortConfig.key];

      if (sortConfig.key === 'uploadedAt') {
        aVal = new Date(aVal);
        bVal = new Date(bVal);
      }


      if (aVal < bVal) return sortConfig.direction === 'asc' ? -1 : 1;
      if (aVal > bVal) return sortConfig.direction === 'asc' ? 1 : -1;
      return 0;
    });
  }, [filteredDocuments, sortConfig]);

  const sortedProjects = useMemo(() => {
    let filtered = projects;
    if (searchQuery) {
      const lq = searchQuery.toLowerCase();
      filtered = projects.filter(p => p.name.toLowerCase().includes(lq));
    }
    // Default sort by created_at desc (Supabase uses snake_case)
    return [...filtered]
      .map(p => ({ p, ms: Date.parse(p.created_at || p.createdAt || '') || 0 }))
      .sort((a, b) => b.ms - a.ms)
      .map(x => x.p);
  }, [projects, searchQuery]);

  const sortedTemplates = useMemo(() => {
    let filtered = templates;
    if (searchQuery) {
      const lq = searchQuery.toLowerCase();
      filtered = templates.filter(t => (t.name || '').toLowerCase().includes(lq));
    }
    return [...filtered]
      .map(t => ({ t, ms: Date.parse(t.createdAt || '') || 0 }))
      .sort((a, b) => b.ms - a.ms)
      .map(x => x.t);
  }, [templates, searchQuery]);

  // Derived state for selection mode availability
  const hasItems = activeSection === 'documents'
    ? sortedDocuments.length > 0
    : activeSection === 'projects'
      ? projects.length > 0
      : templates.length > 0;

  // drive-sync-back (Nightly): open a PDF from OneDrive or Google Drive. It
  // becomes a normal Survey document (marks live in Survey, like Drawboard),
  // linked to the drive file so the viewer saves the marked-up PDF back to it.
  const [drivePickerOpen, setDrivePickerOpen] = useState(false);
  const [officeImportOpen, setOfficeImportOpen] = useState(false);
  // The project a OneDrive / SharePoint pick goes into (null: open on its own).
  const [driveTargetProject, setDriveTargetProject] = useState(null);
  const [driveConnectAsk, setDriveConnectAsk] = useState(null); // { resolve } while "Connect Google" is up
  // Kal Voe suite (KAL-594, Nightly flag 'suite'): the Project a Walkthru walk
  // is being added to. Read once, like every flag.
  const [suiteImport, setSuiteImport] = useState(null);
  const [suiteGoogleOpen, setSuiteGoogleOpen] = useState(false);
  const [suitePapers, setSuitePapers] = useState(null); // New from template: { start, names, create }
  const [suiteSend, setSuiteSend] = useState(null);
  const [walkthruTargetProject, setWalkthruTargetProject] = useState(null);
  const [suiteOn] = useState(() => { try { return isFeatureOn('suite'); } catch { return false; } });
  // KAL-1005: every way in reads the Project first (its files, their devices
  // and the Templates it uses), so the Template rule can answer and the same
  // walk or job updates what is there. src/suite/suiteArrival.js.
  const openMarks = async (documentId) => {
    const [{ openAnnotationDoc }, { openOnSourcePages }] = await Promise.all([import('./services/annotationDocSync.js'), import('./suite/sourcePages.js')]);
    return openOnSourcePages((id) => openAnnotationDoc({ documentId: id, supabase, actorUserId: user.id, enableRealtime: false, writesWhole: true }), {
      supabase, pageSizesOf: async (row) => storedPageSizes(await downloadFromStorage(row.file_path)),
    })(documentId);
  };
  // The drawing as the crew has it, with the pages they made.
  const openAsItIs = async (documentId) => {
    const { openAnnotationDoc } = await import('./services/annotationDocSync.js');
    return openAnnotationDoc({ documentId, supabase, actorUserId: user.id, enableRealtime: false });
  };
  const readArrival = async (walk, project) => {
    const { readProjectFiles, planFor, withGoneWaiting } = await import('./suite/suiteArrival.js');
    let here = project?.id || (user?.id && !user.is_anonymous)
      ? await readProjectFiles({
        supabase, projectId: project?.id, openDoc: openMarks, templates: templatesRef.current || [], loose: project?.id ? null : { userId: user.id, walk },
      })
      : { files: [], linkedTemplates: new Map() };
    let list = templatesRef.current || [];
    const unseen = [...here.linkedTemplates].filter(([rowId]) => !list.some((template) => template.supabaseId === rowId));
    if (unseen.length) {
      // A Template of this Project that is someone else's: take it the way opening its drawing does.
      const { claimDocumentTemplates } = await import('./services/sharedTemplates.js');
      await Promise.all(unseen.map(([, documentId]) => claimDocumentTemplates({ client: supabase, documentId })));
      const fresh = mapAuthoritativeTemplateRows(await refetchTemplates().catch(() => null));
      list = [...list, ...fresh.filter((template) => !list.some((known) => known.id === template.id))];
    }
    here = { ...here, ...await withGoneWaiting({ client: supabase, files: here.files, templates: list }) };
    return { walk, project, here, templates: list, plan: planFor({ walk, templates: list, here, projectId: project?.id }) };
  };
  const linkArrivalTemplate = async (template, here) => {
    const { linkDocumentTemplates } = await import('./services/sharedTemplates.js');
    const rowId = resolveSupabaseTemplateId(template);
    if (!rowId) return null;
    return async (documentId) => {
      const linked = await linkDocumentTemplates({ client: supabase, documentId, userId: user.id, templateRowIds: [rowId] });
      // Only a Template's owner can link it. The others here have it already when another drawing of this Project uses it.
      return linked || !template?.sharedFrom || Boolean(here?.linkedTemplates.has(rowId));
    };
  };
  // The photos and voice notes go to their devices, and the photos to the Project's Photos tab too (KAL-960).
  const openArrivalMedia = async (options) => {
    const [{ openDeviceMedia }, { addPhotosToProject }, { uploadSurveyMedia }] = await Promise.all([
      import('./suite/deviceMedia.js'), import('./suite/handoffPhotosRun.js'), import('./services/surveyMediaService'),
    ]);
    return openDeviceMedia({ supabase, addPhotos: addPhotosToProject, upload: uploadSurveyMedia, ...options });
  };
  // KAL-595: the Project keeps the walk, so its Walkthru tab can show it, and
  // everyone here can hear its voice notes. A failed note only hides the tab.
  const recordArrivedWalk = async (project, walkId) => {
    try {
      const { recordProjectWalk, announceProjectWalks } = await import('./suite/projectWalks.js');
      if (project?.id && walkId) {
        await recordProjectWalk(supabase, project.id, walkId);
        announceProjectWalks(project.id);
      }
    } catch (error) {
      console.warn('[suite] could not record the walk on the Project', error);
    }
  };
  const bringCommentsAlong = async (documentIds, leftIds) => {
    if (!isFeatureOn('mark-comments')) return;
    try {
      const [{ bringComments }, { newestVersionOf }] = await Promise.all([import('./suite/commentsFollow.js'), import('./suite/lateWentOn.js')]);
      await bringComments({ client: supabase, openDoc: openMarks, documentIds, leftIds, newestOf: newestVersionOf(supabase) });
    } catch (error) {
      console.error('[suite] could not bring the comments along:', error);
      showToast('The comments couldn’t come across. They are still on the old version.');
    }
  };
  const finishArrival = async ({ result, walk, template, here, isWalk, links, project, newIds, leftIds = [] }) => {
    const [{ devicesGone, markDevicesGone, marksGone, walkDrawingsGone }, { linksToKeep, saveProjectLinks }, { walkNoteOf }] = await Promise.all([import('./suite/walkSheets.js'), import('./suite/templateRule.js'), import('./suite/suiteArrival.js')]);
    saveProjectLinks(project?.id, linksToKeep(links, walk));
    if (template?.id) for (const doc of result.documents) rememberLastSurveyTemplate(doc.documentId, template.id);
    const arrived = { walk, files: here?.files || [], touchedIds: result.documents.map((doc) => doc.documentId), isWalk };
    await markDevicesGone({ ...arrived, newIds, openDoc: openMarks })
      .catch((error) => console.warn('[suite] could not say on the devices that they are gone', error));
    await bringCommentsAlong([...new Set(arrived.touchedIds)], leftIds);
    refetchDocuments?.();
    return {
      ...result,
      template: template || null,
      isWalk,
      gone: devicesGone(arrived),
      goneMarks: marksGone({ ...arrived, newIds, result }),
      ...(isWalk ? { goneDrawings: walkDrawingsGone({ ...arrived, result }) } : {}),
      closets: isWalk ? walk.extras?.closets || 0 : 0,
      note: walkNoteOf(walk),
    };
  };
  const linksByModule = (links) => [...new Set(links.map((link) => link.moduleId))].map((moduleId) => [moduleId, links.filter((link) => link.moduleId === moduleId)]);
  // A drawing new to Survey is a new document: check the plan has room for all of a job's before the first one.
  // One that came in before keeps its document, so it needs no room.
  const roomForJob = async (walk, here, { before = false } = {}) => {
    if (!user?.id || user.is_anonymous || limits.documents >= 999999) return null;
    const [{ pdfName }, { matchJobSheets }] = await Promise.all([import('./suite/walkthruHandoffRun.js'), import('./suite/jobSheets.js')]);
    const mine = (allDocuments || []).map((doc) => ({ id: doc.id, name: doc.name }));
    let adding = 0;
    for (const { walk: job, floors } of walk.parts || [walk]) {
      const names = floors.map((floor) => pdfName(job?.name, floor, floors.length));
      const known = matchJobSheets(names, mine, job?.name || '').size;
      // Here under another name: which of its drawings are new shows only once they are read.
      if (!known && here?.files?.length) return null;
      adding += names.length - known;
    }
    return jobRoomText(adding, { client: supabase, userId: user.id, tier: subscriptionTier, before });
  };
  const makeRoomForJob = async (walk, here) => {
    const text = await roomForJob(walk, here);
    if (!text) return;
    showToast(text, 'info', { duration: 10000, ...seePlansAction() });
    throw new Error(text);
  };
  const sendWalkthruWalk = async ({ walk, template, categoryFor, links = [], project = walkthruTargetProject, here = null, onStep = null }) => {
    if (!user?.id || user.is_anonymous) throw new Error('Sign in to import from Walkthru.');
    const [{ sendWalkToProject, readPdfPageSizes, downloadWalkthruMedia }, { loadPdfjs }, { bytesTaken, categoriesRenamed, deletedJobDevices, deviceHomes, openWalkSheets }, { walkMediaSaid, walkPhotos, walkVideos }, { readDrawnMarks, walkDrawnMarks }, { importReturnedMarkups }, { linkPages }, { readFormAnswers, walkFormFiller }] = await Promise.all([
      import('./suite/walkthruHandoffRun.js'),
      import('./utils/pdfWorkerConfig.js'),
      import('./suite/walkSheets.js'),
      import('./suite/handoffPhotos.js'),
      import('./suite/walkDrawnMarks.js'),
      import('./suite/jobMarkupImport.js'),
      import('./suite/pageLinks.js'),
      import('./suite/walkFormAnswers.js'),
    ]);
    await makeRoomForJob(walk, here);
    if (here) await (await import('./suite/copyNames.js')).takeCopyNames(walk, here.files, openMarks);
    // Before anything is added: a page with a redaction must not come in without it.
    const drawn = walkDrawnMarks(await readDrawnMarks(supabase, walk.walk?.id));
    const answers = await readFormAnswers(supabase, walk.walk?.id);
    await recordArrivedWalk(project, walk.walk?.id);
    const media = await openArrivalMedia({
      onStep, projectId: project?.id, jobId: walk.walk?.id, photos: walkPhotos(walk), recordings: walkVideos(walk), said: walkMediaSaid(walk), fromWalk: true, files: here?.files,
      otherJobIds: (here?.files || []).map((file) => file.plotJob?.jobId).filter(Boolean),
      read: async (path) => {
        const { data, error } = await downloadWalkthruMedia(supabase, path);
        return error ? null : data;
      },
    });
    const alreadyHere = [];
    // New drawings only: one that was here already is not "added".
    const knownIds = new Set((allDocuments || []).map((doc) => doc.id));
    let drawings = 0;
    let changed = 0;
    const newIds = new Map(); // a drawing that changed: its old document to the new one
    const sent = await sendWalkToProject({
      supabase,
      projectId: project?.id || null,
      walk,
      template,
      categoryFor,
      keepWaiting: true,
      goneCategories: here?.gone,
      unseenCategories: here?.unseen,
      deletedHere: deletedJobDevices(here?.files, walk.walk?.id, walk.walk),
      renames: here ? categoriesRenamed(here.files, walk) : null,
      homes: deviceHomes(here?.files, walk.walk?.id),
      newestOf: (id) => newIds.get(id) || id,
      taken: bytesTaken(here?.files, walk),
      place: here ? openWalkSheets({ files: here.files, copy: Boolean(walk.walk?.copiedFrom), readFile: downloadFromStorage, onReuse: (name) => { alreadyHere.push(name); onStep?.(); } }) : null,
      attachMedia: media.attach,
      drawnMarks: drawn,
      fillForm: walkFormFiller(answers),
      importMarkups: importReturnedMarkups,
      linkPages,
      plainPdf: async (bytes) => (await import('./utils/plainPdf.js')).plainPdfBytes(bytes),
      newId: () => crypto.randomUUID(),
      pageSizes: (blob) => readPdfPageSizes(blob, loadPdfjs),
      addPdfToProject: async (sentFile, _name, _floor, replaced, saved) => {
        onStep?.();
        if (replaced) await saved?.(replaced.id);
        let doc = null;
        let why = '';
        const { withFreeProjectName } = await import('./suite/projectFileName.js');
        const { fileForVersion } = await import('./suite/versionFile.js');
        const named = project && !replaced ? await withFreeProjectName(sentFile, { supabase, projectId: project.id }) : sentFile;
        const file = await fileForVersion(named, { supabase, userId: user.id, projectId: project?.id, replaced });
        const outcome = await uploadBrowserPdf(file, {
          projectId: project?.id || null, openAfterUpload: false, askDuplicates: false,
          waitForStorage: Boolean(replaced), replaceDocId: replaced?.id || null,
          onDocument: (d) => { doc = d || null; },
          onError: (text) => { why = text; },
        });
        if (why && (!doc || outcome === 'failed')) throw new Error(why);
        if (!doc || outcome === 'failed' || outcome === 'skipped') return null;
        if (!replaced && file.createdNew === false) alreadyHere.push(doc.name || file.name);
        if (replaced) { changed += 1; newIds.set(replaced.id, doc.id); }
        else if (!knownIds.has(doc.id)) drawings += 1;
        return doc;
      },
      openDoc: openMarks,
      linkTemplate: await linkArrivalTemplate(template, here),
    });
    const result = await finishArrival({ result: { ...sent, drawings, changed }, walk, template, here, isWalk: true, links, project, newIds });
    // KAL-596: the Category links the user kept go to the library, so the
    // next walk matches them on its own. The markers are already in.
    let linkOutcome = null;
    if (links.length) {
      try {
        const { saveCategoryLinks } = await import('./suite/categoryLinks.js');
        const store = suiteLibraryStore(user.id);
        if (store) {
          const libraryReady = () => Promise.race([store.ready(), new Promise((resolve) => { setTimeout(resolve, 3000); })]);
          linkOutcome = { saved: [], notSaved: [] };
          for (const [moduleId, own] of linksByModule(links)) {
            const outcome = await saveCategoryLinks({
              links: own,
              templates: templatesRef.current,
              templateId: template?.id,
              moduleId,
              linkTemplates: async (list) => {
                await libraryReady();
                return store.linkTemplates(list).templates;
              },
              libraryReady,
              saveTemplates: hubSaveTemplates,
              flushLibrary: () => store.flush(),
              entryOnServer: (id) => store.getState().serverRows.some((row) => row.id === id),
              setNodeTypeEntry: (nodeTypeId, entryId) => supabase.schema('walkthru').from('node_types')
                .update({ library_entry_id: entryId }).eq('id', nodeTypeId).select('id'),
              canSaveTemplates: planEditsTemplates(subscriptionTier),
            });
            linkOutcome.saved.push(...outcome.saved);
            linkOutcome.notSaved.push(...outcome.notSaved);
          }
        }
      } catch (error) {
        console.warn('[suite] could not save the Category links', error);
      }
    }
    return { ...result, alreadyHere, mediaOff: media.off, mediaFailed: media.failed, ...(media.photos ? { photos: media.photos } : {}), ...(linkOutcome ? { links: linkOutcome } : {}) };
  };
  // KAL-617 (Nightly 'suite'): a job file (.kvjob, from Plot before it joins
  // the shared database) into a Project. Same arrival rule as a walk; each
  // device's tag outline is looked up on its sheet (jobOutlines.js).
  const [jobTargetProject, setJobTargetProject] = useState(null);
  const openJobFile = async (file) => {
    const [{ openJobFile: open, jobToWalk, jobFileDownload, jobMediaSaid, jobPhotos, jobRecordings, splitJob }, { walkFromJobFile }] = await Promise.all([
      import('./suite/jobPackage.js'), import('./suite/walkSheets.js'),
    ]);
    const { manifest, library, zip } = await open(file);
    const walkOf = (part) => {
      const { walk, download } = walkFromJobFile(jobToWalk(part, library), part, jobFileDownload(zip));
      return {
        ...walk,
        download,
        // KAL-960: the job's photos go to the Project's Photos tab.
        photos: jobPhotos(part),
        recordings: jobRecordings(part),
        mediaSaid: jobMediaSaid(part),
        readPhoto: async (path) => (zip.file(path) ? zip.file(path).async('blob') : null),
      };
    };
    // A whole Project in one file (KAL-1001): each document comes in as its own job.
    const parts = splitJob(manifest);
    return { ...walkOf(manifest), file: file instanceof Blob ? file : new Blob([file]), ...(parts.length > 1 ? { parts: parts.map(walkOf) } : {}) };
  };
  const sendJobFile = async ({ walk, ...pick }) => {
    if (!walk.parts) return sendOneJob({ walk, ...pick });
    const { joinJobResults } = await import('./suite/jobPackage.js');
    const results = [];
    if (user?.id && !user.is_anonymous) await makeRoomForJob(walk, pick.here);
    for (const part of walk.parts) results.push(await sendOneJob({ walk: part, ...pick }));
    return { ...joinJobResults(results), alreadyHere: results.flatMap((result) => result.alreadyHere || []) };
  };
  const sendOneJob = async ({ walk, template, categoryFor, links = [], project = jobTargetProject, direct = false, here = null, onStep = null }) => {
    if (!user?.id || user.is_anonymous) throw new Error('Sign in to import a job file.');
    const [{ sendWalkToProject, readPdfPageSizes, pdfName }, { readJobOutlines }, { loadPdfjs }, { saveJobCategoryLinks }, { importReturnedMarkups }, { linkPages }, { openJobSheets, ownDocumentOf, savePlotSheetKind }, { bytesTaken, categoriesRenamed, deletedJobDevices, deviceHomes, drawingsGone, openWalkSheets }, { movePlan, openWalkPages }] = await Promise.all([
      import('./suite/walkthruHandoffRun.js'),
      import('./suite/jobOutlines.js'),
      import('./utils/pdfWorkerConfig.js'),
      import('./suite/categoryLinks.js'),
      import('./suite/jobMarkupImport.js'),
      import('./suite/pageLinks.js'),
      import('./suite/jobSheets.js'),
      import('./suite/walkSheets.js'),
      import('./suite/planMove.js'),
    ]);
    // A walk's own job file finds its drawings like the walk itself does.
    const isWalk = walk.source === 'Walkthru';
    // A job sent again (#2632): an unchanged sheet is reused, a changed one
    // becomes the new version of its earlier file, so the marks come across
    // and each device is updated by its shared id instead of a "(2)" copy.
    const findSheet = here && !isWalk ? await openJobSheets({
      supabase,
      projectId: project?.id,
      files: project ? null : here.files,
      jobId: walk.walk?.id || null,
      jobName: walk.walk?.name || '',
      sheets: walk.floors.map((floor) => ({ name: pdfName(walk.walk?.name, floor, walk.floors.length), floor })),
      sure: direct,
      readFile: downloadFromStorage,
      readMarks: async (documentId) => here.files.find((file) => file.id === documentId) || { markers: {}, markupJobs: [] },
    }) : null;
    await makeRoomForJob(walk, here);
    if (here) await (await import('./suite/copyNames.js')).takeCopyNames(walk, here.files, openMarks);
    if (isWalk) await recordArrivedWalk(project, walk.walk?.id);
    const media = await openArrivalMedia({
      onStep, projectId: project?.id, jobId: walk.walk?.id || walk.walk?.name, photos: walk.photos, recordings: walk.recordings, said: walk.mediaSaid, isWalk, files: here?.files,
      otherJobIds: project?.id ? await projectWalkIds(project.id) : [],
      read: walk.readPhoto,
    });
    // Plot's own sheet kinds, not the ones its letters mean elsewhere (B01 is a floor plan).
    const alreadyHere = [];
    const stillIn = new Set();
    const kinds = [];
    const saveKind = (documentId, floor, replacedId = null) => {
      if (walk.source === 'Plot') kinds.push(savePlotSheetKind(supabase, { documentId, replacedId, label: floor.name }).catch(() => {}));
    };
    // New drawings only: one that was here already is not "added".
    const knownIds = new Set((allDocuments || []).map((doc) => doc.id));
    let drawings = 0;
    let changed = 0;
    const newIds = new Map(); // a drawing that changed: its old document to the new one
    let takePage = null; // gives a page of a long walk file to its own sheet
    const sent = await sendWalkToProject({
      supabase,
      projectId: project?.id || null,
      walk,
      template,
      categoryFor,
      keepWaiting: true,
      goneCategories: here?.gone,
      unseenCategories: here?.unseen,
      deletedHere: deletedJobDevices(here?.files, walk.walk?.id, walk.walk),
      renames: here ? categoriesRenamed(here.files, walk) : null,
      homes: deviceHomes(here?.files, walk.walk?.id, { fromPlot: walk.source === 'Plot' }),
      newestOf: (id) => newIds.get(id) || id,
      taken: bytesTaken(here?.files, walk),
      place: here && isWalk ? openWalkSheets({ files: here.files, copy: Boolean(walk.walk?.copiedFrom), readFile: downloadFromStorage, onReuse: (name) => { alreadyHere.push(name); onStep?.(); } }) : null,
      attachMedia: media.attach,
      download: walk.download,
      importMarkups: importReturnedMarkups,
      linkPages,
      movePlan,
      newId: () => crypto.randomUUID(),
      pageSizes: (blob) => readPdfPageSizes(blob, loadPdfjs),
      outlines: (blob, nodes) => readJobOutlines(blob, nodes, loadPdfjs),
      addPdfToProject: async (sentFile, _name, floor, known, saved) => {
        onStep?.();
        let doc = null;
        let why = '';
        const own = walk.source === 'Survey' ? await ownDocumentOf({
          floor, blob: sentFile, documents: allDocuments || [], projectId: project?.id, readFile: downloadFromStorage,
        }) : null;
        if (own) return own;
        const { document: replaced, same, keepName, rename } = findSheet ? await findSheet(floor, sentFile) : { document: known };
        if (replaced) { stillIn.add(replaced.id); await saved?.(replaced.id); }
        if (same) saveKind(replaced.id, floor);
        if (rename) await updateSupabaseDocument(replaced.id, { name: replaced.name, updated_at: new Date().toISOString() });
        if (same) alreadyHere.push(replaced.name);
        if (same) return replaced;
        const { withFreeProjectName } = await import('./suite/projectFileName.js');
        // A drawing the crew gave its own name keeps it.
        const { fileForVersion } = await import('./suite/versionFile.js');
        const named = keepName ? new File([sentFile], keepName, { type: 'application/pdf' })
          : replaced || !project ? sentFile : await withFreeProjectName(sentFile, { supabase, projectId: project.id });
        const file = await fileForVersion(named, { supabase, userId: user.id, projectId: project?.id, replaced });
        const outcome = await uploadBrowserPdf(file, {
          projectId: project?.id || null, openAfterUpload: false, askDuplicates: false, waitForStorage: direct || Boolean(replaced),
          replaceDocId: replaced?.id || null,
          onDocument: (d) => { doc = d || null; },
          onError: (text) => { why = text; },
        });
        if (why && (!doc || outcome === 'failed')) throw new Error(why);
        if (!doc || outcome === 'failed' || outcome === 'skipped') return null;
        // The very same PDF is already here: that document is used, not a second copy.
        if (!replaced && file.createdNew === false) alreadyHere.push(doc.name || file.name);
        if (replaced) { changed += 1; newIds.set(replaced.id, doc.id); }
        else if (!knownIds.has(doc.id)) drawings += 1;
        saveKind(doc.id, floor, replaced?.id);
        return doc;
      },
      takePage: takePage = here && !isWalk ? openWalkPages({
        floors: walk.floors, files: here.files, openDoc: openMarks, jobId: walk.walk?.id, newestOf: (id) => newIds.get(id) || id,
        later: async (id) => (await import('./services/lateVersionNotes.js')).noteLateVersionWork(user?.id, id),
      }) : null,
      openDoc: openMarks,
      linkTemplate: await linkArrivalTemplate(template, here),
    });
    const goneDrawings = sent.skippedFloors.length ? [] : drawingsGone(here?.files, walk.walk?.id, stillIn);
    await Promise.all(kinds);
    const result = await finishArrival({ result: { ...sent, drawings, changed, goneDrawings }, walk, template, here, isWalk, links, project, newIds, leftIds: takePage?.left() });
    // The list read the last sheet before its kind was saved, and showed B01 as Geotechnical.
    if (kinds.length) window.dispatchEvent(new Event(SHEET_DETAILS_SAVED_EVENT));
    let linkOutcome = null;
    for (const [moduleId, own] of linksByModule(links)) {
      const outcome = saveJobCategoryLinks(template?.id, moduleId, own);
      linkOutcome = { saved: [...(linkOutcome?.saved || []), ...outcome.saved], notSaved: [...(linkOutcome?.notSaved || []), ...outcome.notSaved] };
    }
    rememberJobProject(project?.id, walk);
    return {
      ...result,
      source: walk.source || null,
      alreadyHere,
      mediaOff: media.off,
      mediaFailed: media.failed,
      ...(media.photos ? { photos: media.photos } : {}),
      ...(linkOutcome ? { links: linkOutcome } : {}),
    };
  };
  const projectWalkIds = async (projectId) => {
    const { data } = await supabase.from('project_walkthroughs').select('walkthrough_id').eq('project_id', projectId);
    return (data || []).map((row) => row.walkthrough_id);
  };

  // A walk or job on its way into a Project. The Template rule answers when it
  // can; else the "Add from Walkthru / a job file" dialog opens, filled in, and
  // nothing is imported until the person goes on. Null when they cancel.
  const [arrivalAsk, setArrivalAsk] = useState(null);
  // A walk or job is many uploads: New / Import says "Uploading…" from the
  // first to the last, not on and off between them. The window can stand open
  // while someone else sends the same walk, so what is here is read again first,
  // and two sends into one Project never run at the same time.
  // An older send than the one here puts devices back, so it goes on only when the person says so. Asked once for each send.
  const olderSaidRef = useRef(null);
  const olderIsFine = async (walk, files) => {
    if (olderSaidRef.current === walk) return true;
    const { olderSend, olderSendAsk } = await import('./suite/olderSend.js');
    const older = olderSend({ walk, files });
    if (older && !await askConfirm(olderSendAsk(older))) return false;
    if (older) olderSaidRef.current = walk;
    return true;
  };
  // Somebody moved some of these drawings to another Project (KAL-1055): back here, there, or as new files? `false`: neither;
  // `{ back }`: they are here again; `{ there }`: the Project that has them all.
  const askMoved = async ({ walk, project, here, there = false }) => {
    const loose = !project?.id;
    if (loose && !there) return {};
    const { movedDrawings } = await import('./suite/suiteArrival.js');
    // Offline, or with no answer, the send says what is wrong itself.
    const moved = await movedDrawings({ supabase, projectId: project?.id, userId: user && !user.is_anonymous ? user.id : null, openDoc: openMarks, walk, here }).catch(() => null);
    if (!moved) return {};
    const { movedBackAsk, movedInAsk, movedRestAsk, movedThereAsk } = await import('./suite/movedDrawings.js');
    const [home, ...more] = moved.projects;
    // Some in one Project, some in another: with no Project to send to, nobody can say where the rest goes.
    if (loose && more.length) return {};
    const toThere = loose || (there && moved.all && !more.length && Boolean(home.id));
    const ask = () => {
      if (loose) return movedRestAsk(moved);
      if (toThere) return movedThereAsk(moved, project.name);
      return home.id || more.length ? movedBackAsk(moved) : movedInAsk(moved, project.name);
    };
    const answer = await askConfirm(ask());
    if (!answer) return false;
    if (answer !== 'save') return {};
    // Before anything moves: a no here leaves every drawing where it is.
    if (!await olderIsFine(walk, [...(here?.files || []), ...moved.drawings])) return false;
    const [moves, to] = loose ? [moved.ours, home.id] : [moved.drawings, project.id];
    if ((loose || !toThere) && !await hubMoveCopyDocuments(moves, to, 'move', { tells: false })) throw new Error('The drawings could not be moved. Nothing was added.');
    return toThere ? { there: supabaseProjects?.find((row) => row.id === home.id) || home } : { back: true };
  };
  const asOneUpload = (send) => async ({ said = false, ...pick }) => {
    if (!said) {
      if (!await olderIsFine(pick.walk, pick.here?.files)) return null;
      if (!await askMoved({ ...pick, project: pick.project || walkthruTargetProject || jobTargetProject })) return null;
    }
    setActiveUploads((count) => count + 1);
    // A page closed on the way: the next open adds the rest (suite/jobsCutShort.js).
    const { holdJobWhileAdding } = await import('./suite/jobsCutShort.js');
    const coming = holdJobWhileAdding({ userId: user?.id, projectId: (pick.project || walkthruTargetProject || jobTargetProject)?.id || null, walk: pick.walk });
    try {
      const [{ bringFromArchive, keepLate, readLateFiles, refuseLocked }, { SEND_WAITS, inSendTurn }] = await Promise.all([import('./suite/suiteArrival.js'), import('./suite/sendTurn.js')]);
      const { id: projectId } = pick.project || walkthruTargetProject || jobTargetProject || {};
      const inTurn = () => inSendTurn({
        client: supabase, projectId, onWait: () => showToast(SEND_WAITS, 'info', { duration: 10000 }),
        work: async (waited) => {
          const read = { supabase, projectId, openDoc: openMarks, templates: templatesRef.current || [] };
          const late = await readLateFiles({ ...read, here: pick.here || null, again: waited });
          await refuseLocked({ supabase, projectId, userId: user?.id, walk: pick.walk, here: late });
          const kept = await keepLate({ ...read, openAsItIs, walk: pick.walk, here: late, pack: packQuietly });
          const { here, names, older } = await bringFromArchive({ ...read, userId: user?.id, walk: pick.walk, here: kept, olderSaid: olderSaidRef.current === pick.walk });
          if (older) return { older };
          const result = await send({ ...pick, here });
          return result && names.length ? { ...result, fromArchive: names } : result;
        },
      });
      const done = await inTurn();
      // What is in Archive came with a newer send: asked with nobody else's send waiting, before anything is restored.
      if (!done?.older) return done;
      return await olderIsFine(pick.walk, done.older) ? await inTurn() : null;
    } finally {
      await coming.end();
      setActiveUploads((count) => Math.max(0, count - 1));
    }
  };
  const [arrivingWords, setArrivingWords] = useState('');
  // Out of Archive with all its documents, and in the lists, before anything is added to it.
  const bringProjectBack = async (row) => {
    const { restoreProject } = await import('./services/projectArchiveService.js');
    const back = await restoreProject(row.id);
    if (!back.success) throw new Error(`“${row.name}” could not be restored. ${back.error}`);
    const latest = await refetchProjects().catch(() => null);
    return latest?.find((project) => project.id === row.id) || { ...row, name: back.renamed || row.name };
  };
  // Opened from Documents, but a Project has its drawings (KAL-1055): there, or as new files of your own? False when they cancel.
  const askJobProject = async (walk) => {
    if (!user?.id || user.is_anonymous) return null;
    const { data } = await supabase.rpc('plot_my_projects');
    const mine = (data || []).filter((row) => ['owner', 'editor'].includes(row.role));
    const { archivedProjects, projectWithJob } = await import('./suite/suiteArrival.js');
    const id = await projectWithJob({ supabase, projectIds: mine.map((row) => row.project_id), openDoc: openMarks, walk });
    const found = id && (supabaseProjects?.find((row) => row.id === id) || { id, name: mine.find((row) => row.project_id === id).name });
    if (!found) {
      const away = await archivedProjects({ supabase, userId: user.id });
      const awayId = await projectWithJob({ supabase, projectIds: away.map((row) => row.id), openDoc: openMarks, walk, inArchive: true });
      if (!awayId) return null;
      const row = away.find((one) => one.id === awayId);
      const pick = await askConfirm({
        title: 'Restore the project?',
        message: `“${row.name}” has drawings of this job, and it is in Archive. Restore it and update them there, or add this job again as new files with no project.`,
        confirmLabel: 'Add as new',
        saveLabel: 'Restore and update',
      });
      if (!pick) return false;
      return pick === 'save' ? bringProjectBack(row) : null;
    }
    const answer = await askConfirm({
      title: 'Update the drawings in the project?',
      message: `“${found.name}” already has drawings of this job. Update them there, or add this job again as new files with no project.`,
      confirmLabel: 'Add as new',
      saveLabel: 'Update them there',
    });
    if (!answer) return false;
    return answer === 'save' ? found : null;
  };
  const arrivalIn = async (walk, project) => {
    const arrival = await readArrival(walk, project);
    if (project?.id || arrival.here.files.length) {
      const moved = await askMoved({ walk, project: arrival.project, here: arrival.here, there: true });
      if (!moved) return null;
      return moved.back || moved.there ? readArrival(walk, moved.there || project) : arrival;
    }
    const home = await askJobProject(walk);
    if (home === false) return null;
    return home ? arrivalIn(walk, home) : arrival;
  };
  // With no account a job file opens on this device, as a PDF does (KAL-1074).
  const openJobOnDevice = async ({ walk, template, categoryFor, onStep = null }) => {
    const [{ putJobOnDevice }, { sendWalkToProject, readPdfPageSizes }, { readJobOutlines }, { importReturnedMarkups }, { linkPages }, { movePlan }, { deviceFiles, DEVICE_ACTOR_ID }, { openAnnotationDoc }] = await Promise.all([
      import('./suite/jobOnDevice.js'), import('./suite/walkthruHandoffRun.js'), import('./suite/jobOutlines.js'), import('./suite/jobMarkupImport.js'),
      import('./suite/pageLinks.js'), import('./suite/planMove.js'), import('./services/deviceFiles.js'), import('./services/annotationDocSync.js'),
    ]);
    const result = await putJobOnDevice({
      walk, template, categoryFor, onStep, noRoom: NO_ROOM_ON_DEVICE,
      steps: {
        sendWalkToProject, importMarkups: importReturnedMarkups, linkPages, movePlan,
        pageSizes: (blob) => readPdfPageSizes(blob, loadPdfjs), outlines: (blob, nodes) => readJobOutlines(blob, nodes, loadPdfjs),
      },
      device: {
        list: () => deviceFiles().list(),
        read: (id) => deviceFiles().read(id),
        keep: async (file) => keepFileOnDevice(file, { pageCount: await countPdfPages(new Uint8Array(await file.arrayBuffer())).catch(() => null) }),
        openDoc: (documentId) => openAnnotationDoc({ documentId, supabase: null, actorUserId: DEVICE_ACTOR_ID, enableRealtime: false }),
      },
    });
    if (template?.id) for (const doc of result.documents) rememberLastSurveyTemplate(doc.documentId, template.id);
    return result;
  };
  const arrive = async (walk, toProject) => {
    const noAccount = !user?.id || user.is_anonymous;
    // With no Template there is no Category to pick: the file opens as a
    // drawing, and its devices wait on it.
    const asDrawing = noAccount && !templates?.length;
    const arrival = await arrivalIn(walk, toProject);
    if (!arrival) return null;
    if (!await olderIsFine(walk, arrival.here.files)) return null;
    const { project } = arrival;
    const drawings = drawingCount(walk);
    let step = 0;
    const onStep = (at = null) => { if (!at) step += 1; setArrivingWords(addingWords({ step, drawings, job: Boolean(walk.download), ...at })); };
    const send = (answer) => noAccount ? openJobOnDevice({ walk, ...answer }) : asOneUpload(walk.download ? sendJobFile : sendWalkthruWalk)({ walk, project, here: arrival.here, ...(walk.download ? { direct: true } : {}), ...answer, said: true });
    const result = arrival.plan.waiting.length && !asDrawing
      ? await new Promise((resolve) => { setArrivalAsk({ ...arrival, send, resolve }); })
      : await send({ template: arrival.plan.template, categoryFor: arrival.plan.categoryFor, onStep }).finally(() => setArrivingWords(''));
    if (!result) return null;
    if (!result.documents.length) throw new Error('No PDF drawings could be imported.');
    const withDevices = new Set(walk.floors.filter((floor) => floor.nodes?.length).map((floor) => floor.id));
    if (!asDrawing) openWithSurvey(...result.documents.filter((doc) => withDevices.has(doc.floorId)).map((doc) => doc.documentId));
    const { arrivalWords } = await import('./suite/suiteArrival.js');
    const { text, tone } = arrivalWords(result, result);
    showToast(text, tone, tone === 'warn' || text.length > 90 ? { duration: 10000 } : undefined);
    // One drawing opens at once, as a PDF does with no account.
    const files = noAccount ? [...new Set(result.documents.map((doc) => doc.documentId))] : [];
    if (files.length === 1) {
      const opened = await openDeviceFile({ id: files[0] });
      if (opened) onDocumentSelect(opened);
    }
    return { ...result, project };
  };
  const closeArrivalAsk = (result = null) => {
    arrivalAsk?.resolve(result);
    setArrivalAsk(null);
  };
  const makeTemplateFromJob = async (walk) => {
    const { templateFromJob } = await import('./suite/suiteArrival.js');
    const made = templateFromJob(walk, templatesRef.current, (kind) => `${kind}_${crypto.randomUUID().slice(0, 8)}`);
    await hubSaveTemplates([...templatesRef.current, made]);
    // The saved one has its Categories' library links.
    return mapAuthoritativeTemplateRows(supabaseRowsRef.current).find((template) => template.id === made.id) || made;
  };
  const transferCategory = (marker) => {
    for (const template of templates || []) {
      for (const module of template?.modules || template?.config?.modules || []) {
        const category = (module?.categories || []).find((item) => item.id === marker.categoryId);
        if (!category) continue;
        const type = (category.types || []).find((item) => item.libraryEntryId
          && item.libraryEntryId === marker.libraryTypeEntryId);
        return { categoryName: category.name, typeName: type?.name, categoryEntryId: category.libraryEntryId };
      }
    }
    return null;
  };

  // What the field changed in a Plot job's Sheets, or null when none of these documents came from Plot.
  const makePlotReturn = async (project, { file = null, documentId }) => {
    const [ret, { readPdfPageSizes }, { readSurveyMedia }] = await Promise.all([
      import('./suite/plotReturn.js'),
      import('./suite/walkthruHandoffRun.js'),
      import('./services/surveyMediaService.js'),
    ]);
    const left = []; // what stays in Survey, told in one message
    const photos = { readMedia: readSurveyMedia, onMediaLeftOut: (sentence) => left.push(sentence) };
    const readPageSizes = (pdf) => readPdfPageSizes(pdf, loadPdfjs);
    const picked = file ? await (await import('./suite/jobPackage.js')).openJobFile(file) : null;
    const openDoc = openMarks;
    const documents = await ret.readReturnDocuments({ client: supabase, projectId: project?.id || null, documentId, openDoc, templates });
    const made = picked ? await ret.plotReturnFromFile({ ...picked, size: file.size, documents, libraryOf: transferCategory, templates, readPageSizes, openDoc, ...photos })
      : await ret.buildPlotReturn({
      client: supabase, projectId: project?.id || null, documents, whole: !documentId, libraryOf: transferCategory, templates, openDoc, ...photos,
      pageSizesOf: async (doc) => {
        const pdf = await downloadFromStorage(doc.filePath);
        if (!pdf) throw new Error(`Could not download ${doc.name}.`);
        return readPageSizes(pdf);
      },
    });
    if (made) left.push(await commentsStay(documents.map((doc) => doc.documentId || doc.id)));
    if (left.some(Boolean)) showToast(left.filter(Boolean).join(' '), 'warn');
    return made;
  };
  // Comments are between the people here, so a send leaves them and says so (KAL-1055).
  const commentsStay = async (documentIds) => {
    if (!isFeatureOn('mark-comments') || !user?.id) return '';
    const { commentsStayWords } = await import('./suite/commentsFollow.js');
    return commentsStayWords(supabase, documentIds.filter(Boolean));
  };

  const transferSending = useRef(false);
  // With no project the document goes on its own (standalone, KAL-1001).
  const sendProjectTransfer = async (project, targetApp, { originalFile = null, documentId = null, standalone = false, inWindow = false, makeProject = null } = {}) => {
    if ((!project?.id && !makeProject && !(standalone && documentId)) || !user?.id || transferSending.current) return null;
    transferSending.current = true;
    const app = targetApp === 'plot' ? 'Plot' : 'Walkthru';
    // The Send window says "Sending…" itself, and shows what went wrong.
    // One message: what came of it takes its place.
    const id = 'suite-send';
    const say = (message, type, options) => { dismissToast(id); showToast(message, type, { ...options, id }); };
    if (!inWindow) say(`Preparing the project for ${app}…`, 'info', { duration: 0 });
    // Survey stays open: the other app opens in a new tab (#2484). The tab is
    // opened now, inside the click, so the upload's wait can't get it blocked.
    try {
      await sendToSuiteApp({
        browser: window,
        kind: isElectronApp() ? 'desktop' : isNativeApp() ? 'phone' : 'web',
        appName: app,
        notify: (message, options) => say(message, 'success', options),
        upload: async () => buildAndUploadTransfer(project || await makeProject?.() || null, targetApp, { originalFile, documentId, standalone }),
      });
      return { done: true };
    } catch (error) {
      // Part of the send is loaded on first use; offline that load failed with
      // the file's web address in the message (#2533).
      const partMissing = isModuleLoadFailure(error);
      const offline = partMissing
        ? !(await canReachServer(import.meta.env.VITE_SUPABASE_URL))
        : isNetworkFailure(error);
      const problem = offline ? `You're offline. Sending to ${app} needs a connection.`
        : partMissing ? 'Part of Survey could not load. Reload the page and try again.'
        : failureWords(`Could not send the project to ${app}`, error);
      if (!inWindow) say(problem, 'error');
      return { problem };
    } finally {
      transferSending.current = false;
    }
  };
  // The job file itself (.kvjob): what a send uploads and what "Save a copy of
  // this document" saves. readDocument answers for one document (its PDF, marks, survey
  // items and page places); the default reads the stored copy.
  const packJobFile = async ({ project, documents: rows, readDocument = null, onPacked, appName = 'the job file', quiet = false }) => {
    const [{ exportSurveyJob }, { checklistLabelsFrom }, { readSurveyMedia }, { openAnnotationDoc }, { readPdfPageSizes }, { SUITE_PAGE_LOCATIONS_META_KEY }, { shownForExport }, { markersWithWaitingMedia }, { templateVersions }, { ownPagesWords, namesInWalk, pagesAreFromOutside, sentPagesValue }, { earlierVersions }] = await Promise.all([
      import('./suite/surveyJobExport.js'),
      import('./suite/jobReturn.js'),
      import('./services/surveyMediaService.js'),
      import('./services/annotationDocSync.js'),
      import('./suite/walkthruHandoffRun.js'),
      import('./suite/walkthruHandoff.js'),
      import('./home/projectExportRun.js'),
      import('./services/waitingMarkerMedia.js'),
      import('./suite/goneCategories.js'),
      import('./suite/sourcePages.js'),
      import('./suite/earlierVersions.js'),
    ]);
    const waiting = new Map(); // photos and recordings not sent yet, by path
    const [{ PAGE_RECORDS_META_KEY }, { MEASURE_SCALES_META_KEY }, { LAYERS_META_KEY }, { EMBEDDED_IMPORT_MARKER_KEY }] = await Promise.all([import('./utils/pageRecords.js'), import('./utils/measure/measureScale.js'), import('./utils/layers.js'), import('./utils/embeddedImportGate.js')]);
    const stayed = []; // what is on pages the crew made in a drawing another app sent
    // Its own pages, when they are not the ones on screen: the app it came from knows only those.
    const openAsItCame = async (id) => {
      const handle = await openMarks(id);
      if (handle.ownPages && pagesAreFromOutside(handle)) return handle;
      await handle.destroy?.();
      return null;
    };
    const readStored = async (given, asItCame = null) => {
      let row = given;
      if (!row.file_path) {
        const { data, error } = await supabase.from('documents').select('id,name,file_path,content_sha256').eq('id', given.id).single();
        if (error) throw error;
        row = data;
      }
      const pdf = await downloadFromStorage(row.file_path);
      if (!pdf) throw new Error(`Could not download ${row.name}.`);
      const own = asItCame || await openAsItCame(row.id);
      const handle = own || await openAnnotationDoc({ documentId: row.id, supabase, actorUserId: user.id, enableRealtime: false });
      if (own) stayed.push({ ownPages: own.ownPages() });
      try {
        return {
          ...(await shownForExport(handle, pdf)),
          sentPages: own || !row.content_sha256 ? undefined : sentPagesValue(handle.getMeta(PAGE_RECORDS_META_KEY), row.content_sha256),
          markers: handle.getSurveyMarkers(), pageLocations: handle.getMeta(SUITE_PAGE_LOCATIONS_META_KEY),
          measureScales: handle.getMeta(MEASURE_SCALES_META_KEY), layers: handle.getMeta(LAYERS_META_KEY), versions: templateVersions(handle, templates),
          inWalk: namesInWalk((key) => handle.getMeta(key)),
          native: {
            annotationsByPage: handle.getByPage(), surveyMarkers: handle.getSurveyMarkers(),
            importMarker: handle.getMeta(EMBEDDED_IMPORT_MARKER_KEY) || null, deletedPdfAnnotations: handle.getDeletedPdfAnnotations(),
          },
        };
      } finally {
        await handle.destroy?.();
      }
    };
    const earlier = user?.id && !quiet ? await earlierVersions(supabase, rows.map((row) => row.id)).catch(() => new Map()) : new Map();
    const blob = await exportSurveyJob({
      project, documents: rows, categoryOf: transferCategory,
      pageSizes: (pdf) => readPdfPageSizes(pdf, loadPdfjs),
      checklistLabelOf: checklistLabelsFrom(templates),
      readMedia: (ref) => (quiet ? null : waiting.get(ref.path) || readSurveyMedia(ref)),
      onMediaLeftOut: (sentence) => { if (!quiet) showToast(sentence, 'warn'); },
      onPacked,
      readDocument: async (row) => {
        const asItCame = readDocument && user?.id && !user.is_anonymous ? await openAsItCame(row.id).catch(() => null) : null;
        const doc = asItCame ? await readStored(row, asItCame) : await (readDocument || readStored)(row);
        const { markers, blobs } = await markersWithWaitingMedia(row.id, doc.markers, user?.id);
        blobs.forEach((blob, path) => waiting.set(path, blob));
        return { ...doc, markers, earlierIds: earlier.get(row.id) };
      },
    });
    if (!quiet) {
      const left = [ownPagesWords(stayed, appName), await commentsStay(rows.map((row) => row.id))].filter(Boolean).join(' ');
      if (left) showToast(left, 'warn');
    }
    return blob;
  };
  // What would be in a job file of these drawings, with no file to keep.
  const packQuietly = async (project, documents) => {
    let packed = null;
    await packJobFile({ project, documents, quiet: true, onPacked: (made) => { packed = made; } });
    return packed;
  };
  // A job that starts here keeps what went, so Plot's sheets take these drawings' place (KAL-1055).
  const keepWhatWent = async (packed) => {
    try {
      const { drawingShas, rememberSurveyJob } = await import('./suite/sentJob.js');
      const ids = [...new Set(packed.manifest.pages.map(({ pageId }) => pageId.slice(0, pageId.lastIndexOf(':'))))];
      const shas = await drawingShas(supabase, ids);
      await rememberSurveyJob({ packed, shaOf: (id) => shas.get(id), openDoc: openAsItIs });
    } catch (error) {
      console.warn('[suite] could not keep what went', error);
    }
  };
  const buildAndUploadTransfer = async (project, targetApp, { originalFile, documentId, standalone }) => {
    let sourceId = documentId;
    let job = project;
    let blob = targetApp === 'plot' && !standalone
      ? await makePlotReturn(project, { file: originalFile, documentId }) : null;
    const fieldChanges = Boolean(blob);
    let packed = null;
    if (!fieldChanges) {
      const { everyRow } = await import('../supabase/functions/_shared/suite/everyRow.js');
      const { data: rows, error } = await everyRow(() => {
        let query = supabase.from('documents').select('id,name,file_path,content_sha256')
          .eq('archived', false).order('name');
        if (!documentId) query = query.eq('project_id', project.id).is('user_archived_at', null);
        return documentId ? query.eq('id', documentId) : query.is('superseded_by', null);
      });
      if (error) throw error;
      if (rows?.length === 1) sourceId = rows[0].id;
      job = project || { id: documentId, name: String(rows?.[0]?.name || '').replace(/\.pdf$/i, '') };
      blob = await packJobFile({ project: job, documents: rows || [], appName: targetApp === 'plot' ? 'Plot' : 'Walkthru', onPacked: (made) => { packed = made; } });
      if (targetApp === 'plot' && standalone) {
        const { withFieldChanges } = await import('./suite/plotReturn.js');
        blob = await withFieldChanges(blob, await makePlotReturn(project, { documentId }));
      }
    }
    const transfer = await uploadSuiteTransfer({
      client: supabase, projectId: project?.id || null, targetApp, title: job.name, blob, channel: releaseChannel(),
      metadata: { mode: fieldChanges ? 'field-changes' : 'import', ...(sourceId && !fieldChanges ? { sourceId } : {}) },
    });
    if (packed) await keepWhatWent(packed);
    return transfer;
  };
  // Share > Save a copy of this document (.kvjob): the open document as one job file, the
  // same package a send uploads, saved on this computer. `open` is the
  // document as the viewer has it, so it works with no account and no internet.
  const jobFileMaking = useRef(false);
  const downloadJobFile = async (open) => {
    if (!open || jobFileMaking.current) return;
    jobFileMaking.current = true;
    const fileName = `${String(open.name || 'document').replace(/\.pdf$/i, '') || 'document'}.kvjob`;
    const making = showToast(`Making ${fileName}…`, 'info', { duration: 0 });
    try {
      const project = supabaseProjects?.find((row) => row.id === open.projectId) || { id: open.id, name: String(open.name || '').replace(/\.pdf$/i, '') };
      let fromPlot = false;
      const readDocument = open.read && (async () => {
        const read = await open.read();
        fromPlot = Object.values(read.markers || {}).some((marker) => marker?.suiteOrigin?.pageId);
        return read;
      });
      let packed = null;
      const pack = await packJobFile({ project, documents: [{ id: open.id, name: open.name }], readDocument, onPacked: (made) => { packed = made; } });
      // A drawing Plot sent also holds what changed on it, for Plot's Import
      // field changes. That is read from the account's copy.
      const signedIn = Boolean(user?.id) && !user.is_anonymous;
      const { withFieldChanges } = await import('./suite/plotReturn.js');
      let noChanges = signedIn ? '' : 'you are not signed in';
      const changes = signedIn ? await makePlotReturn(open.projectId ? { id: open.projectId } : null, { documentId: open.id }).catch((error) => {
        console.warn('[JobFile] field changes left out', error);
        noChanges = isNetworkFailure(error) ? "you're offline" : 'they could not be read';
        return null;
      }) : null;
      const blob = await withFieldChanges(pack, changes);
      const { deliverGeneratedFile } = await import('./utils/xfdfExport/deliverFile.js');
      const saved = await deliverGeneratedFile({
        data: await blob.arrayBuffer(), fileName, mimeType: 'application/zip', title: 'Save a copy of this document', filterName: 'Job files', extensions: ['kvjob'],
      });
      dismissToast(making);
      if (!saved?.canceled && signedIn) await keepWhatWent(packed);
      if (!saved?.canceled && fromPlot && noChanges) {
        showToast(`Saved ${fileName}, without the changes for Plot: ${noChanges}.`, 'warn', { duration: 10000 });
      } else if (!saved?.canceled) showToast(`Saved ${fileName}`, 'success');
    } catch (error) {
      dismissToast(making);
      console.error('[JobFile] download failed', error);
      showToast(isModuleLoadFailure(error) ? exportFailureMessage(error)
        : failureWords('Couldn’t save a copy', error), 'error');
    } finally {
      jobFileMaking.current = false;
    }
  };
  const sendDocumentTransfer = async (document, app) => {
    if (!document?.id || !user?.id || user.is_anonymous) return;
    const { data, error } = await supabase.rpc('plot_my_projects');
    if (error) {
      showToast(failureWords('Could not load your projects', error), 'error');
      return;
    }
    const choices = (data || []).filter((row) => ['owner', 'editor'].includes(row.role))
      .map((row) => ({ id: row.project_id, name: row.name }));
    const own = choices.some((choice) => choice.id === document.project_id) ? document.project_id : '';
    setSuiteSend({ document, app, choices, projectId: own });
  };
  // Send in the Send window. A new project is made as part of the send, so the
  // other app's tab still opens inside the click.
  const suiteSendShown = useRef(null);
  suiteSendShown.current = suiteSend;
  const sendFromWindow = async ({ projectId = null, newName = '', whole = false }) => {
    const sent = suiteSend;
    let project = sent.choices.find((choice) => choice.id === projectId) || null;
    if (!project && projectId) project = supabaseProjects?.find((row) => row.id === projectId) || null;
    let made = null;
    let makeProject = null;
    if (!project && newName) {
      const name = cleanProjectName(newName);
      const check = canCreateProject(myRowCount(supabaseProjects));
      const refused = projectNameProblem(name) || (check.allowed ? null : check.reason)
        || (hasNameConflict([...(supabaseProjects || []), ...sent.choices], name, { getName: (row) => cleanProjectName(row?.name) }) ? PROJECT_NAME_TAKEN : null);
      if (refused) return { problem: refused };
      makeProject = async () => {
        const row = await createSupabaseProject({ id: crypto.randomUUID(), name });
        made = { id: row.id, name: row.name };
        return row;
      };
    }
    const result = await sendProjectTransfer(project, sent.app, {
      documentId: whole ? null : sent.document.id, standalone: !whole && projectId !== sent.projectId, inWindow: true, makeProject,
    });
    // The window was closed while it ran: a toast says what went wrong instead.
    if (result?.problem && suiteSendShown.current !== sent) showToast(result.problem, 'error');
    return { ...(result || { problem: 'Another send is still running. Try again in a moment.' }), project: made };
  };

  const sendBackToPlot = (project) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.kvjob,application/zip';
    input.onchange = () => {
      if (input.files?.[0]) void sendProjectTransfer(project, 'plot', { originalFile: input.files[0] });
    };
    input.click();
  };

  // Where a transfer's document shows: in its Project, or in Documents when it came on its own.
  const showImported = (project, documentId) => {
    openWithSurvey(documentId);
    if (project) requestItemLink({ projectId: project.id, list: 'files', docId: documentId });
    setActiveSection(project ? 'projects' : 'documents');
    // A drawing left open last time comes back in front of Home (KAL-1046).
    onBack?.();
  };
  const SHARED_JOB_FAILED = 'shared-job-failed';
  const receivedTransfer = useRef(null);
  const arrivalWantsPlan = useRef(false);
  const [transferRetry, setTransferRetry] = useState(0);
  useEffect(() => {
    if (!supabase || !user?.id || user.is_anonymous || projectsInitialLoading || templatesInitialLoading) return;
    const link = readSuiteTransferLink(window.location.href);
    if (!link || receivedTransfer.current === link.transferId) return;
    receivedTransfer.current = link.transferId;
    const project = supabaseProjects?.find((row) => row.id === link.projectId) || null;
    if (link.projectId && !project) {
      // Its own owner may have put the Project in Archive since the job was sent (KAL-1055).
      void (async () => {
        const { archivedProjects } = await import('./suite/suiteArrival.js');
        const [row] = await archivedProjects({ supabase, userId: user.id, id: link.projectId });
        if (!row) {
          showToast('You do not have access to this transfer’s project.', 'error');
          return;
        }
        const yes = await askConfirm({
          title: 'Restore the project?',
          message: `This job was sent to “${row.name}”, which is in Archive. Restore it to add the job there.`,
          confirmLabel: 'Restore and add',
        });
        if (!yes) {
          clearSuiteTransferLink(window, link);
          showToast('Nothing was added. Send it again to add it.', 'info');
          return;
        }
        await bringProjectBack(row);
        receivedTransfer.current = null;
        setTransferRetry((attempt) => attempt + 1);
      })().catch((error) => {
        receivedTransfer.current = null;
        showToast(failureWords('Could not import the shared job.', error), 'error');
      });
      return;
    }
    const open = (documentId, into = project) => {
      clearSuiteTransferLink(window, link);
      showImported(into, documentId);
    };
    const prior = findImportedTransfer({ ...link, userId: user.id });
    if (prior) {
      open(prior.documentId);
      return;
    }
    // It also tries again by itself once the lists load again (the signal is back): the last failure is over then.
    dismissToast(SHARED_JOB_FAILED);
    const importing = showToast('Importing the shared job…', 'info', { duration: 0 });
    const receive = async () => {
      const { bytes, transfer } = await downloadSuiteTransfer({ client: supabase, ...link });
      arrivalWantsPlan.current = false;
      const job = await openJobFile(bytes);
      dismissToast(importing); // what comes next has its own window
      const result = await arrive(job, project);
      if (!result) {
        // See plans was pressed: the link stays in the address, so the job is asked about again on the way back from checkout (KAL-1046).
        if (arrivalWantsPlan.current) {
          showToast('Nothing was added yet. Once you have a plan, this job opens again.', 'info', { duration: 10000 });
          return;
        }
        clearSuiteTransferLink(window, link);
        showToast('Nothing was added. Send it again to add it.', 'info');
        return;
      }
      const { arrivalDocument } = await import('./suite/suiteArrival.js');
      const documentId = arrivalDocument(result);
      rememberImportedTransfer({ ...link, userId: user.id, sourceApp: transfer.sourceApp, documentId });
      open(documentId, result.project);
    };
    receive().catch((error) => {
      dismissToast(importing);
      if (receivedTransfer.current !== link.transferId) return;
      receivedTransfer.current = null;
      showToast(failureWords('Could not import the shared job.', error), 'error', {
        id: SHARED_JOB_FAILED,
        action: { label: 'Try again', onClick: () => setTransferRetry((attempt) => attempt + 1) },
      });
    }).finally(() => dismissToast(importing));
    // Wait for the signed-in project and template lists before consuming the link.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, projectsInitialLoading, templatesInitialLoading, supabaseProjects, transferRetry]);

  // A job or walk whose page was closed while it was being added: the rest goes in now.
  const cutJobsFor = useRef(null);
  useEffect(() => {
    if (!supabase || !user?.id || user.is_anonymous || projectsInitialLoading || templatesInitialLoading || cutJobsFor.current === user.id) return;
    if (readSuiteTransferLink(window.location.href)) return; // the link adds its own job first
    cutJobsFor.current = user.id;
    void (async () => {
      const { takeCutJob } = await import('./suite/jobsCutShort.js');
      const cut = await takeCutJob(user.id);
      if (!cut) return;
      const words = `“${cut.name || 'A job'}” was not all added, because Survey was closed.`;
      const project = supabaseProjects?.find((row) => row.id === cut.projectId) || null;
      try {
        if (!cut.again || (cut.projectId && !project)) {
          showToast(`${words} Add it again to get the rest.`, 'info', { duration: 10000 });
          return;
        }
        const walk = cut.walkId ? await readWalkthruWalk(supabase, cut.walkId) : await openJobFile(cut.file);
        const [{ olderSend }, { here }] = await Promise.all([import('./suite/olderSend.js'), readArrival(walk, project)]);
        if (olderSend({ walk, files: here.files })) return; // a newer one came in since
        const adding = showToast(`${words} Adding the rest…`, 'info', { duration: 0 });
        try { await arrive({ ...walk, cutTries: cut.tries }, project); } finally { dismissToast(adding); }
      } catch (error) {
        showToast(failureWords(`${words} The rest could not be added.`, error), 'error');
      } finally { await cut.done(); }
    })().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, projectsInitialLoading, templatesInitialLoading, supabaseProjects]);

  // KAL-596 / suite spec: "Add Intercom to this Module" in the hand-off. A new
  // empty Category with exactly the Walkthru name, saved like any template
  // edit (which also links it to the library).
  const addWalkCategoryToModule = async ({ template, moduleId, name, checklist = [] }) => {
    const [{ withCategoryAdded }, { checklistItems }] = await Promise.all([import('./suite/categoryLinks.js'), import('./suite/typicalChecklists.js')]);
    const newId = (kind) => `${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const next = withCategoryAdded(templatesRef.current, template?.id, moduleId, name, newId('cat'), checklistItems(checklist, () => newId('item')));
    if (!next) return null;
    try {
      await hubSaveTemplates(next.templates);
    } catch {
      throw new Error(`Couldn’t add ${name} to the template. Templates can be changed on a Pro plan, and only by their owner or an editor.`);
    }
    return next.categoryId;
  };
  const canImportOffice = Boolean(user?.id && !user.is_anonymous);
  const canOpenFromDrive = Boolean(user) && isFeatureOn('drive-sync-back');
  const chooseLinkedPdf = (project = null) => {
    setDriveTargetProject(project);
    setDrivePickerOpen(true);
  };
  const chooseOfficeImport = (project = null) => {
    setDriveTargetProject(project);
    setOfficeImportOpen(true);
  };
  const importOfficeFile = async (item) => {
    // A sign-in that ended or a lost connection is told by the calls below.
    await ensureFreshToken?.();
    await addDriveCopy(await openOfficeDriveFile(graphClient, item), driveTargetProject);
  };
  const addDriveCopy = async (file, project) => {
    const projectId = project?.id;
    const outcome = await uploadBrowserPdf(file, {
      projectId: isUploadableProjectId(projectId) ? projectId : null,
      openAfterUpload: !project,
      waitForStorage: true,
      askDuplicates: false,
    });
    if (outcome === 'failed' || outcome === 'skipped') throw new Error('Survey could not add this document.');
    showToast(`Imported ${file.name}.`, 'success');
  };
  const openFromDrive = async (picked, { project = null, onNotConnected = null, onError = null } = {}) => {
    // Already in Survey and linked to this file: open that document, never a copy.
    if (!project) {
      const existing = await findLinkedDocument(picked, { call: driveCall });
      if (existing) {
        await handleDocumentClick(existing);
        showToast(`Opened ${existing.name}. It's already in Survey and saves back to ${drivePlace(picked || {})}.`, 'success');
        return true;
      }
    }
    const got = await fetchDrivePdf(picked);
    if (got.error && onNotConnected && (got.code === 'not_connected' || got.code === 'reconnect')) { onNotConnected(got); return false; }
    if (got.error) {
      if (onError) onError(got.error);
      else showToast(got.error, 'warn');
      return false;
    }
    const place = drivePlace(got);
    let documentId = null;
    const outcome = await uploadBrowserPdf(got.file, {
      // Into a project (Drawboard Projects' "New drawing > OneDrive"): added
      // to the project's files, not opened.
      projectId: project?.id || null,
      openAfterUpload: !project,
      askDuplicates: false,
      onDocument: (doc) => { documentId = doc?.id || null; },
      onError,
      waitForStorage: Boolean(onError),
    });
    if (!documentId || outcome === 'failed' || outcome === 'skipped') return false;
    // Saving back to the drive file is still beta (KAL-916): on stable the
    // file comes in as a plain copy, as OneDrive / SharePoint imports do.
    if (!isFeatureOn('drive-sync-back')) {
      showToast(project
        ? `${got.file.name} added to ${project.name || 'the project'} from ${place}.`
        : `${got.file.name} opened from ${place}.`, 'success');
      return true;
    }
    const linked = await driveCall('driveLink', {
      documentId, driveId: got.driveId, itemId: got.itemId, eTag: got.eTag,
      ...(got.cTag ? { cTag: got.cTag } : {}),
      ...(got.provider === 'google' ? { provider: 'google' } : {}),
    });
    if (linked?.error) {
      showToast(`It opened, but won’t save back to ${place}: ${linked.error}`, 'warn');
    } else {
      announceDriveLinkChanged(documentId);
      showToast(project
        ? `${got.file.name} added to ${project.name || 'the project'} from ${place}. Marks save back to it.`
        : `${got.file.name} opened from ${place}. Your marks save back to it.`, 'success');
    }
    return true;
  };
  // KAL-703 (Nightly 'onedrive-file-handler'): "Open in Survey" on a PDF in
  // OneDrive or SharePoint on the web lands here through
  // api/onedrive-open.mjs. Once signed in, the file opens like one picked in
  // Survey (linked, so marks save back). With no Microsoft connection yet,
  // the OneDrive picker opens on its Connect step.
  const fileHandlerOpenedRef = useRef(false);
  useEffect(() => {
    if (fileHandlerOpenedRef.current || !user?.id || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const driveId = params.get('open-onedrive');
    const itemId = params.get('item');
    const failed = params.has('open-onedrive-error');
    if (!driveId && !failed) return;
    if (!isFeatureOn('onedrive-file-handler')) return;
    fileHandlerOpenedRef.current = true;
    for (const key of ['open-onedrive', 'item', 'open-onedrive-error']) params.delete(key);
    const rest = params.toString();
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${rest ? `?${rest}` : ''}${window.location.hash}`);
    if (failed || !driveId || !itemId) {
      showToast('OneDrive did not say which file to open. Open it from Survey instead.', 'warn');
      return;
    }
    openFromDrive({ driveId, itemId }, {
      onNotConnected: () => {
        showToast('Connect your Microsoft account, then open the file again.', 'warn');
        setDriveTargetProject(null);
        setDrivePickerOpen(true);
      },
    }).catch(() => showToast('That OneDrive file could not be opened.', 'warn'));
    // Once per page: the address is cleared above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);
  // No Google sign-in yet: ask in a dialog the person can see (a Connect
  // button, and a box for the code from a sign-in finished elsewhere).
  const askGoogleConnect = () => new Promise((resolve) => setDriveConnectAsk({ resolve }));
  const answerGoogleConnect = (answer) => {
    driveConnectAsk?.resolve(answer);
    setDriveConnectAsk(null);
  };
  const openFromGoogleDrive = async (project = null) => {
    setSuiteGoogleOpen(true);
    try {
      const picked = await chooseGoogleDrivePdf({ connect: askGoogleConnect });
      if (!picked) return false;
      if (picked.error) throw new Error(picked.error);
      if (picked.file) { await addDriveCopy(picked.file, project); return true; }
      let failure;
      const opened = await openFromDrive(picked, { project, onError: (message) => { failure = message; } });
      if (!opened) throw new Error(failure || 'Survey could not import this Google Drive file.');
      return true;
    } finally {
      setSuiteGoogleOpen(false);
    }
  };

  const loadSuiteDrives = useCallback(async () => {
    const status = await driveCall('status');
    if (status?.error) return null;
    return {
      ...status,
      microsoft: { connected: Boolean(status?.microsoft?.connected || (isMSAuthenticated && !msNeedsReconnect)) },
    };
  }, [isMSAuthenticated, msNeedsReconnect]);

  const suiteProjectId = suiteImport?.project?.id;
  // Walkthru and Plot stand in New / Import only when this account has work
  // there (KAL-1067).
  const otherAppWork = useOtherAppWork({
    client: supabase, userId: canImportOffice ? user.id : null, open: Boolean(suiteImport) && !suiteImport.storageOnly,
  });
  // A paper made in New / Import: opened from Documents, added to the list
  // from a Project. Its names steer clear of the ones already there.
  const newPaperNames = suiteImport?.names
    || documents.filter((doc) => doc.project_id === suiteProjectId).map((doc) => doc.name);
  const newPaperFor = (project) => (file, { open = true } = {}) => handleDroppedFiles([file], project
    ? { projectId: project.id, projectName: project.name, newDocument: true }
    : { projectId: null, open, newDocument: true });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const plotInboxes = useMemo(() => new Map(), [user?.id]);
  // One app's files, when its tab in New / Import shows (#2480).
  const loadSuiteAccount = useCallback(async (app, onRows) => {
    if (app !== 'Plot') {
      const [walks, { nameWalkProjects }] = await Promise.all([listWalkthruWalks(supabase), import('./suite/projectWalks.js')]);
      return { rows: await nameWalkProjects(supabase, walks, supabaseProjects) };
    }
    const shared = (supabaseProjects || []).filter((project) => isUploadableProjectId(project.id)
      && (!suiteProjectId || project.id === suiteProjectId));
    return listPlotImports(supabase, shared, suiteProjectId, { onRows, inboxes: plotInboxes });
  }, [supabaseProjects, suiteProjectId, plotInboxes]);

  const importSuiteWalk = async (row, project = suiteImport?.project) => Boolean(await arrive(await readWalkthruWalk(supabase, row.id), project));

  const importSuiteJob = async (file, project) => arrive(await openJobFile(file), project || null);

  const importSuiteLink = async (link, target = suiteImport?.project) => {
    if (target && link.projectId && target.id !== link.projectId) {
      throw new Error('This transfer belongs to a different project. Open it from Documents.');
    }
    // A document sent on its own goes where the window was opened: a Project, or none.
    const project = link.projectId ? supabaseProjects?.find((row) => row.id === link.projectId) : target || null;
    if (link.projectId && !project) throw new Error('You do not have access to this transfer’s project.');
    const prior = findImportedTransfer({ projectId: link.projectId, transferId: link.transferId, userId: user.id });
    if (prior && documents.some((doc) => doc.id === prior.documentId)) {
      showImported(project, prior.documentId);
      return true;
    }
    const { bytes, transfer } = await downloadSuiteTransfer({ client: supabase, projectId: link.projectId, transferId: link.transferId });
    const result = await importSuiteJob(bytes, project);
    if (!result) return false;
    rememberImportedTransfer({ projectId: link.projectId, transferId: link.transferId, userId: user.id, sourceApp: transfer.sourceApp, documentId: result.documents[0].documentId });
    return true;
  };

  const importSuitePlot = async (row) => {
    const project = supabaseProjects?.find((entry) => entry.id === row.projectId);
    if (!project) throw new Error('You do not have access to this Plot job’s project.');
    if (row.transferId) return importSuiteLink(row, project);
    const [{ readPlotJobDrawing }, bytes] = await Promise.all([
      import('./suite/plotJobPdfs.js'),
      downloadPlotJob(supabase, row.jobId),
    ]);
    const drawing = await readPlotJobDrawing(bytes, row.fileName || row.name);
    if (drawing.packageBytes) return Boolean(await importSuiteJob(drawing.packageBytes, project));
    let added = 0;
    let failure;
    for (const file of drawing.files) {
      const outcome = await uploadBrowserPdf(file, {
        projectId: project.id, openAfterUpload: false, askDuplicates: false, waitForStorage: true,
        onError: (message) => { failure = message; },
      });
      if (outcome === 'added' || outcome === 'existing') added += 1;
    }
    if (!added) throw new Error(failure || 'Survey could not import the Plot PDFs.');
    const skipped = drawing.files.length - added;
    showToast(`${addedToProjectMessage(added, project.name)}${skipped ? `. ${skipped} could not be imported.` : ''}`, skipped ? 'warn' : 'success');
  };

  const importSuiteLocal = async (file) => {
    const project = suiteImport.project;
    if (/\.kvjob$/i.test(file.name)) {
      return Boolean(await importSuiteJob(file, project));
    }
    let failure;
    const result = await handleDroppedFiles([file], {
      projectId: project?.id, projectName: project?.name, open: !project,
      onError: (message) => { failure = message; },
    });
    if (result.added || result.opened) return true;
    if (result.cancelled && !failure) return false;
    throw new Error(failure || 'Survey could not import this file. Try again.');
  };

  // device-files (Nightly): with no account, a PDF opens and stays on this
  // device (Drawboard's "Temporary" files; home/deviceFileActions.js).
  // filePath: the desktop app's picked file, so the viewer can save back to
  // it and notice changes made there (services/localFileLink.js).
  // A damaged or empty PDF is refused with its reason, as it is for somebody
  // signed in, instead of leaving a row and a tab that can't open. One with a
  // password is kept: the viewer asks for it.
  // Answers true (kept), 'refused' (said why), or false (nothing kept).
  const openOnDevice = async (file, { open = true, filePath = null, report = (message) => showToast(message, 'error') } = {}) => {
    const bytes = await readBlobAsArrayBuffer(file).then((data) => new Uint8Array(data)).catch(() => null);
    let readable = null; // the page count, or true when only its password stops the read
    if (bytes) {
      let openError = null;
      readable = hasPdfHeader(bytes) && await readPdfPageCount(bytes, { readBlobAsArrayBuffer: (data) => data, loadPdfjs })
        .catch((error) => { openError = error; return !isDamagedPdfError(error) || isPasswordError(error); });
      if (!readable) {
        report(unreadablePdfReason(bytes, openError));
        return 'refused';
      }
    }
    const kept = await keepFileOnDevice(file, { pageCount: Number.isInteger(readable) ? readable : null });
    if (!kept) {
      if (deviceFiles().isDisabled()) return false;
      // The browser can keep files, but not this one: it is out of room.
      report(NO_ROOM_ON_DEVICE);
      return 'refused';
    }
    if (open) onDocumentSelect(kept, filePath || undefined);
    return true;
  };

  // "Save to my account" on a device file (signed out: sign in first).
  // Answers true once the file is in the account. `stayHome`: the strip over
  // the list saves files one after the other, and none of them may open.
  const saveDeviceFile = async (row, { stayHome = false } = {}) => {
    if (!user) { onShowAuthModal(); return false; }
    if (!row?.id) return false;
    const saving = showToast(`Saving ${row.name || 'document'} to your account…`, 'info', { duration: 0 });
    let uploaded = null;
    let addedNew = false;
    // An upload of bytes already in the account can come back 'added' with
    // that existing document: the rollback below must never delete it.
    const knownIds = new Set([...(allDocuments || []), ...(documents || [])].map((d) => d?.id).filter(Boolean));
    try {
      const result = await saveDeviceFileToAccount({
        row,
        user,
        supabase,
        upload: async (file) => {
          const outcome = await uploadBrowserPdf(file, { openAfterUpload: false, waitForStorage: true, askDuplicates: false });
          if (outcome !== 'added' && outcome !== 'existing') return null;
          uploaded = file;
          addedNew = outcome === 'added' && file.createdNew === true;
          return file.id || null;
        },
      });
      dismissToast(saving);
      if (result.ok) {
        showToast(result.deviceCopyLeft
          ? `${row.name || 'Document'} is saved to your account. Its copy on this device couldn’t be removed; you can delete it.`
          : `${row.name || 'Document'} is saved to your account`, result.deviceCopyLeft ? 'info' : 'success');
        refetchAllDocuments();
        // Its tab closed for the move: the cloud copy opens in its place.
        if (result.closedTabs && uploaded && !stayHome) {
          // The upload already gave this File its id, so the open below would
          // skip attaching the owner: set it here, or the owner's own copy
          // opens with collaborator rules.
          uploaded.id = result.documentId;
          uploaded.user_id = user.id;
          void handleDocumentClick({ id: result.documentId, file: uploaded, user_id: user.id });
        }
        return true;
      } else {
        showToast(result.reason === 'marks'
          ? 'Its marks didn’t reach your account, so it is still on this device with them. Try Save to my account again.'
          : 'Couldn’t save it to your account. It is still on this device.', 'warn');
        // The PDF went up but its marks did not: take that half copy back
        // out (only one this save made), so the list doesn't show the file
        // twice and the next try doesn't add a second one.
        if (result.reason === 'marks' && addedNew && result.documentId && !knownIds.has(result.documentId)) {
          await deleteDocumentEverywhere({ docId: result.documentId, source: 'device-save-rollback' })
            .catch((err) => console.warn('[deviceFiles] could not take back the half-saved copy', err?.message || err));
          // The upload's placeholder row (temp-…) goes too: it only leaves
          // once a real row of the same name lands, and none will.
          setDocuments((prev) => prev.filter((d) => d.id !== result.documentId
            && !(String(d.id).startsWith('temp-') && d.name === (uploaded?.name || row.name))));
          refetchDocuments();
          refetchAllDocuments();
        }
        if (result.closedTabs && !stayHome) {
          const again = await openDeviceFile(row).catch(() => null);
          if (again) onDocumentSelect(again);
        }
      }
    } catch (error) {
      dismissToast(saving);
      console.error('[deviceFiles] save to account failed', error);
      showToast('Couldn’t save it to your account. It is still on this device.', 'warn');
    }
    return false;
  };

  // `options.replaceTabId` (sheet set view): open in that tab's place, so
  // stepping through a project's sheets does not pile up tabs.
  const handleDocumentClick = async (doc, options = undefined) => {
    // Home's Last opened (flag home-columns): every open from Home, Projects,
    // an upload or New lands here.
    recordDocumentOpened(doc?.id, { userId: user?.id });
    try {
      if (doc?.device_file) {
        const file = await openDeviceFile(doc);
        if (!file) throw new Error('This file is no longer on this device.');
        onDocumentSelect(file);
        return;
      }
      // [OpenTiming] BUG#2 — first open milestone: user clicked a document.
      try { console.log('[OpenTiming] doc-click @ ' + Math.round(performance.now()) + 'ms', doc?.name || doc?.file?.name || doc?.id || ''); } catch (_e) { /* swallow */ }
      // 1. Check if we have a local file object (e.g. from optimistic upload)
      if (doc.file) {
        // Attach Supabase metadata to the file for sync
        if (doc.id && !doc.file.id) {
          doc.file.id = doc.id;
          doc.file.projectId = doc.projectId || doc.project_id;
          // Phase 35 Plan 03 — attach document owner so PDFViewer's per-user
          // delete authority gate can resolve documentOwnerId without a
          // documents-table lookup (the documents array is Dashboard-scoped).
          doc.file.user_id = doc.user_id || doc.userId || null;
        }
        onDocumentSelect(fileToOpen(doc.file), null, options);
        return;
      }

      // 2. Check if doc has filePath (formatted) or file_path (raw Supabase)
      const filePath = doc.filePath || doc.file_path;

      if (filePath) {
        // Open speed: hand the viewer the library row, as a share link and a
        // restored tab do. It streams the file with range requests so page 1
        // draws from the first chunks (services/cloudPdfStream.js), answers
        // from the device's byte cache when it has the file, and falls back to
        // the full download itself. Downloading here first held a big drawing
        // set's first page until the whole file had arrived (tens of seconds
        // on a phone connection).
        onDocumentSelect({
          ...doc,
          filePath,
          supabaseFilePath: filePath,
          projectId: doc.projectId || doc.project_id,
          // Phase 35 Plan 03 — owner identity for the per-user delete
          // authority gate (resolved in PDFViewer's documentOwnerId useMemo).
          user_id: doc.user_id || doc.userId || null,
          contentSha256: doc.content_sha256 ?? doc.contentSha256 ?? null, // thumbnail cache key
        }, filePath, options);
      } else if (doc.dataUrl) {
        // Legacy: Convert dataUrl back to blob, then to File
        const response = await fetch(doc.dataUrl);
        const blob = await response.blob();
        const file = new File([blob], doc.name, { type: 'application/pdf' });

        // Attach Supabase metadata
        file.id = doc.id;
        file.projectId = doc.projectId || doc.project_id;
        // Phase 35 Plan 03 — owner identity for delete authority gate.
        file.user_id = doc.user_id || doc.userId || null;

        onDocumentSelect(file, null, options);
      } else {
        console.error('Document structure:', doc);
        throw new Error('Document has no filePath, file_path, or dataUrl');
      }
    } catch (error) {
      onDocumentOpenEnd?.();
      console.error('Error opening document:', error);

      // Check if file no longer exists in storage
      if (doc?.device_file) {
        // Nothing here comes over a connection.
        showToast(`The PDF of “${doc.name}” is no longer on this device. Add it again from your copy.`, 'error');
      } else if (isStorageFileNotFoundError(error)) {
        // A failed read is not permission to erase the document or its marks.
        // The upload may still be pending, or the object may need recovery.
        showToast('The PDF file is unavailable. Your document and annotations were kept. Try again, or re-upload the original PDF to the same project.', 'error');
      } else {
        showToast(failureWords('Couldn’t open the document', error, { alwaysSay: true }), 'error');
      }
    }
  };

  useEffect(() => {
    if (!import.meta.env.DEV || typeof window === 'undefined') return undefined;
    window.__fix20OpenDocumentById = async (documentId) => {
      if (!documentId) throw new Error('Fix20 open requires documentId');
      const { data, error } = await supabase
        .from('documents')
        .select('id,name,file_path,file_size,page_count,user_id,project_id')
        .eq('id', documentId)
        .single();
      if (error) throw error;
      await handleDocumentClick(data);
      return data;
    };
    // Phase 35 eraser E2E compatibility aliases. DEV-only and backed by the
    // same production open/metadata paths as the app.
    window.__eraserE2EOpenDocumentById = window.__fix20OpenDocumentById;
    window.__eraserE2EPrimeDocumentMetadataCache = (documentId) => (
      resolveDocumentMetadata(documentId)
    );
    // KAL-49 harness — dev-only probe used by scripts/kal49-document-lock-e2e.mjs
    // to drive a Supabase annotation INSERT against the *current authenticated
    // session* so the verifier can prove the RLS deny path. Same shape as the
    // service singleton uses; this is the only point in the app where we have
    // both the imported `supabase` client and the current auth context.
    window.__kal49Harness = {
      async insertAnnotationProbe(documentId) {
        if (!documentId) throw new Error('kal49 probe requires documentId');
        const session = await getSupabaseSession('kal49Harness');
        const userId = session?.user?.id || null;
        if (!userId) return { error: { message: 'no session' } };
        const { data, error } = await supabase
          .from('document_annotations')
          .insert({
            document_id: documentId,
            user_id: userId,
            annotation_id: `kal49-probe-${Date.now()}`,
            page_number: 1,
            annotation_type: 'ink',
            annotation_data: { type: 'ink', test: 'kal49' },
            // bounds is NOT NULL on document_annotations — fill with a degenerate
            // single-point bound so the schema check passes; RLS is what we're
            // probing, not geometry.
            bounds: { x: 0, y: 0, width: 1, height: 1 },
          })
          .select();
        return {
          data: data ?? null,
          error: error ? { code: error.code, message: error.message, status: error.status } : null,
        };
      },
    };
    return () => {
      if (window.__fix20OpenDocumentById) {
        delete window.__fix20OpenDocumentById;
      }
      delete window.__eraserE2EOpenDocumentById;
      delete window.__eraserE2EPrimeDocumentMetadataCache;
      if (window.__kal49Harness) {
        delete window.__kal49Harness;
      }
    };
  }, [handleDocumentClick]);

  /* KAL-82 slice 2 — the legacy template-modal UI is gone (home-redesign
     409b0325 stopped rendering it; 3cb37412 deleted its JSX), but these two
     openers are still invoked by live buttons: TemplatesEditor's "New
     Template" (via SurveyHub onCreateTemplate) and the survey-panel /
     spaces-rail create-template/category actions (via AppShell's
     handleCreateTemplateRequest -> dashboard ref). The orphaned modal state
     machine was deleted in this slice; the stubs below intentionally
     PRESERVE the one observable side effect the old openers had — seeding /
     loading the AppShell-owned entities state, which PDFViewer serializes
     into the persisted document data JSON on save. Rewiring or removing
     those buttons (and whether to keep this entities reset at all) is
     queued on KAL-82 as a product decision. */
  const openTemplateModal = () => {
    // Initialize with default Entities (entity definitions use 20% opacity for display, surveyMarkers use 40%)
    setEntities([
      { id: `entity-${Date.now()}-1`, name: 'GC', color: hexToRgba('#E3D1FB', 0.2) },
      { id: `entity-${Date.now()}-2`, name: 'Subcontractor', color: hexToRgba('#FFF5C3', 0.2) },
      { id: `entity-${Date.now()}-3`, name: 'My Company', color: hexToRgba('#CBDCFF', 0.2) },
      { id: `entity-${Date.now()}-4`, name: '100% Complete', color: hexToRgba('#B2FFB2', 0.2) },
      { id: `entity-${Date.now()}-5`, name: 'Removed', color: hexToRgba('#959eae', 0.2) }
    ]);
  };

  const openEditTemplateModal = (templateId) => {
    const template = templates.find(t => t.id === templateId);
    if (!template) {
      showToast('Template not found.', 'error');
      return;
    }

    // Load Entities from template, or use defaults
    const defaultEntities = [
      { id: `entity-${Date.now()}-1`, name: 'GC', color: hexToRgba('#E3D1FB', 0.2) },
      { id: `entity-${Date.now()}-2`, name: 'Subcontractor', color: hexToRgba('#FFF5C3', 0.2) },
      { id: `entity-${Date.now()}-3`, name: 'My Company', color: hexToRgba('#CBDCFF', 0.2) },
      { id: `entity-${Date.now()}-4`, name: '100% Complete', color: hexToRgba('#B2FFB2', 0.2) },
      { id: `entity-${Date.now()}-5`, name: 'Removed', color: hexToRgba('#959eae', 0.2) }
    ];
    const loadedEntities = template.entities || defaultEntities;
    // Ensure all loaded entities have rgba format with 20% opacity
    const normalizedEntities = loadedEntities.map(entity => {
      if (!entity.color) {
        return entity;
      }

      // If color is hex, convert to rgba with default 20% opacity (legacy data)
      if (entity.color.startsWith('#')) {
        return { ...entity, color: hexToRgba(entity.color, 0.2) };
      }

      // If color is rgba, preserve whatever opacity was previously saved
      const rgbaMatch = entity.color.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:,\s*([\d.]+))?\s*\)/i);
      if (rgbaMatch) {
        const opacity = rgbaMatch[4] !== undefined ? parseFloat(rgbaMatch[4]) : 1;
        const clampedOpacity = Number.isFinite(opacity) ? Math.min(1, Math.max(0, opacity)) : 1;
        return {
          ...entity,
          color: `rgba(${rgbaMatch[1]}, ${rgbaMatch[2]}, ${rgbaMatch[3]}, ${clampedOpacity})`
        };
      }

      return entity;
    });
    setEntities(normalizedEntities);
  };

  useImperativeHandle(ref, () => ({
    openTemplateModal,
    openEditTemplateModal,
    closeTemplateModal: () => {}, // KAL-82 slice 2: no modal left to close
    exitSelectionMode,
    // PDFs dropped on an open document (AppShell): uploaded like the Upload
    // button, each opened in a new tab.
    uploadDroppedFiles: handleDroppedFiles,
    sendDocumentTransfer,
    downloadJobFile,
    // The account menu of an open document: the same window, over it.
    openConnectedStorage: () => setSuiteImport({ storageOnly: true }),
    // The tab strip's "Rename document" (AppShell) renames through the same
    // path as the home's Rename. Resolves true when it saved.
    renameDocument: hubRenameDocument,
    // The viewer's "PDF tools…" (AppShell) opens the same dialog.
    openPdfTools,
    // The sheet set bar (AppShell, flag 'sheet-set-view') opens a sheet by
    // the same path as Home, in the open sheet's tab.
    openDocument: (doc, options) => handleDocumentClick(doc, options),
  }));

  /* --- Survey Hub (home redesign) wiring -------------------------------
     SurveyHub is the home UI. (The pre-redesign grid/table JSX that used to
     live here as `legacyHomeUI` was removed once SurveyHub was confirmed.)
     These adapter handlers operate directly on the document objects SurveyHub
     passes in, reusing the same Supabase primitives the legacy bulk handlers
     use (no refactor). */

  // Open a document in the PDF viewer — reuse the existing open path.
  // Home's Last opened (Nightly 'home-columns') is stamped here, the one
  // place Home and Projects open a document from.
  // Download from Home: made here, with Home still on screen (Plot's words).
  const homeDownloadGateRef = useRef(null);
  homeDownloadGateRef.current ??= createHomeDownloadGate();
  const homeDownloadBusyRef = useRef(false);
  useEffect(() => {
    const onAsk = (event) => homeDownloadGateRef.current.ask(event?.detail?.documentId);
    window.addEventListener(HOME_DOWNLOAD_EVENT, onAsk);
    return () => window.removeEventListener(HOME_DOWNLOAD_EVENT, onAsk);
  }, []);
  const downloadFromHome = async (doc) => {
    if (homeDownloadBusyRef.current) return;
    homeDownloadBusyRef.current = true;
    const id = 'home-download';
    showToast(`Making ${String(doc.name || 'document').replace(/\.pdf$/i, '')}’s PDF…`, 'info', { id, duration: 0 });
    try {
      const { downloadHomeDocument } = await import('./home/homeDownloadRun.js');
      const result = await downloadHomeDocument({ client: supabase, user, document: doc, download: downloadFromStorage });
      dismissToast(id);
      if (!result.canceled) showToast('Exported the PDF', 'success');
    } catch (error) {
      console.error('[home-download] failed', error);
      dismissToast(id);
      showToast(failureWords('Couldn’t make the PDF', error), 'error');
    } finally {
      homeDownloadBusyRef.current = false;
    }
  };
  const hubOpenDocument = (doc) => {
    if (!doc) return;
    if (homeDownloadGateRef.current.takes(doc)) { void downloadFromHome(doc); return; }
    dismissArchiveUndo();
    handleDocumentClick(doc);
  };

  /* KAL-44 — count survey markers that reference a checklist item id across
     every document, so the templates editor can decide to archive vs hard-
     delete. Hub has no in-memory marker map (no document is open), so this
     hits Supabase. Guests get 0 (no cloud data) which preserves the
     pre-KAL-44 hard-delete path for unsigned-in users. The TemplatesEditor
     awaits this promise inside its async delete handler. */
  const hubGetChecklistItemUsageCount = useCallback(async (itemId) => {
    if (!user) return 0;
    return countSurveyMarkersReferencingChecklistItem(itemId);
  }, [user]);

  // Persist edits made in the Survey Hub's Templates editor. Logged-in / guest
  // split: hub edits land in Supabase (config JSONB) for signed-in users, or
  // localStorage otherwise.
  // UX (KAL-432): templates archive exactly like documents and projects. They
  // were the odd one out only because the editor's delete filtered the list and
  // let the bundle save infer the removal — that inferred delete was permanent.
  // Archiving goes straight at the row instead, so the editor never has to
  // round-trip a deletion through its save path.
  // Returns false when nothing was attempted (empty / signed out / cancelled),
  // otherwise the array of template ids that actually reached Archive. The
  // editor drops exactly those rows and keeps the rest.
  // UX: a template the hub cannot match to a stored row must NEVER disappear
  // quietly. It used to be filtered out of the batch, so the row vanished from
  // the editor while the stored template stayed live and un-archived — and the
  // next bundle save then read that as a removal and destroyed it for good.
  // Anything unresolved now stays on screen and says so out loud.
  const hubArchiveTemplates = async (templateIds) => {
    // Accepts bare ids or { id, name } entries — the editor passes names so an
    // unsaved template (which the hub's own list has never seen) can still be
    // named in the error message.
    const selection = Array.from(templateIds || [])
      .map((entry) => (typeof entry === 'string' ? { id: entry, name: null } : entry))
      .filter((entry) => entry && entry.id);
    // A template shared with me stays until its owner archives it.
    const sharedSelected = selection.filter((entry) => (templatesRef.current || [])
      .some((t) => t && t.id === entry.id && t.sharedFrom));
    if (sharedSelected.length) {
      showToast(
        sharedSelected.length === 1
          ? 'A template shared with you can only be archived by its owner.'
          : `${sharedSelected.length} templates are shared with you; only their owners can archive them.`,
        'warn'
      );
    }
    const sharedIds = new Set(sharedSelected.map((entry) => entry.id));
    const ids = selection.filter((entry) => !sharedIds.has(entry.id)).map((entry) => entry.id);
    if (ids.length === 0) return false;
    if (!user) {
      // No account, no Archive: it goes from this device, and Undo brings it back.
      const before = readDeviceTemplates();
      const gone = before.filter((t) => ids.includes(t.id));
      const left = before.filter((t) => !ids.includes(t.id));
      keepDeviceTemplates(left);
      updateTemplates(left);
      if (gone.length) {
        enqueueArchiveUndo({
          kind: gone.length > 1 ? 'bulk' : 'single',
          message: gone.length === 1 ? `${gone[0].name || 'Template'} deleted from this device` : `${gone.length} templates deleted from this device`,
          count: gone.length,
          onUndo: () => { keepDeviceTemplates(before); updateTemplates(before); },
        });
      }
      return ids;
    }
    // Owner 2026-10-27 (act first, then Undo): Archive keeps a template for 30
    // days, so this no longer asks first - the rows go and the Undo toast
    // brings them back, the same as documents and projects.
    // The RPC takes the templates ROW id; the editor works in config ids. The
    // display name comes from the same lookup so Archive names the template
    // instead of showing a generic label.
    const known = templatesRef.current || [];
    const rows = selection.filter((entry) => !sharedIds.has(entry.id)).map((entry) => {
      const match = known.find((t) => t && t.id === entry.id);
      return {
        id: entry.id,
        supabaseId: resolveSupabaseTemplateId(match || entry.id),
        name: match?.name || entry.name || 'Untitled template',
      };
    });
    const unresolved = rows.filter((row) => !row.supabaseId);
    const resolved = rows.filter((row) => row.supabaseId);
    if (unresolved.length) {
      console.error('[TemplateArchive] survey-hub:unresolved', JSON.stringify(unresolved.map(r => r.id)));
      showToast(
        unresolved.length === 1
          ? `${unresolved[0].name} isn’t saved to the cloud yet, so it can’t be archived. Save your templates and try again.`
          : `${unresolved.length} templates aren’t saved to the cloud yet, so they can’t be archived. Save your templates and try again.`,
        'error'
      );
    }
    if (resolved.length === 0) return [];
    let succeededIds = [];
    try {
      const { succeeded, failed } = await archiveItems(
        resolved.map((row) => ({ type: 'template', id: row.supabaseId, name: row.name }))
      );
      const archivedRowIds = new Set(succeeded.map((item) => item.id));
      succeededIds = resolved.filter((row) => archivedRowIds.has(row.supabaseId)).map((row) => row.id);
      if (failed.length) {
        console.error('[TemplateArchive] survey-hub:partial', JSON.stringify(failed.map(f => f.error)));
        showToast(archiveTrouble(failed, { many: 'templates' }), 'error');
      }
      // Drop the archived rows from the persisted-rows baseline immediately.
      // A save queued right behind this archive would otherwise diff against a
      // baseline that still lists the archived template, read it as a removal,
      // and hard-delete it. Pruning (rather than trusting the refetch) is safe
      // even when the read fails — loadTemplates swallows its error and returns
      // an empty list, which must never become the baseline.
      supabaseRowsRef.current = (supabaseRowsRef.current || []).filter(
        (row) => !archivedRowIds.has(row?.id)
      );
      await refetchTemplates();
      notifyLibraryChanged();
      if (succeeded.length) {
        enqueueArchiveUndo({
          kind: succeeded.length > 1 ? 'bulk' : 'single',
          message: succeeded.length === 1 ? 'Template moved to Archive' : `Moved ${succeeded.length} templates to Archive`,
          count: succeeded.length,
          onUndo: () => { void undoArchivedTemplates(succeeded); },
        });
      }
    } catch (err) {
      console.error('[TemplateArchive] survey-hub:error', serializeError(err));
      showToast(failureWords('Couldn’t archive the templates', err, { alwaysSay: true }), 'error');
      await refetchTemplates();
      return false;
    }
    return succeededIds;
  };

  // Undo for the template toast above: restores them from Archive and reloads
  // the list, which hands the editor its templates back.
  const undoArchivedTemplates = async (succeeded) => {
    try {
      const { failed } = await restoreArchiveItems(succeeded);
      if (failed.length) {
        console.error('[TemplateArchive] survey-hub:undo-partial', JSON.stringify(failed.map(f => f.error)));
        showToast(archiveTrouble(failed, { undo: true, many: 'templates' }), 'error');
      }
    } catch (err) {
      console.error('[TemplateArchive] survey-hub:undo-error', serializeError(err));
      showToast(failureWords('Couldn’t restore from Archive', err, { alwaysSay: true }), 'error');
    }
    try { await hubReloadTemplates(); } catch (err) {
      console.error('[TemplateArchive] survey-hub:undo-reload', serializeError(err));
    }
    notifyLibraryChanged();
  };

  const hubSaveTemplates = async (nextTemplates, editBases = null) => {
    if (!Array.isArray(nextTemplates)) return;
    try {
      if (user) {
        // Kal Voe suite (KAL-585, flag 'suite'): every named Category saves
        // itself into the library and keeps a link to its entry.
        const freshRows = await persistTemplates(await linkTemplatesForSave(stampNewTemplates(nextTemplates), {
          userId: user.id, ...(globalThis.navigator?.onLine === false ? { waitMs: 0 } : {}),
        }), editBases);
        updateTemplates(mapAuthoritativeTemplateRows(freshRows));
      } else {
        keepDeviceTemplates(nextTemplates);
        updateTemplates(nextTemplates);
      }
    } catch (e) {
      console.error('Failed to save templates', e);
      if (isTemplatePlanError(e)) showTemplatesProNote();
      else showToast(failureWords('Couldn’t save your templates', e, { alwaysSay: true }), 'error');
      // BL-23: rethrow so the templates editor keeps its dirty state (and the
      // user's unsaved edits) when persistence fails.
      throw e;
    }
  };

  // Templates made here with no account: ask once per sign-in whether to bring
  // them along. A "not now" leaves them on this device for the next time.
  const offeredTemplatesTo = useRef(null);
  useEffect(() => {
    if (!user?.id || user.is_anonymous || templatesInitialLoading || tierUserId !== user.id) return;
    if (offeredTemplatesTo.current === user.id) return;
    offeredTemplatesTo.current = user.id;
    const waiting = deviceTemplatesToOffer(user.id);
    if (!waiting.length) return;
    markDeviceTemplatesAsked(user.id);
    const one = waiting.length === 1;
    if (!canCreateTemplate().allowed) {
      showToast(`${one ? 'The template' : `The ${waiting.length} templates`} you made here ${one ? 'stays' : 'stay'} on this device. ${canCreateTemplate().reason}`, 'info', { duration: 10000 });
      return;
    }
    void (async () => {
      const yes = await askConfirm({
        title: one ? 'Bring your template along?' : 'Bring your templates along?',
        message: `${one ? `“${waiting[0].name || 'Untitled Template'}” is` : `${waiting.length} templates are`} only on this device. Save ${one ? 'it' : 'them'} to your account?`,
        confirmLabel: 'Save to my account',
      });
      if (!yes) return;
      try {
        await hubSaveTemplates([...waiting, ...(templatesRef.current || []).filter((t) => !waiting.some((w) => w.id === t.id))]);
        keepDeviceTemplates([]);
        showToast(one ? `${waiting[0].name || 'Your template'} is saved to your account` : `${waiting.length} templates are saved to your account`, 'success');
      } catch {
        // hubSaveTemplates said why; they are still on this device.
        markDeviceTemplatesAsked(null);
      }
    })();
  }, [user?.id, user?.is_anonymous, templatesInitialLoading, tierUserId]);

  const hubReloadTemplates = async () => {
    const freshRows = await refetchTemplates();
    supabaseRowsRef.current = freshRows;
    const authoritative = mapAuthoritativeTemplateRows(freshRows);
    updateTemplates(authoritative);
    return authoritative;
  };

  // Home removes rows at once. Offer Undo only for confirmed archives and
  // Retry only for failed files, independent of a newer selection.
  const documentArchivesInFlight = useRef(new Set());
  const activeDocumentUndo = useRef(null);
  useLayoutEffect(() => {
    // Expiry, dismissal or an unrelated Undo ends the current batch.
    if (activeDocumentUndo.current?.onUndo !== archiveUndoToast?.onUndo) activeDocumentUndo.current = null;
  }, [archiveUndoToast]);
  useLayoutEffect(() => { activeDocumentUndo.current = null; }, [user?.id, selectedProjectId]);
  const archiveScope = useRef(null);
  useLayoutEffect(() => {
    archiveScope.current = { userId: user?.id, projectId: selectedProjectId, documents };
    return () => { archiveScope.current = null; };
  }, [user?.id, selectedProjectId, documents]);

  const hubDeleteDocuments = async (docs) => {
    const list = Array.isArray(docs) ? docs.filter(Boolean) : [];
    if (list.length === 0) return false;
    if (!user) { showToast('Please sign in to archive documents', 'warn'); return false; }
    // An upload placeholder has no server row to archive.
    const archivable = list.filter((doc) => !String(doc.id).startsWith('temp-'));
    const ids = new Set(list.map((doc) => doc.id));
    const pending = documentArchivesInFlight.current;
    if (list.some((doc) => pending.has(doc.id))) {
      showToast('An Archive action is already in progress for these files.', 'info');
      return false;
    }
    const sameLibrary = () => archiveScope.current?.userId === user.id
      && archiveScope.current?.projectId === selectedProjectId;
    setDocuments((prev) => prev.filter((doc) => !ids.has(doc.id)));
    if (!archivable.length) return true;
    ids.forEach((id) => pending.add(id));
    let succeeded = [];
    let failure;
    try {
      const result = await archiveItems(
        archivable.map((doc) => ({ type: 'document', id: doc.id, name: doc.name || doc.title || 'Document' }))
      );
      succeeded = result.succeeded;
      failure = result.failed[0]?.error;
    } catch (err) {
      console.error('[DocumentArchive] survey-hub:error', serializeError(err));
      failure = err?.message;
    } finally {
      // Retry can start even if refreshing the library is still pending.
      ids.forEach((id) => pending.delete(id));
    }
    if (!sameLibrary()) return false;
    const archivedIds = new Set(succeeded.map((item) => item.id));
    const retry = archivable.filter((doc) => !archivedIds.has(doc.id));
    if (retry.length) {
      // Restore failures even if the subsequent library read is offline.
      setDocuments((prev) => {
        const have = new Set(prev.map((doc) => doc.id));
        return [...retry.filter((doc) => !have.has(doc.id)), ...prev];
      });
      const first = retry[0].name || 'this file';
      const subject = retry.length === 1 ? first : `${retry.length} files including ${first}`;
      showToast(`Could not archive ${subject}. ${failure || 'Try again.'}`, 'error', {
        action: { id: 'archive-' + JSON.stringify(retry.map((doc) => doc.id).sort()), label: 'Try again', onClick: () => {
          const current = new Map(archiveScope.current?.documents?.map((doc) => [doc.id, doc]));
          if (!sameLibrary() || retry.some((doc) => !current.has(doc.id))) {
            showToast('The document list changed. Select the files again.', 'info');
            return;
          }
          void hubDeleteDocuments(retry.map((doc) => current.get(doc.id)));
        } },
      });
    }
    if (succeeded.length) {
      // Requests can finish out of order. A new completion extends the live
      // Undo rather than silently replacing the previous files.
      const previous = activeDocumentUndo.current;
      const items = [...(previous?.items || []), ...succeeded];
      const rows = [...(previous?.rows || []), ...archivable.filter((doc) => archivedIds.has(doc.id))];
      const undo = () => {
        if (!sameLibrary() || activeDocumentUndo.current?.onUndo !== undo) return;
        activeDocumentUndo.current = null;
        void undoArchivedDocuments(items, rows, sameLibrary);
      };
      activeDocumentUndo.current = { items, rows, onUndo: undo };
      enqueueArchiveUndo({
        kind: items.length > 1 ? 'bulk' : 'single',
        message: archivedMessage(items.length),
        count: items.length,
        onUndo: undo,
      });
    }
    // A failed refresh must not erase a successful archive or its Undo.
    try { await refetchDocuments(); }
    catch (err) { console.error('[DocumentArchive] refresh failed', serializeError(err)); }
    if (succeeded.length) notifyLibraryChanged();
    return !retry.length;
  };

  const undoArchivedDocuments = async (succeeded, rows, sameLibrary) => {
    const pending = documentArchivesInFlight.current;
    succeeded.forEach((item) => pending.add(item.id));
    try {
      const { succeeded: restored, failed } = await restoreArchiveItems(succeeded);
      if (!sameLibrary()) return;
      // A failed restore must stay in Archive even if the refresh fails too.
      const restoredIds = new Set(restored.map((item) => item.id));
      setDocuments((prev) => {
        const have = new Set(prev.map((doc) => doc.id));
        return [...rows.filter((doc) => restoredIds.has(doc.id) && !have.has(doc.id)), ...prev];
      });
      if (failed.length) showToast(archiveTrouble(failed, { undo: true, many: 'documents' }), 'error');
    } catch (err) {
      console.error('[DocumentArchive] survey-hub:undo-error', serializeError(err));
      if (sameLibrary()) showToast(failureWords('Couldn’t restore from Archive', err, { alwaysSay: true }), 'error');
    } finally {
      succeeded.forEach((item) => pending.delete(item.id));
    }
    if (!sameLibrary()) return;
    try { await Promise.all([refetchDocuments(), refetchAllDocuments()]); }
    catch (err) { console.error('[DocumentArchive] undo refresh failed', serializeError(err)); }
    notifyLibraryChanged();
  };

  const hubDeleteProjects = async (items) => {
    const list = Array.isArray(items) ? items.filter(Boolean) : [];
    if (list.length === 0) return false;
    if (!user) { showToast('Please sign in to delete projects', 'warn'); return false; }
    // UX (KAL-432): a project and its documents move into Archive as ONE group
    // and restore together. Like documents, no confirm — an Undo toast instead.
    const ids = list.map((project) => project.id).filter(Boolean);
    setDocuments((prev) => prev.filter((doc) => !ids.includes(doc.project_id || doc.projectId)));
    const archivable = list.filter((project) => project.id);
    const archiveRun = (async () => {
      try {
        const { succeeded, failed } = await archiveItems(
          archivable.map((project) => ({
            type: 'project', id: project.id, name: project.name || 'Project',
          }))
        );
        // UX: no success toast — see hubDeleteDocuments. Only failures speak up.
        if (failed.length) {
          console.error('[ProjectArchive] survey-hub:partial', JSON.stringify(failed.map(f => f.error)));
          if (!succeeded.length) dismissArchiveUndo();
          showToast(archiveTrouble(failed, { many: 'projects' }), 'error');
        }
        await refetchProjects();
        await refetchDocuments();
        await refetchAllDocuments();
        notifyLibraryChanged();
        return succeeded;
      } catch (err) {
        console.error('[ProjectArchive] survey-hub:error', serializeError(err));
        dismissArchiveUndo();
        showToast(failureWords('Couldn’t archive the projects', err, { alwaysSay: true }), 'error');
        await refetchProjects();
        await refetchDocuments();
        return null;
      }
    })();
    if (archivable.length) {
      enqueueArchiveUndo({
        kind: archivable.length > 1 ? 'bulk' : 'single',
        message: archivable.length === 1 ? 'Project moved to Archive' : `Moved ${archivable.length} projects to Archive`,
        count: archivable.length,
        onUndo: () => { void undoArchivedProjects(archiveRun); },
      });
    }
    const succeeded = await archiveRun;
    return succeeded !== null;
  };

  // Undo for the project toast above: waits for the archive, then restores the
  // projects (with their documents) and re-reads.
  const undoArchivedProjects = async (archiveRun) => {
    const succeeded = await archiveRun;
    if (!succeeded?.length) return;
    try {
      const { failed, notes } = await restoreArchiveItems(succeeded);
      if (failed.length) {
        console.error('[ProjectArchive] survey-hub:undo-partial', JSON.stringify(failed.map(f => f.error)));
      }
      // #2488: a project made meanwhile took this name, so it came back as
      // "Name (2)"; said even when another item failed.
      const undoToast = undoRestoreToast({ failed, notes });
      if (undoToast) showToast(undoToast.message, undoToast.type, notes?.length ? { duration: 8000 } : undefined);
    } catch (err) {
      console.error('[ProjectArchive] survey-hub:undo-error', serializeError(err));
      showToast(failureWords('Couldn’t restore from Archive', err, { alwaysSay: true }), 'error');
    }
    await refetchProjects();
    await refetchDocuments();
    await refetchAllDocuments();
    notifyLibraryChanged();
  };

  const hubRenameProject = async (project, nextName) => {
    const name = cleanProjectName(nextName);
    if (!project?.id || !name) return false;
    if (!user) { showToast('Please sign in to rename projects', 'warn'); return false; }
    // #2487: the same length rule as Create, in plain words. The list had
    // already shown the new name, so read the saved one back.
    const nameProblem = projectNameProblem(name)
      || (projectNameTaken(name, supabaseProjects, project.id) ? PROJECT_NAME_TAKEN : null);
    if (nameProblem) {
      showToast(nameProblem, 'warn');
      await refetchProjects().catch(() => null);
      return false;
    }
    try {
      const saved = await updateSupabaseProject(
        project.id,
        { name, updated_at: new Date().toISOString() },
        typeof project.name === 'string' ? { expectedName: project.name } : undefined,
      );
      if (saved?.waiting_to_send) return true; // on this device; sent later
      notifyLibraryChangedInOtherTabs();
      // Saved. The window that asked waits for this answer, not for the lists.
      void refetchProjects().catch(() => null);
      return true;
    } catch (err) {
      if (err?.code === 'PROJECT_NAME_CHANGED') {
        const latest = await refetchProjects().catch(() => null);
        const current = (latest || []).find((row) => row?.id === project.id);
        showToast(current?.name
          ? `This project was renamed to “${current.name}” somewhere else, so your rename wasn’t saved. Rename it again if you still want to.`
          : 'This project changed somewhere else, so your rename wasn’t saved. Try again.', 'warn');
        return 'changed';
      }
      console.error('[ProjectRename] survey-hub:error', serializeError(err));
      showToast(isNoEditAccessError(err) ? err.message
        : isNameTooLongError(err) ? PROJECT_NAME_TOO_LONG
        : failureWords('Couldn’t rename the project', err, { alwaysSay: true }), 'error');
      await refetchProjects().catch(() => null);
      return false;
    }
  };

  const hubRenameDocument = async (doc, nextName) => {
    const name = renamedDocumentName(doc?.name, nextName);
    if (!doc?.id || !name) return false;
    if (!user) { showToast('Please sign in to rename documents', 'warn'); return false; }
    if (name.length > DOCUMENT_NAME_MAX) { showToast(DOCUMENT_NAME_TOO_LONG, 'warn'); return false; }
    const nameProblem = documentRenameProblem(
      (allDocuments || []).find((row) => row.id === doc.id) || doc, name, allDocuments || [],
    );
    if (nameProblem) { showToast(nameProblem, 'warn'); return false; }
    const updatedAt = new Date().toISOString();
    const previousName = doc.name;
    // Every tab and list showing this document renames now
    // (hooks/documentNameBus.js), before the database answers.
    const renameToken = beginLocalRename(doc.id, name);
    try {
      setDocuments((prev) => prev.map((item) => (
        item.id === doc.id ? { ...item, updated_at: updatedAt } : item
      )));
      const saved = await updateSupabaseDocument(doc.id, { name, updated_at: updatedAt });
      // The saved row's updated_at is the database's own time; it orders
      // this rename against ones from other screens.
      confirmLocalRename(doc.id, renameToken, saved?.updated_at);
      // Saved. The window that asked waits for this answer, not for the lists.
      void refetchDocuments().then(() => refetchAllDocuments()).catch(() => null);
      return true;
    } catch (err) {
      console.error('[DocumentRename] survey-hub:error', serializeError(err));
      showToast(isNetworkFailure(err)
        ? "You're offline. Renaming a document needs a connection."
        : isNoEditAccessError(err) ? err.message
        : failureWords('Couldn’t rename the document', err, { alwaysSay: true }), 'error');
      failLocalRename(doc.id, renameToken, previousName);
      await refetchDocuments();
      return false;
    }
  };

  // PDF tools (merge, split, compress, OCR...) on stored documents, from the
  // Documents list menus and from the viewer (AppShell, through the ref). The
  // result is saved like an upload, next to the original.
  const [pdfTools, setPdfTools] = useState(null); // { docs, initialTool }
  // A document open in a tab brings its bytes (blob), so tools on it work
  // offline; the others are fetched, which needs a connection.
  const pdfToolSource = (doc) => ({
    id: doc.id || 'open-tab',
    name: doc.name,
    asSeen: Boolean(doc.asSeen),
    getBytes: async () => {
      if (doc.blob) return new Uint8Array(await doc.blob.arrayBuffer());
      try {
        return new Uint8Array(await (await downloadFromStorage(doc.file_path)).arrayBuffer());
      } catch (err) {
        console.error('[PdfTools] download failed', err);
        throw new ToolError(globalThis.navigator?.onLine === false
          ? 'You’re offline. Open the document first, then use PDF tools from its menu.'
          : failureWords('Couldn’t get this document', err));
      }
    },
  });
  const openPdfTools = (docs, initialTool = null) => {
    const rows = (docs || [])
      .map((doc) => {
        const row = (allDocuments || []).find((candidate) => candidate.id === doc?.id);
        return row ? { ...row, blob: doc.blob || null, asSeen: Boolean(doc.asSeen) } : doc;
      })
      .filter((doc) => doc?.file_path || doc?.blob);
    if (!rows.length || rows.length < (docs || []).length) {
      showToast(rows.length ? 'Some of these documents aren’t saved to your account yet. Save them first, then try again.' : 'Save this document to your account first, then try again.', 'info');
      return;
    }
    setPdfTools({ docs: rows, initialTool });
  };
  const pdfToolOthers = pdfTools && pdfTools.docs.length === 1
    ? (allDocuments || [])
      .filter((doc) => doc.id !== pdfTools.docs[0].id && doc.file_path && (doc.project_id || null) === (pdfTools.docs[0].project_id || null))
      .map(pdfToolSource)
    : [];
  // Throws unless every file is stored, so the dialog keeps its Download and
  // Save buttons when a save fails.
  const savePdfToolResults = async (files) => {
    const projectId = pdfTools?.docs[0]?.project_id || null;
    const targetProjectId = isUploadableProjectId(projectId) ? projectId : null;
    // Offline, each cloud request sits in retries for about 30 s and the
    // dialog stays locked on "Saving…" for minutes; say so right away instead.
    if (!(await canReachServer(import.meta.env.VITE_SUPABASE_URL))) {
      throw new Error(files.length > 1 ? 'Not saved. Download them instead, or try again when you are online.' : 'Not saved. Download it instead, or try again when you are online.');
    }
    let notSaved = 0;
    setActiveUploads((count) => count + 1);
    try {
      // Results get a free name instead of the upload's "same name" ask: that
      // ask lives in the Dashboard, which is hidden while a document is open.
      const taken = new Set((allDocuments || [])
        .filter((doc) => (doc.project_id || null) === targetProjectId)
        .map((doc) => String(doc.name || '').toLowerCase()));
      for (const result of files) {
        const name = freeDocumentName(result.name, taken);
        taken.add(name.toLowerCase());
        const file = name === result.name ? result : new File([result], name, { type: 'application/pdf' });
        const status = await uploadBrowserPdf(file, { projectId: targetProjectId, openAfterUpload: false, waitForStorage: true, askDuplicates: false });
        if (status !== 'added' && status !== 'existing') notSaved += 1;
      }
    } finally {
      setActiveUploads((count) => count - 1);
      refetchAllDocuments();
    }
    if (notSaved) throw new Error(notSaved === files.length ? 'Not saved. Download it instead, or try again.' : `${notSaved} of ${files.length} files weren't saved. Download them instead, or try again.`);
  };

  // KAL-443: a copy carries the real fingerprint of its bytes and goes through
  // the same duplicate check as an upload (home/cloneDocument.js).
  // Names in use where a copy lands, so it gets a free one (#2570).
  const documentNamesIn = (projectId) => new Set((allDocuments || [])
    .filter((doc) => (doc.project_id || null) === (projectId || null))
    .map((doc) => doc.name));
  // `takenNames` and `copiedShas` are shared by the copies of one batch.
  const cloneDocumentToProject = async (doc, projectId = null, operation = null, { takenNames = documentNamesIn(projectId), copiedShas = null } = {}) => {
    const actualDoc = (allDocuments || []).find((candidate) => candidate.id === doc?.id) || doc;
    const copy = await cloneDocumentIntoProject({
      source: actualDoc,
      projectId,
      operationId: operation?.operationId || null,
      userId: user?.id || null,
      download: downloadFromStorage,
      upload: (file, objectPath) => uploadToStorage(file, projectId, undefined, null, { objectPath }),
      removeObject: deleteFromStorage,
      createDocument: createSupabaseDocument,
      computeSha: computeContentSha256,
      takenNames,
      copiedShas,
      copyMarks: async (fromDocumentId, toDocumentId) => {
        const { carryMarksToNewVersion } = await import('./services/documentVersionMarks.js');
        return carryMarksToNewVersion({ client: supabase, fromDocumentId, toDocumentId });
      },
    });
    if (!isReusedCopy(copy)) {
      await copyHomeDetails(supabase, user?.id, actualDoc.id, copy.id);
      // The lists read the labels, status and discipline again.
      notifyLibraryChanged();
      window.dispatchEvent(new Event(SHEET_DETAILS_SAVED_EVENT));
    }
    return copy;
  };

  const rollbackClonedDocument = async (created) => {
    if (!created?.id) return;
    // A copy that landed on a document already in the destination did not
    // create it — undoing the copy must never delete that document.
    if (isReusedCopy(created)) return;
    await deleteDocumentEverywhere({
      docId: created.id,
      filePath: created.file_path || created.filePath || null,
      source: 'survey-hub-duplicate-rollback',
      requireStorageCleanup: true,
    });
  };

  const rollbackClonedDocuments = async (createdDocuments) => {
    const cleanupErrors = [];
    for (const created of [...createdDocuments].reverse()) {
      try { await rollbackClonedDocument(created); }
      catch (error) { cleanupErrors.push(error); }
    }
    return cleanupErrors;
  };

  // A copy sits beside its original. A document shared on its own lives in a
  // project this person can't see, so their copy goes to no project instead:
  // the database refused it there and nobody could copy a shared document.
  const homeOfCopy = (doc) => {
    const projectId = doc?.project_id ?? null;
    const theirs = Boolean(user?.id && doc?.user_id && doc.user_id !== user.id);
    return theirs && !(projects || []).some((project) => project.id === projectId) ? null : projectId;
  };

  const hubDuplicateDocuments = async (docs, targetProjectId = undefined) => {
    const list = Array.isArray(docs) ? docs.filter(Boolean) : [];
    if (list.length === 0) return false;
    if (!user) { showToast('Please sign in to duplicate documents', 'warn'); return false; }
    try {
      if (duplicateDocumentsRecoveryRef.current?.pending?.length) {
        await retryCompensatingCleanup(
          duplicateDocumentsRecoveryRef.current,
          rollbackClonedDocument,
        );
        persistPendingCleanup(
          duplicateDocumentsRecoveryKey,
          duplicateDocumentsRecoveryRef,
          null,
        );
      }
      const namesByProject = new Map();
      const copies = await runCompensatingBatch(
        list,
        (doc) => {
          const destination = targetProjectId === undefined ? homeOfCopy(doc) : targetProjectId;
          if (!namesByProject.has(destination)) namesByProject.set(destination, documentNamesIn(destination));
          return cloneDocumentToProject(doc, destination, null, { takenNames: namesByProject.get(destination) });
        },
        rollbackClonedDocument,
      );
      const duplicateDestination = targetProjectId === undefined ? homeOfCopy(list[0]) : targetProjectId;
      const alreadyThere = describeReusedCopies(copies, {
        projectName: (projects || []).find((p) => p.id === duplicateDestination)?.name || null,
      });
      if (alreadyThere) showToast(alreadyThere, 'info');
      await refetchDocuments();
      await refetchAllDocuments();
      return true;
    } catch (err) {
      if (err.compensation?.pending?.length) {
        persistPendingCleanup(
          duplicateDocumentsRecoveryKey,
          duplicateDocumentsRecoveryRef,
          err.compensation,
        );
      }
      console.error('[DocumentDuplicate] survey-hub:error', serializeError(err));
      if (err.cleanupErrors?.length > 0) {
        console.error('[DocumentDuplicate] rollback:error', err.cleanupErrors.map(serializeError));
      }
      showToast(failureWords(`Couldn’t duplicate the ${list.length === 1 ? 'document' : 'documents'}`, err, { alwaysSay: true }), 'error');
      await refetchDocuments();
      await refetchAllDocuments();
      return false;
    }
  };

  const hubDuplicateProjects = async (sourceProjects) => {
    const list = Array.isArray(sourceProjects) ? sourceProjects.filter(Boolean) : [];
    if (list.length === 0) return false;
    if (!user) { showToast('Please sign in to duplicate projects', 'warn'); return false; }
    // Names in use, plus each copy made in this run: a long name cut to fit
    // " (copy)" must not land on a name already taken (#2487).
    // The fresh read and the list on screen together: a read a newer one
    // replaced comes back empty, and a free name skipped is harmless.
    let latestProjects = [];
    try { latestProjects = (await refetchProjects()) || []; } catch { /* the list on screen still counts */ }
    const takenNames = [...latestProjects, ...projects].map((project) => project?.name).filter(Boolean);
    const duplicateProjectBundle = async (source) => {
        const stableProjectId = crypto.randomUUID();
        let created;
        try {
          const copyName = freeCopyName(source.name || 'Untitled Project', takenNames);
          takenNames.push(copyName);
          created = await createSupabaseProject({
            id: stableProjectId,
            // Cut the name short so " (copy)" still fits the 255 limit (#2487).
            name: copyName,
          });
        } catch (error) {
          error.recoveryValue = { project: { id: stableProjectId }, documents: [] };
          throw error;
        }
        const createdDocuments = [];
        const sourceDocuments = (allDocuments || []).filter((doc) => doc.project_id === source.id);
        const batch = { takenNames: new Set(), copiedShas: new Set() };
        try {
          for (const doc of sourceDocuments) {
            createdDocuments.push(await cloneDocumentToProject(doc, created.id, null, batch));
          }
          return { project: created, documents: createdDocuments };
        } catch (error) {
          if (error.recoveryValue) createdDocuments.push(error.recoveryValue);
          const cleanupErrors = await rollbackClonedDocuments(createdDocuments);
          try { await deleteSupabaseProject(created.id); }
          catch (cleanupError) { cleanupErrors.push(cleanupError); }
          if (cleanupErrors.length > 0) {
            error.cleanupErrors = cleanupErrors;
            error.recoveryValue = { project: created, documents: createdDocuments };
          } else {
            delete error.recoveryValue;
          }
          throw error;
        }
    };
    const rollbackDuplicatedProjectBundle = async ({ project, documents: copiedDocuments }) => {
      const cleanupErrors = await rollbackClonedDocuments(copiedDocuments);
      try { await deleteSupabaseProject(project.id); }
      catch (error) { cleanupErrors.push(error); }
      if (cleanupErrors.length > 0) throw cleanupErrors[0];
    };
    try {
      if (duplicateProjectsRecoveryRef.current?.pending?.length) {
        await retryCompensatingCleanup(
          duplicateProjectsRecoveryRef.current,
          rollbackDuplicatedProjectBundle,
        );
        persistPendingCleanup(
          duplicateProjectsRecoveryKey,
          duplicateProjectsRecoveryRef,
          null,
        );
      }
      await runCompensatingBatch(
        list,
        duplicateProjectBundle,
        rollbackDuplicatedProjectBundle,
      );
      // The people on the original are not on the copy: nobody gets into a
      // project they were not asked to (#2570).
      showToast(list.length === 1 ? 'Project copied. Only you can see the copy until you share it.' : `${list.length} projects copied. Only you can see the copies until you share them.`, 'success');
      await refetchProjects();
      await refetchDocuments();
      await refetchAllDocuments();
      return true;
    } catch (err) {
      if (err.compensation?.pending?.length) {
        persistPendingCleanup(
          duplicateProjectsRecoveryKey,
          duplicateProjectsRecoveryRef,
          err.compensation,
        );
      }
      console.error('[ProjectDuplicate] survey-hub:error', serializeError(err));
      if (err.cleanupErrors?.length > 0) {
        console.error('[ProjectDuplicate] rollback:error', err.cleanupErrors.map(serializeError));
      }
      showToast(failureWords('Couldn’t duplicate the projects', err, { alwaysSay: true }), 'error');
      await refetchProjects();
      await refetchDocuments();
      await refetchAllDocuments();
      return false;
    }
  };

  // Move re-parents the existing row; copy downloads the stored PDF and
  // creates a distinct storage object + document row in the destination.
  // `tells: false` for a window that shows the failure itself.
  const hubMoveCopyDocuments = async (docs, projectId, mode = 'move', { tells = true } = {}) => {
    const list = Array.isArray(docs) ? docs.filter(Boolean) : [];
    if (list.length === 0 || !projectId) return;
    if (!user) { showToast('Please sign in to move documents', 'warn'); return; }
    const targetProj = projects.find(p => p.id === projectId);
    if (!targetProj) return;

    const actualDocuments = list.map((doc) => {
      const actual = (supabaseDocuments || []).find((candidate) => candidate.id === doc.id)
        || (allDocuments || []).find((candidate) => candidate.id === doc.id)
        || doc;
      if (!actual?.id) throw new Error(`Document "${doc?.name || 'Untitled'}" is no longer available.`);
      return actual;
    });
    const rollbackMove = async ({ document, previousProjectId }) => {
      await updateSupabaseDocument(document.id, { project_id: previousProjectId });
    };
    const readDocument = async (documentId) => {
      const { data, error } = await supabase
        .from('documents')
        .select('*')
        .eq('id', documentId)
        .maybeSingle();
      if (error && !isSupabaseRowNotFoundError(error)) throw error;
      return data || null;
    };
    try {
      const previousRecovery = documentMoveCopyRecoveryRef.current;
      if (previousRecovery) {
        const previousPhase = previousRecovery.phase;
        await moveOrCopyDocumentsAtomically({
          documents: [],
          projectId,
          mode,
          copyDocument: cloneDocumentToProject,
          rollbackCopy: rollbackClonedDocument,
          moveDocument: (document, destinationId) => (
            updateSupabaseDocument(document.id, { project_id: destinationId })
          ),
          rollbackMove,
          readDocument,
          recovery: previousRecovery,
          onRecoveryChange: persistDocumentMoveCopyRecovery,
        });
        if (previousPhase === 'execute') {
          await refetchProjects();
          await refetchDocuments();
          await refetchAllDocuments();
          return true;
        }
      }
      const moveCopyResults = await moveOrCopyDocumentsAtomically({
        documents: actualDocuments,
        projectId,
        mode,
        copyDocument: cloneDocumentToProject,
        rollbackCopy: rollbackClonedDocument,
        moveDocument: (document, destinationId) => (
          updateSupabaseDocument(document.id, { project_id: destinationId })
        ),
        rollbackMove,
        readDocument,
        onRecoveryChange: persistDocumentMoveCopyRecovery,
      });
      if (mode === 'copy') {
        const alreadyThere = describeReusedCopies(moveCopyResults, { projectName: targetProj.name || null });
        if (alreadyThere) showToast(alreadyThere, 'info');
      }
      await refetchProjects();
      await refetchDocuments();
      await refetchAllDocuments();
      return true;
    } catch (err) {
      console.error('[DocumentMoveCopy] survey-hub:error', serializeError(err));
      if (tells) showToast(failureWords(`Couldn’t ${mode} the ${list.length === 1 ? 'document' : 'documents'}`, err, { alwaysSay: true }), 'error');
      await refetchDocuments();
      await refetchAllDocuments();
      throw err;
    }
  };

  const hubToggleDocumentLock = async (doc) => {
    if (!doc?.id) return;
    if (!user) { showToast('Please sign in to lock documents', 'warn'); return; }
    if (doc.user_id && doc.user_id !== user.id) {
      showToast('Only the document owner can lock or unlock this document.', 'error');
      return;
    }

    const isLocked = doc.locked_at != null;
    try {
      let result;
      if (isLocked) {
        const ok = await askConfirm({
          title: 'Unlock for editing?',
          message: 'This re-enables changes from everyone with edit access.',
          confirmLabel: 'Unlock',
          // Unlocking is not destructive — brand gold primary, not red.
          danger: false,
        });
        if (!ok) return;
        result = await unlockDocument(doc.id);
      } else {
        const raw = await askPrompt({
          title: 'Lock this document?',
          message: 'It becomes read-only for everyone.',
          label: 'Optional label',
          placeholder: 'e.g. Final v1',
          confirmLabel: 'Lock document',
        });
        // null === dismissed. An empty string means "lock it, no label" — the
        // same distinction native prompt() made, and lockDocument() relies on
        // it below.
        if (raw == null) return;
        result = await lockDocument(doc.id, raw.trim() ? raw.trim() : null);
      }

      if (result.error) throw result.error;
      if (result.data) {
        setDocuments((prev) => prev.map((d) => (
          d.id === doc.id
            ? {
                ...d,
                locked_at: result.data.locked_at ?? null,
                locked_by: result.data.locked_by ?? null,
                locked_label: result.data.locked_label ?? null,
              }
            : d
        )));
      }
      await refetchDocuments();
    } catch (err) {
      console.error('[DocumentLock] survey-hub:error', serializeError(err));
      showToast(failureWords(`Couldn’t ${isLocked ? 'unlock' : 'lock'} the document`, err, { alwaysSay: true }), 'error');
      await refetchDocuments();
    }
  };

  /* Home redesign: render the new Survey Hub instead of the legacy grid/table.
     Every prop maps to data/handlers that already exist in Dashboard/App.

     The hidden <input ref={fileInputRef} type="file" /> used by the browser
     fallback in handleUploadClick previously only lived inside the legacy home
     UI (no longer rendered), so the SurveyHub Documents-tab Upload button was
     a no-op. Mount the file inputs here so handleUploadClick fires correctly
     in v2.0 browser mode. handleFileUpload already resets event.target.value
     so the same file can be re-picked. */
  // A list painted from the device cache is not a first load: no skeleton,
  // the server read refreshes it in place. (documentsInitialLoading itself
  // still waits for the server, so the saved-tab restore above never runs
  // against the cached copy.)
  // First load only: a row taken back later (a cut upload) empties the home's
  // copy while the server's list still holds it, and that is not loading.
  const listScope = `${user?.id || ''}:${selectedProjectId || ''}`;
  if (documents?.length) listShownForRef.current = listScope;
  const hubInitialLoading = resolveHubInitialLoading({
    documentsInitialLoading: documentsInitialLoading && !documentsShowingCached,
    projectsInitialLoading: projectsInitialLoading && !projectsShowingCached,
    templatesInitialLoading: templatesInitialLoading && !templatesShowingCached,
    authLoading,
    hasCachedDocuments: documentsShowingCached && documents.length > 0,
    documentsAwaitingSync: listShownForRef.current !== listScope
      && (supabaseDocuments?.length || 0) > 0 && (documents?.length || 0) === 0,
  });

  return (
    <>
      {suiteSend && (
        <SuiteSendDialog
          appName={suiteSend.app === 'plot' ? 'Plot' : 'Walkthru'}
          fileName={suiteSend.document.name}
          projects={suiteSend.choices}
          projectId={suiteSend.projectId}
          onSend={sendFromWindow}
          onClose={() => setSuiteSend(null)}
        />
      )}
      {suitePapers && (
        <PaperTemplatesDialog
          existingNames={suitePapers.names}
          start={suitePapers.start}
          onCreate={suitePapers.create}
          onClose={() => setSuitePapers(null)}
        />
      )}
      {suiteImport && (
        <SuiteImportModal
          project={suiteImport.project}
          storageOnly={suiteImport.storageOnly}
          existingNames={newPaperNames}
          onCreate={isFeatureOn('new-document') ? newPaperFor(suiteImport.project) : null}
          onMorePapers={isFeatureOn('home-templates')
            ? (start) => setSuitePapers({ start, names: newPaperNames, create: newPaperFor(suiteImport.project) })
            : null}
          work={otherAppWork}
          signedIn={canImportOffice}
          onSignIn={onShowAuthModal}
          loadAccount={loadSuiteAccount}
          loadDrives={loadSuiteDrives}
          progress={arrivingWords}
          onWalk={importSuiteWalk}
          onPlot={importSuitePlot}
          onTransfer={importSuiteLink}
          onLocal={importSuiteLocal}
          accept={`${OFFICE_IMPORT_ACCEPT},.kvjob${photoUploadOn ? `,${PHOTO_ACCEPT}` : ''}`}
          onMicrosoft={() => chooseOfficeImport(suiteImport.project)}
          onGoogle={canImportOffice && googlePickerApiKey() ? () => openFromGoogleDrive(suiteImport.project) : null}
          suspended={Boolean(uploadCheck || duplicateModal || suiteGoogleOpen || arrivalAsk)}
          onClose={() => setSuiteImport(null)}
        />
      )}
      {driveConnectAsk && (
        <DriveConnectDialog
          provider="google"
          onDone={answerGoogleConnect}
          onClose={() => answerGoogleConnect({ ok: false, cancelled: true })}
        />
      )}
      {officeImportOpen && (
        <OfficeDriveImportDialog
          graph={graphClient}
          connect={msLogin}
          projectName={driveTargetProject?.name}
          onImport={importOfficeFile}
          onLinkFile={canOpenFromDrive ? () => chooseLinkedPdf(driveTargetProject) : null}
          onClose={() => { setOfficeImportOpen(false); setDriveTargetProject(null); }}
        />
      )}
      {drivePickerOpen && (
        <DriveFilePicker
          onPick={(picked) => openFromDrive(picked, { project: driveTargetProject })}
          onClose={() => { setDrivePickerOpen(false); setDriveTargetProject(null); }}
          intoName={driveTargetProject?.name || null}
        />
      )}
      {walkthruTargetProject && (
        <WalkthruHandoffDialog
          project={walkthruTargetProject}
          templates={templates}
          supabase={supabase}
          listWalks={listWalkthruWalks}
          readWalk={readWalkthruWalk}
          readArrival={readArrival}
          onSend={asOneUpload(sendWalkthruWalk)}
          onAddCategory={addWalkCategoryToModule}
          onMakeTemplate={makeTemplateFromJob}
          canSaveTemplates={planEditsTemplates(subscriptionTier)}
          checkRoom={roomForJob}
          onSeePlans={isPurchaseUiHidden() ? null : () => { setWalkthruTargetProject(null); seePlansAction().action.onClick(); }}
          onClose={() => setWalkthruTargetProject(null)}
        />
      )}
      {jobTargetProject && (
        <WalkthruHandoffDialog
          source="job"
          project={jobTargetProject}
          templates={templates}
          supabase={supabase}
          openJob={openJobFile}
          readArrival={readArrival}
          onSend={asOneUpload(sendJobFile)}
          onAddCategory={addWalkCategoryToModule}
          onMakeTemplate={makeTemplateFromJob}
          canSaveTemplates={planEditsTemplates(subscriptionTier)}
          checkRoom={roomForJob}
          onSeePlans={isPurchaseUiHidden() ? null : () => { setJobTargetProject(null); seePlansAction().action.onClick(); }}
          onClose={() => setJobTargetProject(null)}
        />
      )}
      {arrivalAsk && (
        <WalkthruHandoffDialog
          source={arrivalAsk.walk.download ? 'job' : 'walkthru'}
          project={arrivalAsk.project}
          templates={templates}
          supabase={supabase}
          arrival={arrivalAsk}
          onSend={arrivalAsk.send}
          onSent={closeArrivalAsk}
          onAddCategory={addWalkCategoryToModule}
          onMakeTemplate={makeTemplateFromJob}
          canSaveTemplates={planEditsTemplates(subscriptionTier)}
          checkRoom={roomForJob}
          onSeePlans={isPurchaseUiHidden() ? null : () => { arrivalWantsPlan.current = true; closeArrivalAsk(null); seePlansAction().action.onClick(); }}
          onClose={() => closeArrivalAsk(null)}
        />
      )}
      <DismissBarrier
        active={showUserDropdown}
        insideRefs={userDropdownInsideRefs}
        onDismiss={() => setShowUserDropdown(false)}
      />
      <DismissBarrier
        active={isViewDropdownOpen}
        insideRefs={viewDropdownInsideRefs}
        onDismiss={() => setIsViewDropdownOpen(false)}
      />
      <input
        ref={fileInputRef}
        type="file"
        accept={photoUploadOn ? `${PHOTO_ACCEPT},${OFFICE_IMPORT_ACCEPT}` : OFFICE_IMPORT_ACCEPT}
        onChange={handleFileUpload}
        style={{ display: 'none' }}
      />
      <input
        ref={projectFileInputRef}
        type="file"
        accept="application/pdf"
        onChange={handleProjectFilesSelected}
        multiple
        style={{ display: 'none' }}
      />
      <SurveyHub
        documents={documents}
        projects={projects}
        templates={templates}
        documentsInitialLoading={hubInitialLoading.documents}
        projectsInitialLoading={hubInitialLoading.projects}
        projectsLoaded={Boolean(user) && !projectsInitialLoading && !projectsLoadError}
        templatesInitialLoading={hubInitialLoading.templates}
        projectPreferences={projectPreferences}
        documentsLoadError={documentsLoadError}
        projectsLoadError={projectsLoadError}
        templatesLoadError={templatesLoadError}
        onRetryDocuments={refetchDocuments}
        onRetryProjects={refetchProjects}
        onRetryTemplates={refetchTemplates}
        members={[]}
        user={user ? { id: user.id, name: user.user_metadata?.full_name || user.name || user.email, email: user.email } : null}
        isPro={!!features?.advancedSurvey}
        onOpenDocument={hubOpenDocument}
        guest={Boolean(user?.is_anonymous)}
        onUpload={handleUploadClick}
        onSuiteImport={setSuiteImport}
        onImportPlot={canImportOffice ? importSuitePlot : null}
        onImportWalk={canImportOffice ? importSuiteWalk : null}
        onSendDocument={canImportOffice ? sendDocumentTransfer : null}
        onAddFromDrive={canOpenFromDrive ? chooseLinkedPdf : null}
        onImportOffice={canImportOffice ? chooseOfficeImport : null}
        onAddFromWalkthru={suiteOn && user ? (project) => setWalkthruTargetProject(project || null) : null}
        onAddFromJobFile={suiteOn && user ? (project) => setJobTargetProject(project || null) : null}
        onSendBackToPlot={user && !user.is_anonymous ? sendBackToPlot : null}
        onSendProjectTransfer={user && !user.is_anonymous ? (project, app, options) => (options?.documentId
          ? sendDocumentTransfer(documents.find((row) => row.id === options.documentId) || { id: options.documentId, project_id: project.id, name: options.name }, app)
          : sendProjectTransfer(project, app, options)) : null}
        walkthruTabOn={Boolean(user && !user.is_anonymous)}
        onDropFiles={handleDroppedFiles}
        uploadBusy={activeUploads > 0 || uploadInFlight}
        onCreateProject={handleCreateProjectClick}
        createdProjectId={createdProjectId}
        onCreatedProjectOpened={setCreatedProjectId}
        onRenameProject={hubRenameProject}
        onProjectsChanged={refetchProjects}
        onCreateTemplate={openTemplateModal}
        onDeleteProjects={hubDeleteProjects}
        onDuplicateProjects={hubDuplicateProjects}
        onSaveTemplates={hubSaveTemplates}
        onArchiveTemplates={hubArchiveTemplates}
        onReloadTemplates={hubReloadTemplates}
        getChecklistItemUsageCount={hubGetChecklistItemUsageCount}
        onDuplicateDocuments={hubDuplicateDocuments}
        onDeleteDocuments={hubDeleteDocuments}
        onRenameDocument={hubRenameDocument}
        onMoveCopyDocuments={hubMoveCopyDocuments}
        onProjectPreferencesChange={hubProjectPreferencesChange}
        onLockDocument={hubToggleDocumentLock}
        onPdfTools={openPdfTools}
        onSaveDeviceFile={saveDeviceFile}
        onSettings={() => setShowAccountSettings(true)}
        onSignOut={signOut}
        onSignIn={onShowAuthModal}
      />
      <BodyPortal>
        <PdfToolsDialog
          open={Boolean(pdfTools)}
          onClose={() => setPdfTools(null)}
          sources={pdfTools ? pdfTools.docs.map(pdfToolSource) : []}
          others={pdfToolOthers}
          initialTool={pdfTools?.initialTool || null}
          onSave={user ? savePdfToolResults : null}
        />
      </BodyPortal>
      <CreateProjectModal
        open={isProjectModalOpen}
        name={projectName}
        files={projectFiles}
        busy={uploadInFlight}
        checking={projectFilesChecking > 0}
        onNameChange={setProjectName}
        onFilesChange={(files) => { void addProjectFiles(files); }}
        onRemoveFile={(index) => setProjectFiles((prev) => prev.filter((_, itemIndex) => itemIndex !== index))}
        onCancel={handleCancelCreateProject}
        onConfirm={handleConfirmCreateProject}
        error={isProjectModalOpen ? dashboardError : ''}
      />
      {uploadCheck?.review ? (
        <UploadReviewModal
          rows={uploadCheck.rows}
          existing={uploadCheck.existing}
          allowSplit={uploadCheck.allowSplit}
          allowRemove={uploadCheck.allowRemove}
          onChange={(rows) => setUploadCheck((current) => (current ? { ...current, rows } : current))}
          onSplit={(fileIndex) => splitUploadFile(fileIndex)}
          onJoin={(fileIndex) => splitUploadFile(fileIndex, true)}
          onUpload={() => settleUploadCheck(uploadCheck.rows)}
          onCancel={() => settleUploadCheck(null)}
        />
      ) : null}
      {lockedPdf ? <LockedPdfDialog key={lockedPdf.id} request={lockedPdf} /> : null}
      <UploadCheckModal
        rows={uploadCheck && !uploadCheck.review ? uploadCheck.rows : null}
        onChange={(rows) => setUploadCheck((current) => (current ? { rows } : current))}
        onUpload={() => settleUploadCheck(uploadCheck?.rows || null)}
        onCancel={() => settleUploadCheck(null)}
      />
      <DuplicateUploadModal
        isOpen={!!duplicateModal}
        mode={duplicateModal?.mode}
        incomingName={duplicateModal?.incomingName}
        existingName={duplicateModal?.existingName}
        contentsKnownDifferent={duplicateModal?.knownDifferent !== false}
        sheet={duplicateModal?.sheet}
        willOpen={duplicateModal?.willOpen !== false}
        onResolve={settleDuplicateModal}
        onClose={() => settleDuplicateModal(duplicateModal?.mode === 'alias' ? 'skip-alias' : 'cancel')}
      />
      {/* While Create project is open its error shows inside it; this card
          sat behind the dialog's dimmed backdrop. */}
      {dashboardError && !isProjectModalOpen && (
        <div
          role="alert"
          className="home-error-card"
          style={{
            position: 'fixed',
            bottom: 24,
            left: '50%',
            transform: 'translateX(-50%)',
            maxWidth: 520,
            background: 'var(--surface-1)',
            color: 'var(--text-1)',
            border: 'var(--alert-danger-border)',
            borderRadius: 8,
            padding: '12px 14px 12px 16px',
            display: 'flex',
            alignItems: 'flex-start',
            gap: 12,
            boxShadow: 'var(--shadow-popover)',
            zIndex: 2000,
            fontFamily: FONT_FAMILY,
            fontSize: 13,
            lineHeight: 1.45,
            whiteSpace: 'pre-line',
          }}
        >
          <span style={{ flex: 1 }}>{dashboardError}</span>
          <button
            type="button"
            onClick={() => setDashboardError('')}
            aria-label="Dismiss error"
            style={{
              flex: 'none',
              background: 'transparent',
              color: 'var(--text-3)',
              border: 'none',
              cursor: 'pointer',
              fontSize: 16,
              lineHeight: 1,
              padding: 0,
              width: 22,
              height: 22,
            }}
          ><Icon name="close" size={14} /></button>
        </div>
      )}

      {/* KAL-57: themed confirm / prompt dialogs (replacing native
          confirm()/prompt()). Rendered last so their fixed-position scrim sits
          above the hub chrome. Both are inert until a handler awaits them. */}
      {confirmDialogElement}
      {promptDialogElement}
      {/* hub.css places it above the phone's bottom tab bar. The toast is
          portalled to <body> (KAL-461), so the class goes on the toast itself. */}
      <UndoToast toast={archiveUndoToast} onDismiss={dismissArchiveUndo} className="hub-undo-toast" />
    </>
  );
});

export default Dashboard;
