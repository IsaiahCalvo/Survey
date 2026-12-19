// Shared loading skeletons (owner 2026-10-20, after studying Drawboard PDF:
// placeholders shaped like the real rows, a short wait before they show, one
// soft sweep; supersedes the 2026-10-04 "one quiet line" decision). Every
// loading list in the app builds from these pieces so the look is the same
// everywhere; styles live in ./skeleton.css (prefers-reduced-motion aware).
import { useLayoutEffect, useRef, useState } from 'react';
import { DENSITY_ROW, contentBoxWidth, homeLedgerColumns } from '../home/homeLibrary.js';
import './skeleton.css';

export const SKELETON_SHOW_AFTER_MS = 300;

// Deterministic "random" widths, so rows look like real text but never move
// between renders.
const WIDTHS = [62, 48, 71, 55, 66, 43, 58, 69, 51, 60];
export const skeletonWidth = (i, scale = 1) => `${Math.round(WIDTHS[i % WIDTHS.length] * scale)}%`;

export function SkeletonBlock({ w = '100%', h = 10, round = false, paper = false, className = '', style }) {
  const cls = ['sk-block', round && 'is-round', paper && 'is-paper', className].filter(Boolean).join(' ');
  return <span aria-hidden="true" className={cls} style={{ width: w, height: h, ...style }} />;
}

// The announced wrapper: one status for screen readers, fades in after the wait.
export function Skeleton({ label = 'Loading…', className = '', immediate = false, style, children, as: Tag = 'div' }) {
  return (
    <Tag
      role="status"
      aria-live="polite"
      aria-busy="true"
      data-skeleton="true"
      data-sk-immediate={immediate ? 'true' : undefined}
      className={`sk ${className}`.trim()}
      style={style}
    >
      <span className="sk-visually-hidden">{label}</span>
      {children}
    </Tag>
  );
}

const range = (n) => Array.from({ length: n }, (_, i) => i);

function PhoneRows({ count = 7 }) {
  return (
    <div className="sk-phone" aria-hidden="true">
      {range(count).map((i) => (
        <div className="sk-phone-row" key={i}>
          <SkeletonBlock w={34} h={44} paper />
          <div className="sk-stack">
            <SkeletonBlock w={skeletonWidth(i)} h={11} />
            <SkeletonBlock w={skeletonWidth(i + 3, 0.6)} h={9} />
          </div>
        </div>
      ))}
    </div>
  );
}

// Home → Documents: the ledger table plus its preview pane. KAL-907: every
// size here is the loaded screen's own (DocumentsLedger + hub.css), so nothing
// moves when the documents land: the card's 2.2 : 1 split, the list's columns
// and their narrow-pane drops, the header and row heights, the 23 x 30 page in
// the thumbnail column, and a Letter page in the preview at most 360 px tall.
// `chipRows`: the review / register filter rows the list will show over its
// header (Nightly flags), held as grey pills of the chips' height.
// Widths of the real chips (Needs review … No marks; No discipline, Open
// items, No open items), so the grey row wraps where the loaded one does.
const CHIP_WIDTHS = {
  review: [98, 85, 90, 146, 87, 44, 80, 73],
  register: [100, 81, 100],
};
const chipRowNames = (chipRows) => (Array.isArray(chipRows) ? chipRows : range(chipRows).map((r) => (r === 0 ? 'review' : 'register')));

/* KAL-907 round 4: with the Home columns on, the loading list draws the
   loaded list's own columns (homeLedgerColumns: the device's saved Columns
   choice, the Labels column, the narrow-list drops), its list size (row
   height and thumbnail; Tiles draws tiles) and the header's 24 px view
   button, so nothing moves when the documents land. `homeColumns`:
   { opened, created, tags, show, density } or null for the original list. */
const HOME_HEAD_WIDTH = { project: 44, opened: 56, created: 44, edited: 60, size: 28, tags: 36 };
const HOME_CELL_WIDTH = { project: '60%', opened: 52, created: 52, edited: 52, size: 44, tags: 58 };

function HomeColumnsList({ rows, homeColumns }) {
  const ref = useRef(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    setWidth(Math.round(contentBoxWidth(el)));
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const density = DENSITY_ROW[homeColumns.density] ? homeColumns.density : (homeColumns.density === 'tiles' ? 'tiles' : 'medium');
  if (density === 'tiles') {
    return (
      <div className="sk-docs-list" ref={ref}>
        <div className="sk-docs-head sk-home-head" style={{ gridTemplateColumns: 'minmax(0, 1fr) 36px' }}>
          <span className="sk-docs-head-label" style={{ paddingLeft: 14 }}><SkeletonBlock w={180} h={8} /></span>
          <span className="sk-home-view"><SkeletonBlock w={14} h={14} /></span>
        </div>
        <div className="sk-home-tiles">
          {range(Math.min(rows, 6)).map((i) => (
            <div className="sk-home-tile" key={i}>
              <SkeletonBlock className="sk-home-tile__thumb" w="100%" h={150} paper style={{ borderRadius: 0 }} />
              <span className="sk-home-tile__foot">
                <SkeletonBlock w={skeletonWidth(i)} h={11} />
                <SkeletonBlock w={skeletonWidth(i + 3, 0.7)} h={9} />
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  }
  const row = DENSITY_ROW[density];
  const cols = homeLedgerColumns({ width, opened: homeColumns.opened, created: homeColumns.created, tags: homeColumns.tags, thumb: row.thumb, show: homeColumns.show || null });
  const grid = { gridTemplateColumns: cols.template };
  return (
    <div className="sk-docs-list" ref={ref}>
      <div className="sk-docs-head sk-home-head" style={grid}>
        <span /><span />
        <span className="sk-docs-head-label" style={{ paddingLeft: 14 }}><SkeletonBlock w={30} h={8} /></span>
        {cols.keys.map((key) => <span key={key} className="sk-docs-head-label" data-sk-col={key}><SkeletonBlock w={HOME_HEAD_WIDTH[key]} h={8} /></span>)}
        <span className="sk-home-view"><SkeletonBlock w={14} h={14} /></span>
      </div>
      {range(rows).map((i) => (
        <div className={`sk-docs-row sk-home-row is-density-${density}`} key={i} style={grid}>
          <span />
          <SkeletonBlock w={Math.round(row.thumb * 0.77)} h={row.thumb} paper />
          <SkeletonBlock w={skeletonWidth(i)} h={11} style={{ marginLeft: 14 }} />
          {cols.keys.map((key) => (key === 'edited' && density !== 'compact'
            ? <span key={key} className="sk-stack"><SkeletonBlock w={52} h={9} /><SkeletonBlock w={78} h={8} /></span>
            : <SkeletonBlock key={key} w={key === 'project' && i % 3 === 1 ? 0 : HOME_CELL_WIDTH[key]} h={key === 'tags' ? 20 : 9} style={key === 'tags' ? { borderRadius: 999 } : undefined} />))}
          <span />
        </div>
      ))}
    </div>
  );
}

export function DocumentsSkeleton({ rows = 8, label = 'Loading documents…', chipRows = 0, homeColumns = null }) {
  return (
    <Skeleton label={label} className="sk-root" style={{ display: 'flex', flex: 1, minHeight: 0 }}>
      <div className="sk-hub" aria-hidden="true">
        <div className="sk-card sk-docs">
          {homeColumns ? <HomeColumnsList rows={rows} homeColumns={homeColumns} /> : (
          <div className="sk-docs-list">
            {chipRowNames(chipRows).map((name) => (
              <div className="sk-docs-chips" key={`chips-${name}`}>
                {(CHIP_WIDTHS[name] || CHIP_WIDTHS.review).map((w, i) => <SkeletonBlock key={i} w={w} h={24} style={{ borderRadius: 999 }} />)}
              </div>
            ))}
            <div className="sk-docs-head">
              <span /><span />
              <span className="sk-docs-head-label"><SkeletonBlock w={30} h={8} /></span>
              <SkeletonBlock className="sk-col-project" w={44} h={8} />
              <SkeletonBlock w={60} h={8} />
              <SkeletonBlock className="sk-col-size" w={28} h={8} />
              <span />
            </div>
            {range(rows).map((i) => (
              <div className="sk-docs-row" key={i}>
                <span />
                <SkeletonBlock w={23} h={30} paper />
                <SkeletonBlock w={skeletonWidth(i)} h={11} />
                <SkeletonBlock className="sk-col-project" w={i % 3 === 1 ? 0 : skeletonWidth(i + 2, 1.2)} h={9} />
                <span className="sk-stack">
                  <SkeletonBlock w={52} h={9} />
                  <SkeletonBlock w={78} h={8} />
                </span>
                <SkeletonBlock className="sk-col-size" w={50} h={9} />
                <span />
              </div>
            ))}
          </div>
          )}
          <div className="sk-docs-aside">
            <div className="sk-aside-head"><SkeletonBlock w={52} h={8} /></div>
            <div className="sk-aside-title"><SkeletonBlock w="78%" h={14} /></div>
            <div className="sk-aside-meta"><SkeletonBlock w="56%" h={9} /></div>
            <div className="sk-aside-preview"><SkeletonBlock className="sk-preview" paper h="auto" /></div>
          </div>
        </div>
      </div>
      <PhoneRows />
    </Skeleton>
  );
}

function PaneList({ rows = 4, dots = 3, button = 98, narrow = false }) {
  return (
    <div className={`sk-card sk-pane-left${narrow ? ' is-narrow' : ''}`}>
      <div className="sk-pane-top">
        <SkeletonBlock w={button} h={26} style={{ borderRadius: 6 }} />
        <SkeletonBlock w={16} h={12} />
      </div>
      {range(rows).map((i) => (
        <div className="sk-list-row" key={i}>
          <SkeletonBlock w={skeletonWidth(i, 1.1)} h={11} />
          <span className="sk-dots">
            {range(dots - (i % 2)).map((d) => <SkeletonBlock key={d} w={13} h={13} round />)}
          </span>
        </div>
      ))}
    </div>
  );
}

// Home → Projects: project list, then the open project's files and team.
export function ProjectsSkeleton({ label = 'Loading projects…' }) {
  return (
    <Skeleton label={label} className="sk-root" style={{ display: 'flex', flex: 1, minHeight: 0 }}>
      <div className="sk-hub" aria-hidden="true">
        <PaneList rows={3} button={98} />
        <div className="sk-card sk-pane-main">
          <div className="sk-main-head">
            <SkeletonBlock w={4} h={32} style={{ borderRadius: 2 }} />
            <SkeletonBlock w="28%" h={18} />
            <span className="sk-spacer" />
            <SkeletonBlock w={82} h={28} style={{ borderRadius: 6 }} />
            <SkeletonBlock w={106} h={28} style={{ borderRadius: 6 }} />
          </div>
          <div className="sk-main-body">
            <SkeletonBlock w={46} h={9} />
            {range(4).map((i) => (
              <div className="sk-file-row" key={i}>
                <span className="sk-grow"><SkeletonBlock w={skeletonWidth(i + 1, 0.8)} h={10} /></span>
                <SkeletonBlock w={16} h={16} round />
                <SkeletonBlock w={52} h={9} />
                <SkeletonBlock w={44} h={9} />
              </div>
            ))}
          </div>
        </div>
      </div>
      <PhoneRows />
    </Skeleton>
  );
}

// Home → Templates: template list, the open template, and its entities.
export function TemplatesSkeleton({ label = 'Loading templates…' }) {
  return (
    <Skeleton label={label} className="sk-root" style={{ display: 'flex', flex: 1, minHeight: 0 }}>
      <div className="sk-hub" aria-hidden="true">
        <PaneList rows={2} button={106} narrow />
        <div className="sk-card sk-pane-main">
          <div className="sk-main-head" style={{ height: 92 }}>
            <SkeletonBlock w={4} h={32} style={{ borderRadius: 2 }} />
            <SkeletonBlock w="34%" h={18} />
            <span className="sk-spacer" />
            <SkeletonBlock w={152} h={18} style={{ borderRadius: 4 }} />
          </div>
          <div className="sk-main-body">
            <SkeletonBlock w={70} h={9} />
            <SkeletonBlock w="44%" h={12} style={{ margin: '10px 0' }} />
            <SkeletonBlock w={78} h={9} />
            {range(3).map((i) => (
              <div className="sk-chip-row" key={i}>
                <SkeletonBlock w={skeletonWidth(i, 0.35)} h={11} />
              </div>
            ))}
          </div>
        </div>
        <div className="sk-card sk-pane-right">
          <div className="sk-pane-top" style={{ height: 63 }}>
            <SkeletonBlock w={60} h={9} />
          </div>
          <div className="sk-main-body">
            {range(3).map((i) => (
              <div className="sk-chip-row" key={i} style={{ paddingLeft: 32 }}>
                <SkeletonBlock w={18} h={18} round />
                <SkeletonBlock w={skeletonWidth(i + 4, 1)} h={11} />
              </div>
            ))}
          </div>
        </div>
      </div>
      <PhoneRows />
    </Skeleton>
  );
}

// Plain list rows (Archive and any other single-column list).
// `bare` drops the hub card + gutters when the caller already sits in one.
export function ListRowsSkeleton({ rows = 6, label = 'Loading…', bare = false }) {
  return (
    <Skeleton label={label} className="sk-root" style={{ display: 'flex', flex: 1, minHeight: 0, flexDirection: 'column' }}>
      <div className="sk-hub" aria-hidden="true" style={bare ? { padding: 0 } : undefined}>
        <div className={bare ? undefined : 'sk-card'} style={{ flex: 1 }}>
          {range(rows).map((i) => (
            <div className="sk-docs-row" key={i} style={{ gridTemplateColumns: '24px 46px minmax(0,1fr) 140px 24px' }}>
              <span />
              <SkeletonBlock w={22} h={30} paper />
              <SkeletonBlock w={skeletonWidth(i, 0.8)} h={11} />
              <SkeletonBlock w={80} h={9} />
              <span />
            </div>
          ))}
        </div>
      </div>
      <PhoneRows count={rows} />
    </Skeleton>
  );
}

// Viewer → Pages panel before the page count is known: page-shaped cards.
export function PageThumbsSkeleton({ count = 4, width = 120, ratio = 11 / 8.5, label = 'Loading pages…' }) {
  return (
    <Skeleton label={label} className="sk-thumbs">
      {range(count).map((i) => (
        <span className="sk-thumb" key={i} aria-hidden="true">
          <SkeletonBlock w={width} h={Math.round(width * ratio)} paper />
          <SkeletonBlock w={18} h={8} />
        </span>
      ))}
    </Skeleton>
  );
}

// Viewer → Search panel while the first results are being found.
export function SearchResultsSkeleton({ groups = 2, label = 'Searching…' }) {
  return (
    <Skeleton label={label} className="sk-search">
      {range(groups).map((g) => (
        <div key={g} aria-hidden="true">
          <div className="sk-search-head"><SkeletonBlock w={46} h={8} /></div>
          {range(3 - g).map((i) => (
            <div className="sk-search-row" key={i}>
              <SkeletonBlock w={skeletonWidth(i + g * 3, 1.3)} h={9} />
              <SkeletonBlock w={skeletonWidth(i + g * 3 + 5, 0.7)} h={9} />
            </div>
          ))}
        </div>
      ))}
    </Skeleton>
  );
}
