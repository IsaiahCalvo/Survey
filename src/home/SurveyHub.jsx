/* Survey Hub — top-level home redesign component.
   Thin router: owns the active tab and the share popup, and renders the active
   tab component. Each tab component renders its own shell (sidebar + header),
   mirroring the Claude Design prototype where every layout owns its shell.

   Props (all optional so the hub renders standalone for development):
     documents  — array of the user's documents
     projects   — array of the user's projects
     templates  — array of the user's templates
     user       — { name, email } for the sidebar identity row
     isPro      — legacy prop; templates now stay visible in the hub
     onOpenDocument(doc)   — open a document in the PDF viewer
     onUpload()            — start the upload flow
     onCreateProject()     — start the new-project flow
     onCreateTemplate()    — start the new-template flow
*/
import { isSettingsSection } from './settingsSections.js';
import { useState, useEffect, useRef, lazy, Suspense, startTransition } from 'react';
import { lateDialog, latePanel } from '../utils/lateWindow.js';
// KAL-963: on a phone, an opened document slides in over the list.
import { slideScreens } from '../mobile/screenSlide.js';
import { DOCUMENT_SHOWN_EVENT, isDocumentShown, OPEN_SETTINGS_EVENT } from './openSettings.js';
import { ITEM_LINK_EVENT, readItemLink, requestItemLink, withoutItemLink } from '../projectItems/itemLink.js';
import { openLinkedDocument } from '../utils/documentLink.js';
import { isFeatureOn } from '../featureFlags.js';
import { notifyLibraryChanged, readLibraryOnReturn } from '../hooks/libraryChangeBus.js';
import DocumentsLedger from './DocumentsLedger';
import ProjectsFolderTree from './ProjectsFolderTree';
import TemplatesEditor from './TemplatesEditor';
const ArchiveScreenContainer = latePanel(() => import('./ArchiveScreenContainer'), 'Archive');
// Kal Voe suite library (KAL-585): only reachable with the Nightly flag 'suite'.
const LibraryScreen = latePanel(() => import('../library/LibraryScreen.jsx'), 'the library');
import { templateShareTarget } from './templateShareTarget';
import { HubChromeContext, HubShell } from './HubShell';
import HubLoading from './HubLoading';
import MotionPresence from '../components/MotionPresence.jsx';
import { useRailDocumentsNav } from './DocumentsRailNav.jsx';
import { HOME_TAB_AGAIN_EVENT } from './useMobileEdgeSwipeBack.js';
import { usePhoneBackLayer } from '../utils/backNavigation.js';
import useAutoRetryLoad from './useAutoRetryLoad';
import { endedProjectMessage, useSharedProjectWatch } from './sharedProjectWatch.js';
import { showToast } from '../utils/toast';
import { installOverlayScrollbars } from '../utils/overlayScrollbars';
import { TEMPLATE_EDITOR_REQUEST_EVENT, hasTemplateEditorRequest } from './templateEditorRequest';
const AccountSettings = lateDialog(() => import('../components/AccountSettings'), 'Settings', (m) => m.AccountSettings).Component;
import { isTeamsConfig } from '../teams/teamsHost.js';
// Adding Survey to a Teams channel or chat: pick what the tab opens.
const TeamsPinPanel = lazy(() => import('../teams/TeamsPinPanel.jsx'));
import './hub.css';
import { failureWords } from '../utils/failureWords.js';
import { keptListStands } from './keptListStands.js';

// The share dialogs render closed on every Home visit, so they need not be on
// the first load: their chunk is fetched once the hub mounts, well before
// anyone can click Share, and they then open with no wait.
const ShareModal = lateDialog(() => import('./ShareModal'), 'Share').Component;
const AccessManagementModal = lateDialog(() => import('./AccessManagementModal'), 'Share').Component;

const TAB_KEY = 'survey-hub-tab';

export default function SurveyHub({
  documents = [],
  projects = [],
  templates = [],
  documentsInitialLoading = false,
  projectsInitialLoading = false,
  // True once the server, not this device's copy, has listed the projects.
  projectsLoaded = false,
  templatesInitialLoading = false,
  projectPreferences = {},
  documentsLoadError = null,
  projectsLoadError = null,
  templatesLoadError = null,
  onRetryDocuments,
  onRetryProjects,
  onRetryTemplates,
  members = [],
  user = null,
  isPro = true,
  initialTab = null,
  initialMobileDetailOpen = false,
  onOpenDocument,
  onUpload,
  onSuiteImport,
  onImportPlot,
  onImportWalk,
  onSendDocument,
  onImportOffice = null,
  onAddFromWalkthru = null,
  onAddFromJobFile = null,
  onSendBackToPlot = null,
  onSendProjectTransfer = null,
  walkthruTabOn = false,
  /* PDFs dragged in from the computer: (files, { projectId, projectName }).
     Without it the home screen takes no drops (the dev preview). */
  onDropFiles,
  uploadBusy = false,
  onCreateProject,
  createdProjectId,
  onCreatedProjectOpened,
  onRenameProject,
  onProjectsChanged,
  onCreateTemplate,
  onDeleteProjects,
  onDuplicateProjects,
  onSaveTemplates,
  onArchiveTemplates,
  onReloadTemplates,
  /* KAL-44 — host (App.jsx) supplies this so TemplatesEditor can decide
     whether deleting a checklist item should hard-delete or trigger the
     archive confirmation flow. Pure callback: (itemId) => number. */
  getChecklistItemUsageCount,
  onDuplicateDocuments,
  onDeleteDocuments,
  onRenameDocument,
  onMoveCopyDocuments,
  onProjectPreferencesChange,
  onLockDocument,
  onPdfTools,
  onSaveDeviceFile = null,
  onSettings,
  onSignOut,
  onSignIn,
  /* A guest (signed in through a guest link) can only open what was shared
     with them: the database refuses their uploads and new projects, so the
     home screen offers neither. */
  guest = false,
}) {
  if (guest) {
    onUpload = null;
    onSuiteImport = null;
    onImportPlot = null;
    onSendDocument = null;
    onDropFiles = null;
    onImportOffice = null;
    onCreateProject = null;
  }
  const [tab, setTab] = useState(() => {
    if (initialTab) return initialTab;
    if (hasTemplateEditorRequest()) return 'templates';
    try {
      const saved = localStorage.getItem(TAB_KEY) || 'documents';
      // The Library tab exists only while the 'suite' flag is on.
      return saved === 'library' && !isFeatureOn('suite') ? 'documents' : saved;
    } catch { return 'documents'; }
  });
  useEffect(() => {
    if (createdProjectId && !guest) startTransition(() => setTab('projects'));
  }, [createdProjectId, guest]);

  const [share, setShare] = useState(null); // null | { kind, name, item, manage }
  // A share made in either dialog changes "Shared by me" and the Preview's
  // Team list, which are read elsewhere; ask them to read again on close.
  const closeShare = () => { setShare(null); notifyLibraryChanged(); };
  const [settingsOpen, setSettingsOpen] = useState(false); // settings page shown over the hub
  const [settingsTab, setSettingsTab] = useState(null);
  const [teamsConfig] = useState(() => isTeamsConfig());

  // Any page of Settings has an address, ?settings=<section>: a company invite
  // email opens company, Plot's See plans opens subscription (now plan), and the
  // foot of an email opens notifications. Once signed in, then the query goes so
  // a reload stays put.
  useEffect(() => {
    if (!user || typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    const want = url.searchParams.get('settings');
    if (!want || !isSettingsSection(want)) return;
    url.searchParams.delete('settings');
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    setSettingsTab(want);
    setSettingsOpen(true);
  }, [user]);

  // Any screen can open Settings on a page: window event OPEN_SETTINGS_EVENT
  // with detail.tab (the plan-limit toast's See plans opens Subscription).
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onOpen = (event) => {
      if (!user || isDocumentShown()) return;
      setSettingsTab(event?.detail?.tab || null);
      setSettingsOpen(true);
    };
    window.addEventListener(OPEN_SETTINGS_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_SETTINGS_EVENT, onOpen);
  }, [user]);

  // A drawing that comes back over an open Settings takes it over (openSettings.js).
  useEffect(() => {
    if (!settingsOpen || typeof window === 'undefined') return undefined;
    const handOver = () => {
      setSettingsOpen(false);
      setSettingsTab(null);
      window.dispatchEvent(new CustomEvent(OPEN_SETTINGS_EVENT, { detail: { tab: settingsTab } }));
    };
    window.addEventListener(DOCUMENT_SHOWN_EVENT, handOver);
    return () => window.removeEventListener(DOCUMENT_SHOWN_EVENT, handOver);
  }, [settingsOpen, settingsTab]);

  useEffect(() => {
    if (!user) return undefined;
    const openLinkedProject = (event) => {
      if (event.detail?.projectId) setTab('projects');
    };
    window.addEventListener(ITEM_LINK_EVENT, openLinkedProject);
    return () => window.removeEventListener(ITEM_LINK_EVENT, openLinkedProject);
  }, [user]);

  // An "assigned to you" email links to ?project=&item=&kind= (Nightly
  // 'item-assign-email'): show Projects once signed in; the project list opens
  // the item when that project is listed. The query goes, so a reload stays put.
  const linkedProjectRef = useRef(null);
  const linkedDocRef = useRef(null);
  useEffect(() => {
    if (!user || typeof window === 'undefined') return;
    if (new URLSearchParams(window.location.search).has('transfer')) return;
    const link = readItemLink(window.location.href);
    if (!link) return;
    window.history.replaceState(window.history.state, '', withoutItemLink(window.location.href));
    linkedProjectRef.current = link.projectId;
    linkedDocRef.current = link.docId;
    requestItemLink(link);
    setTab('projects');
  }, [user]);
  // A drawing whose project isn't in the list may be in another one by now: it opens, or a toast says where it is.
  const openElsewhere = (projectId, documentId) => {
    if (projects.some((project) => project.id === projectId)) return false;
    requestItemLink(null);
    openLinkedDocument(documentId, { wait: 0 });
    return true;
  };
  // A link to a project that is archived, gone or not shared says so. It used
  // to show the first project in the list as if it were the one asked for (#2194).
  useEffect(() => {
    const id = linkedProjectRef.current;
    if (!id || !projectsLoaded) return;
    linkedProjectRef.current = null;
    if (linkedDocRef.current && openElsewhere(id, linkedDocRef.current)) return;
    if (projects.some((project) => project.id === id)) return;
    requestItemLink(null);
    showToast('That link’s project is not in your list. It may be in Archive, or not shared with you.', 'info');
  }, [projects, projectsLoaded, user]);

  // Taken off a shared project while it is open: it leaves the list, and a
  // toast says why (#2458).
  useSharedProjectWatch({
    enabled: projectsLoaded && tab === 'projects',
    projects,
    userId: user?.id ?? null,
    onEnded: (ended) => {
      notifyLibraryChanged();
      showToast(endedProjectMessage(ended), 'info');
    },
  });

  // Teammates' files, names and invites, read when the window comes back.
  // Not while a document covers Home (AppShell makes it inert), nor on
  // Templates, whose editor may hold changes on their way out.
  useEffect(() => {
    if (tab !== 'documents' && tab !== 'projects') return undefined;
    return readLibraryOnReturn({ onScreen: () => Boolean(document.querySelector('.survey-hub')) && !document.querySelector('.survey-hub').closest('[inert]') });
  }, [tab]);

  // The account menu's open state, held here so it survives the loading shell
  // being swapped for the loaded list (HubShell ProfileMenu). A tab switch or
  // a different user still closes it, as a fresh shell used to.
  const [openProfileMenu, setOpenProfileMenu] = useState(null); // null | 'desktop' | 'mobile'
  const userId = user?.id ?? null;
  useEffect(() => { setOpenProfileMenu(null); }, [tab, userId]);

  useEffect(() => {
    try { localStorage.setItem(TAB_KEY, tab); } catch { /* storage unavailable — non-fatal */ }
  }, [tab]);

  /* UX 2026-09-22: every scrolling list on the home screens gets the canvas's
     scrollbar manners — a thin overlay thumb that appears while you scroll and
     fades once you stop, and nothing at all when the content fits. One
     document-level listener covers the lists, the sheets and the portalled
     menus, so no list has to wire itself up. */
  useEffect(() => installOverlayScrollbars(), []);

  // "Edit template" from Survey mode lands on the Templates tab; the editor
  // there opens the asked-for template (templateEditorRequest.js).
  useEffect(() => {
    const onRequest = () => startTransition(() => setTab('templates'));
    window.addEventListener(TEMPLATE_EDITOR_REQUEST_EVENT, onRequest);
    return () => window.removeEventListener(TEMPLATE_EDITOR_REQUEST_EVENT, onRequest);
  }, []);

  // A list that could not load tries again by itself (connection back, app back
  // in front, widening timer) instead of waiting on its Try again button.
  // Documents too while it shows only the list this device kept.
  useAutoRetryLoad(Boolean(documentsLoadError), onRetryDocuments);
  useAutoRetryLoad(Boolean(projectsLoadError) && projects.length === 0, onRetryProjects);
  useAutoRetryLoad(Boolean(templatesLoadError) && templates.length === 0, onRetryTemplates);

  // Documents, Projects, and Templates are primary navigation, not optional
  // features. Keep their code eager and retain the current frame while React
  // prepares the next tab so a first visit can never expose a blank shell.
  const navigateToTab = (nextTab) => {
    if (nextTab === tab) {
      window.dispatchEvent(new Event(HOME_TAB_AGAIN_EVENT));
      return;
    }
    startTransition(() => setTab(nextTab));
  };

  // KAL-907 round 5 (audit S1): the rail's Documents fold for the pages that
  // draw none of their own, so the Documents row is the same on every page.
  // A list that could not load is not an empty one: its count stays unknown.
  const documentsUnknown = documentsInitialLoading || Boolean(documentsLoadError && documents.length === 0);
  const documentsRail = useRailDocumentsNav({ user, documents, loading: documentsUnknown, onNav: navigateToTab });

  const shareDocuments = (docs) => {
    if (!docs || !docs.length) return;
    const single = docs.length === 1 ? docs[0] : null;
    setShare({
      kind: 'document',
      name: single ? single.name : `${docs.length} documents`,
      item: single,
      // The documents table has no persisted `shared` flag. Owners always
      // enter Manage Access, which also contains the invite-new-person flow.
      // Non-owners keep the ordinary Share dialog and remain RLS-gated.
      manage: !!single && !!user?.id && single.user_id === user.id,
    });
  };
  const shareProject = (project) => {
    if (project) setShare({ kind: 'project', name: project.name, item: project, manage: false });
  };
  const shareTemplate = (template) => {
    // manage:false always — AccessManagementModal is document-only; template
    // sharing goes through ShareModal (project/template invites are live).
    // The invite is keyed on the template's row id, not the editor's config id.
    if (template) setShare({ kind: 'template', name: template.name, item: templateShareTarget(template, templates), manage: false });
  };

  const common = { onNav: navigateToTab, user, templatesLocked: false };
  /* The account menu opens Archive over the tab you were on, so Android's Back
     goes back to that tab instead of leaving Survey. */
  const tabUnderArchiveRef = useRef('documents');
  useEffect(() => { if (tab !== 'archive') tabUnderArchiveRef.current = tab; }, [tab]);
  usePhoneBackLayer(tab === 'archive', () => navigateToTab(tabUnderArchiveRef.current));
  // The Documents header's gold button, as DocumentsLedger words it, so its
  // loading header holds the same room (KAL-907).
  const documentsPrimaryAction = onSuiteImport ? 'new-import' : onUpload ? 'upload' : null;

  /* Clicking "Settings" in the profile menu opens the settings page as a
     full-screen view over the hub. We still forward to the parent's
     onSettings (if supplied) so host apps can observe the intent. */
  const openSettings = () => {
    setSettingsOpen(true);
    if (onSettings) onSettings();
  };

  const openConnectedServices = () => { setSettingsTab('connected-services'); setSettingsOpen(true); };

  const HubGuestNotice = ({ tabName }) => (
    <HubShell
      {...common}
      tab={tabName}
      title={tabName === 'projects' ? 'Projects' : 'Templates'}
      userName={user?.name || 'Guest'}
    >
      <div role="status" data-hub-guest-notice={tabName} style={{ display: 'grid', placeItems: 'center', minHeight: 220, padding: 24, textAlign: 'center' }}>
        <div>
          <p style={{ margin: '0 0 12px', color: 'var(--text-1)' }}>
            Guests can only open what was shared with them.
          </p>
          <button type="button" className="btn primary" onClick={() => setTab('documents')}>Go to documents</button>
        </div>
      </div>
    </HubShell>
  );

  const HubLoadError = ({ tabName, error, onRetry }) => (
    <HubShell
      {...common}
      tab={tabName}
      title={tabName === 'projects' ? 'Projects' : tabName === 'templates' ? 'Templates' : 'Documents'}
      userName={user?.name || user?.email?.split('@')[0] || 'You'}
    >
      <div role="alert" style={{ display: 'grid', placeItems: 'center', minHeight: 220, padding: 24, textAlign: 'center' }}>
        <div>
          <p style={{ margin: '0 0 12px', color: 'var(--text-1)' }}>
            {failureWords(`Couldn’t load ${tabName}`, error)}
          </p>
          <button
            type="button"
            className="btn primary"
            onClick={() => { void Promise.resolve(onRetry?.()).catch(() => undefined); }}
          >Try again</button>
        </div>
      </div>
    </HubShell>
  );

  return (
    <HubChromeContext.Provider value={{ user, onSettings: openSettings, onConnectedServices: openConnectedServices, onSignOut, onSignIn, openProfileMenu, setOpenProfileMenu, documentsRail }}>
      {tab === 'documents' && (
        documentsInitialLoading ? (
          <HubLoading {...common} tab="documents" primaryAction={documentsPrimaryAction} />
        ) : documentsLoadError && documents.length === 0 && !keptListStands(userId, 'documents:all', documentsLoadError) ? (
          <HubLoadError tabName="documents" error={documentsLoadError} onRetry={onRetryDocuments} />
        ) : (
          <DocumentsLedger
          {...common}
          documents={documents}
          projects={projects}
          onOpenDocument={(document) => slideScreens('push', () => onOpenDocument?.(document, 'documents'))}
          onUpload={onUpload}
          onSuiteImport={onSuiteImport}
          onSendDocument={onSendDocument}
          onDropFiles={onDropFiles}
          uploadBusy={uploadBusy}
          onShare={shareDocuments}
          onDuplicate={onDuplicateDocuments}
          onDelete={onDeleteDocuments}
          onRename={onRenameDocument}
          onMoveCopy={onMoveCopyDocuments}
          onLockDocument={onLockDocument}
          onPdfTools={onPdfTools}
          onSaveDeviceFile={onSaveDeviceFile}
          />
        )
      )}
      {tab === 'projects' && guest && <HubGuestNotice tabName="projects" />}
      {tab === 'templates' && guest && <HubGuestNotice tabName="templates" />}
      {tab === 'projects' && !guest && (
        projectsInitialLoading ? (
          <HubLoading {...common} tab="projects" />
        ) : projectsLoadError && projects.length === 0 && !keptListStands(userId, 'projects', projectsLoadError) ? (
          <HubLoadError tabName="projects" error={projectsLoadError} onRetry={onRetryProjects} />
        ) : (
          <ProjectsFolderTree
            {...common}
            projects={projects}
            documents={documents}
            filesUnread={Boolean(documentsLoadError)}
            members={members}
            initialMobileOpen={initialMobileDetailOpen}
            onOpenDocument={(document) => slideScreens('push', () => onOpenDocument?.(document, 'projects'))}
            onCreateProject={onCreateProject}
            onSuiteImport={onSuiteImport}
            onImportPlot={onImportPlot}
            onImportWalk={onImportWalk}
            createdProjectId={createdProjectId}
            onCreatedProjectOpened={onCreatedProjectOpened}
            onRenameProject={onRenameProject}
            onProjectsChanged={onProjectsChanged}
            onImportOffice={onImportOffice}
            onAddFromWalkthru={onAddFromWalkthru}
            onAddFromJobFile={onAddFromJobFile}
            onSendBackToPlot={onSendBackToPlot}
            onSendProjectTransfer={onSendProjectTransfer}
            walkthruTabOn={walkthruTabOn}
            onUpload={onUpload}
            onDropFiles={onDropFiles}
            onDeleteProjects={onDeleteProjects}
            onDuplicateProjects={onDuplicateProjects}
            onDuplicateDocuments={onDuplicateDocuments}
            onMoveCopyDocuments={onMoveCopyDocuments}
            projectPreferences={projectPreferences}
            onProjectPreferencesChange={onProjectPreferencesChange}
            onDeleteDocuments={onDeleteDocuments}
            onRenameDocument={onRenameDocument}
            onLockDocument={onLockDocument}
            onPdfTools={onPdfTools}
            onShare={shareProject}
            onShareDocument={shareDocuments}
          />
        )
      )}
      {tab === 'templates' && !guest && (
        templatesInitialLoading ? (
          <HubLoading {...common} tab="templates" />
        ) : templatesLoadError && templates.length === 0 && !keptListStands(userId, 'templates', templatesLoadError) ? (
          <HubLoadError tabName="templates" error={templatesLoadError} onRetry={onRetryTemplates} />
        ) : (
          <TemplatesEditor
            {...common}
            templates={templates}
            initialMobileOpen={initialMobileDetailOpen}
            onCreateTemplate={onCreateTemplate}
            onSaveTemplates={onSaveTemplates}
            onArchiveTemplates={onArchiveTemplates}
            onReloadTemplates={onReloadTemplates}
            onShare={shareTemplate}
            onDropFiles={onDropFiles}
            getChecklistItemUsageCount={getChecklistItemUsageCount}
          />
        )
      )}

      {/* One boundary, always mounted, round both code-split tabs: a tab
          change (navigateToTab, a transition) that waits for Library's or
          Archive's code keeps the current tab on screen until it is ready.
          With a boundary of their own, mounted by the change itself, the
          first visit flashed another tab's loading frame ("Loading
          templates..." for Library) for ~300 ms (KAL-863). The fallback only
          shows when the tab is opened outright, not by a transition. */}
      <Suspense fallback={<HubLoading {...common} tab={tab === 'library' ? 'templates' : 'documents'} />}>
        {tab === 'library' && (
          <LibraryScreen {...common} templates={templates} onSaveTemplates={onSaveTemplates} />
        )}

        {/* KAL-280 — Archive owns its own data: it reads the archived slice
            directly rather than filtering the hub's live lists, because those
            lists deliberately exclude archived rows. */}
        {tab === 'archive' && (
          <ArchiveScreenContainer {...common} />
        )}
      </Suspense>

      <ShareModal
        open={!!share && !share.manage}
        kind={share?.kind}
        name={share?.name}
        item={share?.item}
        onClose={closeShare}
      />

      <AccessManagementModal
        open={!!share?.manage}
        kind={share?.kind}
        item={share?.item}
        user={user}
        onClose={closeShare}
      />

      {/* Settings page — shown full-screen over the hub. AccountSettings
          renders its own fixed overlay with a close (×) button in its
          header, which is the way back to the hub. */}
      {/* KAL-907 round 5 (audit S1): Settings leaves as it came, the card
          fading to 0.98 and the dim fading out (120 ms, MotionPresence), where
          it used to vanish in one frame. The wrapper is the element the
          presence marks; it draws no box of its own. */}
      <Suspense fallback={null}>
        <MotionPresence open={settingsOpen} kind="dialog">
          {settingsOpen ? (
            <div className="account-settings-presence" data-account-settings-presence="" style={{ display: 'contents' }}>
              <AccountSettings
                isOpen
                initialTab={settingsTab}
                onClose={() => { setSettingsOpen(false); setSettingsTab(null); }}
                onSignIn={onSignIn}
              />
            </div>
          ) : null}
        </MotionPresence>
      </Suspense>
      {teamsConfig && user && (
        <Suspense fallback={null}>
          <TeamsPinPanel projects={projects} documents={documents} loading={projectsInitialLoading} />
        </Suspense>
      )}
    </HubChromeContext.Provider>
  );
}
