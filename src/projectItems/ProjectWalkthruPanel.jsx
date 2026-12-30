/* The Walkthru walks of a Project (KAL-595): the hook that lists them, and
   what one walk holds (photos, audio, video, notes and next actions, in
   folders), which ProjectAppFiles.jsx opens under the walk's row. Plain nodes
   (no Category) show only here and in Walkthru's read-only viewer; Survey's
   own tools never get them. Rules and data: suite/projectWalks.js. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '../home/HubShell';
import { supabase as defaultClient, isSupabaseAvailable } from '../supabaseClient';
import { subscribeLibraryChange } from '../hooks/libraryChangeBus.js';
import {
  PROJECT_WALKS_EVENT,
  countWalkPages,
  formatDuration,
  getWalkthruMediaSignedUrl,
  listProjectWalks,
  projectWalkFolders,
  readProjectWalk,
  resolveWalkPageSummary,
} from '../suite/projectWalks.js';
import { loadPdfjs } from '../utils/pdfWorkerConfig.js';
import { timeAgo } from './projectItems.js';
import { failureWords } from '../utils/failureWords.js';
import useLoadAgainWhenBack from '../hooks/useLoadAgainWhenBack.js';
import './projectItems.css';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The walks of one Project. A list already read stays when a later read fails. */
export function useProjectWalks({ projectId, enabled = true, client = defaultClient } = {}) {
  const live = Boolean(enabled && projectId && UUID_RE.test(String(projectId)) && client && isSupabaseAvailable());
  const [walks, setWalks] = useState([]);
  const [loading, setLoading] = useState(live);
  const [error, setError] = useState(null);
  const projectRef = useRef(projectId);
  projectRef.current = projectId;

  const reload = useCallback(async () => {
    if (!live) return;
    const forProject = projectId;
    try {
      const rows = await listProjectWalks(client, forProject);
      if (projectRef.current === forProject) { setWalks(rows); setError(null); }
    } catch (failed) {
      if (projectRef.current === forProject) setError(failed);
    } finally {
      if (projectRef.current === forProject) setLoading(false);
    }
  }, [client, live, projectId]);

  useEffect(() => {
    setWalks([]);
    setError(null);
    if (!live) { setLoading(false); return undefined; }
    setLoading(true);
    reload();
    const onChanged = (event) => {
      const changed = event?.detail?.projectId;
      if (!changed || changed === projectId) reload();
    };
    window.addEventListener(PROJECT_WALKS_EVENT, onChanged);
    // With the project's files: a walk renamed in Walkthru shows on coming back.
    const stopLibrary = subscribeLibraryChange(reload);
    return () => {
      window.removeEventListener(PROJECT_WALKS_EVENT, onChanged);
      stopLibrary();
    };
  }, [live, projectId, reload]);

  return { live, walks, loading, error, reload };
}

const FOLDERS = [
  { key: 'photos', label: 'Site photos', icon: 'image', count: 'photos' },
  { key: 'audio', label: 'Audio', icon: 'mic', count: 'audio' },
  { key: 'video', label: 'Video', icon: 'video', count: 'videos' },
  { key: 'notes', label: 'Notes', icon: 'note', count: 'notes' },
  { key: 'nextActions', label: 'Next actions', icon: 'check', count: 'nextActions' },
];

function folderLine(key, item, now) {
  if (key === 'photos' || key === 'video') {
    const what = key === 'photos' ? 'Photo' : 'Video';
    return { text: item.node ? `${what} at ${item.node}` : what, meta: '' };
  }
  if (key === 'audio') {
    return {
      text: item.label,
      meta: [formatDuration(item.durationMs), item.startedAt ? timeAgo(item.startedAt, now) : ''].filter(Boolean).join(' · '),
    };
  }
  if (key === 'notes') return { text: item.text, meta: item.node || '' };
  return { text: item.title, meta: item.done ? 'Done' : '' };
}

function WalkAudioItem({ item, line, client }) {
  const [url, setUrl] = useState(item.signedUrl || null);
  const [status, setStatus] = useState(item.signedUrl ? 'ready' : 'idle'); // idle | loading | ready | failed

  useEffect(() => {
    if (item.signedUrl) {
      setUrl(item.signedUrl);
      setStatus('ready');
      return undefined;
    }
    if (!item.storagePath || !client?.storage) return undefined;
    let alive = true;
    setStatus('loading');
    getWalkthruMediaSignedUrl(client, item.storagePath)
      .then((signed) => {
        if (!alive) return;
        if (signed) {
          setUrl(signed);
          setStatus('ready');
        } else {
          setStatus('failed');
        }
      })
      .catch(() => {
        if (alive) setStatus('failed');
      });
    return () => { alive = false; };
  }, [client, item.signedUrl, item.storagePath]);

  return (
    <div className="project-walk__item project-walk__item--audio" data-project-walk-audio={item.id}>
      <div className="project-walk__audio-head">
        <span className="project-walk__item-text">{line.text}</span>
        {line.meta ? <span className="project-walk__item-meta">{line.meta}</span> : null}
      </div>
      {url ? (
        <audio
          className="project-walk__audio-player"
          controls
          preload="metadata"
          src={url}
          aria-label={`Play ${line.text}`}
        />
      ) : status === 'loading' ? (
        <div className="project-activity__note">Loading audio…</div>
      ) : status === 'failed' ? (
        <div className="project-activity__note">Open the walk to play this audio clip.</div>
      ) : null}
    </div>
  );
}

export function WalkDetails({ walk, projectId, documents = [], phone = false, client = defaultClient }) {
  const now = Date.now();
  const [open, setOpen] = useState(null); // folder key
  const [bundle, setBundle] = useState(null);
  const [state, setState] = useState('idle'); // idle | loading | ready | failed

  // Load the walk bundle once on mount when Supabase is available so node audio
  // clips in walkthru.media_assets (#1873) and page_order counts (#1874) are
  // reflected immediately even before any RPC migration is applied.
  useEffect(() => {
    if (!projectId || !walk?.id || typeof client?.schema !== 'function') return undefined;
    let alive = true;
    setState('loading');
    readProjectWalk(client, projectId, walk.id)
      .then((got) => {
        if (!alive) return;
        setBundle(got);
        setState(got ? 'ready' : 'failed');
      })
      .catch(() => {
        if (alive) setState('failed');
      });
    return () => { alive = false; };
  }, [client, projectId, walk?.id]);

  const toggle = (key) => {
    const next = open === key ? null : key;
    setOpen(next);
    if (!next || state === 'loading' || state === 'ready') return;
    void readWalk();
  };

  const readWalk = async () => {
    setState('loading');
    try {
      const got = await readProjectWalk(client, projectId, walk.id);
      setBundle(got);
      setState(got ? 'ready' : 'failed');
    } catch {
      setState('failed');
    }
  };
  useLoadAgainWhenBack(state === 'failed', () => void readWalk());

  const folders = bundle ? projectWalkFolders(bundle) : null;
  const c = walk.counts || {};
  // Nothing in the Project is the walk's own PDF: ask the walk (#2631).
  const [ownPages, setOwnPages] = useState(null);
  const pagesUnknown = resolveWalkPageSummary({ walk, documents }).pages == null;
  useEffect(() => {
    if (!bundle || !pagesUnknown) return undefined;
    let alive = true;
    countWalkPages(client, bundle, loadPdfjs).then((pages) => { if (alive) setOwnPages(pages); });
    return () => { alive = false; };
  }, [client, bundle, pagesUnknown]);
  const pageSummary = resolveWalkPageSummary({
    walk: pagesUnknown && ownPages ? { ...walk, counts: { ...walk.counts, pages: ownPages } } : walk, bundle, documents,
  });
  const summary = [
    pageSummary.label,
    `${c.nodes || 0} ${(c.nodes || 0) === 1 ? 'node' : 'nodes'}`,
    c.plainNodes ? `${c.plainNodes} ${c.plainNodes === 1 ? 'Default node' : 'Default nodes'}` : null,
  ].filter(Boolean).join(' · ');

  return (
    <div className={`project-walk${phone ? ' is-phone' : ''}`} data-project-walk={walk.id}>
      <p className="project-walk__summary">{[walk.address, summary, walk.addedAt ? `added ${timeAgo(walk.addedAt, now)}` : null].filter(Boolean).join(' · ')}</p>
      <div className="project-walk__folders" role="list">
        {FOLDERS.map((f) => {
          const count = folders ? folders[f.key].length : (c[f.count] || 0);
          const isOpen = open === f.key;
          const items = folders ? folders[f.key] : [];
          return (
            <div key={f.key} role="listitem" className="project-walk__folder">
              <button
                type="button"
                className="project-walk__folder-row"
                aria-expanded={isOpen}
                disabled={!count}
                data-project-walk-folder={f.key}
                onClick={() => toggle(f.key)}
              >
                <Icon name={isOpen ? 'chevronDown' : 'chevronRight'} size={12} />
                <Icon name={f.icon} size={14} />
                <span className="project-walk__folder-name">{f.label}</span>
                <span className="project-walk__count">{count}</span>
              </button>
              {isOpen ? (
                <div className="project-walk__items" data-project-walk-items={f.key}>
                  {state === 'loading' ? <div className="project-activity__note">Loading…</div> : null}
                  {state === 'failed' ? <div role="alert" className="project-activity__note list-load-error">{failureWords('The walk could not load', null)} <button type="button" className="btn" onClick={readWalk}>Try again</button></div> : null}
                  {state === 'ready' && !items.length ? <div className="project-activity__note">Nothing here.</div> : null}
                  {state === 'ready' && items.map((item) => {
                    const line = folderLine(f.key, item, now);
                    if (f.key === 'audio') {
                      return <WalkAudioItem key={item.id} item={item} line={line} client={client} />;
                    }
                    return (
                      <div key={item.id} className="project-walk__item">
                        <span className="project-walk__item-text">{line.text}</span>
                        {line.meta ? <span className="project-walk__item-meta">{line.meta}</span> : null}
                      </div>
                    );
                  })}
                  {state === 'ready' && items.length > 0 && (f.key === 'photos' || f.key === 'video') ? (
                    <div className="project-activity__note">Open the walk to see and play them.</div>
                  ) : null}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
