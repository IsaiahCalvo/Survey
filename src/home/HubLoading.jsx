/* The home's first load. Owner 2026-10-20 (after studying Drawboard PDF)
   supersedes the 2026-10-04 "one quiet line" decision: the list area shows
   skeleton rows shaped like the real tab (components/Skeleton.jsx), after a
   short wait so a fast load shows nothing. The header keeps the
   real controls' room with invisible spacers, so nothing moves when the list
   arrives. Shown only while a tab's list is empty on its first load, never
   over rows already on screen. */
import { useState } from 'react';
import { HubShell, Icon, SEARCH_SHORTCUT_LABEL } from './HubShell';
import { DocumentsSkeleton, ProjectsSkeleton, TemplatesSkeleton } from '../components/Skeleton';
import { isFeatureOn } from '../featureFlags.js';
import { HomeNavSection } from './HomeLibraryBits.jsx';
import { homeExtrasAvailable } from './homeLibraryData.js';
import { peekDocumentsViewRequest, requestDocumentsView } from './documentsRail.js';
import { homeColumnKeys, readHomeColumns, readListView } from './homeLibrary.js';

const noop = () => {};
const PENDING_COUNTS = Object.freeze({ all: null, 'shared-by-me': null, 'shared-with-me': null });

/* KAL-907 round 3: the side bar's Documents fold, as DocumentsLedger draws it
   (same flags, same remembered open state in HubShell), its counts grey until
   the list lands. Folded by default, so a new visitor's rail is the loaded
   rail from the first frame; opened, its rows hold their places. A view
   picked before the list lands shows as picked at once, and the list opens
   on it (documentsRail.js). */
const loadingDocumentsNav = (user, view, onView) => {
  const sharedViewsOn = isFeatureOn('home-shared-views');
  const tagsReady = isFeatureOn('home-tags') && homeExtrasAvailable(user?.id || null);
  if (!sharedViewsOn && !tagsReady) return null;
  return (
    <HomeNavSection
      views={sharedViewsOn ? ['all', 'shared-by-me', 'shared-with-me'] : []}
      view={view}
      counts={PENDING_COUNTS}
      tags={tagsReady ? [] : null}
      tagsKnown={false}
      tag={null}
      onView={onView}
      onTag={noop}
    />
  );
};

const Block = ({ className = '', style }) => (
  <span className={`hub-loading-space ${className}`} style={style} aria-hidden="true" />
);

/* KAL-907: a real button, unseen and inert, holds the room of the one the
   loaded header draws, at its exact width (the gold one used to be a fixed
   73 px space sized for "Upload", narrower than "New / Import"). */
const HeldButton = ({ className, children }) => (
  <button type="button" className={className} disabled tabIndex={-1} aria-hidden="true" style={{ visibility: 'hidden' }}>
    {children}
  </button>
);

/* The Documents header's buttons, worded as DocumentsLedger words them. */
const primaryBody = (primaryAction, phone) => {
  if (primaryAction === 'new-import') return <><Icon name="plus" size={12} />New / Import</>;
  return phone ? <><Icon name="plus" size={12} />New</> : <><Icon name="upload" size={12} />Upload</>;
};

const LoadingHeader = ({ tab, primaryAction = 'upload', exportList = false }) => {
  const desktopSearch = (className, label) => (
    <div className={className}>
      <span className="hub-loading-search-metric">
        <svg width="13" height="13" aria-hidden="true" />
        <input value="" readOnly tabIndex={-1} aria-hidden="true" />
        <span className="kbd" aria-hidden="true">{SEARCH_SHORTCUT_LABEL}</span>
        <Block className="hub-loading-search-fill" />
        <span className="hub-loading-search-label" aria-hidden="true">{label}</span>
      </span>
    </div>
  );

  /* The header holds the real header's room row for row, at the same heights,
     so nothing shifts when the data arrives: row 2 is the search field, then
     (on Documents) the sort control, then the gold action. */
  if (tab === 'documents') {
    return (
      <>
        <div className="documents-mobile-search-actions hub-mobile-search-actions hub-loading-mobile-actions">
          <div style={{ flex: '1 1 0', minWidth: 0 }}><Block style={{ width: '100%', height: 28 }} /></div>
          <Block style={{ width: 96, height: 28 }} />
          {primaryAction && (
            <HeldButton className="btn primary hub-mobile-primary-action">{primaryBody(primaryAction, true)}</HeldButton>
          )}
        </div>
        {desktopSearch('documents-desktop-search', 'Search documents')}
        {exportList && (
          <HeldButton className="btn documents-desktop-new">
            <Icon name="download" size={12} /><span className="documents-desktop-label">Export list</span>
          </HeldButton>
        )}
        {primaryAction && (
          <HeldButton className="btn primary hub-loading-primary-action documents-desktop-upload">{primaryBody(primaryAction, false)}</HeldButton>
        )}
      </>
    );
  }

  const mobileClass = tab === 'projects'
    ? 'projects-mobile-search-actions hub-mobile-search-actions'
    : 'templates-mobile-search-actions hub-mobile-search-actions';
  const desktopClass = tab === 'projects' ? 'projects-desktop-search' : 'templates-desktop-search';
  return (
    <>
      <div className={`${mobileClass} hub-loading-mobile-actions`}>
        <div style={{ flex: '1 1 0', minWidth: 0 }}><Block style={{ width: '100%', height: 28 }} /></div>
        <Block style={{ width: tab === 'projects' ? 96 : 104, height: 28 }} />
      </div>
      {desktopSearch(desktopClass, tab === 'projects' ? 'Search projects' : 'Search templates')}
    </>
  );
};

const LoadingSubtitle = ({ tab }) => {
  if (tab === 'documents') {
    return (
      // Centred like the loaded header (DocumentsLedger), so "N files" does
      // not drop 3 px when the list arrives (owner 2026-10-28).
      <span className="documents-mobile-summary home-count-row" style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }} aria-hidden="true">
        <span className="documents-file-count hub-loading-metric-cell"><b>0</b> files<Block style={{ width: 30, height: 9 }} /></span>
        {/* KAL-907 round 4: the Filter button's 24 x 24 place, so Select does
            not move right when the list arrives. */}
        <span className="home-filter" aria-hidden="true">
          <button className="home-filter-btn hub-loading-metric-cell hub-loading-metric-button" type="button" disabled tabIndex={-1}>
            <Block className="hub-loading-select-glyph" style={{ width: 14, height: 14 }} />
          </button>
        </span>
        <span className="documents-select-row mobile-header-select-row documents-mobile-select-sort-row documents-select-toolbar">
          <span className="documents-mobile-select-main">
            <button className="mobile-header-select-button section-icon-btn hub-loading-metric-cell hub-loading-metric-button" type="button" disabled tabIndex={-1}>
              <Block className="hub-loading-select-glyph" />
            </button>
          </span>
        </span>
      </span>
    );
  }

  const prefix = tab === 'projects' ? 'projects' : 'templates';
  return (
    <>
      <span className={`${prefix}-desktop-summary hub-loading-metric-cell`} aria-hidden="true">
        {tab === 'projects' ? <><b>0</b> projects</> : <><b>0</b> templates</>}
        <Block style={{ width: 60, height: 9 }} />
      </span>
      <span className={`${prefix}-mobile-summary`} style={{ display: 'inline-flex', alignItems: 'baseline', gap: 10 }} aria-hidden="true">
        <span className={`${prefix}-mobile-count hub-loading-metric-cell`}><b>0</b> {tab === 'projects' ? 'projects' : 'templates'}<Block style={{ width: 46, height: 9 }} /></span>
        <span className={`${prefix}-mobile-select-row mobile-header-select-row`}>
          <button className="mobile-header-select-button section-icon-btn hub-loading-metric-cell hub-loading-metric-button" type="button" disabled tabIndex={-1}>
            <Block className="hub-loading-select-glyph" />
          </button>
        </span>
      </span>
    </>
  );
};

export default function HubLoading({ tab, onNav, user, templatesLocked = false, primaryAction = 'upload' }) {
  const title = tab === 'projects' ? 'Projects' : tab === 'templates' ? 'Templates' : 'Documents';
  /* The same flags DocumentsLedger reads: its Export list button (KAL-907). */
  const registerOn = tab === 'documents' && isFeatureOn('sheet-register');
  // KAL-907 round 4: the review and register chip rows live in the Filter
  // popover now (DocumentsLedger), never over the list, so the loading list
  // holds no room for them.
  // Projects and Templates take the hub's Documents fold (HubShell, KAL-907
  // round 5), so the rail is the same on every page while they load.
  const [view, setView] = useState(() => peekDocumentsViewRequest()?.view || 'all');
  const pickView = (key) => { requestDocumentsView({ view: key }); setView(key); };
  const documentsNav = tab === 'documents' ? loadingDocumentsNav(user, view, pickView) : undefined;
  // The loaded list's columns and list size, as DocumentsLedger reads them.
  const columnsOn = tab === 'documents' && isFeatureOn('home-columns');
  const tagsReady = tab === 'documents' && isFeatureOn('home-tags') && homeExtrasAvailable(user?.id || null);
  const homeColumns = columnsOn || tagsReady ? {
    opened: columnsOn,
    created: columnsOn,
    tags: tagsReady,
    show: homeColumnKeys(readHomeColumns(globalThis.localStorage)),
    density: columnsOn ? readListView(globalThis.localStorage).density : 'medium',
  } : null;

  return (
    <HubShell
      tab={tab}
      onNav={onNav}
      title={title}
      subtitle={<LoadingSubtitle tab={tab} />}
      actions={<LoadingHeader tab={tab} primaryAction={primaryAction} exportList={registerOn} />}
      userName={user?.name || user?.email?.split('@')[0] || 'You'}
      templatesLocked={templatesLocked}
      documentsNav={documentsNav}
      documentsCount={documentsNav ? null : undefined}
    >
      <section className="hub-loading-region" aria-busy="true">
        {tab === 'projects' ? <ProjectsSkeleton />
          : tab === 'templates' ? <TemplatesSkeleton />
            : <DocumentsSkeleton homeColumns={homeColumns} />}
      </section>
    </HubShell>
  );
}
