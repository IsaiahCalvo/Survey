/* Survey Hub — Projects tab.
   Faithful port of the Claude Design prototype (survey-hub/projects-new.jsx,
   Projects_FolderTree): a Finder-style tree — a left list of every project,
   a right panel showing the open project's files plus a team.

   The markup, styling, spacing, columns, select-mode toolbars and per-row
   menus mirror the mockup element for element. Only the data is swapped.

   Teammate data: the hub feeds a `members` directory of
   { id, name, role, color, online }. Each project carries members:[memberId]
   and each document carries owner:memberId — so the left avatar stacks, the
   team panel and the Owner column render the true prototype
   behavior. All fall back gracefully when member data is absent.

   Interaction model: the component keeps an optimistic local mirror for
   responsiveness, while host callbacks persist project/document mutations.
   Standalone preview mode falls back to local-only behavior.
   The per-project "more" menu and the file-row "more" menu are rendered as
   fixed-position popups via createPortal to document.body, anchored to the
   trigger button's bounding rect — so no parent's overflow:hidden/auto can
   clip them or force a scrollbar. Because the portal renders OUTSIDE the
   `.survey-hub` root, those popups use literal hex colors, not CSS vars.
*/
import ProjectAppFiles from '../projectItems/ProjectAppFiles.jsx';
import ClearSearch from '../components/ClearSearch.jsx';
import { isJobProject } from '../suite/jobProjects.js';
import { splitFileNameLines } from './fileNameDisplay.js';
import { canManageProject, canManageProjectFile, projectSelectionCan, COMMENTER_CANNOT_COPY, VIEWER_CANNOT_COPY } from './projectFilePermissions.js';
import { useStorage } from '../hooks/useDatabase';
import { useOfflineDocumentActions } from './offlineDocumentActions.js';
import { activateOrExplain } from '../utils/disabledReasonToast.js';
import MenuRows from '../components/MenuRows.jsx';
import { useState, useMemo, useEffect, useLayoutEffect, useRef, useCallback, Suspense } from 'react';
import { lateDialog, latePanel } from '../utils/lateWindow.js';
import { hoverOnly, useTooltip } from '../components/Tooltip';
import { createPortal } from 'react-dom';
import { mergeProjectDocumentOrder, orderDocumentsByProject } from './projectDocumentOrder.js';
import { HomeTiles } from './HomeLibraryBits.jsx';
import { HubShell, Icon, Avatar, AvatarStack, Search, EmptyState, PdfThumb } from './HubShell';
import PdfPageThumb from './PdfPageThumb.jsx';
import { presenceInitials } from '../components/presenceIdentity.js';
import { userColorFill } from '../utils/userColors.js';
import { countLabel } from './countLabel.js';
import { searchKey } from '../utils/searchText.js';
import { DOCUMENT_NAME_MAX } from './documentNameRules.js';
import SectionIconButton, { SectionIconActions, SelectModeButtons } from '../components/SectionIconButton.jsx';
import SwipeActionsRow, { buildSwipeActions } from '../components/SwipeActionsRow.jsx';
import { preloadedComponent } from '../utils/preloadedComponent';
import { listProjectCollaboratorsForProjects, listProjectPeopleNames } from '../services/projectInviteService';
import { MoveCopyModal, RenameModal } from './BulkModals';
import { PROJECT_NAME_MAX } from './projectNameRules.js';
import { lockedBlock, manageSelectionBlock } from './documentPermissions.js';
import { LockedBadge, OfflineBadge } from './DocumentsLedger';
import { KeepPlace, placeStyle } from './keepPlace.js';
import { useListGlide } from '../utils/listGlide.js';
import DragRearrangeHandle from '../reorder/DragRearrangeHandle';
import { SortableRearrangeList, SortableRearrangeRow } from '../reorder/SortableRearrangeList';
import { pickByIds } from './selectionById';
import { useVisibleProjectSelection } from './useVisibleProjectSelection.js';
import useMobileEdgeSwipeBack from './useMobileEdgeSwipeBack';
import { usePhoneBackLayer } from '../utils/backNavigation.js';
import DismissBarrier from '../components/DismissBarrier';
import { checkboxProps } from '../utils/keyActivate';
import { isPhoneLayout } from '../utils/layoutMode.js';
import useFileDropZone from '../hooks/useFileDropZone';
import FileDropOverlay from '../components/FileDropOverlay';
import { resolveProjectDropTarget } from '../utils/fileDrop.js';
import { readHubPlace, saveHubPlace } from './hubPlace.js';
import { isFeatureOn } from '../featureFlags.js';
import { closedCount, leaveBlock, projectsForList } from '../projectAccess/projectAccess.js';
import '../projectAccess/projectAccessList.css';
import { dismissToast, showToast } from '../utils/toast';
import { afterUndoWindow } from '../utils/undoWindow.js';
import ProjectItemsPanel, { ProjectItemsTabs } from '../projectItems/ProjectItemsPanel.jsx';
import ProjectExportDialog from './ProjectExportDialog.jsx';
import ProjectActivityPanel from '../projectItems/ProjectActivityPanel.jsx';
import { useProjectWalks } from '../projectItems/ProjectWalkthruPanel.jsx';
import { keyboardControlProps } from '../utils/keyboardActivation.js';
import { ITEM_LINK_EVENT, takePendingItemLink } from '../projectItems/itemLink.js';
import { openLinkedDocument } from '../utils/documentLink.js';
import { SHEET_VIEW_EVENT, openAllChoice, projectSheets, storedProjectOrder } from '../sheets/sheetSet.js';
import { SheetViewGlyph } from '../sheets/SheetSetBar.jsx';
import useMenuExit from '../hooks/useMenuExit.js';
import { failureWords } from '../utils/failureWords.js';
import { requestHomeDownload } from '../utils/homeDownload.js';
// Nightly 'project-photos': the Photos tab loads only when opened.
const ProjectPhotosPanelLazy = latePanel(() => import('../projectPhotos/ProjectPhotosPanel.jsx'), 'Photos');
// Nightly project-access: settings card + cover picture, loaded on demand.
const loadProjectSettings = () => import('../projectAccess/ProjectSettings.jsx');
const ProjectSettingsLazy = lateDialog(loadProjectSettings, 'Project settings').Component;
const ProjectCoverLazy = preloadedComponent(loadProjectSettings, (m) => m.ProjectCover).Component;

// Renders closed until someone picks Manage team, so it stays off the first
// load; the chunk is fetched when the projects tree mounts.
const ManageTeamModal = lateDialog(() => import('./ManageTeamModal'), 'the project’s people').Component;

/* Literal palette — used by the portal popups, which render outside the
   `.survey-hub` root and therefore cannot inherit its CSS variables. */
const HEX = {
  card: 'var(--surface-2)',   // --ink-700  popup surface
  deep: 'var(--surface-1)',   // --ink-800
  rule: 'var(--border)',   // --ink-500  borders
  ink: 'var(--text-1)',    // --bone-100 primary text
  muted: 'var(--text-3)',  // --ink-200  secondary text
  gold: 'var(--accent)',   // --gold     accent
  danger: 'var(--danger)', // destructive action
};

/* Inline pin icon — HubShell's Icon set has no `pin` glyph, so a small
   self-contained SVG is used for the "Pin project" menu item and the
   pinned-row grabber replacement. Stroke inherits the caller's color.
   Stroke weight is the house 1.5 (owner ruling 2026-09-16: one stroke
   weight for every chrome glyph; guarded by chromeInlineIconStyleStroke). */
const PinIcon = ({ size = 12, color = 'currentColor' }) => (
  <svg
    viewBox="0 0 24 24" width={size} height={size}
    style={{ fill: 'none', stroke: color, strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round' }}
  >
    <path d="M12 17v5" />
    <path d="M9 10.76V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v5.76l2 3.24H7z" />
  </svg>
);

const editedMs = (d) => Date.parse(d?.updated_at || d?.created_at || 0) || 0;
const shortWhen = (d) => {
  const ms = editedMs(d);
  if (!ms) return '—';
  const days = Math.floor((Date.now() - ms) / 86400000);
  if (days <= 0) return 'Today';
  if (days === 1) return '1d ago';
  if (days < 30) return days + 'd ago';
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};

/* Two-letter initials from a display name — "Isaiah Calvo" -> "IC". Avatar
   glyphs render this so the circle shows real initials, never a raw user id.
   The one app-wide rule (presenceIdentity.js, owner 2026-10-02); "—" when
   there is no name at all. */
const initialsOf = (name) => (String(name || '').trim() ? presenceInitials(name) : '—');

/* Project rows use the same team summary on desktop and mobile. Keeping this
   shared prevents mobile from substituting file or activity metadata. */
const ProjectTeamSummary = ({ memberIds, lookupMember, fileCount }) => (
  <div
    className="project-team-summary"
    aria-label={`${countLabel(fileCount, 'file')}, ${countLabel(memberIds.length, 'team member')}`}
    style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, marginTop: 3 }}
  >
    <AvatarStack
      members={memberIds.slice(0, 3).map((id) => initialsOf(lookupMember(id)?.name))}
      ids={memberIds.slice(0, 3)}
      size={14}
    />
    <span className="nums meta" style={{ fontSize: 11 }}>{countLabel(fileCount, 'file')}</span>
  </div>
);

const NONE_PICKED = new Set();
let LOCAL_ID = 1;
const nextLocalId = () => `local-${Date.now()}-${LOCAL_ID++}`;
const orderByStoredIds = (rows, storedIds = []) => {
  if (!Array.isArray(storedIds) || storedIds.length === 0) return rows;
  const rank = new Map(storedIds.map((id, index) => [id, index]));
  return [...rows].sort((a, b) => {
    const aRank = rank.has(a.id) ? rank.get(a.id) : Number.MAX_SAFE_INTEGER;
    const bRank = rank.has(b.id) ? rank.get(b.id) : Number.MAX_SAFE_INTEGER;
    return aRank - bRank;
  });
};
/* Fixed-position popup menu, portalled to <body>.
   Anchored to `anchorRect` (a getBoundingClientRect() snapshot of the trigger
   button) so it floats cleanly over the page — immune to any ancestor's
   overflow clipping. `align` decides which corner of the anchor it hangs from. */
/* Select-bar Delete/Share follow the same rule as the row menu: every
   selected file must be one you uploaded or in a project you own. */
const manageCan = (files, project, userId) => {
  const ok = files.every((f) => canManageProjectFile(f, project, userId));
  const reason = ok ? true : 'Only the uploader or project owner can do this';
  return { delete: ok ? lockedBlock(files, 'delete') || true : reason, move: ok ? lockedBlock(files, 'move') || true : reason, share: files.length > 1 ? 'Share one document at a time' : reason };
};

// A line between groups of rows in a long desktop menu (the project and file
// menus ran to 10 and 14 rows in one block). Phones keep their plain list.
function menuGroupLine(key) {
  return isPhoneLayout() ? null : { separator: true, key: `group-${key}` };
}

function PopupMenu({ anchorRect, onClose, items, align = 'right', minWidth = 160 }) {
  const tip = useTooltip();
  const ref = useRef(null);
  // #2365: fades out on the menu exit time instead of vanishing.
  useMenuExit(ref);

  // The width below is a floor, not the menu's real width: long rows such as
  // "Make available offline" at the phone's 15px make it wider, and a menu
  // placed by the floor ran off the right edge. Re-place it by what it measures
  // before it paints.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !anchorRect) return;
    // offsetWidth, not the drawn box: the menu opens with a small grow-in.
    const width = el.offsetWidth;
    const wanted = align === 'right' ? anchorRect.right - width : anchorRect.left;
    el.style.left = `${Math.max(8, Math.min(wanted, window.innerWidth - width - 8))}px`;
  });

  if (!anchorRect) return null;

  // Hang below the trigger; flip up if it would run off the bottom. The items
  // are the shared home menu's (hub.css .hub-menu__item, owner 2026-10-02):
  // 28px on desktop, 44px at 15px on the phone, where the menu is a little
  // wider so the bigger words fit. The word "Delete" is --danger-text (the
  // label red); it used to be --danger, the fill red.
  const phone = isPhoneLayout();
  const menuWidth = phone ? Math.max(minWidth, 200) : minWidth;
  const estHeight = items.filter((it) => it && !it.separator).length * (phone ? 44 : 28) + items.filter((it) => it?.separator).length * 9 + 19;
  let top = anchorRect.bottom + 4;
  if (top + estHeight > window.innerHeight - 8) {
    top = Math.max(8, anchorRect.top - estHeight - 4);
  }
  let left = align === 'right'
    ? anchorRect.right - menuWidth
    : anchorRect.left;
  left = Math.max(8, Math.min(left, window.innerWidth - menuWidth - 8));

  return createPortal(
    <>
      <DismissBarrier insideRefs={[ref]} onDismiss={onClose} menu />
      <div
        ref={ref}
        role="menu"
        className="hub-menu"
        style={{ top, left, minWidth: menuWidth }}
      >
        <MenuRows items={items} tip={tip} onClose={onClose} />
      </div>
    </>,
    document.body,
  );
}

export default function ProjectsFolderTree({
  projects = [],
  documents = [],
  members = [],
  user = null,
  templatesLocked = false,
  initialMobileOpen = false,
  onNav,
  onOpenDocument,
  onCreateProject,
  onSuiteImport,
  onImportPlot,
  onImportWalk,
  createdProjectId,
  onCreatedProjectOpened,
  onRenameProject,
  onUpload,
  onDropFiles,
  onDeleteProjects,
  onDuplicateProjects,
  onDuplicateDocuments,
  onMoveCopyDocuments,
  projectPreferences = {},
  onProjectPreferencesChange,
  onDeleteDocuments,
  onRenameDocument,
  onLockDocument,
  onPdfTools,
  onShare,
  onShareDocument,
  onProjectsChanged,
  onAddFromDrive = null,
  onImportOffice = null,
  onAddFromWalkthru = null,
  onAddFromJobFile = null,
  onSendBackToPlot = null,
  onSendProjectTransfer = null,
  walkthruTabOn = false,
  filesUnread = false,
}) {
  // A file list that could not be read is not an empty project.
  const noFilesLine = filesUnread ? 'Couldn’t load the files in this project.' : 'No files in this project yet.';
  // Nightly offline-docs: "Make available offline" in the file menu.
  const { downloadDocument: downloadForOffline, fileStamp } = useStorage();
  const offline = useOfflineDocumentActions({ userId: user?.id, downloadDocument: downloadForOffline, fileStamp });
  const tip = useTooltip();
  const [search, setSearch] = useState('');
  const [fileSearch, setFileSearch] = useState('');

  // Optimistic project mirror, reconciled from durable host data and the
  // user's persisted display order.
  const [localProjects, setLocalProjects] = useState(projects);
  useEffect(() => {
    setLocalProjects(orderByStoredIds(projects, projectPreferences.projectOrder));
  }, [projects, projectPreferences.projectOrder]);

  // Optimistic document mirror, reconciled from durable host data/order.
  const [localDocs, setLocalDocs] = useState(documents);
  useEffect(() => {
    setLocalDocs(orderDocumentsByProject(documents, projectPreferences.documentOrderByProject));
  }, [documents, projectPreferences.documentOrderByProject]);

  // A reload stays on the project, list and issue that were open (hubPlace.js).
  const [placeOnLoad] = useState(() => {
    const place = readHubPlace(user?.id);
    return place && projects.some((p) => p.id === place.projectId) ? place : null;
  });
  const [openId, setOpenId] = useState(placeOnLoad?.projectId ?? projects[0]?.id ?? null);
  const [mobileProjectLayout, setMobileProjectLayout] = useState('drill');
  const [mobileDrillOpenId, setMobileDrillOpenId] = useState(() => (
    initialMobileOpen ? (projects[0]?.id ?? null) : null
  ));
  const [mobileRailOpen, setMobileRailOpen] = useState(false);
  const [jobsEdit, setJobsEdit] = useState(false);
  const [projectPicks, setSelProj] = useState(() => new Set());
  const [fileSelect, setFileSelect] = useState(false);
  const [filePicks, setSelFiles] = useState(() => new Set());

  // Pasteboard for the file-row Copy/Paste menu — Copy stows a document here,
  // Paste clones it into the open project.
  const [clipboard, setClipboard] = useState(null);

  // Move / Copy picker — opened by the file select-mode Move or Copy button,
  // already set to that mode. Holds the document ids of the files to move or
  // copy. Ids (never indices) so the picks survive a list reorder/rebuild
  // while the modal is open.
  const [moveOpen, setMoveOpen] = useState(false);
  const [moveMode, setMoveMode] = useState('move');
  const [moveIds, setMoveIds] = useState([]);
  const openMoveCopy = (files, mode) => {
    if (!canTransferOpenFiles || !files.length) return;
    setMoveIds(files.map((f) => f.id));
    setMoveMode(mode);
    setMoveOpen(true);
  };

  // Open-menu state: each holds { id, rect } so the portalled PopupMenu knows
  // what to anchor to. `null` when closed.
  const [teamMenu, setTeamMenu] = useState(null); // { id, rect }
  const [fileMenu, setFileMenu] = useState(null); // { id, rect }
  // Rename from a row menu (owner 2026-10-28: projects and their files can be
  // renamed like Documents): { kind: 'project' | 'file', id, name } | null.
  const [renameTarget, setRenameTarget] = useState(null);

  // Manage Project modal — controlled entirely by local state. Opened by the
  // header "Manage Team" button and the per-project menu's "Manage team".
  const [teamModalProject, setTeamModalProject] = useState(null);

  // Project ordering/pins are user preferences (persisted by the host).
  const [pinnedIds, setPinnedIds] = useState(() => new Set(projectPreferences.pinnedIds || []));
  useEffect(() => setPinnedIds(new Set(projectPreferences.pinnedIds || [])), [projectPreferences.pinnedIds]);
  const togglePin = useCallback((id) => {
    const next = new Set(pinnedIds);
    next.has(id) ? next.delete(id) : next.add(id);
    setPinnedIds(next);
    onProjectPreferencesChange?.({ pinnedIds: [...next] });
  }, [pinnedIds, onProjectPreferencesChange]);

  // Hidden <input type="file"> for the real OS file picker. Add files /
  // Upload files programmatically .click() this; the picked File objects are
  // mapped into the open project's document list. `pendingPickProject` holds
  // which project the picked files should land in.
  const fileInputRef = useRef(null);
  const pendingPickProject = useRef(null);

  // Selection is keyed by document id (never array index) so a reorder or
  // re-derive of `openFiles` between selecting and acting can't retarget the
  // bulk actions. Actions resolve ids → docs at action time via pickByIds.
  const toggleFileSel = (id) => setSelFiles((prev) => {
    const n = new Set(prev);
    n.has(id) ? n.delete(id) : n.add(id);
    return n;
  });
  const toggleProjSel = (id) => setSelProj((prev) => {
    const next = new Set(prev);
    next.has(id) ? next.delete(id) : next.add(id);
    return next;
  });

  // Nightly project-access: closed projects swap places with the open list
  // ("Show closed"), and a project being left hides at once.
  const [accessOn] = useState(() => isFeatureOn('project-access'));
  const [showClosed, setShowClosed] = useState(false);
  const [leavingIds, setLeavingIds] = useState(() => new Set());
  const [settingsProject, setSettingsProject] = useState(null);
  const listedProjects = useMemo(() => {
    const live = localProjects.filter((p) => !leavingIds.has(p.id));
    return accessOn ? projectsForList(live, showClosed) : live;
  }, [localProjects, leavingIds, accessOn, showClosed]);
  const closedTotal = accessOn ? closedCount(localProjects) : 0;
  useEffect(() => { if (showClosed && closedTotal === 0) setShowClosed(false); }, [showClosed, closedTotal]);

  const filteredProjects = useMemo(() => {
    const q = searchKey(search).trim();
    return listedProjects.filter((p) => !q || searchKey(p.name).includes(q));
  }, [listedProjects, search]);

  const filtered = useMemo(() => (
    // Pinned projects float to the TOP; relative order within each group
    // (pinned / unpinned) is preserved via a stable sort.
    filteredProjects
      .map((p, i) => ({ p, i }))
      .sort((a, b) => {
        const ap = pinnedIds.has(a.p.id) ? 0 : 1;
        const bp = pinnedIds.has(b.p.id) ? 0 : 1;
        return ap - bp || a.i - b.i;
      })
      .map((x) => x.p)
  ), [filteredProjects, pinnedIds]);
  const selProj = useVisibleProjectSelection(filtered, projectPicks, setSelProj);
  const selCount = selProj.size;

  useEffect(() => {
    if (filtered.length && !filtered.some((p) => p.id === openId)) setOpenId(filtered[0].id);
  }, [filtered, openId]);

  useEffect(() => {
    if (mobileDrillOpenId && !filtered.some((p) => p.id === mobileDrillOpenId)) {
      setMobileDrillOpenId(null);
    }
  }, [filtered, mobileDrillOpenId]);

  const open = filtered.find((p) => p.id === openId) || filtered[0] || null;

  // PDFs dragged in from the computer (owner request 2026-10-13, as in
  // Drawboard): over a project row they go into that project (the row gets
  // the outline); anywhere else on the tab they go into the open project.
  const openPaneRef = useRef(null);
  const filesBoxRef = useRef(null);
  const { dropProps, overlay: dropOverlay } = useFileDropZone({
    enabled: Boolean(onDropFiles),
    resolveTarget: (event) => {
      const row = event.target?.closest?.('[data-project-id]') || null;
      const target = resolveProjectDropTarget({
        rowProjectId: row?.getAttribute('data-project-id') ?? null,
        openProject: open,
        projects: localProjects,
        canAdd: (project) => projectRoleFor(project) !== 'viewer',
      });
      if (!target) return null;
      const pane = openPaneRef.current;
      const el = target.kind === 'project-row'
        ? row
        : (pane && pane.getClientRects().length > 0 ? pane : event.currentTarget.querySelector?.('main') || event.currentTarget);
      return { ...target, el };
    },
    onDropFiles: (files, target) => onDropFiles?.(files, { projectId: target.projectId, projectName: target.projectName }),
  });
  const openFiles = useMemo(
    () => (open ? localDocs.filter((d) => d.project_id === open.id) : []),
    [localDocs, open],
  );
  // The project heading's search box ("Search documents"); each project starts with it empty.
  const openProjectId = open?.id;
  useEffect(() => { setFileSearch(''); }, [openProjectId]);
  const shownFiles = useMemo(() => {
    const q = searchKey(fileSearch).trim();
    return q ? openFiles.filter((d) => searchKey(d.name).includes(q)) : openFiles;
  }, [openFiles, fileSearch]);
  // A project or file that comes or goes lets the others glide.
  const sideListRef = useRef(null);
  useListGlide(sideListRef, filtered, `${search} ${showClosed}`);
  useListGlide(filesBoxRef, shownFiles, `${open?.id} ${fileSearch}`);
  const mobileDrillProject = mobileDrillOpenId
    ? filtered.find((p) => p.id === mobileDrillOpenId) || null
    : null;
  const mobileSwipeSurfaceRef = useRef(null);
  const closeMobileProject = useCallback(() => {
    setMobileDrillOpenId(null);
    setFileMenu(null);
    setFileSelect(false);
    setFileSearch('');
    setSelFiles(new Set());
  }, []);
  const captureMobileProjectList = useMobileEdgeSwipeBack({
    enabled: Boolean(mobileDrillProject) && !teamModalProject,
    onBack: closeMobileProject,
    surfaceRef: mobileSwipeSurfaceRef,
  });
  usePhoneBackLayer(jobsEdit, () => { setJobsEdit(false); setSelProj(new Set()); });
  usePhoneBackLayer(Boolean(mobileDrillProject), closeMobileProject);
  usePhoneBackLayer(Boolean(mobileDrillProject) && fileSelect, () => { setFileSelect(false); setSelFiles(new Set()); });
  const mobileDrillAllFiles = useMemo(
    () => (mobileDrillProject ? localDocs.filter((d) => d.project_id === mobileDrillProject.id) : []),
    [localDocs, mobileDrillProject],
  );
  const mobileDrillFileNames = useMemo(
    () => mobileDrillAllFiles.map((d) => d.name),
    [mobileDrillAllFiles],
  );
  const openFileNames = useMemo(
    () => openFiles.map((d) => d.name),
    [openFiles],
  );
  const mobileDrillFiles = useMemo(() => {
    const q = searchKey(fileSearch).trim();
    if (!q) return mobileDrillAllFiles;
    return mobileDrillAllFiles.filter((d) => searchKey(d.name).includes(q));
  }, [mobileDrillAllFiles, fileSearch]);
  const selFiles = useVisibleProjectSelection(
    isPhoneLayout() && mobileDrillProject ? mobileDrillFiles : shownFiles, filePicks, setSelFiles,
  );
  const recentFiles = useMemo(
    () => [...localDocs].sort((a, b) => editedMs(b) - editedMs(a)).slice(0, 6),
    [localDocs],
  );
  const projectFileCount = useCallback(
    (projectId) => localDocs.filter((d) => d.project_id === projectId).length,
    [localDocs],
  );
  const projectLastEditedLabel = useCallback((projectId) => {
    const ms = localDocs
      .filter((d) => d.project_id === projectId)
      .reduce((max, d) => Math.max(max, editedMs(d)), 0);
    return ms ? shortWhen({ updated_at: new Date(ms).toISOString() }) : 'No files';
  }, [localDocs]);
  const projectById = useMemo(() => {
    const map = new Map();
    localProjects.forEach((p) => { if (p?.id != null) map.set(p.id, p); });
    return map;
  }, [localProjects]);
  const projectNameForFile = useCallback(
    (file) => projectById.get(file?.project_id)?.name || 'No project',
    [projectById],
  );

  // Real collaborators — one bulk query against `project_collaborators`
  // (viewer-gated SELECT via RLS) for every uuid-backed project in the list.
  // Local-only projects (numeric ids from nextLocalId) are skipped so the
  // uuid column never sees a bad cast. Failure degrades to owner-only teams.
  const [collabByProject, setCollabByProject] = useState(() => new Map());
  // Each project person's account name, owners included (r5b #2/#5: the
  // owner read as "Teammate" and others by their email's first part).
  const [peopleNames, setPeopleNames] = useState(() => new Map());
  // Read again when the tab comes back into view, at most once a minute, so a
  // teammate's new name or role shows without a reload (#2575).
  const [peopleRead, setPeopleRead] = useState(0);
  useEffect(() => {
    let last = Date.now();
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < 60_000) return;
      last = Date.now();
      setPeopleRead((n) => n + 1);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);
  useEffect(() => {
    let cancelled = false;
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const ids = localProjects.map((p) => p.id).filter((id) => typeof id === 'string' && UUID_RE.test(id));
    if (!ids.length) { setCollabByProject(new Map()); setPeopleNames(new Map()); return undefined; }
    (async () => {
      const [{ data, error }, people] = await Promise.all([
        listProjectCollaboratorsForProjects(ids),
        listProjectPeopleNames(ids),
      ]);
      // A repeat read with no signal keeps the people already shown.
      if (cancelled || (error && peopleRead > 0)) return;
      const map = new Map();
      (data || []).forEach((row) => {
        if (!map.has(row.project_id)) map.set(row.project_id, []);
        map.get(row.project_id).push(row);
      });
      setCollabByProject(map);
      const names = new Map();
      (people || []).forEach((p) => { if (p?.user_id != null) names.set(p.user_id, { name: p.name || null, email: p.email || null }); });
      if (names.size || peopleRead === 0) setPeopleNames(names);
    })();
    return () => { cancelled = true; };
  }, [localProjects, peopleRead]);

  // Member directory lookup — resolves a memberId to its { name, role, color,
  // online } record so avatars/team render the true owner + collaborators.
  //
  // Every project has at least one real member: its owner, the signed-in user.
  // The directory is seeded from the current user (as Owner), any host-passed
  // records, and the real `project_collaborators` rows fetched above. No mock
  // people are ever invented here.
  const ownerMember = useMemo(() => (
    user?.id != null
      ? {
          id: user.id,
          name: user.name || user.email?.split('@')[0] || 'You',
          email: user.email || '',
          role: 'Owner',
          // Your own pastel (utils/userColors.js, owner 2026-10-07): the
          // same face as the account button and the viewer - not gold.
          color: userColorFill(user.id),
          online: true,
        }
      : null
  ), [user]);

  // Every member's face is their own pastel from their user id
  // (utils/userColors.js), the same colour they wear everywhere else.

  const memberById = useMemo(() => {
    const map = new Map();
    if (ownerMember) map.set(ownerMember.id, ownerMember);
    members.forEach((m) => { if (m && m.id != null) map.set(m.id, { ...m, color: userColorFill(m.id) }); });
    // Real collaborator rows → directory records (name from the stored email
    // prefix; role capitalized). Owner/host records take precedence.
    collabByProject.forEach((rows) => {
      rows.forEach((r) => {
        if (r?.user_id == null || map.has(r.user_id)) return;
        const person = peopleNames.get(r.user_id);
        const email = r.email || person?.email || '';
        const name = r.name || person?.name || email.split('@')[0] || 'Teammate';
        const role = String(r.role || 'viewer');
        map.set(r.user_id, {
          id: r.user_id,
          name,
          email,
          role: role.charAt(0).toUpperCase() + role.slice(1),
          color: userColorFill(r.user_id),
          online: false,
        });
      });
    });
    // Owners of shared projects have no collaborator row: name them too.
    peopleNames.forEach((person, id) => {
      if (map.has(id)) return;
      const email = person.email || '';
      map.set(id, {
        id,
        name: person.name || email.split('@')[0] || 'Teammate',
        email,
        role: 'Owner',
        color: userColorFill(id),
        online: false,
      });
    });
    return map;
  }, [members, ownerMember, collabByProject, peopleNames]);
  const lookupMember = (id) => memberById.get(id) || null;

  /* Issues and Tasks (flag project-issues): a Files · Issues · Tasks row of
     tabs over the open project. Your role decides what you may change; the
     people you can assign are the owner and the active collaborators. */
  const [issuesOn] = useState(() => isFeatureOn('project-issues'));
  // Drawboard's project Activity page (Nightly, 'project-activity').
  const [activityOn] = useState(() => isFeatureOn('project-activity'));
  // Drawboard's project Photos page (Nightly, 'project-photos').
  const [photosOn] = useState(() => isFeatureOn('project-photos'));
  // The phone detail reads its own walks if it shows a different project.
  const deskWalks = useProjectWalks({ projectId: open?.id, enabled: walkthruTabOn });
  const phoneWalksOwn = useProjectWalks({ projectId: mobileDrillProject?.id, enabled: walkthruTabOn && mobileDrillProject?.id !== open?.id });
  const phoneWalks = mobileDrillProject?.id === open?.id ? deskWalks : phoneWalksOwn;
  const tabsOn = issuesOn || activityOn || photosOn;
  // A photo's link chip jumps to that item in its list.
  const [openItemId, setOpenItemId] = useState(placeOnLoad?.itemId ?? null);
  const openItemFromPhoto = (item) => { setListTab(item.kind); setOpenItemId(item.id); };
  // Drawboard's "Open all" (Nightly, 'sheet-set-view'): the list as it
  // stands (or, with two or more rows ticked, "Open N selected") opens as one
  // set, in the List or Grid view picked beside the button.
  const [sheetSetOn] = useState(() => isFeatureOn('sheet-set-view'));
  // Drawboard's "Export Project" (Nightly, 'project-export'): one zip of the project.
  const [exportOn] = useState(() => isFeatureOn('project-export'));
  const [homeDownloadOn] = useState(() => isFeatureOn('home-download'));
  const [exportProject, setExportProject] = useState(null);
  const [openAllView, setOpenAllView] = useState(() => {
    try { return window.localStorage.getItem('survey.openAllView') === 'grid' ? 'grid' : 'list'; } catch (_e) { return 'list'; }
  });
  const pickOpenAllView = (view) => {
    setOpenAllView(view);
    try { window.localStorage.setItem('survey.openAllView', view); } catch (_e) { /* private mode */ }
  };
  const openAllSheets = (project, files) => {
    // The same set and order the viewer's sheet bar uses (sheetSet.js).
    const sheets = projectSheets(files, project?.id, storedProjectOrder(projectPreferences, project?.id));
    if (!sheets.length || !onOpenDocument) return;
    // For that sheet only: if it never opens, no later sheet opens in List.
    window.dispatchEvent(new CustomEvent(SHEET_VIEW_EVENT, {
      detail: { view: sheets.length > 1 ? openAllView : 'single', forDocId: sheets[0].id, ids: sheets.map((d) => d.id) },
    }));
    onOpenDocument(sheets[0]);
  };
  const [listTab, setListTab] = useState(() => {
    const offered = { issue: issuesOn, task: issuesOn, photos: photosOn, activity: activityOn };
    return offered[placeOnLoad?.list] ? placeOnLoad.list : 'files';
  });
  // The issue or task showing now (the panel keeps it), for hubPlace.js.
  const [shownItemId, setShownItemId] = useState(openItemId);
  useEffect(() => {
    saveHubPlace(user?.id, { projectId: openId, list: listTab, itemId: listTab === 'issue' || listTab === 'task' ? shownItemId : null });
  }, [user?.id, openId, listTab, shownItemId]);
  // An "assigned to you" email link (Nightly 'item-assign-email', itemLink.js):
  // open its project on the item's list with the item showing, as soon as
  // that project is here. A closed project shows the closed list first.
  // A tab pinned in Teams (teams/teamsPin.js) opens a list, or a drawing
  // once that drawing is listed.
  const pendingDocRef = useRef(null);
  const stopAskingRef = useRef(null);
  useEffect(() => () => stopAskingRef.current?.(), []);
  useEffect(() => {
    const take = () => {
      const link = takePendingItemLink(localProjects.map((p) => p.id));
      if (!link) return;
      const target = localProjects.find((p) => p.id === link.projectId);
      if (accessOn && target?.closed_at && !showClosed) setShowClosed(true);
      setSearch('');
      setOpenId(link.projectId);
      if (isPhoneLayout()) setMobileDrillOpenId(link.projectId);
      const offered = { files: true, issue: issuesOn, task: issuesOn, photos: photosOn, activity: activityOn };
      setListTab(offered[link.list] ? link.list : 'files');
      setOpenItemId(link.itemId || null);
      pendingDocRef.current = link.docId ? { projectId: link.projectId, docId: link.docId } : null;
      stopAskingRef.current?.();
      // Not in that project any more: it opens where it is, or a toast says why not.
      stopAskingRef.current = link.docId ? openLinkedDocument(link.docId, { onAsked: () => { pendingDocRef.current = null; } }) : null;
    };
    take();
    window.addEventListener(ITEM_LINK_EVENT, take);
    return () => window.removeEventListener(ITEM_LINK_EVENT, take);
  }, [localProjects, accessOn, showClosed, issuesOn, photosOn, activityOn]);
  useEffect(() => {
    const want = pendingDocRef.current;
    if (!want || !onOpenDocument) return;
    const doc = localDocs.find((d) => d.id === want.docId && d.project_id === want.projectId);
    if (!doc) return;
    pendingDocRef.current = null;
    stopAskingRef.current?.();
    onOpenDocument(doc);
  });
  const projectRoleFor = (proj) => {
    if (!proj || !user?.id) return 'viewer';
    if (proj.user_id == null || proj.user_id === user.id) return 'owner';
    const row = (collabByProject.get(proj.id) || []).find((r) => r?.user_id === user.id && (r.status == null || r.status === 'active'));
    return row?.role === 'owner' || row?.role === 'editor' ? row.role : 'viewer';
  };
  const canTransferOpenFiles = projectRoleFor(open) !== 'viewer';
  const sendButtons = (project) => onSendProjectTransfer && projectRoleFor(project) !== 'viewer' && (
    <>
      <button type="button" className="btn" onClick={() => onSendProjectTransfer(project, 'walkthru')}><Icon name="walkthruApp" size={14} />Send to Walkthru</button>
      <button type="button" className="btn" onClick={() => onSendProjectTransfer(project, 'plot')}><Icon name="plotApp" size={14} />Send to Plot</button>
    </>
  );
  const itemMembers = (proj) => {
    if (!proj) return [];
    const activeIds = new Set((collabByProject.get(proj.id) || [])
      .filter((r) => r?.user_id != null && (r.status == null || r.status === 'active'))
      .map((r) => r.user_id));
    const ownerId = proj.user_id ?? user?.id ?? null;
    return projectTeam(proj)
      .filter((id) => id === ownerId || activeIds.has(id))
      .map((id) => ({ id, name: lookupMember(id)?.name || 'Teammate', email: lookupMember(id)?.email || '' }));
  };

  // Team member-ids for a project — owner first, then real collaborator rows
  // from `project_collaborators`, then any ids carried on the project row,
  // deduped. A project's owner is the row's `user_id` (or `members[0]` for a
  // freshly created local project); it falls back to the signed-in user so a
  // project is never owner-less / empty.
  const projectTeam = useCallback((proj) => {
    if (!proj) return [];
    const projMembers = Array.isArray(proj.members) ? proj.members : [];
    // The row's user_id IS the owner, even when they are not in the
    // directory (a project shared with you): falling back to the signed-in
    // user here made every viewer the "Owner" and the real owner a
    // "Teammate" (deep test 2026-11-10).
    const ownerId = proj.user_id ?? projMembers[0] ?? user?.id ?? null;
    const ids = [];
    if (ownerId != null) ids.push(ownerId);
    (collabByProject.get(proj.id) || []).forEach((r) => {
      if (r?.user_id != null && !ids.includes(r.user_id)) ids.push(r.user_id);
    });
    projMembers.forEach((id) => { if (id != null && !ids.includes(id)) ids.push(id); });
    return ids;
  }, [user?.id, memberById, collabByProject]);

  // A member's role IN THIS project: the owner, else their own
  // project_collaborators row. The directory holds one record per person, so
  // its role cannot answer this (you own one project and view another).
  const memberRoleIn = useCallback((proj, id) => {
    if (!proj || id == null) return 'Member';
    if (id === projectTeam(proj)[0]) return 'Owner';
    const row = (collabByProject.get(proj.id) || []).find((r) => r?.user_id === id);
    const role = String(row?.role || '');
    return role ? role.charAt(0).toUpperCase() + role.slice(1) : 'Member';
  }, [projectTeam, collabByProject]);

  // Seed member records for the Manage Team modal — owner first, resolved
  // against the directory. The modal fetches its own live collaborator +
  // pending-invite rows; this seed mainly supplies the creator row (which is
  // implicit owner and not a `project_collaborators` row). Memoized so the
  // modal keeps a stable list while it's open.
  const teamModalMembers = useMemo(() => {
    if (!teamModalProject) return [];
    const added = teamModalProject.created_at
      ? new Date(teamModalProject.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
      : '';
    return projectTeam(teamModalProject).map((id) => {
      const m = memberById.get(id) || null;
      const name = m?.name || (memberRoleIn(teamModalProject, id) === 'Owner' ? 'Project owner' : 'Teammate');
      return {
        id,
        name,
        initials: m ? initialsOf(m.name) : '—',
        email: m?.email || '',
        role: memberRoleIn(teamModalProject, id),
        color: m?.color || userColorFill(id),
        added,
      };
    });
  }, [teamModalProject, memberById, projectTeam, memberRoleIn]);

  /* ---- Project-list mutations (local state) ---------------------------- */

  // Wait for the created project to reach the list before opening it.
  useEffect(() => {
    if (!createdProjectId || !localProjects.some((project) => project.id === createdProjectId)) return;
    setSearch('');
    setShowClosed(false);
    setOpenId(createdProjectId);
    if (isPhoneLayout()) setMobileDrillOpenId(createdProjectId);
    onCreatedProjectOpened?.((currentId) => currentId === createdProjectId ? null : currentId);
  }, [createdProjectId, localProjects, onCreatedProjectOpened]);

  const handleNewProject = useCallback(() => {
    // Defer to the host flow if provided, otherwise create a local project so
    // the button is never a dead no-op.
    if (onCreateProject) {
      onCreateProject();
      return;
    }
    const id = nextLocalId();
    const proj = {
      id, name: `Untitled Project ${localProjects.length + 1}`,
      members: user?.id != null ? [user.id] : [],
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    setLocalProjects((prev) => [proj, ...prev]);
    setOpenId(id);
  }, [onCreateProject, localProjects, user]);

  const duplicateProjects = useCallback(async (ids) => {
    const targets = pickByIds(localProjects, ids);
    if (onDuplicateProjects && targets.length > 0) {
      await onDuplicateProjects(targets);
      setSelProj(new Set());
      return;
    }
    setLocalProjects((prev) => {
      const out = [...prev];
      ids.forEach((id) => {
        const src = prev.find((p) => p.id === id);
        if (!src) return;
        out.push({ ...src, id: nextLocalId(), name: `${src.name} (copy)`, updated_at: new Date().toISOString() });
      });
      return out;
    });
  }, [localProjects, onDuplicateProjects]);

  const deleteProjects = useCallback(async (ids) => {
    const set = new Set(ids);
    const selectedProjects = localProjects.filter((p) => set.has(p.id));
    if (onDeleteProjects && selectedProjects.length > 0) {
      const didDelete = await onDeleteProjects(selectedProjects);
      if (!didDelete) return;
    }
    setLocalProjects((prev) => prev.filter((p) => !set.has(p.id)));
    setLocalDocs((prev) => prev.filter((d) => !set.has(d.project_id)));
    setSelProj(new Set());
  }, [localProjects, onDeleteProjects]);

  // `expectedName` is the name the user saw when they began renaming. Another
  // tab can rename the project meanwhile and refresh `localProjects`, so the
  // save checks against what the user saw, not the refreshed name, and a
  // rename made elsewhere is never silently overwritten.
  const renameProject = useCallback((id, name, expectedName) => {
    const project = localProjects.find((item) => item.id === id);
    setLocalProjects((prev) => prev.map((p) => (
      p.id === id ? { ...p, name, updated_at: new Date().toISOString() } : p
    )));
    if (!project || !onRenameProject) return undefined;
    const seen = typeof expectedName === 'string' ? { ...project, name: expectedName } : project;
    // Not saved (no connection, no access): put the name back at once. The
    // parent re-reads the list too, but offline that read can't answer (#2208).
    return Promise.resolve(onRenameProject(seen, name)).then((saved) => {
      if (saved !== false && saved !== 'changed') return true;
      setLocalProjects((prev) => prev.map((p) => (
        p.id === id && p.name === name ? { ...p, name: project.name, updated_at: project.updated_at } : p
      )));
      // Renamed somewhere else meanwhile: the window closes, so the next try
      // starts from the name it has now.
      return saved === 'changed';
    });
  }, [localProjects, onRenameProject]);

  /* Renaming a project is an EDIT, so it offers the same Cancel / Save pair
     Templates does, in the same place — the header's subtitle row (owner,
     2026-09-22). Before this, the name field committed silently on blur: there
     was no way to back out of a half-typed name and nothing told you the name
     had already changed. `nameDraft` holds the pending text for one project;
     while it differs from the saved name the pair appears. Enter saves, Escape
     cancels, and the pair is the only other way out — blur no longer commits,
     because a Save button that does not have to be pressed is a lie.
     Everything else on this screen (reordering files, team membership,
     preferences) still saves the moment you do it, so none of those raise the
     pair. */
  const [nameDraft, setNameDraft] = useState(null); // { id, value } | null
  const draftProject = nameDraft ? (projectById.get(nameDraft.id) || null) : null;
  const nameDirty = !!(draftProject && nameDraft.value.trim() && nameDraft.value.trim() !== draftProject.name);
  const editProjectName = useCallback((id, value) => setNameDraft((draft) => (
    draft && draft.id === id
      ? { ...draft, value }
      : { id, value, baseName: projectById.get(id)?.name ?? '' }
  )), [projectById]);
  const cancelProjectName = useCallback(() => setNameDraft(null), []);
  // Not inside a setNameDraft updater: updaters run during render, and
  // renameProject calls the parent's onRenameProject (a setState up the tree).
  const saveProjectName = useCallback(() => {
    if (!nameDraft) return;
    const name = nameDraft.value.trim();
    const project = projectById.get(nameDraft.id);
    setNameDraft(null);
    if (project && name && name !== project.name) renameProject(nameDraft.id, name, nameDraft.baseName);
  }, [nameDraft, projectById, renameProject]);
  // A draft belongs to one project. Once that project is no longer the one on
  // screen (desktop panel or phone drill-down), the draft is dropped rather
  // than carried across to another project's name.
  const draftOwnerIds = `${open?.id ?? ''}|${mobileDrillProject?.id ?? ''}`;
  useEffect(() => {
    setNameDraft((draft) => (draft && !draftOwnerIds.split('|').includes(String(draft.id)) ? null : draft));
  }, [draftOwnerIds]);
  const projectNameField = (project) => ({
    value: nameDraft && nameDraft.id === project.id ? nameDraft.value : project.name,
    // #2487: the database keeps 255 characters; the field stops there.
    maxLength: PROJECT_NAME_MAX,
    onChange: (e) => editProjectName(project.id, e.target.value),
    onKeyDown: (e) => {
      if (e.key === 'Enter') { e.preventDefault(); saveProjectName(); e.currentTarget.blur(); }
      else if (e.key === 'Escape') { e.preventDefault(); cancelProjectName(); e.currentTarget.blur(); }
    },
  });
  const projectSaveRow = (className) => (nameDirty ? (
    <span className={className}>
      <button type="button" className="hub-btn" onClick={cancelProjectName}>Cancel</button>
      <button type="button" className="hub-btn hub-btn--primary" onClick={saveProjectName}>Save</button>
    </span>
  ) : null);

  const reorderProjects = useCallback((fromId, toId) => {
    if (fromId == null || toId == null || fromId === toId) return;
    const out = [...localProjects];
    const fi = out.findIndex((p) => p.id === fromId);
    const ti = out.findIndex((p) => p.id === toId);
    if (fi < 0 || ti < 0) return;
    const [moved] = out.splice(fi, 1);
    out.splice(ti, 0, moved);
    setLocalProjects(out);
    onProjectPreferencesChange?.({ projectOrder: out.map((project) => project.id) });
  }, [localProjects, onProjectPreferencesChange]);

  /* ---- Document mutations (local state) -------------------------------- */

  // Add files — opens a real OS file picker (a hidden <input type="file">).
  // `forProject` is the project the picked files should land in; it's stashed
  // on a ref so the input's onChange knows the destination.
  const addFiles = useCallback((forProject) => {
    const target = forProject || open;
    if (!target) return;
    if (onSuiteImport) { onSuiteImport({ project: target }); return; }
    // Real upload path: hand the destination project id to the host so the
    // file is uploaded and saved INTO that project, surviving tab switches
    // and reloads. `open: false` — a file added to a project is just saved
    // into it, not opened in the viewer. Falls back to the local OS picker
    // only when no host handler is wired (e.g. the standalone dev preview).
    if (onUpload) { onUpload(target.id, { open: false }); return; }
    pendingPickProject.current = target.id;
    if (fileInputRef.current) {
      fileInputRef.current.value = ''; // allow re-picking the same file
      fileInputRef.current.click();
    }
  }, [open, onSuiteImport, onUpload]);

  // Receives the real File objects chosen in the OS picker and maps each into
  // the document shape, attaching them to the pending project.
  const handleFilesPicked = useCallback((fileList) => {
    const projId = pendingPickProject.current;
    const files = Array.from(fileList || []);
    if (projId == null || files.length === 0) return;
    const proj = localProjects.find((p) => p.id === projId);
    const now = new Date().toISOString();
    const docs = files.map((file) => ({
      id: nextLocalId(),
      name: file.name,
      file_size: file.size,
      project_id: projId,
      owner: user?.id ?? (proj?.members?.[0] ?? null),
      created_at: now,
      updated_at: now,
    }));
    setLocalDocs((prev) => [...prev, ...docs]);
  }, [localProjects, user]);

  const duplicateFiles = useCallback(async (docIds) => {
    if (!canTransferOpenFiles) return;
    const targets = pickByIds(openFiles, docIds);
    if (onDuplicateDocuments && targets.length > 0) {
      await onDuplicateDocuments(targets, open.id);
      setSelFiles(new Set());
      return;
    }
    const clones = targets.map((file) => {
      const cloneId = nextLocalId();
      return { ...file, id: cloneId, name: `${file.name} (copy)`, updated_at: new Date().toISOString() };
    });
    if (clones.length) setLocalDocs((prev) => [...prev, ...clones]);
  }, [canTransferOpenFiles, open, openFiles, onDuplicateDocuments]);

  const deleteFiles = useCallback((docIds) => {
    const targets = pickByIds(openFiles, docIds);
    if (targets.length === 0) return;
    // Real delete: hand the documents to the host so they are removed from
    // Supabase and STAY deleted across tab switches and reloads. The host
    // refreshes the document list, which re-syncs this view. Falls back to a
    // local-only removal when no host handler is wired (dev preview).
    // The visible-selection hook drops archived files. Don't clear a
    // different selection when a row action or rejected request returns.
    if (onDeleteDocuments) return onDeleteDocuments(targets);
    const ids = new Set(targets.map((d) => d.id).filter((x) => x != null));
    setLocalDocs((prev) => prev.filter((d) => !ids.has(d.id)));
    setSelFiles(new Set());
  }, [openFiles, onDeleteDocuments]);

  const reorderFiles = useCallback((fromId, toId) => {
    if (fromId == null || toId == null || fromId === toId || !open) return;
    const slice = localDocs.filter((document) => document.project_id === open.id);
    const rest = localDocs.filter((document) => document.project_id !== open.id);
    const from = slice.findIndex((document) => document.id === fromId);
    const to = slice.findIndex((document) => document.id === toId);
    if (from < 0 || to < 0) return;
    const [moved] = slice.splice(from, 1);
    slice.splice(to, 0, moved);
    setLocalDocs([...rest, ...slice]);
    onProjectPreferencesChange?.((currentPreferences) => (
      mergeProjectDocumentOrder(
        currentPreferences,
        open.id,
        slice.map((document) => document.id),
      )
    ));
  }, [localDocs, open, onProjectPreferencesChange]);

  // Move or copy the given document ids to a destination project. 'move'
  // re-parents the originals; 'copy' clones them into the destination and
  // leaves the originals in place. Ids are resolved against the OPEN
  // project's current files — a stale id (doc deleted/moved meanwhile) is a
  // silent no-op, never a wrong target.
  const moveCopyFiles = useCallback(async (docIds, destId, mode) => {
    if (!canTransferOpenFiles || destId == null) return;
    const targets = pickByIds(openFiles, docIds);
    const ids = new Set(targets.map((d) => d.id));
    if (ids.size === 0) return;
    // The dialog can turn a Copy into a Move.
    const locked = mode === 'move' ? lockedBlock(targets, 'move') : null;
    if (locked) throw new Error(locked);
    if (onMoveCopyDocuments) {
      await onMoveCopyDocuments(targets, destId, mode, { tells: false });
      setSelFiles(new Set());
      return;
    }
    setLocalDocs((prev) => {
      if (mode === 'copy') {
        const clones = prev
          .filter((d) => ids.has(d.id))
          .map((d) => ({
            ...d, id: nextLocalId(), project_id: destId,
            updated_at: new Date().toISOString(),
          }));
        return [...prev, ...clones];
      }
      return prev.map((d) => (
        ids.has(d.id)
          ? { ...d, project_id: destId, updated_at: new Date().toISOString() }
          : d
      ));
    });
    setSelFiles(new Set());
  }, [canTransferOpenFiles, openFiles, onMoveCopyDocuments]);

  const copyFile = useCallback((f) => { if (canTransferOpenFiles && f) setClipboard(f); }, [canTransferOpenFiles]);
  const pasteFile = useCallback(async () => {
    if (!clipboard || !canTransferOpenFiles) return;
    if (onDuplicateDocuments) {
      await onDuplicateDocuments([clipboard], open.id);
      return;
    }
    setLocalDocs((prev) => [
      ...prev,
      { ...clipboard, id: nextLocalId(), project_id: open.id, name: `${clipboard.name} (copy)`, updated_at: new Date().toISOString() },
    ]);
  }, [clipboard, canTransferOpenFiles, open, onDuplicateDocuments]);

  /* ---- Render ---------------------------------------------------------- */

  const projectAppFiles = (project, walks, files, phone = false) => walkthruTabOn && (
    <ProjectAppFiles
      project={project}
      walks={walks}
      documents={files}
      query={fileSearch}
      canEdit={projectRoleFor(project) !== 'viewer'}
      onImportWalk={onImportWalk}
      onImportPlot={onImportPlot}
      phone={phone}
    />
  );

  const closedToggle = accessOn && (closedTotal > 0 || showClosed) ? (
    <button type="button" className="projects-closed-toggle" data-projects-closed-toggle onClick={() => setShowClosed((v) => !v)}>
      {showClosed ? 'Back to open projects' : `Show closed projects (${closedTotal})`}
    </button>
  ) : null;
  const actions = (
    <>
      <div className="projects-mobile-search-actions hub-mobile-search-actions">
        {mobileDrillProject ? (
          <button
            type="button"
            className="projects-mobile-back-button"
            onClick={closeMobileProject}
          >
            {/* Owner 2026-10-02: back is chevronLeft, as everywhere else. This
                one was still a right arrow turned round by CSS. */}
            <span style={{ display: 'inline-flex' }}><Icon name="chevronLeft" size={11} /></span>Projects
          </button>
        ) : null}
        <Search
          placeholder={mobileDrillProject ? 'Search files' : 'Search projects'}
          width="100%"
          value={mobileDrillProject ? fileSearch : search}
          onChange={mobileDrillProject ? (value) => { setFileSearch(value); setListTab('files'); } : setSearch}
        />
        {/* Cancel / Save take the gold action's place at the right end of this
            row while a project name is being edited — the same slot "New
            project" holds otherwise. */}
        {projectSaveRow('hub-mobile-save-row')}
        {!mobileDrillProject ? (
          <button className="btn primary projects-mobile-create-button hub-mobile-primary-action" onClick={handleNewProject}>
            <Icon name="plus" size={12} />New project
          </button>
        ) : onSuiteImport && projectRoleFor(mobileDrillProject) !== 'viewer' ? (
          <button type="button" className="btn primary projects-mobile-create-button hub-mobile-primary-action" aria-haspopup="dialog" onClick={() => addFiles(mobileDrillProject)}>
            <Icon name="plus" size={12} />New / Import
          </button>
        ) : null}
      </div>
      <div className="projects-desktop-search">
        <Search placeholder="Search projects" value={search} onChange={setSearch} />
      </div>
    </>
  );
  const mobileProjectActions = (
    <div className="projects-mobile-select-row mobile-header-select-row">
      <SectionIconButton
        data-testid="project-select-toggle"
        action="select"
        label={jobsEdit ? 'Done' : 'Select'}
        nothingToSelect={filtered.length === 0}
        active={jobsEdit}
        className="mobile-header-select-button"
        onClick={() => { const next = !jobsEdit; setJobsEdit(next); if (!next) setSelProj(new Set()); }}
      />
      {jobsEdit && (() => {
        const allSel = selCount === filtered.length && filtered.length > 0;
        return (
          <span className="documents-select-actions projects-mobile-select-actions mobile-header-select-actions">
            <SelectModeButtons
              phone
              count={selCount}
              allSelected={allSel}
              total={filtered.length}
              can={projectSelectionCan(filtered.filter((p) => selProj.has(p.id)), user?.id, projectRoleFor)}
              onToggleAll={() => setSelProj(allSel ? new Set() : new Set(filtered.map((p) => p.id)))}
              onDuplicate={() => { duplicateProjects([...selProj]); setSelProj(new Set()); }}
              onShare={() => { const first = filtered.find((p) => selProj.has(p.id)); if (first) onShare && onShare(first); }}
              onDelete={() => { void deleteProjects([...selProj]); }}
              deleteProps={{ 'data-testid': 'delete-selected-projects' }}
            />
          </span>
        );
      })()}
    </div>
  );
  // Files only: Issues, Tasks and Photos have a Select of their own (KAL-1018).
  const mobileFileSelectRow = mobileDrillProject && listTab === 'files' ? (
    <div className="projects-mobile-select-row mobile-header-select-row">
      <SectionIconButton
        action="select"
        label={fileSelect ? 'Done' : 'Select'}
        nothingToSelect={mobileDrillFiles.length === 0}
        active={fileSelect}
        className="mobile-header-select-button"
        onClick={() => { const next = !fileSelect; setFileSelect(next); if (!next) setSelFiles(new Set()); }}
      />
      {fileSelect && (() => {
        const selectedFiles = mobileDrillFiles.filter((f) => selFiles.has(f.id));
        const c = selectedFiles.length;
        const allSel = c === mobileDrillFiles.length && mobileDrillFiles.length > 0;
        return (
          <span className="documents-select-actions projects-mobile-select-actions mobile-header-select-actions">
            <SelectModeButtons
              phone
              count={c}
              allSelected={allSel}
              total={mobileDrillFiles.length}
              onToggleAll={() => setSelFiles(allSel ? new Set() : new Set(mobileDrillFiles.map((f) => f.id)))}
              onDuplicate={canTransferOpenFiles ? () => { duplicateFiles(selectedFiles.map((f) => f.id)); setSelFiles(new Set()); } : undefined}
              onMove={canTransferOpenFiles ? () => openMoveCopy(selectedFiles, 'move') : undefined}
              onCopy={canTransferOpenFiles ? () => openMoveCopy(selectedFiles, 'copy') : undefined}
              can={manageCan(selectedFiles, mobileDrillProject, user?.id)}
              onShare={onShareDocument ? () => onShareDocument(selectedFiles) : undefined}
              onDelete={() => deleteFiles(selectedFiles.map((f) => f.id))}
            />
          </span>
        );
      })()}
    </div>
  ) : null;
  const mobileFileActions = open ? (
    <div className="projects-mobile-action-row two">
      {projectRoleFor(open) !== 'viewer' ? <button className={onSuiteImport ? "btn primary" : "btn"} aria-haspopup={onSuiteImport ? "dialog" : undefined} onClick={() => addFiles(open)}><Icon name={onSuiteImport ? 'plus' : 'upload'} size={12} />{onSuiteImport ? 'New / Import' : 'Add files'}</button> : null}
      <button className="btn" onClick={() => setTeamModalProject(open)}><Icon name="users" size={12} />Team</button>
    </div>
  ) : null;
  const mobileHeaderSelectRow = mobileDrillProject ? mobileFileSelectRow : mobileProjectActions;
  const subtitle = (
    <>
      {/* The count first, then Cancel / Save when a project name is being
          edited — the same order and the same 8px gap as Templates. */}
      <span className="projects-desktop-summary" style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
        {/* Polish round 2 (2026-10-04): just the count, as on the phone and on
            Templates. The old tail ("expand any to see its files and team")
            described the retired tree; desktop is a list + detail now. */}
        <span><b>{filtered.length}</b> {filtered.length === 1 ? 'project' : 'projects'}</span>
        {projectSaveRow('hub-desktop-save-row')}
      </span>
      <span className="projects-mobile-summary" style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
        {/* Select mode counts the picks, as Documents and Archive do. */}
        <span className="projects-mobile-count" aria-live="polite">
          {(mobileDrillProject ? fileSelect && listTab === 'files' : jobsEdit)
            ? <><b>{mobileDrillProject ? mobileDrillFiles.filter((f) => selFiles.has(f.id)).length : selCount}</b> selected</>
            : <><b>{mobileDrillProject ? mobileDrillFiles.length : filtered.length}</b> {mobileDrillProject
              ? (mobileDrillFiles.length === 1 ? 'file' : 'files')
              : (filtered.length === 1 ? 'project' : 'projects')}</>}
        </span>
        {mobileHeaderSelectRow}
      </span>
    </>
  );
  /* Nightly project-access: close / reopen (owner) and leave (anyone but
     the owner). Close acts at once with Undo; leave hides the project at
     once and only tells the server after the 5 s Undo window. */
  const patchProject = (id, patch) => setLocalProjects((cur) => cur.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  const setClosed = async (proj, closed, { quiet = false } = {}) => {
    const before = { closed_at: proj.closed_at || null };
    const after = { closed_at: closed ? new Date().toISOString() : null };
    patchProject(proj.id, after);
    try {
      const { setProjectClosed } = await loadProjectSettings();
      const res = await setProjectClosed(proj.id, closed);
      if (res.error) { patchProject(proj.id, before); showToast(failureWords('Could not save that change', res.error), 'error'); return; }
    } catch (err) {
      patchProject(proj.id, before);
      showToast(failureWords('Could not save that change', err), 'error');
      return;
    }
    onProjectsChanged?.();
    if (quiet) return;
    showToast(closed ? `Closed ${proj.name || 'project'}` : `Reopened ${proj.name || 'project'}`, 'info', {
      action: { label: 'Undo', id: `project:${proj.id}`, onClick: () => setClosed({ ...proj, ...after }, !closed, { quiet: true }) },
      duration: 5000,
    });
  };
  const leaveProjectNow = (proj) => {
    let undone = false;
    const unhide = () => setLeavingIds((cur) => { const n = new Set(cur); n.delete(proj.id); return n; });
    setLeavingIds((cur) => new Set(cur).add(proj.id));
    const undo = () => { undone = true; unhide(); };
    const toastId = showToast(`You left ${proj.name || 'the project'}`, 'info', {
      action: { label: 'Undo', id: `leave:${proj.id}`, onClick: undo },
      onEvict: undo,
      duration: 5000,
    });
    // Loaded now, so a window that closes meanwhile can still send it.
    const settings = loadProjectSettings();
    settings.catch(() => {});
    afterUndoWindow(async () => {
      dismissToast(toastId);
      if (undone) return;
      try {
        const { leaveProject } = await settings;
        const res = await leaveProject(proj.id, user?.id);
        if (res.error) { showToast(failureWords('Could not save that change', res.error), 'error'); return; }
        await onProjectsChanged?.();
      } catch {
        showToast('Could not confirm whether you left the project. Refresh and try again.', 'error');
      } finally {
        unhide();
      }
    }, 5000);
  };
  /* Owner 2026-10-27: slide a project or file row left for the same actions
     as its ⋮ menu, in the select-mode order, with the same owner rules. A
     file outside the open project (Recent) only offers Share and Delete. */
  const projectSwipeActions = (p) => {
    const ownerOnly = canManageProject(p, user?.id) || 'Only the project owner can do this';
    const canCopy = projectRoleFor(p) !== 'viewer' || VIEWER_CANNOT_COPY;
    return buildSwipeActions({
      lead: 'share',
      onDuplicate: () => duplicateProjects([p.id]),
      onShare: onShare ? () => onShare(p) : undefined,
      onDelete: () => deleteProjects([p.id]),
      can: { duplicate: canCopy, share: ownerOnly, delete: ownerOnly },
    });
  };
  const fileSwipeActions = (f) => {
    const project = projectById.get(f.project_id) || null;
    const manage = canManageProjectFile(f, project, user?.id) || 'Only the uploader or project owner can do this';
    const inOpen = Boolean(open && f.project_id === open.id);
    const canTransfer = inOpen && canTransferOpenFiles;
    return buildSwipeActions({
      lead: 'share',
      onDuplicate: canTransfer ? () => duplicateFiles([f.id]) : undefined,
      onMove: canTransfer ? () => openMoveCopy([f], 'move') : undefined,
      onCopy: canTransfer ? () => openMoveCopy([f], 'copy') : undefined,
      onShare: onShareDocument ? () => onShareDocument([f]) : undefined,
      onDelete: inOpen ? () => deleteFiles([f.id]) : (onDeleteDocuments ? () => onDeleteDocuments([f]) : undefined),
      can: { share: manage, delete: manage === true ? lockedBlock([f], 'delete') || true : manage, move: manage === true ? lockedBlock([f], 'move') || true : manage },
    });
  };
  const renderMobileFileRow = (f, keyPrefix = 'mobile-file', dragHandle = null, siblingNames = null) => {
    const isChecked = selFiles.has(f.id);
    const ownerId = f.user_id ?? f.owner ?? projectTeam(projectById.get(f.project_id))[0] ?? null;
    const owner = lookupMember(ownerId);
    const nameParts = splitFileNameLines(f.name, siblingNames);
    /* Selected in the panel is a --surface-3 step and a gold left edge, the same
       cue the desktop file ledger uses. The check box on its own was the only
       mark a picked row carried. */
    return (
      <SwipeActionsRow key={`${keyPrefix}-${f.id}`} label={f.name} disabled={fileSelect} actions={fileSwipeActions(f)}>
      <div
        data-document-id={f.id}
        data-held-menu=""
        onContextMenu={(event) => { event.preventDefault(); event.stopPropagation(); setFileMenu({ id: f.id, rect: { left: event.clientX, right: event.clientX + 168, top: event.clientY, bottom: event.clientY } }); setTeamMenu(null); }}
        className={`projects-mobile-file-row ${dragHandle ? 'reorderable' : ''}${fileSelect && isChecked ? ' is-selected' : ''}`}
        onClick={() => { if (fileSelect) { toggleFileSel(f.id); return; } onOpenDocument && onOpenDocument(f); }}
        {...keyboardControlProps()}
      >
        {dragHandle}
        <span className="projects-mobile-file-icon"><Icon name="doc" size={15} contentType="document" /></span>
        <div className="projects-mobile-file-copy">
          <div className="projects-mobile-file-name">
            <span className="projects-mobile-file-name-head">{nameParts.head}</span>
            {nameParts.tail ? <span className="projects-mobile-file-name-tail">{nameParts.tail}</span> : null}
          </div>
          <span>{[mobileDrillProject ? null : projectNameForFile(f), owner?.name?.split(' ')[0], shortWhen(f)].filter(Boolean).join(' · ')}</span>
        </div>
        {fileSelect ? (
          <span
            {...checkboxProps(isChecked, () => toggleFileSel(f.id), `Select ${f.name}`)}
                        onClick={(e) => { e.stopPropagation(); toggleFileSel(f.id); }}
            className={`projects-mobile-check ${isChecked ? 'checked' : ''}`}
          >
            {isChecked ? <Icon name="check" size={11} color="var(--accent-text)" /> : null}
          </span>
        ) : (
          <button
            aria-haspopup="menu"
            onClick={(e) => {
              e.stopPropagation();
              const rect = e.currentTarget.getBoundingClientRect();
              setTeamMenu(null);
              setFileMenu((cur) => (cur && cur.id === f.id ? null : { id: f.id, rect }));
            }}
            className="hub-icon-btn"
            aria-label="More" aria-description={f.name} {...tip('More')}
          ><Icon name="more" size={14} /></button>
        )}
      </div>
      </SwipeActionsRow>
    );
  };

  return (
    <HubShell
      tab="projects"
      onNav={onNav}
      title="Projects"
      mobileTitle={mobileDrillProject ? (mobileDrillProject.name || 'Untitled project') : null}
      subtitle={subtitle}
      actions={actions}
      userName={user?.name || user?.email?.split('@')[0] || 'You'}
      templatesLocked={templatesLocked}
      mobileSwipeSurfaceRef={mobileSwipeSurfaceRef}
      dropProps={dropProps}
    >
      <div className="projects-tab-body" style={{ padding: '0 8px 8px 8px', flex: 1, minHeight: 0, overflow: 'hidden' }}>
      <div className="projects-desktop-layout">
        {/* LEFT — tree */}
        <div className="card" style={{ padding: 8, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
          {/* Owner 2026-10-01: one header line - the page's one gold action
              on the left, the quiet Select on the right, and Done stays where
              Select was, so the list under it never moves. Owner 2026-10-28:
              the gold button stays in Select mode too; it sheds its noun
              ("New") so the select actions fit beside it. */}
          <div className="hub-section-head hub-panel-head">
            <button
              className={`btn primary hub-new-btn${jobsEdit ? ' is-compact' : ''}`}
              aria-label="New project"
              onClick={handleNewProject}
            >
              <Icon name="plus" size={11} />New<span className="hub-new-btn__noun" aria-hidden="true">&nbsp;project</span>
            </button>
            <div className="hub-select-actions hub-section-actions">
              <SectionIconButton
                data-testid="project-select-toggle"
                action="select"
                label={jobsEdit ? 'Done' : 'Select'}
                nothingToSelect={filtered.length === 0}
                active={jobsEdit}
                onClick={() => { const next = !jobsEdit; setJobsEdit(next); if (!next) setSelProj(new Set()); }}
              />
              {/* Duplicate clones each selected project into the local list;
                  Share opens the share flow for the first selected project;
                  Delete removes each selected project and lets the host
                  persist it when wired. */}
              {jobsEdit && (
                <SelectModeButtons
                  count={selCount}
                  allSelected={selCount === filtered.length && filtered.length > 0}
                  total={filtered.length}
                  can={projectSelectionCan(filtered.filter((p) => selProj.has(p.id)), user?.id, projectRoleFor)}
                  onToggleAll={() => setSelProj(selCount === filtered.length && filtered.length > 0 ? new Set() : new Set(filtered.map((p) => p.id)))}
                  onDuplicate={() => { duplicateProjects([...selProj]); setSelProj(new Set()); }}
                  onShare={() => { const first = filtered.find((p) => selProj.has(p.id)); if (first) onShare && onShare(first); }}
                  onDelete={() => { void deleteProjects([...selProj]); }}
                  deleteProps={{ 'data-testid': 'delete-selected-projects' }}
                />
              )}
            </div>
          </div>
          <div ref={sideListRef} className="slim-scroll hub-side-list" style={{ display: 'flex', flexDirection: 'column', gap: 2, flex: 1, minHeight: 0, overflow: 'auto', paddingRight: 4 }}>
            {/* Polish round 2 (2026-10-04): with no projects at all the
                detail pane's empty state already says "No projects yet", so
                the list stays quiet (as on the phone); it still says when a
                search matches nothing. */}
            {filtered.length === 0 && localProjects.length > 0 && (
              <div className="meta" style={{ fontSize: 12, padding: '14px 8px' }}>
                {!showClosed && closedTotal && !search.trim() ? 'Every project is closed.' : 'No projects match your search.'}
                <ClearSearch query={search} onClear={() => setSearch('')} />
              </div>
            )}
            <SortableRearrangeList ids={filtered.map((p) => p.id)} onReorder={reorderProjects}>
            {filtered.map((p) => {
              const isOpen = open && p.id === open.id;
              const isSel = selProj.has(p.id);
              const isPinned = pinnedIds.has(p.id);
              const projMembers = projectTeam(p);
              const nameTip = tip(p.name, 'right');
              return (
                <SortableRearrangeRow
                  key={p.id}
                  id={p.id}
                >
                  {({ attributes, listeners, isDragging }) => (
                  <SwipeActionsRow label={p.name} disabled={jobsEdit} actions={projectSwipeActions(p)}>
                  <div
                    data-drag-rearrange-row
                    data-project-id={p.id}
                    data-glide={p.id}
                    className={`projects-list-row${(jobsEdit ? isSel : isOpen) ? ' is-selected' : ''}`}
                    data-held-menu=""
                    onContextMenu={(event) => { event.preventDefault(); event.stopPropagation(); setTeamMenu({ id: p.id, rect: { left: event.clientX, right: event.clientX + 184, top: event.clientY, bottom: event.clientY } }); setFileMenu(null); }}
                    onClick={() => { if (jobsEdit) toggleProjSel(p.id); else setOpenId(p.id); }}
                    onFocus={(event) => { if (event.target === event.currentTarget) nameTip.onFocus?.(event); }}
                    onBlur={(event) => { if (event.target === event.currentTarget) nameTip.onBlur?.(event); }}
                    {...keyboardControlProps()}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '28px 1fr auto',
                      gap: 8, alignItems: 'center',
                      /* UX 2026-09-23 (vertical symmetry): the 50px height sets
                         the row; an 8px vertical pad left 34px for a 38.5px
                         name + team stack, which pushed every child ~2px down. */
                      padding: '0 8px', borderRadius: 6,
                      background: jobsEdit ? (isSel ? 'var(--ink-600)' : 'transparent') : (isOpen ? 'var(--ink-600)' : 'transparent'),
                      cursor: isDragging ? 'grabbing' : 'pointer',
                      borderLeft: '2px solid transparent',
                      height: 50, boxSizing: 'border-box',
                      transition: isDragging ? 'none' : 'background 0.15s ease, opacity 0.15s ease',
                    }}
                  >
                    {/* Drag handle / pin marker. Only the handle starts
                        reorder, leaving the rest of the row free for opening
                        or select-mode selection. When the project is pinned,
                        the grabber is replaced by a gold pin icon. */}
                    {isPinned ? (
                      <span role="img" aria-label="Pinned" {...tip('Pinned')} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', lineHeight: 1 }}>
                        <PinIcon size={12} color="var(--gold)" />
                      </span>
                    ) : (
                      <DragRearrangeHandle
                        {...attributes}
                        {...listeners}
                        isDragging={isDragging}
                      />
                    )}
                    <div style={{ minWidth: 0 }} {...nameTip}>
                      {/* lineHeight 1.2 so the stack centres on its ink (2026-09-23). */}
                      <div className="projects-list-row__name" style={{ fontSize: 13, fontWeight: 600, lineHeight: 1.2, whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' }}>{p.name}</div>
                      {/* Owner-avatar stack (first 3 team members) + member
                          count. Every project shows at least the owner glyph —
                          ids are resolved to real initials, never shown raw. */}
                      <ProjectTeamSummary memberIds={projMembers} lookupMember={lookupMember} fileCount={projectFileCount(p.id)} />
                    </div>
                    {jobsEdit ? (
                      /* UX 2026-09-22: an unchecked box is only its edge, so the
                         edge takes --border (3.60:1 on this card). It used to be
                         --ink-300 (= --text-disabled, 2.54:1), which fails
                         contrast on purpose and made an empty box read as a
                         disabled one. All four checkboxes in this file changed;
                         checked stays gold and 1.4px is unchanged. */
                      <span
                        {...checkboxProps(isSel, () => toggleProjSel(p.id), `Select ${p.name}`)}
                        onClick={(e) => { e.stopPropagation(); toggleProjSel(p.id); }}
                        data-drag-keep-fill style={{ width: 14, height: 14, border: `1.4px solid ${isSel ? 'var(--gold)' : 'var(--border-strong)'}`, background: isSel ? 'var(--gold)' : 'transparent', borderRadius: 'var(--radius-check)', padding: 0, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', marginRight: 4 }}
                      >
                        {isSel && <Icon name="check" size={10} color="var(--accent-text)" />}
                      </span>
                    ) : (
                      <button
                        aria-haspopup="menu"
                        onClick={(e) => {
                          e.stopPropagation();
                          // Toggle the portalled popup; snapshot the trigger's
                          // rect so the menu anchors to it.
                          const rect = e.currentTarget.getBoundingClientRect();
                          setFileMenu(null);
                          setTeamMenu((cur) => (cur && cur.id === p.id ? null : { id: p.id, rect }));
                        }}
                        className="hub-icon-btn"
                        aria-label="More" aria-description={p.name} {...tip('More')}
                      ><Icon name="more" size={14} /></button>
                    )}
                  </div>
                  </SwipeActionsRow>
                  )}
                </SortableRearrangeRow>
              );
            })}
            </SortableRearrangeList>
            {closedToggle}
          </div>
        </div>

        {/* RIGHT — open project */}
        <div ref={openPaneRef} data-project-drop-pane className="card projects-open-pane" style={{ overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
          {open && (
            <>
              <div className="projects-open-head" style={{ padding: '14px 18px', borderBottom: '1px solid var(--ink-500)', display: 'flex', alignItems: 'center', gap: 14 }}>
                {accessOn && open.cover_path ? (
                  <Suspense fallback={null}><ProjectCoverLazy project={open} size={44} /></Suspense>
                ) : null}
                <div style={{ flex: 1, minWidth: 0 }}>
                  {/* Inline rename field. Typing raises Cancel / Save in the
                      header's subtitle row; Enter saves, Escape backs out. */}
                  {/* Text-width field (owner 2026-10-01): the rename target
                      is the name itself, not the whole header line. */}
                  <span className="hub-autowidth hub-title-field" data-value={projectNameField(open).value} style={{ fontSize: 22, fontWeight: 700, letterSpacing: '-0.015em' }}>
                  <input
                    size={1}
                    key={open.id}
                    {...projectNameField(open)}
                    aria-label="Project name"
                    {...hoverOnly(tip('Click to rename'))}
                    onDoubleClick={(e) => e.currentTarget.select()}
                    /* Same dotted rename line as the Templates editor
                       (.hub-rename); it used to turn gold while typing. */
                    className="hub-rename"
                    style={{
                      color: 'var(--bone-100)',
                      padding: '2px 0', cursor: 'text',
                    }}
                  />
                  </span>
                  {accessOn && open.closed_at ? <span className="project-closed-chip" data-project-closed>Closed</span> : null}
                  {accessOn && open.description ? <div className="project-description-line" data-project-description>{open.description}</div> : null}
                </div>
                <div className="projects-open-actions" style={{ display: 'flex', gap: 8, flex: 'none' }}>
                  {accessOn && (
                    <button className="hub-icon-btn" data-project-settings-open aria-label="Project settings" {...tip('Project settings', 'below')} onClick={() => setSettingsProject(open)}>
                      <Icon name="settings" size={14} />
                    </button>
                  )}
                  {/* Add files — opens the OS file picker; picked PDFs are
                      added to this project's document list. */}
                  {projectRoleFor(open) !== 'viewer' ? (
                    <button className={onSuiteImport ? "btn primary" : "btn"} aria-haspopup={onSuiteImport ? "dialog" : undefined} onClick={() => addFiles(open)}><Icon name={onSuiteImport ? 'plus' : 'upload'} size={12} />{onSuiteImport ? 'New / Import' : 'Add files'}</button>
                  ) : null}
                  {!onSuiteImport && onAddFromDrive && projectRoleFor(open) !== 'viewer' ? (
                    <button className="btn" data-project-add-onedrive onClick={() => onAddFromDrive(open)}><Icon name="oneDrive" size={14} />Link PDF from OneDrive</button>
                  ) : null}
                  {!onSuiteImport && onImportOffice && projectRoleFor(open) !== 'viewer' ? (
                    <button type="button" className="btn" onClick={() => onImportOffice(open)}><Icon name="oneDrive" size={14} />From OneDrive / SharePoint</button>
                  ) : null}
                  {/* Kal Voe suite (KAL-594, Nightly flag 'suite'): a Walkthru
                      walk's plan and nodes, as Survey Markers. */}
                  {!onSuiteImport && onAddFromWalkthru && projectRoleFor(open) !== 'viewer' ? (
                    <button className="btn" data-project-add-walkthru onClick={() => onAddFromWalkthru(open)}><Icon name="walkthruApp" size={14} />From Walkthru</button>
                  ) : null}
                  {/* KAL-617 (Nightly 'suite'): a job file (.kvjob) from Plot. */}
                  {!onSuiteImport && onAddFromJobFile && projectRoleFor(open) !== 'viewer' ? (
                    <button className="btn" data-project-add-job onClick={() => onAddFromJobFile(open)}><Icon name="upload" size={12} />From a job file</button>
                  ) : null}
                  {/* KAL-758 (Nightly 'suite'): field changes back to Plot. Send
                      to Plot does it; the second button only shows for a job
                      whose original it can't find (suite/jobProjects.js). */}
                  {sendButtons(open)}
                  {onSendBackToPlot && projectRoleFor(open) !== 'viewer' && isJobProject(open?.id) ? (
                    <button className="btn" data-project-send-plot onClick={() => onSendBackToPlot(open)}><Icon name="plotApp" size={14} />Send back to Plot</button>
                  ) : null}
                  {/* Manage Team — opens the Manage Team modal (NOT the share
                      link modal) for the currently open project. */}
                  <button className="btn" onClick={() => setTeamModalProject(open)}><Icon name="users" size={12} />Manage team</button>
                  <span className="projects-open-tools">
                    <span className="projects-open-search">
                      <Search
                        placeholder="Search documents"
                        label="Search documents"
                        width="100%"
                        shortcut={false}
                        dismissActionSelector="[data-open-all-view], .projects-open-body button"
                        value={fileSearch}
                        onChange={(value) => { setFileSearch(value); setListTab('files'); }}
                      />
                    </span>
                    {/* How the files show, and how Open all opens them. */}
                    <span role="radiogroup" aria-label="View" className="projects-open-all-views">
                      {[['list', 'List'], ['grid', 'Grid']].map(([view, label]) => (
                        <button
                          key={view}
                          type="button"
                          role="radio"
                          aria-checked={openAllView === view}
                          aria-label={label}
                          data-open-all-view={view}
                          className={`projects-open-all-view${openAllView === view ? ' is-picked' : ''}`}
                          onClick={() => { pickOpenAllView(view); setListTab('files'); }}
                          {...tip(label, 'below')}
                        >
                          {view === 'list' ? <Icon name="listRows" size={14} /> : <SheetViewGlyph view="grid" />}
                        </button>
                      ))}
                    </span>
                    {sheetSetOn && openFiles.length > 1 ? (() => {
                      const choice = openAllChoice(openFiles, fileSelect ? selFiles : null);
                      return <button className="btn" data-open-all-sheets onClick={() => openAllSheets(open, choice.files)}><Icon name="pages" size={12} />{choice.label}</button>;
                    })() : null}
                  </span>
                </div>
              </div>

              {tabsOn && <ProjectItemsTabs value={listTab} onChange={(t) => { setOpenItemId(null); setListTab(t); }} issues={issuesOn} activity={activityOn} photos={photosOn} />}
              {photosOn && listTab === 'photos' ? (isPhoneLayout() ? <div style={{ flex: 1 }} /> : (
                <Suspense fallback={<div style={{ flex: 1 }} />}>
                  <ProjectPhotosPanelLazy project={open} user={user} role={projectRoleFor(open)} lookupMember={lookupMember} itemsOn={issuesOn} onOpenItem={openItemFromPhoto} />
                </Suspense>
              )) : activityOn && listTab === 'activity' ? (isPhoneLayout() ? <div style={{ flex: 1 }} /> : (
                <ProjectActivityPanel project={open} user={user} lookupMember={lookupMember} documents={openFiles} onOpenDocument={onOpenDocument} />
              )) : issuesOn && listTab !== 'files' ? (isPhoneLayout() ? <div style={{ flex: 1 }} /> : (
                <ProjectItemsPanel
                  project={open}
                  kind={listTab}
                  user={user}
                  role={projectRoleFor(open)}
                  members={itemMembers(open)}
                  lookupMember={lookupMember}
                  documents={openFiles}
                  onOpenDocument={onOpenDocument}
                  phone={false}
                  photosOn={photosOn}
                  openItemId={openItemId}
                  onShownItemChange={setShownItemId}
                />
              )) : (
              <div className="projects-open-body" style={{ display: 'grid', gap: 0, flex: 1, overflow: 'hidden' }}>
                {/* Files */}
                <div ref={filesBoxRef} className="slim-scroll" style={{ padding: '10px 14px', overflow: 'auto', position: 'relative', ...placeStyle() }}>
                  <KeepPlace key={open.id} items={shownFiles} box={filesBoxRef} />
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4, height: 28, marginBottom: 4, overflow: 'hidden', flexWrap: 'nowrap', justifyContent: 'space-between' }}>
                    <span className="hub-section-label" style={{ fontSize: 11, letterSpacing: 0, color: 'var(--ink-200)', fontWeight: 600 }}>Files<span className="hub-section-count">{shownFiles.length}</span></span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4, flex: 'none' }}>
                      <SectionIconButton
                        action="select"
                        label={fileSelect ? 'Done' : 'Select'}
                        nothingToSelect={shownFiles.length === 0}
                        active={fileSelect}
                        onClick={() => { const next = !fileSelect; setFileSelect(next); if (!next) setSelFiles(new Set()); }}
                      />
                      {fileSelect && (() => {
                        // Effective selection is DERIVED from the current rows
                        // — never the raw id set, which may hold stale ids of
                        // docs that were removed/moved since being checked.
                        const selectedFiles = shownFiles.filter((f) => selFiles.has(f.id));
                        const c = selectedFiles.length;
                        const allSel = c === shownFiles.length && shownFiles.length > 0;
                        /* Duplicate clones each selected file in place;
                           Move / Copy open the picker already set to that
                           mode, so the user only chooses the destination
                           project; Share targets the selected document;
                           Delete removes each selected file locally. */
                        return (
                          <SelectModeButtons
                            count={c}
                            allSelected={allSel}
                            total={shownFiles.length}
                            onToggleAll={() => setSelFiles(allSel ? new Set() : new Set(shownFiles.map((f) => f.id)))}
                            onDuplicate={canTransferOpenFiles ? () => { duplicateFiles(selectedFiles.map((f) => f.id)); setSelFiles(new Set()); } : undefined}
                            onMove={canTransferOpenFiles ? () => openMoveCopy(selectedFiles, 'move') : undefined}
                            onCopy={canTransferOpenFiles ? () => openMoveCopy(selectedFiles, 'copy') : undefined}
                            can={manageCan(selectedFiles, open, user?.id)}
                            onShare={onShareDocument ? () => onShareDocument(selectedFiles) : undefined}
                            onDelete={() => deleteFiles(selectedFiles.map((f) => f.id))}
                          />
                        );
                      })()}
                    </div>
                  </div>
                  {shownFiles.length > 0 && openAllView === 'list' && <div className="projects-file-grid" style={{ display: 'grid', gap: 12, padding: '0 10px 6px', fontSize: 11, color: 'var(--ink-200)', letterSpacing: 0 }}>
                    <span></span><span></span><span>Name</span><span className="projects-file-editor-head">Owner</span><span>Edited</span><span></span>
                  </div>}
                  {openFiles.length === 0 ? (
                    <EmptyState
                      icon="doc"
                      line={noFilesLine}
                      description={filesUnread ? undefined : projectRoleFor(open) !== 'viewer' ? 'Make a new document, or bring in a PDF.' : 'Files people add here show up in this list.'}
                      actionLabel={filesUnread ? null : projectRoleFor(open) !== 'viewer' ? (onSuiteImport ? 'New / Import' : 'Add files') : null}
                      onAction={() => addFiles(open)}
                    />
                  ) : shownFiles.length === 0 ? (
                    <div className="meta" style={{ fontSize: 12, padding: '12px 10px' }}>No files match your search.<ClearSearch query={fileSearch} onClear={() => setFileSearch('')} /></div>
                  ) : openAllView === 'grid' ? (
                    <HomeTiles
                      docs={shownFiles.map((f) => ({ id: f.id, name: f.name, raw: f }))}
                      selectedIds={fileSelect ? selFiles : NONE_PICKED}
                      previewId={null}
                      downloadDocument={downloadForOffline}
                      metaFor={({ raw }) => [lookupMember(raw.user_id ?? raw.owner ?? projectTeam(open)[0])?.name?.split(' ')[0], shortWhen(raw)].filter(Boolean).join(' · ')}
                      onClick={(_event, { raw }) => { if (fileSelect) toggleFileSel(raw.id); else onOpenDocument?.(raw); }}
                      onDoubleClick={() => {}}
                      onContextMenu={(event, { id }) => { event.preventDefault(); event.stopPropagation(); setFileMenu({ id, rect: { left: event.clientX, right: event.clientX + 168, top: event.clientY, bottom: event.clientY } }); setTeamMenu(null); }}
                      onMore={(event, { id }) => {
                        event.stopPropagation();
                        const rect = event.currentTarget.getBoundingClientRect();
                        setTeamMenu(null);
                        setFileMenu((cur) => (cur && cur.id === id ? null : { id, rect }));
                      }}
                    />
                  ) : (
                    <SortableRearrangeList ids={shownFiles.map((f) => f.id)} onReorder={reorderFiles}>
                    <div className="projects-file-rows" style={{ display: 'grid' }}>
                      {shownFiles.map((f) => {
                        const isChecked = selFiles.has(f.id);
                        // The Owner column — the document's own user id
                        // when present, else the project owner. Resolved to a
                        // real member so the avatar shows true initials.
                        const ownerId = f.user_id ?? f.owner ?? projectTeam(open)[0] ?? null;
                        const owner = lookupMember(ownerId);
                        const ownerInitials = owner ? initialsOf(owner.name) : '—';
                        const ownerFirst = owner?.name?.split(' ')[0] || '—';
                        return (
                          <SortableRearrangeRow
                            key={f.id}
                            id={f.id}
                          >
                            {({ attributes, listeners, isDragging }) => (
                          <SwipeActionsRow label={f.name} disabled={fileSelect} actions={fileSwipeActions(f)} style={{ borderRadius: 6 }}>
                          <div
                            data-drag-rearrange-row
                            data-document-id={f.id}
                            data-glide={f.id}
                            className="projects-file-grid"
        data-held-menu=""
        onContextMenu={(event) => { event.preventDefault(); event.stopPropagation(); setFileMenu({ id: f.id, rect: { left: event.clientX, right: event.clientX + 168, top: event.clientY, bottom: event.clientY } }); setTeamMenu(null); }}
                            onClick={() => { if (fileSelect) { toggleFileSel(f.id); return; } onOpenDocument && onOpenDocument(f); }}
                            {...keyboardControlProps()}
                            style={{
                              // UX 2026-09-17 (owner ruling): a ticked row lifts a
                              // surface step, never a warm gold wash. Rows part
                              // with a divider (hub.css .projects-file-rows), as on
                              // Documents; the old 2% white stripe vanished in light.
                              background: fileSelect && isChecked ? 'var(--ink-600)' : 'transparent',
                              borderRadius: 6,
                              display: 'grid',
                              gap: 12, alignItems: 'center', padding: '8px 10px', fontSize: 12,
                              height: 42, boxSizing: 'border-box',
                              cursor: isDragging ? 'grabbing' : 'pointer',
                              transition: isDragging ? 'none' : 'background 0.15s ease, opacity 0.15s ease',
                            }}
                          >
                            <DragRearrangeHandle
                              {...attributes}
                              {...listeners}
                              isDragging={isDragging}
                              style={{ width: 24, height: 24 }}
                            />
                            {/* First page, as on Documents: fixed height, true
                                shape, a wide sheet shrinks to its column. */}
                            <span className="projects-file-thumb" data-drag-keep-fill="">
                              <PdfPageThumb
                                doc={f}
                                downloadDocument={downloadForOffline}
                                variant="row"
                                height={26}
                                maxWidth={40}
                                fallback={<span style={{ width: 20, height: 26, flex: 'none' }}><PdfThumb height={26} stamp="" /></span>}
                              />
                            </span>
                            <div style={{ display: 'flex', alignItems: 'center', minWidth: 0 }}>
                              <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', lineHeight: '16px' }}>{f.name}</span>
                              {/* The same marks as in Documents. */}
                              {f.locked_at != null && <LockedBadge note={f.locked_label || ''} />}
                              {offline.isKept(f.id) && <OfflineBadge />}
                            </div>
                            {/* Owner — resolved against
                                the member directory: avatar + first name. */}
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                              <Avatar initials={ownerInitials} size={18} id={ownerId} />
                              <span className="meta projects-file-editor-name" style={{ fontSize: 11, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{ownerFirst}</span>
                            </div>
                            {/* 16px line: the mono glyph box is 14px, so an even
                                leading keeps it on the row's centre line (an
                                inherited 15.4px line sat it 0.7px high). */}
                            <span className="nums meta" style={{ fontSize: 11, lineHeight: '16px' }}>{shortWhen(f)}</span>
                            {fileSelect ? (
                              <span
                                {...checkboxProps(isChecked, () => toggleFileSel(f.id), `Select ${f.name}`)}
                        onClick={(e) => { e.stopPropagation(); toggleFileSel(f.id); }}
                                style={{ width: 14, height: 14, border: `1.4px solid ${isChecked ? 'var(--gold)' : 'var(--border-strong)'}`, background: isChecked ? 'var(--gold)' : 'transparent', borderRadius: 'var(--radius-check)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', justifySelf: 'center' }}
                              >
                                {isChecked && <Icon name="check" size={10} color="var(--accent-text)" />}
                              </span>
                            ) : (
                              <button
                                aria-haspopup="menu"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  // Toggle the portalled file menu, anchored to
                                  // this trigger button's rect.
                                  const rect = e.currentTarget.getBoundingClientRect();
                                  setTeamMenu(null);
                                  setFileMenu((cur) => (cur && cur.id === f.id ? null : { id: f.id, rect }));
                                }}
                                className="hub-icon-btn"
                                aria-label="More" aria-description={f.name} {...tip('More')}
                              ><Icon name="more" size={14} /></button>
                            )}
                          </div>
                          </SwipeActionsRow>
                            )}
                          </SortableRearrangeRow>
                        );
                      })}
                    </div>
                    </SortableRearrangeList>
                  )}
                  {!isPhoneLayout() && projectAppFiles(open, deskWalks, openFiles)}
                </div>

                {/* Team — project members resolved against the member
                    directory: avatar + name + role + online status dot. */}
                <div className="slim-scroll projects-open-team" style={{ padding: '12px 12px', background: 'var(--ink-800)', overflow: 'auto' }}>
                  <div className="section-label" style={{ marginBottom: 10 }}>Team</div>
                  {(() => {
                    // The team is always non-empty: a project owns at least
                    // its owner (the signed-in user). Real collaborators, when
                    // a teammates feature exists, append after the owner.
                    const team = projectTeam(open);
                    if (team.length === 0) {
                      return (
                        <div className="meta" style={{ fontSize: 11, lineHeight: 1.5 }}>
                          Sign in to see this project's owner.
                        </div>
                      );
                    }
                    return (
                      <div style={{ display: 'grid', gap: 8 }}>
                        {team.map((m) => {
                          const mem = lookupMember(m);
                          const memName = mem?.name || (memberRoleIn(open, m) === 'Owner' ? 'Project owner' : 'Teammate');
                          return (
                            <div key={m} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <Avatar initials={mem ? initialsOf(mem.name) : '—'} size={22} id={m} />
                              <div style={{ minWidth: 0, flex: 1 }}>
                                <div style={{ fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{memName}</div>
                                <div className="meta" style={{ fontSize: 10, display: 'flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                  <span style={{ width: 5, height: 5, borderRadius: '50%', background: mem?.online ? 'var(--success)' : 'var(--text-disabled)', flex: 'none' }}></span>
                                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{memberRoleIn(open, m)}</span>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()}
                </div>
              </div>
              )}
            </>
          )}
          {!open && (
            <div style={{ flex: 1, display: 'grid', placeItems: 'center' }}>
              {localProjects.length === 0 ? (
                <EmptyState
                  icon="folder"
                  line="No projects yet"
                  description="Create a project to group related documents."
                  actionLabel="New project"
                  onAction={handleNewProject}
                />
              ) : (
                <div style={{ color: 'var(--ink-200)', fontSize: 13 }}>No projects match your search.</div>
              )}
            </div>
          )}
        </div>
      </div>
      <div className="projects-mobile-layout slim-scroll">
        {filtered.length === 0 && (
          localProjects.length === 0 ? (
            <EmptyState icon="folder" line="No projects yet" description="Create a project to group related documents." actionLabel="New project" onAction={handleNewProject} />
          ) : (
            <>
              <div className="meta" style={{ fontSize: 12, padding: '24px 16px' }}>{showClosed || !closedTotal || search.trim() ? 'No projects match your search.' : 'Every project is closed.'}<ClearSearch query={search} onClear={() => setSearch('')} /></div>
              {closedToggle}
            </>
          )
        )}
        {mobileProjectLayout === 'drill' && filtered.length > 0 && (
          <div className="projects-mobile-browser projects-mobile-drill-view">
            {mobileDrillProject ? (
              <>
                {/* UX 2026-09-23 (owner: "layout B — one card, divided"): the
                    drilled-in project is ONE panel, the same lighter blue-grey
                    box as the other phone lists. The name block sits on top, a
                    hairline runs edge to edge, then a "Files" heading carries
                    Add files and Team as quiet words (not outlined boxes),
                    and the file rows are lines in the same panel. The panel
                    hugs its rows instead of stretching to the foot of the
                    screen. Matches the Templates editor's layout B mock. */}
                <div className="projects-mobile-project-card">
                  {/* The page's header holds the name and the count: the card
                      says neither again (KAL-1018). Rename is in Project
                      settings and in the project's three-dot menu. */}
                  {accessOn && (mobileDrillProject.description || mobileDrillProject.closed_at) ? (
                    <div className="projects-mobile-project-head">
                      {mobileDrillProject.closed_at ? <span className="project-closed-chip" data-project-closed>Closed</span> : null}
                      {mobileDrillProject.description ? <div className="project-description-line" data-project-description>{mobileDrillProject.description}</div> : null}
                    </div>
                  ) : null}
                  {tabsOn && <ProjectItemsTabs value={listTab} onChange={(t) => { setOpenItemId(null); setListTab(t); }} issues={issuesOn} activity={activityOn} photos={photosOn} />}
                  {photosOn && listTab === 'photos' ? (
                    <Suspense fallback={<div style={{ flex: 1 }} />}>
                      <ProjectPhotosPanelLazy project={mobileDrillProject} user={user} role={projectRoleFor(mobileDrillProject)} lookupMember={lookupMember} itemsOn={issuesOn} onOpenItem={openItemFromPhoto} phone />
                    </Suspense>
                  ) : activityOn && listTab === 'activity' ? (
                    <ProjectActivityPanel project={mobileDrillProject} user={user} lookupMember={lookupMember} documents={mobileDrillAllFiles} onOpenDocument={onOpenDocument} phone />
                  ) : issuesOn && listTab !== 'files' ? (
                    <ProjectItemsPanel
                      project={mobileDrillProject}
                      kind={listTab}
                      user={user}
                      role={projectRoleFor(mobileDrillProject)}
                      members={itemMembers(mobileDrillProject)}
                      lookupMember={lookupMember}
                      documents={mobileDrillAllFiles}
                      onOpenDocument={onOpenDocument}
                      phone
                      photosOn={photosOn}
                      openItemId={openItemId}
                    />
                  ) : (<>
                  <div className="projects-mobile-project-files-head">
                    <span>Files</span>
                    {/* Icons (owner 2026-10-02), Add last like every header:
                        [Settings] [Team] [Add files]. */}
                    <SectionIconActions phone className="projects-mobile-project-files-actions">
                      {accessOn ? <SectionIconButton phone action="settings" icon="settings" label="Project settings" data-project-settings-open onClick={() => setSettingsProject(mobileDrillProject)} /> : null}
                      <SectionIconButton phone action="team" icon="users" label="Manage team" onClick={() => setTeamModalProject(mobileDrillProject)} />
                      {sheetSetOn && mobileDrillFiles.length > 1 ? (
                        <SectionIconButton phone action="open-all" icon="pages" label={openAllChoice(mobileDrillFiles, fileSelect ? selFiles : null).label} data-open-all-sheets onClick={() => openAllSheets(mobileDrillProject, openAllChoice(mobileDrillFiles, fileSelect ? selFiles : null).files)} />
                      ) : null}
                      {!onSuiteImport && projectRoleFor(mobileDrillProject) !== 'viewer' ? <SectionIconButton phone action="add" label="Add files" onClick={() => addFiles(mobileDrillProject)} /> : null}
                    </SectionIconActions>
                  </div>
                  {(
                    (projectRoleFor(mobileDrillProject) !== 'viewer' && ((!onSuiteImport && (onAddFromWalkthru || onAddFromJobFile || onAddFromDrive || onImportOffice)) || onSendProjectTransfer
                      || (onSendBackToPlot && isJobProject(mobileDrillProject?.id))))
                  ) ? (
                    <div className="projects-mobile-handoff-actions" data-mobile-project-handoff="">
                      {!onSuiteImport && projectRoleFor(mobileDrillProject) !== 'viewer' && onAddFromWalkthru ? (
                        <button type="button" className="btn" data-project-add-walkthru onClick={() => onAddFromWalkthru(mobileDrillProject)}>
                          <Icon name="walkthruApp" size={14} />From Walkthru
                        </button>
                      ) : null}
                      {!onSuiteImport && projectRoleFor(mobileDrillProject) !== 'viewer' && onAddFromJobFile ? (
                        <button type="button" className="btn" data-project-add-job onClick={() => onAddFromJobFile(mobileDrillProject)}>
                          <Icon name="upload" size={12} />From a job file
                        </button>
                      ) : null}
                      {!onSuiteImport && projectRoleFor(mobileDrillProject) !== 'viewer' && onAddFromDrive ? (
                        <button type="button" className="btn" data-project-add-onedrive onClick={() => onAddFromDrive(mobileDrillProject)}>
                          <Icon name="oneDrive" size={14} />Link PDF from OneDrive
                        </button>
                      ) : null}
                      {!onSuiteImport && projectRoleFor(mobileDrillProject) !== 'viewer' && onImportOffice ? (
                        <button type="button" className="btn" onClick={() => onImportOffice(mobileDrillProject)}>
                          <Icon name="oneDrive" size={14} />From OneDrive / SharePoint
                        </button>
                      ) : null}
                      {sendButtons(mobileDrillProject)}
                      {onSendBackToPlot && projectRoleFor(mobileDrillProject) !== 'viewer' && isJobProject(mobileDrillProject?.id) ? (
                        <button type="button" className="btn" data-project-send-plot onClick={() => onSendBackToPlot(mobileDrillProject)}>
                          <Icon name="plotApp" size={14} />Send back to Plot
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                  <div className="projects-mobile-file-list">
                    {mobileDrillFiles.length === 0 ? (
                      <div className="projects-mobile-empty-card">
                        <Icon name="doc" size={18} contentType="document" />
                        <span>{mobileDrillAllFiles.length === 0 ? noFilesLine : 'No files match your search.'}</span>
                        {mobileDrillAllFiles.length > 0 && <ClearSearch query={fileSearch} onClear={() => setFileSearch('')} center />}
                        {!onSuiteImport && mobileDrillAllFiles.length === 0 && projectRoleFor(mobileDrillProject) !== 'viewer' ? (
                          <button type="button" onClick={() => addFiles(mobileDrillProject)}>Add files</button>
                        ) : null}
                      </div>
                    ) : (
                      <SortableRearrangeList ids={mobileDrillFiles.map((f) => f.id)} onReorder={reorderFiles}>
                        {mobileDrillFiles.map((f) => (
                          <SortableRearrangeRow key={`drill-file-${f.id}`} id={f.id}>
                            {({ attributes, listeners, isDragging }) => renderMobileFileRow(
                              f,
                              'drill-file',
                              <DragRearrangeHandle
                                {...attributes}
                                {...listeners}
                                isDragging={isDragging}
                                style={{ width: 24, height: 24 }}
                              />,
                              mobileDrillFileNames,
                            )}
                          </SortableRearrangeRow>
                        ))}
                      </SortableRearrangeList>
                    )}
                  </div>
                  {projectAppFiles(mobileDrillProject, phoneWalks, mobileDrillAllFiles, true)}
                  </>)}
                </div>
              </>
            ) : (
              <>
                <SortableRearrangeList ids={filtered.map((p) => p.id)} onReorder={reorderProjects}>
                  {filtered.map((p) => {
                    const isSel = selProj.has(p.id);
                    const isPinned = pinnedIds.has(p.id);
                    const projMembers = projectTeam(p);
                    return (
                      <SortableRearrangeRow key={`drill-folder-${p.id}`} id={p.id}>
                        {({ attributes, listeners, isDragging }) => (
                          <SwipeActionsRow label={p.name} disabled={jobsEdit} actions={projectSwipeActions(p)}>
                          <div
                            data-drag-rearrange-row
                            data-project-id={p.id}
                    data-held-menu=""
                    onContextMenu={(event) => { event.preventDefault(); event.stopPropagation(); setTeamMenu({ id: p.id, rect: { left: event.clientX, right: event.clientX + 184, top: event.clientY, bottom: event.clientY } }); setFileMenu(null); }}
                            role="button"
                            tabIndex={0}
                            /* Selected takes the panel's cue — a --surface-3
                               step and a 2px gold left edge — so a picked
                               project reads from across the room, not only from
                               its 17px check box. */
                            className={`projects-mobile-folder-row drill reorderable${jobsEdit && isSel ? ' is-selected' : ''}`}
                            onClick={() => {
                              if (jobsEdit) {
                                toggleProjSel(p.id);
                                return;
                              }
                              captureMobileProjectList();
                              setOpenId(p.id);
                              setMobileDrillOpenId(p.id);
                              setFileSearch('');
                              setFileSelect(false);
                              setSelFiles(new Set());
                            }}
                            onKeyDown={(e) => {
                              if (e.key !== 'Enter' && e.key !== ' ') return;
                              e.preventDefault();
                              e.currentTarget.click();
                            }}
                          >
                            {isPinned ? (
                              <span role="img" aria-label="Pinned" {...tip('Pinned')} className="projects-mobile-drag-slot">
                                <PinIcon size={12} color="var(--gold)" />
                              </span>
                            ) : (
                              <DragRearrangeHandle
                                {...attributes}
                                {...listeners}
                                isDragging={isDragging}
                                style={{ width: 24, height: 24 }}
                              />
                            )}
                            <span className="projects-mobile-folder-copy">
                              <strong>{p.name}</strong>
                              <ProjectTeamSummary memberIds={projMembers} lookupMember={lookupMember} fileCount={projectFileCount(p.id)} />
                            </span>
                            {jobsEdit ? (
                              <span className={`projects-mobile-check ${isSel ? 'checked' : ''}`}>{isSel ? <Icon name="check" size={11} color="var(--accent-text)" /> : null}</span>
                            ) : (
                              <button
                                aria-haspopup="menu"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const rect = e.currentTarget.getBoundingClientRect();
                                  setFileMenu(null);
                                  setTeamMenu((cur) => (cur && cur.id === p.id ? null : { id: p.id, rect }));
                                }}
                                className="hub-icon-btn"
                                aria-label="More" aria-description={p.name} {...tip('More')}
                              ><Icon name="more" size={14} /></button>
                            )}
                          </div>
                          </SwipeActionsRow>
                        )}
                      </SortableRearrangeRow>
                    );
                  })}
                </SortableRearrangeList>
                  {closedToggle}
              </>
            )}
          </div>
        )}

        {mobileProjectLayout === 'rail' && filtered.length > 0 && open && (
          <div className="projects-mobile-browser projects-mobile-rail-view">
            <div className="projects-mobile-rail-toolbar">
              <button type="button" onClick={() => setMobileRailOpen(true)}>
                <Icon name="folder" size={14} />Projects
              </button>
              <div>
                <strong>{open.name}</strong>
                <span>{countLabel(openFiles.length, 'file')} · {projectLastEditedLabel(open.id)}</span>
              </div>
            </div>
            {mobileFileActions}
            <div className="projects-mobile-file-list">
              {openFiles.length === 0 ? (
                <div className="meta" style={{ fontSize: 12, padding: '8px 2px' }}>{noFilesLine}</div>
              ) : openFiles.map((f) => renderMobileFileRow(f, 'rail-file', null, openFileNames))}
            </div>
            {mobileRailOpen && (
              <div className="projects-mobile-rail-layer">
                <button
                  type="button"
                  aria-label="Close projects"
                  className="projects-mobile-rail-scrim"
                  onClick={() => setMobileRailOpen(false)}
                />
                <div className="projects-mobile-rail-panel">
                  <div className="projects-mobile-browser-label">Projects</div>
                  {mobileProjectActions}
                  <div className="projects-mobile-rail-list">
                    {filtered.map((p) => {
                      const isOpen = open && p.id === open.id;
                      const isSel = selProj.has(p.id);
                      return (
                        <button
                          key={`rail-folder-${p.id}`}
                          type="button"
                          className={isOpen ? 'active' : ''}
                          onClick={() => {
                            if (jobsEdit) {
                              toggleProjSel(p.id);
                              return;
                            }
                            setOpenId(p.id);
                            setMobileRailOpen(false);
                          }}
                        >
                          <span>{p.name}</span>
                          <small>{countLabel(projectFileCount(p.id), 'file')}</small>
                          {jobsEdit && <i className={`projects-mobile-check ${isSel ? 'checked' : ''}`}>{isSel ? <Icon name="check" size={11} color="var(--accent-text)" /> : null}</i>}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {mobileProjectLayout === 'teams' && (
          <div className="projects-mobile-browser projects-mobile-teams-view">
            <div className="projects-mobile-browser-label">Places</div>
            {filtered.map((p) => {
              const isOpen = open && p.id === open.id;
              const isSel = selProj.has(p.id);
              return (
                <div key={`teams-folder-${p.id}`} className={`projects-mobile-folder-section ${isOpen ? 'active' : ''}`}>
                  <button
                    type="button"
                    className="projects-mobile-folder-row"
                    onClick={() => { if (jobsEdit) toggleProjSel(p.id); else setOpenId(p.id); }}
                  >
                    <span className="projects-mobile-folder-glyph"><Icon name="folder" size={17} /></span>
                    <span className="projects-mobile-folder-copy">
                      <strong>{p.name}</strong>
                      <small>{countLabel(projectFileCount(p.id), 'file')} · {projectLastEditedLabel(p.id)}</small>
                    </span>
                    {jobsEdit ? (
                      <span className={`projects-mobile-check ${isSel ? 'checked' : ''}`}>{isSel ? <Icon name="check" size={11} color="var(--accent-text)" /> : null}</span>
                    ) : (
                      <span className="projects-mobile-disclosure">{isOpen ? 'Open' : 'View'}</span>
                    )}
                  </button>
                  {isOpen && (
                    <div className="projects-mobile-folder-files">
                      <div className="projects-mobile-browser-label">Files</div>
                      {openFiles.length === 0 ? (
                        <div className="meta" style={{ fontSize: 12, padding: '8px 2px' }}>{noFilesLine}</div>
                      ) : openFiles.map((f) => renderMobileFileRow(f, 'teams-file', null, openFileNames))}
                      {mobileFileActions}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {mobileProjectLayout === 'drive' && (
          <div className="projects-mobile-browser projects-mobile-drive-view">
            <div className="projects-mobile-browser-label">Folders</div>
            <div className="projects-mobile-folder-grid">
              {filtered.map((p) => (
                <button
                  key={`drive-folder-${p.id}`}
                  type="button"
                  className={open && p.id === open.id ? 'active' : ''}
                  onClick={() => setOpenId(p.id)}
                >
                  <span className="projects-mobile-folder-glyph"><Icon name="folder" size={18} /></span>
                  <strong>{p.name}</strong>
                  <small>{countLabel(projectFileCount(p.id), 'file')}</small>
                </button>
              ))}
            </div>
            {open && (
              <>
                <div className="projects-mobile-browser-row-heading">
                  <span>Files in {open.name}</span>
                  <button type="button" onClick={() => addFiles(open)}>Add</button>
                </div>
                <div className="projects-mobile-file-list">
                  {openFiles.length === 0 ? (
                    <div className="meta" style={{ fontSize: 12, padding: '8px 2px' }}>{noFilesLine}</div>
                  ) : openFiles.map((f) => renderMobileFileRow(f, 'drive-file', null, openFileNames))}
                </div>
              </>
            )}
          </div>
        )}

        {mobileProjectLayout === 'browse' && (
          <div className="projects-mobile-browser projects-mobile-browse-view">
            <div className="projects-mobile-path-card">
              <div className="projects-mobile-browser-label">Browse</div>
              <div className="projects-mobile-path">Projects / {open?.name || 'Select a folder'}</div>
            </div>
            {filtered.map((p) => (
              <button
                key={`browse-folder-${p.id}`}
                type="button"
                className={`projects-mobile-folder-row ${open && p.id === open.id ? 'active' : ''}`}
                onClick={() => setOpenId(p.id)}
              >
                <span className="projects-mobile-folder-glyph"><Icon name="folder" size={17} /></span>
                <span className="projects-mobile-folder-copy">
                  <strong>{p.name}</strong>
                  <small>{countLabel(projectFileCount(p.id), 'file')} · {countLabel(projectTeam(p).length, 'member')}</small>
                </span>
                <span className="projects-mobile-chevron">›</span>
              </button>
            ))}
            {open && (
              <div className="projects-mobile-folder-files raised">
                <div className="projects-mobile-browser-row-heading">
                  <span>{open.name}</span>
                  <button type="button" onClick={() => setTeamModalProject(open)}>Team</button>
                </div>
                {openFiles.map((f) => renderMobileFileRow(f, 'browse-file', null, openFileNames))}
                {openFiles.length === 0 ? <div className="meta" style={{ fontSize: 12, padding: '8px 2px' }}>{noFilesLine}</div> : null}
              </div>
            )}
          </div>
        )}

        {mobileProjectLayout === 'grid' && (
          <div className="projects-mobile-browser projects-mobile-grid-view">
            <div className="projects-mobile-browser-label">Folders</div>
            <div className="projects-mobile-tile-grid">
              {filtered.map((p) => (
                <button
                  key={`grid-folder-${p.id}`}
                  type="button"
                  className={open && p.id === open.id ? 'active folder' : 'folder'}
                  onClick={() => setOpenId(p.id)}
                >
                  <span className="projects-mobile-folder-art"><Icon name="folder" size={30} /></span>
                  <strong>{p.name}</strong>
                  <small>{countLabel(projectFileCount(p.id), 'file')}</small>
                </button>
              ))}
            </div>
            {open && openFiles.length > 0 && (
              <>
                <div className="projects-mobile-browser-label">Files in {open.name}</div>
                <div className="projects-mobile-tile-grid files">
                  {openFiles.map((f) => (
                    <button key={`grid-file-${f.id}`} type="button" onClick={() => onOpenDocument && onOpenDocument(f)}>
                      <span className="projects-mobile-file-thumb"><Icon name="doc" size={20} contentType="document" /></span>
                      <strong>{f.name}</strong>
                      <small>{shortWhen(f)}</small>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {mobileProjectLayout === 'recent' && (
          <div className="projects-mobile-browser projects-mobile-recent-view">
            <div className="projects-mobile-browser-row-heading">
              <span>Recent files</span>
            </div>
            <div className="projects-mobile-file-list">
              {(() => {
                const list = recentFiles.length ? recentFiles : openFiles;
                const names = list.map((d) => d.name);
                return list.map((f) => renderMobileFileRow(f, 'recent-file', null, names));
              })()}
            </div>
            <div className="projects-mobile-browser-label">Project folders</div>
            {filtered.map((p) => (
              <button
                key={`recent-folder-${p.id}`}
                type="button"
                className={`projects-mobile-folder-row ${open && p.id === open.id ? 'active' : ''}`}
                onClick={() => setOpenId(p.id)}
              >
                <span className="projects-mobile-folder-glyph"><Icon name="folder" size={17} /></span>
                <span className="projects-mobile-folder-copy">
                  <strong>{p.name}</strong>
                  <small>{countLabel(projectFileCount(p.id), 'file')} · {projectLastEditedLabel(p.id)}</small>
                </span>
              </button>
            ))}
          </div>
        )}
        {mobileProjectLayout === 'cards' && filtered.map((p) => {
          const isOpen = open && p.id === open.id;
          const isSel = selProj.has(p.id);
          const projMembers = projectTeam(p);
          return (
            <div
              key={`mobile-project-${p.id}`}
              className={`mobile-project-card${jobsEdit && isSel ? ' is-selected' : ''}${isOpen ? ' is-open' : ''}`}
              onClick={() => { if (jobsEdit) toggleProjSel(p.id); else setOpenId(p.id); }}
              {...keyboardControlProps()}
            >
              <div style={{ minWidth: 0 }}>
                <div className="mobile-card-title">{p.name}</div>
                <div className="mobile-card-meta" style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                  <AvatarStack
                    members={projMembers.slice(0, 3).map((id) => initialsOf(lookupMember(id)?.name))}
                    ids={projMembers.slice(0, 3)}
                    size={14}
                  />
                  <span>{countLabel(projectFileCount(p.id), 'file')} · {projectLastEditedLabel(p.id)}</span>
                </div>
              </div>
              {jobsEdit ? (
                <span
                  {...checkboxProps(isSel, () => toggleProjSel(p.id), `Select ${p.name}`)}
                        onClick={(e) => { e.stopPropagation(); toggleProjSel(p.id); }}
                  style={{ width: 16, height: 16, border: `1.4px solid ${isSel ? 'var(--gold)' : 'var(--border-strong)'}`, background: isSel ? 'var(--gold)' : 'transparent', borderRadius: 3, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                >
                  {isSel && <Icon name="check" size={10} color="var(--accent-text)" />}
                </span>
              ) : (
                <button
                  aria-haspopup="menu"
                  onClick={(e) => {
                    e.stopPropagation();
                    const rect = e.currentTarget.getBoundingClientRect();
                    setFileMenu(null);
                    setTeamMenu((cur) => (cur && cur.id === p.id ? null : { id: p.id, rect }));
                  }}
                  className="hub-icon-btn"
                  aria-label="More" aria-description={p.name} {...tip('More')}
                ><Icon name="more" size={14} /></button>
              )}
            </div>
          );
        })}

        {mobileProjectLayout === 'compact' && (
          <div className="projects-mobile-compact-list">
            {filtered.map((p) => {
              const isOpen = open && p.id === open.id;
              const projMembers = projectTeam(p);
              return (
                <button
                  key={`mobile-project-compact-${p.id}`}
                  type="button"
                  className={isOpen ? 'active' : ''}
                  onClick={() => setOpenId(p.id)}
                >
                  <span className="projects-mobile-compact-title">{p.name}</span>
                  <span>{countLabel(projectFileCount(p.id), 'file')}</span>
                  <AvatarStack members={projMembers.slice(0, 3).map((id) => initialsOf(lookupMember(id)?.name))} ids={projMembers.slice(0, 3)} size={14} />
                </button>
              );
            })}
          </div>
        )}

        {mobileProjectLayout === 'focus' && open && (
          <div className="projects-mobile-focus-card">
            <div className="projects-mobile-focus-kicker">Current project</div>
            <input
              key={`mobile-focus-${open.id}`}
              defaultValue={open.name}
              maxLength={PROJECT_NAME_MAX}
              onFocus={(e) => { e.currentTarget.dataset.baseName = open.name || ''; }}
              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
              onBlur={(e) => {
                const name = e.currentTarget.value.trim();
                if (name && name !== open.name) renameProject(open.id, name, e.currentTarget.dataset.baseName);
                else e.currentTarget.value = open.name;
              }}
            />
            <div className="projects-mobile-focus-stats">
              <span>{countLabel(openFiles.length, 'file')}</span>
              <span>{countLabel(projectTeam(open).length, 'member')}</span>
              <span>{projectLastEditedLabel(open.id)}</span>
            </div>
            {mobileFileActions}
          </div>
        )}

        {mobileProjectLayout === 'files' && (
          <div className="projects-mobile-project-strip">
            {filtered.map((p) => (
              <button
                key={`mobile-project-strip-${p.id}`}
                className={open && p.id === open.id ? 'active' : ''}
                type="button"
                onClick={() => setOpenId(p.id)}
              >
                <span>{p.name}</span>
                <small>{projectFileCount(p.id)}</small>
              </button>
            ))}
          </div>
        )}

        {mobileProjectLayout === 'team' && (
          <div className="projects-mobile-team-board">
            {filtered.map((p) => {
              const team = projectTeam(p);
              return (
                <button
                  key={`mobile-team-board-${p.id}`}
                  type="button"
                  className={open && p.id === open.id ? 'active' : ''}
                  onClick={() => setOpenId(p.id)}
                >
                  <span className="projects-mobile-team-name">{p.name}</span>
                  <AvatarStack members={team.slice(0, 4).map((id) => initialsOf(lookupMember(id)?.name))} ids={team.slice(0, 4)} size={16} />
                  <span>{countLabel(team.length, 'member')} · {countLabel(projectFileCount(p.id), 'file')}</span>
                </button>
              );
            })}
          </div>
        )}

        {open && ['cards', 'focus', 'files'].includes(mobileProjectLayout) && (
          <div className="mobile-project-detail">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
              <input
                key={`mobile-${open.id}`}
                {...projectNameField(open)}
                aria-label="Project name"
                {...hoverOnly(tip('Click to rename'))}
                style={{
                  background: 'transparent',
                  color: 'var(--bone-100)',
                  border: 0,
                  borderBottom: '1px solid var(--ink-500)',
                  padding: '3px 0',
                  fontSize: 18,
                  fontWeight: 700,
                  outline: 'none',
                  width: '100%',
                  fontFamily: 'inherit',
                }}
              />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 14 }}>
              {projectRoleFor(open) !== 'viewer' ? <button className="btn" style={{ justifyContent: 'center' }} onClick={() => addFiles(open)}><Icon name={onSuiteImport ? 'plus' : 'upload'} size={12} />{onSuiteImport ? 'New / Import' : 'Add files'}</button> : null}
              <button className="btn" style={{ justifyContent: 'center' }} onClick={() => setTeamModalProject(open)}><Icon name="users" size={12} />Team</button>
            </div>

            <div className="mobile-section-title" style={{ marginBottom: 8 }}>Files</div>
            <div style={{ display: 'grid', gap: 6 }}>
              {openFiles.length === 0 ? (
                <div className="meta" style={{ fontSize: 12, padding: '4px 0 10px' }}>{noFilesLine}</div>
              ) : openFiles.map((f) => {
                const isChecked = selFiles.has(f.id);
                const ownerId = f.user_id ?? f.owner ?? projectTeam(open)[0] ?? null;
                const owner = lookupMember(ownerId);
                return (
                  <div
                    key={`mobile-file-${f.id}`}
                    onClick={() => { if (fileSelect) { toggleFileSel(f.id); return; } onOpenDocument && onOpenDocument(f); }}
                    {...keyboardControlProps()}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '1fr 28px',
                      gap: 8,
                      alignItems: 'center',
                      border: '1px solid var(--ink-500)',
                      borderRadius: 7,
                      padding: '9px 10px',
                      // UX 2026-09-17 (owner ruling): the same surface step, not a wash.
                      background: fileSelect && isChecked ? 'var(--ink-600)' : 'var(--ink-800)',
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div className="mobile-card-title" style={{ fontSize: 13 }}>{f.name}</div>
                      <div className="mobile-card-meta">
                        {f.locked_at != null && <LockedBadge note={f.locked_label || ''} leading />}
                        {offline.isKept(f.id) && <OfflineBadge leading />}
                        {[owner?.name?.split(' ')[0], shortWhen(f)].filter(Boolean).join(' · ')}
                      </div>
                    </div>
                    {fileSelect ? (
                      <span
                        {...checkboxProps(isChecked, () => toggleFileSel(f.id), `Select ${f.name}`)}
                        onClick={(e) => { e.stopPropagation(); toggleFileSel(f.id); }}
                        style={{ width: 16, height: 16, border: `1.4px solid ${isChecked ? 'var(--gold)' : 'var(--border-strong)'}`, background: isChecked ? 'var(--gold)' : 'transparent', borderRadius: 3, display: 'flex', alignItems: 'center', justifyContent: 'center', justifySelf: 'center' }}
                      >
                        {isChecked && <Icon name="check" size={10} color="var(--accent-text)" />}
                      </span>
                    ) : (
                      <button
                        aria-haspopup="menu"
                        onClick={(e) => {
                          e.stopPropagation();
                          const rect = e.currentTarget.getBoundingClientRect();
                          setTeamMenu(null);
                          setFileMenu((cur) => (cur && cur.id === f.id ? null : { id: f.id, rect }));
                        }}
                        className="hub-icon-btn"
                        aria-label="More" aria-description={f.name} {...tip('More')}
                      ><Icon name="more" size={14} /></button>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="mobile-section-title" style={{ margin: '16px 0 8px' }}>Team</div>
            <div style={{ display: 'grid', gap: 8 }}>
              {projectTeam(open).map((m) => {
                const mem = lookupMember(m);
                const memName = mem?.name || (memberRoleIn(open, m) === 'Owner' ? 'Project owner' : 'Teammate');
                return (
                  <div key={`mobile-team-${m}`} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Avatar initials={mem ? initialsOf(mem.name) : '—'} size={22} id={m} />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 12, fontWeight: 600 }}>{memName}</div>
                      <div className="meta" style={{ fontSize: 11 }}>{memberRoleIn(open, m)}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
        {open && mobileProjectLayout === 'compact' && (
          <div className="mobile-project-detail compact">
            <div className="mobile-section-title" style={{ marginBottom: 8 }}>{open.name}</div>
            {mobileFileActions}
            <div className="projects-mobile-file-mini-list">
              {openFiles.length === 0 ? (
                <div className="meta" style={{ fontSize: 12, padding: '4px 0' }}>{noFilesLine}</div>
              ) : openFiles.slice(0, 5).map((f) => (
                <button key={`compact-file-${f.id}`} type="button" onClick={() => onOpenDocument && onOpenDocument(f)}>
                  <span>{f.name}</span>
                  <small>{shortWhen(f)}</small>
                </button>
              ))}
            </div>
          </div>
        )}
        {open && mobileProjectLayout === 'team' && (
          <div className="mobile-project-detail compact">
            <div className="mobile-section-title" style={{ marginBottom: 8 }}>{open.name} team</div>
            <div style={{ display: 'grid', gap: 8 }}>
              {projectTeam(open).map((m) => {
                const mem = lookupMember(m);
                const memName = mem?.name || (memberRoleIn(open, m) === 'Owner' ? 'Project owner' : 'Teammate');
                return (
                  <div key={`team-layout-${m}`} className="projects-mobile-member-row">
                    <Avatar initials={mem ? initialsOf(mem.name) : '—'} size={24} id={m} />
                    <div>
                      <div>{memName}</div>
                      <span>{memberRoleIn(open, m)}</span>
                    </div>
                  </div>
                );
              })}
            </div>
            {mobileFileActions}
          </div>
        )}
        {mobileProjectLayout === 'files' && (
          <div className="mobile-project-detail compact">
            <div className="mobile-section-title" style={{ marginBottom: 8 }}>Recent files</div>
            <div className="projects-mobile-file-mini-list">
              {(openFiles.length ? openFiles : recentFiles).map((f) => (
                <button key={`files-layout-${f.id}`} type="button" onClick={() => onOpenDocument && onOpenDocument(f)}>
                  <span>{f.name}</span>
                  <small>{shortWhen(f)}</small>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      </div>

      {/* Per-project "more" menu — portalled to <body>, fixed-positioned from
          the trigger rect, so no ancestor overflow can clip it. */}
      {teamMenu && (() => {
        const proj = filtered.find((p) => p.id === teamMenu.id);
        if (!proj) return null;
        const projPinned = pinnedIds.has(proj.id);
        const ownerOnly = canManageProject(proj, user?.id) ? null : 'Only the project owner can do this';
        // A viewer or a commenter can't rename the project or add files (the
        // server refuses them); editors and owners can.
        const myRole = String(proj.my_role || memberRoleIn(proj, user?.id)).toLowerCase();
        const viewerBlocked = myRole === 'viewer' ? 'Viewers can look but not change this project'
          : myRole === 'commenter' ? 'Commenters can comment but not change this project' : null;
        return (
          <PopupMenu
            anchorRect={teamMenu.rect}
            onClose={() => setTeamMenu(null)}
            minWidth={184}
            items={[
              // The one project menu of all three apps, in its order (KAL-1001).
              // Survey's own rows sit between; "Share", "Add member" and "Get
              // link" open the same box, "Manage team" the list of people.
              { label: 'Open', onClick: () => { setOpenId(proj.id); if (isPhoneLayout()) setMobileDrillOpenId(proj.id); } },
              { label: 'Rename', reason: viewerBlocked, onClick: () => setRenameTarget({ kind: 'project', id: proj.id, name: proj.name || '' }) },
              ...(accessOn ? [{ label: 'Project settings', onClick: () => setSettingsProject(proj) }] : []),
              { label: 'Duplicate', reason: viewerBlocked ? (myRole === 'commenter' ? COMMENTER_CANNOT_COPY : VIEWER_CANNOT_COPY) : null, onClick: () => duplicateProjects([proj.id]) },
              menuGroupLine('send'),
              ...(onSendProjectTransfer && !viewerBlocked ? [
                { label: 'Send to Walkthru', onClick: () => onSendProjectTransfer(proj, 'walkthru') },
                { label: 'Send to Plot', onClick: () => onSendProjectTransfer(proj, 'plot') },
              ] : []),
              ...(onSendBackToPlot && isJobProject(proj.id) ? [{ label: 'Send back to Plot', reason: viewerBlocked, onClick: () => onSendBackToPlot(proj) }] : []),
              menuGroupLine('people'),
              { label: 'Manage team', onClick: () => setTeamModalProject(proj) },
              { label: 'Add member', reason: ownerOnly, onClick: () => onShare && onShare(proj) },
              { label: 'Share', reason: ownerOnly, onClick: () => onShare?.(proj) },
              { label: 'Get link', reason: ownerOnly, onClick: () => onShare && onShare(proj) },
              menuGroupLine('files'),
              { icon: 'upload', label: 'Upload files', reason: viewerBlocked, onClick: () => { setOpenId(proj.id); addFiles(proj); } },
              // Nightly drive-sync-back: a OneDrive / SharePoint PDF into this
              // project, linked so marks save back (Drawboard Projects'
              // New drawing > OneDrive).
              ...(onAddFromDrive ? [{ icon: 'oneDrive', label: 'Add from OneDrive', reason: viewerBlocked, onClick: () => onAddFromDrive(proj) }] : []),
              ...(onImportOffice ? [{ icon: 'oneDrive', label: 'Import from OneDrive / SharePoint', reason: viewerBlocked, onClick: () => onImportOffice(proj) }] : []),
              ...(onAddFromWalkthru ? [{ label: 'Add from Walkthru', reason: viewerBlocked, onClick: () => onAddFromWalkthru(proj) }] : []),
              ...(onAddFromJobFile ? [{ icon: 'upload', label: 'Add from a job file', reason: viewerBlocked, onClick: () => onAddFromJobFile(proj) }] : []),
              menuGroupLine('keep'),
              ...(exportOn ? [{ label: 'Export', onClick: () => setExportProject(proj) }] : []),
              {
                // Pin / unpin — toggles local pinned state; the row floats to
                // the top of the list and shows a pin icon when pinned.
                iconNode: <PinIcon size={14} color={projPinned ? HEX.gold : 'currentColor'} />,
                label: projPinned ? 'Unpin project' : 'Pin project',
                onClick: () => togglePin(proj.id),
              },
              ...(accessOn ? [proj.closed_at
                ? { label: 'Reopen project', reason: ownerOnly, onClick: () => { void setClosed(proj, false); } }
                : { label: 'Close project', reason: ownerOnly, onClick: () => { void setClosed(proj, true); } }] : []),
              menuGroupLine('leave'),
              ...(accessOn && !leaveBlock(proj, user?.id, projectRoleFor(proj)) ? [{ label: 'Leave project', onClick: () => leaveProjectNow(proj) }] : []),
              { label: 'Delete', danger: true, reason: ownerOnly, onClick: () => { void deleteProjects([proj.id]); } },
            ]}
          />
        );
      })()}

      {/* File-row "more" menu — also portalled + fixed-positioned. Resolved
          by document id at render time: if the doc vanished (deleted, moved,
          list rebuilt) while the menu was open, it renders nothing rather
          than retargeting a different row. */}
      {fileMenu && (() => {
        const f = openFiles.find((d) => d.id === fileMenu.id);
        if (!f) return null;
        const locked = f.locked_at != null;
        const canLock = user?.id && f.user_id === user.id;
        const canManage = canManageProjectFile(f, open, user?.id);
        const noManageTitle = 'Only the uploader or project owner can do this';
        return (
          <PopupMenu
            anchorRect={fileMenu.rect}
            onClose={() => setFileMenu(null)}
            minWidth={168}
            items={[
              // The one row menu of all three apps, in its order (KAL-1001).
              ...(onOpenDocument ? [{ label: 'Open', onClick: () => onOpenDocument(f) }] : []),
              ...(onRenameDocument ? [{ label: 'Rename', reason: manageSelectionBlock([f], user?.id, 'rename'), onClick: () => setRenameTarget({ kind: 'file', id: f.id, name: f.name || '' }) }] : []),
              ...(canTransferOpenFiles ? [
                { label: 'Duplicate', onClick: () => duplicateFiles([f.id]) },
                { label: 'Copy', onClick: () => copyFile(f) },
                { label: 'Paste', disabled: !clipboard, onClick: () => pasteFile() },
              ] : []),
              ...(onPdfTools ? [{ label: 'PDF tools…', onClick: () => onPdfTools([f]) }] : []),
              ...(homeDownloadOn && onOpenDocument && f.id && !String(f.id).startsWith('temp-') ? [{
                label: 'Export PDF',
                onClick: () => { requestHomeDownload(f.id); onOpenDocument(f); },
              }] : []),
              ...(onSendProjectTransfer && projectRoleFor(open) !== 'viewer' ? [
                { label: 'Send to Walkthru', onClick: () => onSendProjectTransfer(open, 'walkthru', { documentId: f.id }) },
                { label: 'Send to Plot', onClick: () => onSendProjectTransfer(open, 'plot', { documentId: f.id }) },
              ] : []),
              ...(onShareDocument ? [{ label: 'Invite people or copy link…', reason: canManage ? null : noManageTitle, onClick: () => onShareDocument([f]) }] : []),
              ...(canTransferOpenFiles ? [
                { label: 'Move to project…', reason: canManage ? lockedBlock([f], 'move') : noManageTitle, onClick: () => openMoveCopy([f], 'move') },
                { label: 'Copy to project…', onClick: () => openMoveCopy([f], 'copy') },
              ] : []),
              {
                label: locked ? 'Unlock document' : 'Lock document',
                disabled: !canLock,
                onClick: () => onLockDocument && onLockDocument(f),
              },
              ...(offline.menuItem(f) ? [offline.menuItem(f)] : []),
              { label: 'Delete', danger: true, reason: canManage ? lockedBlock([f], 'delete') : noManageTitle, onClick: () => deleteFiles([fileMenu.id]) },
            ]}
          />
        );
      })()}

      {exportProject && (
        <ProjectExportDialog
          project={exportProject}
          documents={localDocs.filter((d) => d.project_id === exportProject.id)}
          lookupMember={lookupMember}
          actorUserId={user?.id}
          onSend={onSendProjectTransfer && projectRoleFor(exportProject) !== 'viewer' ? (app) => onSendProjectTransfer(exportProject, app) : null}
          onClose={() => setExportProject(null)}
        />
      )}

      {accessOn && settingsProject && (
        <Suspense fallback={null}>
          <ProjectSettingsLazy
            project={localProjects.find((p) => p.id === settingsProject.id) || settingsProject}
            projects={localProjects}
            role={projectRoleFor(settingsProject)}
            isOwner={Boolean(canManageProject(settingsProject, user?.id))}
            onClose={() => setSettingsProject(null)}
            onSaved={(changes) => {
              const patch = {};
              if (changes.name) patch.name = changes.name;
              if ('description' in changes) patch.description = changes.description || null;
              if ('access' in changes) patch.company_access = changes.access;
              patchProject(settingsProject.id, patch);
              showToast('Project settings saved', 'success');
              void onProjectsChanged?.();
            }}
          />
        </Suspense>
      )}

      {/* Manage Team modal — open state driven entirely by local React state.
          This is the team-management surface, distinct from the share modal. */}
      <ManageTeamModal
        open={!!teamModalProject}
        onClose={() => setTeamModalProject(null)}
        project={teamModalProject}
        members={teamModalMembers}
      />

      {/* Hidden OS file picker — Add files / Upload files programmatically
          .click() this. Picked File objects are mapped into local docs. */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="application/pdf"
        style={{ display: 'none' }}
        onChange={(e) => { handleFilesPicked(e.target.files); e.target.value = ''; }}
      />

      {/* Move / Copy picker — opened by the file select-mode Move or Copy
          button, already set to that mode. On confirm it moves or copies the
          chosen files into the destination project, mutating local document
          state. */}
      <RenameModal
        open={!!renameTarget}
        onClose={() => setRenameTarget(null)}
        title={renameTarget?.kind === 'file' ? 'Rename document' : 'Rename project'}
        fieldLabel={renameTarget?.kind === 'project' ? 'Project name' : undefined}
        initialName={renameTarget?.name || ''}
        maxLength={renameTarget?.kind === 'file' ? DOCUMENT_NAME_MAX : PROJECT_NAME_MAX}
        onConfirm={(name) => {
          const target = renameTarget;
          const next = String(name || '').trim();
          if (!target || !next || next === target.name) return undefined;
          if (target.kind === 'project') return renameProject(target.id, next, target.name);
          const file = localDocs.find((d) => d.id === target.id);
          return file ? onRenameDocument?.(file, next) : undefined;
        }}
      />
      <MoveCopyModal
        open={moveOpen}
        initialMode={moveMode}
        onClose={() => setMoveOpen(false)}
        projects={localProjects}
        currentProjectId={openId}
        itemName={pickByIds(openFiles, moveIds)[0]?.name || ''}
        count={pickByIds(openFiles, moveIds).length}
        onConfirm={(destId, mode) => moveCopyFiles(moveIds, destId, mode)}
      />
      <FileDropOverlay overlay={dropOverlay} />
    </HubShell>
  );
}
