/**
 * OneDriveFolderBrowser.jsx — folder picker for My OneDrive and SharePoint document libraries.
 *
 * Default-exports OneDriveFolderBrowser. Drives navigation via excelGraphService
 * (listFolders / listDriveItems / listSharePointSites / listSiteDocumentLibraries),
 * with tabbed My-Drive vs SharePoint browsing, breadcrumbs, and loading/error states,
 * reporting the chosen destination through onFolderSelect. Embedded in OneDriveFileSaveModal.
 */
import React, { useState, useEffect, useCallback, useRef } from 'react';
import ClearSearch from './ClearSearch.jsx';
import { COLORS, TYPOGRAPHY, BORDERS } from '../theme';
import Icon from '../Icons';
import { ListRowsSkeleton } from './Skeleton.jsx';
import {
  getSharedDriveFolder,
  listFolders,
  listDriveItems,
  listSharePointSites,
  listSiteDocumentLibraries
} from '../services/excelGraphService';

import { microsoftProblem } from '../services/microsoftProblem.js';
import useLoadAgainWhenBack from '../hooks/useLoadAgainWhenBack.js';

// Navigation source types
const SOURCE_TYPES = {
  MY_DRIVE: 'myDrive',
  SHAREPOINT: 'sharepoint',
  SHARED: 'shared'
};

// The top of the person's own OneDrive, picked until another folder is.
export const MY_FILES = Object.freeze({ type: SOURCE_TYPES.MY_DRIVE, driveId: null, folderId: null, folderPath: '/', folderName: 'My files' });

// The save window's File Name field, for this list's own two fields.
const FIELD_STYLE = {
  padding: '10px 12px',
  borderRadius: BORDERS.radius.md,
  border: `1px solid ${COLORS.border.default}`,
  background: COLORS.background.dark,
  color: COLORS.text.secondary,
  fontSize: TYPOGRAPHY.fontSize.md,
  fontFamily: TYPOGRAPHY.fontFamily.default,
  boxSizing: 'border-box',
};

// Icons and back button live at module scope so they keep a stable component
// identity across OneDriveFolderBrowser renders (defining them inside the body
// gave React a new type every render, remounting the whole tree).
const FolderIcon = () => (
  <Icon name="folder" size={20} color={COLORS.text.muted} />
);

const SiteIcon = () => (
  <Icon name="home" size={20} color={COLORS.text.muted} />
);

const LibraryIcon = () => (
  <Icon name="library" size={20} color={COLORS.text.muted} />
);

const BackButton = ({ onClick, label }) => (
  <button
    onClick={onClick}
    onMouseEnter={(e) => {
      e.currentTarget.style.color = COLORS.modal.borderActive;
    }}
    onMouseLeave={(e) => {
      e.currentTarget.style.color = COLORS.modal.textMuted;
    }}
    style={{
      display: 'flex',
      alignItems: 'center',
      gap: '6px',
      padding: '6px 12px',
      background: 'transparent',
      border: 'none',
      color: COLORS.modal.textMuted,
      fontSize: TYPOGRAPHY.fontSize.sm,
      fontFamily: TYPOGRAPHY.fontFamily.default,
      cursor: 'pointer',
      marginBottom: '8px',
    }}
  >
    <Icon name="arrowLeft" size={16} />
    {label}
  </button>
);

const OneDriveFolderBrowser = ({
  graphClient,
  onFolderSelect,
  selectedPath = null,
  initialSource = SOURCE_TYPES.MY_DRIVE
}) => {
  const [activeSource, setActiveSource] = useState(initialSource);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [filter, setFilter] = useState('');
  const [sharingUrl, setSharingUrl] = useState('');
  const requestId = useRef(0);
  const matchesFilter = (item) => (item.displayName || item.name || '').toLowerCase().includes(filter.trim().toLowerCase());


  // Navigation state for My Drive
  const [currentPath, setCurrentPath] = useState('/');
  const [pathHistory, setPathHistory] = useState([{ path: '/', name: 'My files' }]);
  const [folders, setFolders] = useState([]);

  // Navigation state for SharePoint
  const [sharePointSites, setSharePointSites] = useState([]);
  const [selectedSite, setSelectedSite] = useState(null);
  const [siteLibraries, setSiteLibraries] = useState([]);
  const [selectedLibrary, setSelectedLibrary] = useState(null);
  const [libraryFolders, setLibraryFolders] = useState([]);
  const [libraryPath, setLibraryPath] = useState([]);

  // Current selection info
  const [selectedFolder, setSelectedFolder] = useState(null);

  // Load My Drive folders
  const loadMyDriveFolders = useCallback(async (path = '/') => {
    if (!graphClient) return;

    const id = ++requestId.current;
    setFolders([]);
    setLoading(true);
    setFilter('');
    setError(null);

    try {
      const folderList = await listFolders(graphClient, path);
      if (id !== requestId.current) return;
      setFolders(folderList);

    } catch (err) {
      if (id !== requestId.current) return;
      console.error('Error loading folders:', err);
      setError(microsoftProblem(err, 'Could not list these folders. Try again.'));
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [graphClient]);

  // Load SharePoint sites
  const loadSharePointSites = useCallback(async () => {
    if (!graphClient) return;

    const id = ++requestId.current;
    setSharePointSites([]);
    setLoading(true);
    setFilter('');
    setError(null);

    try {
      const sites = await listSharePointSites(graphClient);
      if (id !== requestId.current) return;
      setSharePointSites(sites);
    } catch (err) {
      if (id !== requestId.current) return;
      // Check if it's a personal Microsoft account (MSA) error - expected, no need to log
      if (err.message?.includes('MSA') || err.message?.includes('not supported')) {
        setError('SharePoint is not available for personal Microsoft accounts. Please use "My files" instead, or sign in with a Microsoft 365 Business account.');
      } else if (err.message?.includes('Access') || err.message?.includes('403') || err.message?.includes('denied')) {
        setError('SharePoint access not available. This feature requires a Microsoft 365 Business account.');
      } else {
        setError(microsoftProblem(err, 'Could not list SharePoint sites. You may not have access to any.'));
      }
      setSharePointSites([]);
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [graphClient]);

  // Load document libraries for a site
  const loadSiteLibraries = useCallback(async (siteId) => {
    if (!graphClient) return;

    const id = ++requestId.current;
    setSiteLibraries([]);
    setLoading(true);
    setFilter('');
    setError(null);

    try {
      const libraries = await listSiteDocumentLibraries(graphClient, siteId);
      if (id !== requestId.current) return;
      setSiteLibraries(libraries);
      setSelectedLibrary(null);
      setLibraryFolders([]);
      setLibraryPath([]);
    } catch (err) {
      if (id !== requestId.current) return;
      console.error('Error loading document libraries:', err);
      setError(microsoftProblem(err, 'Could not list the document libraries. Try again.'));
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [graphClient]);

  // Load folders within a library
  const loadLibraryFolders = useCallback(async (driveId, folderId = 'root') => {
    if (!graphClient) return;

    const id = ++requestId.current;
    setLibraryFolders([]);
    setLoading(true);
    setFilter('');
    setError(null);

    try {
      const items = await listDriveItems(graphClient, driveId, folderId, true);
      if (id !== requestId.current) return;
      setLibraryFolders(items);
    } catch (err) {
      if (id !== requestId.current) return;
      console.error('Error loading library folders:', err);
      setError(microsoftProblem(err, 'Could not list these folders. Try again.'));
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [graphClient]);

  // Initial load based on source
  useEffect(() => {
    if (activeSource === SOURCE_TYPES.MY_DRIVE) {
      loadMyDriveFolders('/');
    } else if (activeSource === SOURCE_TYPES.SHAREPOINT) {
      loadSharePointSites();
    }
    return () => { requestId.current += 1; };
  }, [activeSource, loadMyDriveFolders, loadSharePointSites]);

  const clearDestination = () => {
    requestId.current += 1;
    setLoading(false);
    setFilter('');
    setError(null);
    setSelectedFolder(null);
    onFolderSelect?.(null);
  };

  const switchSource = (source) => {
    if (source === activeSource) return;
    clearDestination();
    setCurrentPath('/');
    setPathHistory([{ path: '/', name: 'My files' }]);
    setSelectedSite(null);
    setSelectedLibrary(null);
    setActiveSource(source);
    // The list shows the top of the person's own files: that is the pick.
    if (source === SOURCE_TYPES.MY_DRIVE) onFolderSelect?.(MY_FILES);
  };

  // Handle folder click in My Drive
  const handleMyDriveFolderClick = (folder) => {
    const newPath = currentPath === '/' ? `/${folder.name}` : `${currentPath}/${folder.name}`;
    setCurrentPath(newPath);
    setPathHistory([...pathHistory, { path: newPath, name: folder.name }]);
    loadMyDriveFolders(newPath);

    // Update selection
    setSelectedFolder({
      type: SOURCE_TYPES.MY_DRIVE,
      path: newPath,
      name: folder.name,
      id: folder.id
    });

    if (onFolderSelect) {
      onFolderSelect({
        type: SOURCE_TYPES.MY_DRIVE,
        driveId: null,
        folderId: folder.id,
        folderPath: newPath,
        folderName: folder.name
      });
    }
  };

  // Handle breadcrumb click in My Drive
  const handleBreadcrumbClick = (index) => {
    const newHistory = pathHistory.slice(0, index + 1);
    const targetPath = newHistory[newHistory.length - 1].path;
    setCurrentPath(targetPath);
    setPathHistory(newHistory);
    loadMyDriveFolders(targetPath);

    // Update selection
    if (index > 0) {
      setSelectedFolder({
        type: SOURCE_TYPES.MY_DRIVE,
        path: targetPath,
        name: newHistory[newHistory.length - 1].name
      });
    } else {
      setSelectedFolder({
        type: SOURCE_TYPES.MY_DRIVE,
        path: '/',
        name: 'My files'
      });
    }

    if (onFolderSelect) {
      onFolderSelect({
        type: SOURCE_TYPES.MY_DRIVE,
        driveId: null,
        folderId: null,
        folderPath: targetPath,
        folderName: newHistory[newHistory.length - 1].name
      });
    }
  };

  // Handle SharePoint site selection
  const handleSiteSelect = (site) => {
    setSelectedSite(site);
    loadSiteLibraries(site.id);
  };

  const openSharedFolder = async () => {
    const id = ++requestId.current;
    setLoading(true);
    setError(null);
    try {
      const folder = await getSharedDriveFolder(graphClient, sharingUrl.trim());
      if (id !== requestId.current) return;
      setSelectedLibrary({ id: folder.driveId, name: folder.name });
      setLibraryPath([{ id: folder.id, name: folder.name }]);
      chooseSharedFolder(folder.driveId, [{ id: folder.id, name: folder.name }]);
      await loadLibraryFolders(folder.driveId, folder.id);
    } catch {
      if (id !== requestId.current) return;
      setError('Could not open this shared folder. Check the link and your Microsoft access.');
      setLoading(false);
    }
  };

  const chooseSharedFolder = (driveId, path) => {
    const current = path.at(-1);
    onFolderSelect?.({
      type: SOURCE_TYPES.SHARED,
      driveId,
      folderId: current.id,
      folderName: current.name,
      folderPath: path.map((part) => part.name).join('/'),
    });
  };

  // Handle document library selection
  const handleLibrarySelect = (library) => {
    setSelectedLibrary(library);
    setLibraryPath([{ id: 'root', name: library.name }]);
    loadLibraryFolders(library.id, 'root');

    // Update selection
    setSelectedFolder({
      type: SOURCE_TYPES.SHAREPOINT,
      siteId: selectedSite.id,
      driveId: library.id,
      folderId: 'root',
      name: library.name
    });

    if (onFolderSelect) {
      onFolderSelect({
        type: SOURCE_TYPES.SHAREPOINT,
        siteId: selectedSite.id,
        siteName: selectedSite.displayName || selectedSite.name,
        driveId: library.id,
        driveName: library.name,
        folderId: 'root',
        folderPath: '/',
        folderName: library.name
      });
    }
  };

  // Handle folder click within a library
  const handleLibraryFolderClick = (folder) => {
    const newPath = [...libraryPath, { id: folder.id, name: folder.name }];
    setLibraryPath(newPath);
    loadLibraryFolders(selectedLibrary.id, folder.id);
    if (activeSource === SOURCE_TYPES.SHARED) {
      chooseSharedFolder(selectedLibrary.id, newPath);
      return;
    }

    // Update selection
    setSelectedFolder({
      type: SOURCE_TYPES.SHAREPOINT,
      siteId: selectedSite.id,
      driveId: selectedLibrary.id,
      folderId: folder.id,
      name: folder.name
    });

    if (onFolderSelect) {
      onFolderSelect({
        type: SOURCE_TYPES.SHAREPOINT,
        siteId: selectedSite.id,
        siteName: selectedSite.displayName || selectedSite.name,
        driveId: selectedLibrary.id,
        driveName: selectedLibrary.name,
        folderId: folder.id,
        folderPath: '/' + newPath.slice(1).map(p => p.name).join('/'),
        folderName: folder.name
      });
    }
  };

  // Handle library breadcrumb click
  const handleLibraryBreadcrumbClick = (index) => {
    const newPath = libraryPath.slice(0, index + 1);
    setLibraryPath(newPath);
    const targetFolderId = newPath[newPath.length - 1].id;
    loadLibraryFolders(selectedLibrary.id, targetFolderId);
    if (activeSource === SOURCE_TYPES.SHARED) {
      chooseSharedFolder(selectedLibrary.id, newPath);
      return;
    }

    // Update selection
    setSelectedFolder({
      type: SOURCE_TYPES.SHAREPOINT,
      siteId: selectedSite.id,
      driveId: selectedLibrary.id,
      folderId: targetFolderId,
      name: newPath[newPath.length - 1].name
    });

    if (onFolderSelect) {
      onFolderSelect({
        type: SOURCE_TYPES.SHAREPOINT,
        siteId: selectedSite.id,
        siteName: selectedSite.displayName || selectedSite.name,
        driveId: selectedLibrary.id,
        driveName: selectedLibrary.name,
        folderId: targetFolderId,
        folderPath: '/' + newPath.slice(1).map(p => p.name).join('/'),
        folderName: newPath[newPath.length - 1].name
      });
    }
  };

  // Go back to sites list
  const handleBackToSites = () => {
    clearDestination();
    setSelectedSite(null);
    setSiteLibraries([]);
    setSelectedLibrary(null);
    setLibraryFolders([]);
    setLibraryPath([]);
  };

  // Go back to libraries list
  const handleBackToLibraries = () => {
    clearDestination();
    setSelectedLibrary(null);
    setLibraryFolders([]);
    setLibraryPath([]);
  };

  const visibleItems = (activeSource === SOURCE_TYPES.MY_DRIVE
    ? folders
    : selectedLibrary ? libraryFolders : selectedSite ? siteLibraries : sharePointSites).filter(matchesFilter);

  // Ask again for the list that failed. A shared link has its own Open folder.
  const retry = activeSource === SOURCE_TYPES.MY_DRIVE
    ? () => loadMyDriveFolders(currentPath)
    : selectedLibrary ? () => loadLibraryFolders(selectedLibrary.id, libraryPath[libraryPath.length - 1]?.id)
      : activeSource === SOURCE_TYPES.SHARED ? null
        : selectedSite ? () => loadSiteLibraries(selectedSite.id) : loadSharePointSites;
  useLoadAgainWhenBack(Boolean(error && retry), () => retry());

  return (
    <div style={{
      background: COLORS.background.tertiary,
      borderRadius: BORDERS.radius.md,
      overflow: 'hidden',
    }}>
      {/* Source tabs */}
      <div style={{
        display: 'flex',
        borderBottom: `1px solid ${COLORS.border.default}`,
      }}>
        <button
          onClick={() => switchSource(SOURCE_TYPES.MY_DRIVE)}
          onMouseEnter={(e) => {
            if (activeSource !== SOURCE_TYPES.MY_DRIVE) {
              e.currentTarget.style.borderBottom = `2px solid ${COLORS.modal.borderActive}`;
            }
          }}
          onMouseLeave={(e) => {
            if (activeSource !== SOURCE_TYPES.MY_DRIVE) {
              e.currentTarget.style.borderBottom = '2px solid transparent';
            }
          }}
          style={{
            flex: 1,
            padding: '12px',
            background: activeSource === SOURCE_TYPES.MY_DRIVE ? COLORS.background.elevated : 'transparent',
            border: 'none',
            borderBottom: activeSource === SOURCE_TYPES.MY_DRIVE ? `2px solid ${COLORS.modal.borderActive}` : '2px solid transparent',
            color: activeSource === SOURCE_TYPES.MY_DRIVE ? COLORS.text.secondary : COLORS.text.muted,
            fontSize: TYPOGRAPHY.fontSize.sm,
            fontWeight: TYPOGRAPHY.fontWeight.medium,
            fontFamily: TYPOGRAPHY.fontFamily.default,
            cursor: 'pointer',
            transition: 'var(--state-all, all 0.15s ease)',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}>
            <Icon name="oneDrive" size={20} />
            My files
          </span>
        </button>
        <button
          onClick={() => switchSource(SOURCE_TYPES.SHAREPOINT)}
          onMouseEnter={(e) => {
            if (activeSource !== SOURCE_TYPES.SHAREPOINT) {
              e.currentTarget.style.borderBottom = `2px solid ${COLORS.modal.borderActive}`;
            }
          }}
          onMouseLeave={(e) => {
            if (activeSource !== SOURCE_TYPES.SHAREPOINT) {
              e.currentTarget.style.borderBottom = '2px solid transparent';
            }
          }}
          style={{
            flex: 1,
            padding: '12px',
            background: activeSource === SOURCE_TYPES.SHAREPOINT ? COLORS.background.elevated : 'transparent',
            border: 'none',
            borderBottom: activeSource === SOURCE_TYPES.SHAREPOINT ? `2px solid ${COLORS.modal.borderActive}` : '2px solid transparent',
            color: activeSource === SOURCE_TYPES.SHAREPOINT ? COLORS.text.secondary : COLORS.text.muted,
            fontSize: TYPOGRAPHY.fontSize.sm,
            fontWeight: TYPOGRAPHY.fontWeight.medium,
            fontFamily: TYPOGRAPHY.fontFamily.default,
            cursor: 'pointer',
            transition: 'var(--state-all, all 0.15s ease)',
          }}
        >
          SharePoint sites
        </button>
        <button
          type="button"
          aria-pressed={activeSource === SOURCE_TYPES.SHARED}
          onClick={() => switchSource(SOURCE_TYPES.SHARED)}
          onMouseEnter={(e) => {
            if (activeSource !== SOURCE_TYPES.SHARED) {
              e.currentTarget.style.borderBottom = `2px solid ${COLORS.modal.borderActive}`;
            }
          }}
          onMouseLeave={(e) => {
            if (activeSource !== SOURCE_TYPES.SHARED) {
              e.currentTarget.style.borderBottom = '2px solid transparent';
            }
          }}
          style={{
            flex: 1,
            padding: '12px',
            background: activeSource === SOURCE_TYPES.SHARED ? COLORS.background.elevated : 'transparent',
            border: 'none',
            borderBottom: activeSource === SOURCE_TYPES.SHARED ? `2px solid ${COLORS.modal.borderActive}` : '2px solid transparent',
            color: activeSource === SOURCE_TYPES.SHARED ? COLORS.text.secondary : COLORS.text.muted,
            fontSize: TYPOGRAPHY.fontSize.sm,
            fontWeight: TYPOGRAPHY.fontWeight.medium,
            fontFamily: TYPOGRAPHY.fontFamily.default,
            cursor: 'pointer',
            transition: 'var(--state-all, all 0.15s ease)',
          }}
        >
          Shared
        </button>
      </div>

      {/* One height for the link field, the filter and the list, whatever shows. */}
      <div style={{ height: '360px', display: 'flex', flexDirection: 'column' }}>
      {activeSource === SOURCE_TYPES.SHARED && !selectedLibrary && (
        <form onSubmit={(event) => { event.preventDefault(); void openSharedFolder(); }} style={{ padding: 12 }}>
          <label htmlFor="onedrive-share-link">Shared folder link</label>
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              id="onedrive-share-link"
              type="url"
              value={sharingUrl}
              onChange={(event) => setSharingUrl(event.target.value)}
              style={{ ...FIELD_STYLE, flex: 1, minWidth: 0 }}
              required
            />
            <button className="hub-btn" disabled={loading || !graphClient}>Open folder</button>
          </div>
        </form>
      )}
      {!loading && !error && (activeSource !== SOURCE_TYPES.SHARED || selectedLibrary) && (
        <input
          type="search"
          aria-label="Filter this list"
          placeholder="Filter this list"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          style={{ ...FIELD_STYLE, flex: 'none', margin: 12, width: 'calc(100% - 24px)' }}
        />
      )}
      {/* Content area */}
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
        {/* Error display */}
        {error && (
          <div style={{
            padding: '12px',
            margin: '12px',
            background: 'rgba(239, 68, 68, 0.1)',
            border: '1px solid rgba(239, 68, 68, 0.3)',
            borderRadius: BORDERS.radius.md,
            color: 'var(--danger-text)',
            fontSize: TYPOGRAPHY.fontSize.sm,
            fontFamily: TYPOGRAPHY.fontFamily.default,
          }}>
            {error}
            {retry && (
              <div style={{ marginTop: '8px' }}>
                <button type="button" className="hub-btn" onClick={retry}>Try again</button>
              </div>
            )}
          </div>
        )}

        {loading && <ListRowsSkeleton rows={4} label="Loading folders…" bare />}
        {filter.trim() && !visibleItems.length && !loading && !error && (
          <div role="status" style={{ padding: '8px 12px' }}>Nothing in this folder matches.<ClearSearch query={filter} onClear={() => setFilter('')} /></div>
        )}

        {/* My Drive content */}
        {!loading && activeSource === SOURCE_TYPES.MY_DRIVE && (
          <div style={{ padding: '12px' }}>
            {/* Breadcrumb */}
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              marginBottom: '12px',
              flexWrap: 'wrap',
            }}>
              {pathHistory.map((item, index) => (
                <React.Fragment key={item.path}>
                  {index > 0 && (
                    <span style={{ color: COLORS.text.muted }}>/</span>
                  )}
                  <button
                    onClick={() => handleBreadcrumbClick(index)}
                    onMouseEnter={(e) => {
                      if (index !== pathHistory.length - 1) {
                        e.currentTarget.style.color = COLORS.modal.borderActive;
                      }
                    }}
                    onMouseLeave={(e) => {
                      if (index !== pathHistory.length - 1) {
                        e.currentTarget.style.color = COLORS.modal.textMuted;
                      }
                    }}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: index === pathHistory.length - 1 ? COLORS.text.secondary : COLORS.modal.textMuted,
                      fontSize: TYPOGRAPHY.fontSize.sm,
                      fontFamily: TYPOGRAPHY.fontFamily.default,
                      cursor: 'pointer',
                      padding: '4px 8px',
                      borderRadius: BORDERS.radius.sm,
                    }}
                  >
                    {item.name}
                  </button>
                </React.Fragment>
              ))}
            </div>

            {/* Folder list */}
            {folders.length === 0 ? !error && (
              <div style={{
                padding: '40px',
                textAlign: 'center',
                color: COLORS.text.muted,
                fontSize: TYPOGRAPHY.fontSize.sm,
                fontFamily: TYPOGRAPHY.fontFamily.default,
              }}>
                No folders found
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                {folders.filter(matchesFilter).map((folder) => (
                  <button
                    key={folder.id}
                    onClick={() => handleMyDriveFolderClick(folder)}
                    onMouseEnter={(e) => {
                      if (selectedFolder?.id !== folder.id) {
                        e.currentTarget.style.background = COLORS.modal.panelHover;
                        e.currentTarget.style.borderColor = COLORS.modal.borderActive;
                      }
                    }}
                    onMouseLeave={(e) => {
                      if (selectedFolder?.id !== folder.id) {
                        e.currentTarget.style.background = 'transparent';
                        e.currentTarget.style.borderColor = 'transparent';
                      }
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '12px',
                      padding: '10px 12px',
                      background: selectedFolder?.id === folder.id ? COLORS.modal.optionSelectedBg : 'transparent',
                      border: `1px solid ${selectedFolder?.id === folder.id ? COLORS.modal.optionSelectedBorder : 'transparent'}`,
                      borderRadius: BORDERS.radius.md,
                      cursor: 'pointer',
                      textAlign: 'left',
                      width: '100%',
                      transition: 'var(--state-all, all 0.15s ease)',
                    }}
                  >
                    <FolderIcon />
                    <span style={{
                      color: COLORS.text.secondary,
                      fontSize: TYPOGRAPHY.fontSize.md,
                      fontFamily: TYPOGRAPHY.fontFamily.default,
                    }}>
                      {folder.name}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* SharePoint content */}
        {!loading && (activeSource === SOURCE_TYPES.SHAREPOINT || (activeSource === SOURCE_TYPES.SHARED && selectedLibrary)) && (
          <div style={{ padding: '12px' }}>
            {/* Sites list */}
            {activeSource === SOURCE_TYPES.SHAREPOINT && !selectedSite && (
              <>
                {sharePointSites.length === 0 && !error ? (
                  <div style={{
                    padding: '40px',
                    textAlign: 'center',
                    color: COLORS.text.muted,
                    fontSize: TYPOGRAPHY.fontSize.sm,
                    fontFamily: TYPOGRAPHY.fontFamily.default,
                  }}>
                    <div style={{ marginBottom: '8px' }}>No SharePoint sites available</div>
                    <div style={{ fontSize: TYPOGRAPHY.fontSize.xs, opacity: 0.7 }}>
                      SharePoint requires a Microsoft 365 Business account.
                      <br />
                      Use "My OneDrive" for personal accounts.
                    </div>
                  </div>
                ) : sharePointSites.length === 0 ? null : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    {sharePointSites.filter(matchesFilter).map((site) => (
                      <button
                        key={site.id}
                        onClick={() => handleSiteSelect(site)}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.background = COLORS.modal.panelHover;
                          e.currentTarget.style.borderColor = COLORS.modal.borderActive;
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.background = 'transparent';
                          e.currentTarget.style.borderColor = 'transparent';
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '12px',
                          padding: '10px 12px',
                          background: 'transparent',
                          border: '1px solid transparent',
                          borderRadius: BORDERS.radius.md,
                          cursor: 'pointer',
                          textAlign: 'left',
                          width: '100%',
                          transition: 'var(--state-all, all 0.15s ease)',
                        }}
                      >
                        <SiteIcon />
                        <span style={{
                          color: COLORS.text.secondary,
                          fontSize: TYPOGRAPHY.fontSize.md,
                          fontFamily: TYPOGRAPHY.fontFamily.default,
                        }}>
                          {site.displayName || site.name}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}

            {/* Libraries list */}
            {selectedSite && !selectedLibrary && (
              <>
                <BackButton onClick={handleBackToSites} label="Back to sites" />
                <div style={{
                  fontSize: TYPOGRAPHY.fontSize.sm,
                  fontWeight: TYPOGRAPHY.fontWeight.medium,
                  color: COLORS.text.muted,
                  marginBottom: '12px',
                  fontFamily: TYPOGRAPHY.fontFamily.default,
                }}>
                  {selectedSite.displayName || selectedSite.name} - Document Libraries
                </div>
                {siteLibraries.length === 0 ? !error && (
                  <div style={{
                    padding: '40px',
                    textAlign: 'center',
                    color: COLORS.text.muted,
                    fontSize: TYPOGRAPHY.fontSize.sm,
                    fontFamily: TYPOGRAPHY.fontFamily.default,
                  }}>
                    No document libraries found
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    {siteLibraries.filter(matchesFilter).map((library) => (
                      <button
                        key={library.id}
                        onClick={() => handleLibrarySelect(library)}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.background = COLORS.modal.panelHover;
                          e.currentTarget.style.borderColor = COLORS.modal.borderActive;
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.background = 'transparent';
                          e.currentTarget.style.borderColor = 'transparent';
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '12px',
                          padding: '10px 12px',
                          background: 'transparent',
                          border: '1px solid transparent',
                          borderRadius: BORDERS.radius.md,
                          cursor: 'pointer',
                          textAlign: 'left',
                          width: '100%',
                          transition: 'var(--state-all, all 0.15s ease)',
                        }}
                      >
                        <LibraryIcon />
                        <span style={{
                          color: COLORS.text.secondary,
                          fontSize: TYPOGRAPHY.fontSize.md,
                          fontFamily: TYPOGRAPHY.fontFamily.default,
                        }}>
                          {library.name}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}

            {/* Folders within a library */}
            {selectedLibrary && (
              <>
                <BackButton onClick={handleBackToLibraries} label={activeSource === SOURCE_TYPES.SHARED ? "Back to shared link" : "Back to libraries"} />

                {/* Library breadcrumb */}
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  marginBottom: '12px',
                  flexWrap: 'wrap',
                }}>
                  {libraryPath.map((item, index) => (
                    <React.Fragment key={item.id}>
                      {index > 0 && (
                        <span style={{ color: COLORS.text.muted }}>/</span>
                      )}
                      <button
                        onClick={() => handleLibraryBreadcrumbClick(index)}
                        onMouseEnter={(e) => {
                          if (index !== libraryPath.length - 1) {
                            e.currentTarget.style.color = COLORS.modal.borderActive;
                          }
                        }}
                        onMouseLeave={(e) => {
                          if (index !== libraryPath.length - 1) {
                            e.currentTarget.style.color = COLORS.modal.textMuted;
                          }
                        }}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          color: index === libraryPath.length - 1 ? COLORS.text.secondary : COLORS.modal.textMuted,
                          fontSize: TYPOGRAPHY.fontSize.sm,
                          fontFamily: TYPOGRAPHY.fontFamily.default,
                          cursor: 'pointer',
                          padding: '4px 8px',
                          borderRadius: BORDERS.radius.sm,
                        }}
                      >
                        {item.name}
                      </button>
                    </React.Fragment>
                  ))}
                </div>

                {/* Folder list */}
                {libraryFolders.length === 0 ? !error && (
                  <div style={{
                    padding: '40px',
                    textAlign: 'center',
                    color: COLORS.text.muted,
                    fontSize: TYPOGRAPHY.fontSize.sm,
                    fontFamily: TYPOGRAPHY.fontFamily.default,
                  }}>
                    No folders found - you can save here
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    {libraryFolders.filter(matchesFilter).map((folder) => (
                      <button
                        key={folder.id}
                        onClick={() => handleLibraryFolderClick(folder)}
                        onMouseEnter={(e) => {
                          if (selectedFolder?.folderId !== folder.id) {
                            e.currentTarget.style.background = COLORS.modal.panelHover;
                            e.currentTarget.style.borderColor = COLORS.modal.borderActive;
                          }
                        }}
                        onMouseLeave={(e) => {
                          if (selectedFolder?.folderId !== folder.id) {
                            e.currentTarget.style.background = 'transparent';
                            e.currentTarget.style.borderColor = 'transparent';
                          }
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '12px',
                          padding: '10px 12px',
                          background: selectedFolder?.folderId === folder.id ? COLORS.modal.optionSelectedBg : 'transparent',
                          border: `1px solid ${selectedFolder?.folderId === folder.id ? COLORS.modal.optionSelectedBorder : 'transparent'}`,
                          borderRadius: BORDERS.radius.md,
                          cursor: 'pointer',
                          textAlign: 'left',
                          width: '100%',
                          transition: 'var(--state-all, all 0.15s ease)',
                        }}
                      >
                        <FolderIcon />
                        <span style={{
                          color: COLORS.text.secondary,
                          fontSize: TYPOGRAPHY.fontSize.md,
                          fontFamily: TYPOGRAPHY.fontFamily.default,
                        }}>
                          {folder.name}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>
      </div>
    </div>
  );
};

export default OneDriveFolderBrowser;
