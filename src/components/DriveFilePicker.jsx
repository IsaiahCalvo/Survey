// "Open from OneDrive" (Nightly flag 'drive-sync-back'): walk OneDrive's
// folders (and SharePoint folders added to it as shortcuts), or paste a link
// to a PDF or a folder, and pick one PDF. Drawboard's "Add file > OneDrive".
// The search box finds PDFs across OneDrive, SharePoint, Teams and files
// shared with the person; an account with no OneDrive of its own (a guest)
// opens on what was shared with it. Its first view lists the newest PDFs
// the sign-in reaches ("Recent"), as Microsoft's own picker does.
// The server lists the folders with the person's Microsoft sign-in
// (services/driveFilesClient.js); nothing here sees a Microsoft token.
import { useCallback, useEffect, useRef, useState } from 'react';
import DialogCard from './DialogCard';
import Icon from '../Icons';
import Spinner from './Spinner';
import { Z_INDEX } from '../theme';
import { connectForDrive, driveCall } from '../services/driveFilesClient.js';
import { ClaimCodeBox } from './SheetSyncButton.jsx';
import './SheetSyncButton.css';
import { failureWords } from '../utils/failureWords.js';
import BusyLabel from './BusyLabel';
import useLoadAgainWhenBack from '../hooks/useLoadAgainWhenBack.js';

const isPlace = (folder) => String(folder || '').startsWith('~');

function sizeText(bytes) {
  const n = Number(bytes) || 0;
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} B`;
}

/**
 * One Connect press at a time: `start` runs the sign-in and keeps its page's
 * address for ConnectWaiting; `stop` ends the wait (the dialog closed, or a
 * typed code finished it), so an old wait never speaks up later.
 */
function useDriveConnect(connect) {
  const [page, setPage] = useState(null); // { url, blocked }
  const wait = useRef(null);
  const stop = useCallback(() => { wait.current?.abort(); wait.current = null; }, []);
  useEffect(() => stop, [stop]);
  const start = async (provider) => {
    stop();
    const mine = new AbortController();
    wait.current = mine;
    setPage(null);
    const res = await connect(provider, { signal: mine.signal, onPage: (next) => { if (!mine.signal.aborted) setPage(next); } });
    return mine.signal.aborted ? null : res;
  };
  return { page, start, stop };
}

// Under "Waiting for …": what to do, and a way back to the sign-in page when
// the browser blocked its tab or the person closed it.
export function ConnectWaiting({ who, page }) {
  const link = page?.url ? <a className="sheet-sync-link" href={page.url} target="_blank" rel="noopener noreferrer">{page.blocked ? `Open ${who} sign-in` : 'Open it again'}</a> : null;
  if (page?.blocked) return <p className="sheet-sync-note" role="alert">Your browser stopped the sign-in window. {link}</p>;
  return <p className="sheet-sync-note">Say yes on the {who} page. Survey finishes on its own.{link ? <> Closed it? {link}</> : null}</p>;
}

const COMPANY = { google: 'Google', msgraph: 'Microsoft' };

/**
 * "Open from Google Drive" with no Google sign-in yet: Google's own file
 * window can't open, so this asks first. It waits where the person can see
 * it, and takes the code from a sign-in finished in another browser or on
 * another device. onDone({ ok }) once Google is connected; onClose on cancel.
 */
export function DriveConnectDialog({ provider = 'google', purpose = 'open', onDone, onClose, call = driveCall, connect = connectForDrive }) {
  const who = COMPANY[provider] || 'Google';
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState('');
  const { page, start, stop } = useDriveConnect(connect);
  const connectNow = async () => {
    setWaiting(true);
    setError('');
    const res = await start(provider);
    if (!res) return; // stopped: the dialog closed, or a code finished it
    setWaiting(false);
    if (res?.ok) onDone({ ok: true });
    else setError(failureWords(`${who} was not connected`, res?.error));
  };
  const claimCode = async (_provider, code) => {
    setError('');
    const res = await call('claim', { provider, code });
    if (!res || res.error) { setError(failureWords('That code did not work', res?.error)); return false; }
    stop();
    onDone({ ok: true });
    return true;
  };
  return (
    <DialogCard
      title={`Connect ${who}`}
      message={`Connect your ${who} account to ${purpose === 'save' ? 'save files to' : 'open PDFs from'} ${provider === 'google' ? 'Google Drive' : 'OneDrive'}.`}
      onClose={onClose}
      width={420}
      atRoot
      zIndex={Z_INDEX.modalOverlay}
      cardProps={{ 'data-drive-connect': provider }}
    >
      <div className="sheet-sync-body">
        <div className="sheet-sync-row">
          <button type="button" className="sheet-sync-btn sheet-sync-btn--primary sheet-sync-btn--block" disabled={waiting} onClick={connectNow}>
            {waiting ? (<><Spinner size={14} color="currentColor" />Waiting for {who}…</>) : (<><Icon name={provider === 'google' ? 'google' : 'microsoft'} size={14} />Connect {who}</>)}
          </button>
        </div>
        <div className="drive-connect-words">
          {waiting && <ConnectWaiting who={who} page={page} />}
          {error && <p className="sheet-sync-paste-error" role="alert">{error}</p>}
        </div>
        <ClaimCodeBox provider={provider} onClaim={claimCode} />
      </div>
    </DialogCard>
  );
}

/**
 * @param {object} props
 * @param {(file: {name, driveId, itemId, size}) => Promise<boolean|void>} props.onPick
 *   opens the picked PDF; the picker stays up (busy) until it settles and
 *   closes when it resolves true or nothing.
 * @param {() => void} props.onClose
 * @param {string|null} [props.intoName] the project a pick is added to (title only)
 * @param {object} [props.call] driveCall, for tests
 * @param {object} [props.connect] connectForDrive, for tests
 */
export default function DriveFilePicker({ onPick, onClose, intoName = null, call = driveCall, connect = connectForDrive }) {
  const { page, start, stop } = useDriveConnect(connect);
  const [at, setAt] = useState('');
  const [placeName, setPlaceName] = useState('');
  const [listing, setListing] = useState(null); // { folders, places, files } | null while loading
  const [problem, setProblem] = useState(null); // { error, code }
  const [pasted, setPasted] = useState('');
  const [pasteError, setPasteError] = useState('');
  const [busy, setBusy] = useState(null); // 'link' | 'connect' | itemId being opened
  const [round, setRound] = useState(0);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState(null); // null: not searching | 'loading' | { files, error? }
  const searchText = query.trim();
  const noDrive = problem?.code === 'no_onedrive';
  // The newest PDFs the sign-in reaches, as Microsoft's own picker opens on.
  // Asked once per sign-in; a refusal hides the list, never the picker.
  const [recent, setRecent] = useState(null); // null: not known yet | files[]

  useEffect(() => {
    let live = true;
    setListing(null);
    setProblem(null);
    call('driveBrowse', { folder: at }).then((res) => {
      if (!live) return;
      if (!res || res.error) {
        setProblem({ error: res?.error || 'Could not open this folder.', code: res?.code || null });
        setListing({ folders: [], places: [], files: [] });
        return;
      }
      setListing({
        folders: Array.isArray(res.folders) ? res.folders : [],
        places: Array.isArray(res.places) ? res.places : [],
        files: Array.isArray(res.files) ? res.files : [],
        more: res.more === true,
      });
    });
    return () => { live = false; };
  }, [at, call, round]);

  const connected = listing !== null && !problem;
  useLoadAgainWhenBack(Boolean(problem), () => setRound((n) => n + 1));
  useEffect(() => {
    if (!connected || recent) return undefined;
    let live = true;
    call('driveBrowse', { search: '', recent: true }).then((res) => {
      if (!live) return;
      setRecent(res && !res.error && Array.isArray(res.files) ? res.files : []);
    });
    return () => { live = false; };
  }, [connected, recent, call]);

  // Search as the person types; with no OneDrive, list what was shared.
  useEffect(() => {
    if (!searchText && !noDrive) { setFound(null); return undefined; }
    let live = true;
    setFound('loading');
    const timer = setTimeout(() => {
      call('driveBrowse', { search: searchText }).then((res) => {
        if (!live) return;
        setFound(res && !res.error
          ? { files: Array.isArray(res.files) ? res.files : [] }
          : { files: [], error: res?.error || 'Search did not work. Try again.' });
      });
    }, searchText ? 350 : 0);
    return () => { live = false; clearTimeout(timer); };
  }, [searchText, noDrive, call, round]);

  const pick = useCallback(async (file) => {
    if (busy) return;
    setBusy(file.itemId);
    try {
      const done = await onPick(file);
      if (done !== false) onClose();
    } finally {
      setBusy(null);
    }
  }, [busy, onClose, onPick]);

  const openLink = async (e) => {
    e?.preventDefault?.();
    const url = pasted.trim();
    if (!url || busy) return;
    setBusy('link');
    setPasteError('');
    const res = await call('driveBrowse', { folder: '', folderLink: url });
    setBusy(null);
    if (!res || res.error) { setPasteError(failureWords('Could not open that link', res?.error)); return; }
    setPasted('');
    if (res.file) { await pick(res.file); return; }
    setPlaceName(res.name || 'SharePoint');
    setAt(res.folder || '');
  };

  // A sign-in said yes in another browser or on another device: its last
  // page shows a code to type here.
  const claimCode = async (provider, code) => {
    const res = await call('claim', { provider, code });
    if (!res || res.error) { setProblem({ error: failureWords('That code did not work', res?.error), code: 'not_connected' }); return false; }
    stop();
    setBusy(null);
    setProblem(null);
    setListing(null);
    setRound((n) => n + 1);
    return true;
  };

  const connectNow = async () => {
    setBusy('connect');
    const res = await start('msgraph');
    if (!res) return; // stopped: the picker closed, or a code finished it
    setBusy(null);
    if (!res?.ok) { setProblem({ error: res?.error || 'Microsoft was not connected.', code: 'not_connected' }); return; }
    setRound((n) => n + 1);
  };

  const parts = at.split('/').filter(Boolean);
  const place = isPlace(at);
  const crumbs = place ? parts.slice(1) : parts;
  const head = place ? [parts[0]] : [];
  const needsConnect = problem?.code === 'not_connected' || problem?.code === 'reconnect';
  const empty = listing && !listing.folders.length && !listing.places.length && !listing.files.length && !listing.more;
  const fileRow = (f, meta) => (
    <button
      key={f.itemId}
      type="button"
      role="listitem"
      className="sheet-sync-folder"
      data-drive-file={f.name}
      disabled={Boolean(busy) && busy !== f.itemId}
      onClick={() => pick(f)}
    >
      {busy === f.itemId ? <Spinner size={14} color="currentColor" /> : <Icon name="document" size={14} color="currentColor" />}
      <span>{f.name}</span>
      <span className="sheet-sync-folder__meta" style={{ marginLeft: 'auto', opacity: 0.6, flex: meta === sizeText(f.size) ? 'none' : '0 1 auto', maxWidth: '45%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{meta}</span>
    </button>
  );
  let searchBody = null;
  if (found === 'loading') {
    searchBody = (<><span className="sheet-sync-skeleton" /><span className="sheet-sync-skeleton is-short" /></>);
  } else if (found) {
    searchBody = found.files.length
      ? found.files.map((f) => fileRow(f, f.where || sizeText(f.size)))
      : (
        <p className="sheet-sync-empty">
          {found.error || (searchText ? `No PDFs match “${searchText}”.` : `${problem?.error || ''} No PDFs have been shared with you yet.`.trim())}
        </p>
      );
  }

  return (
    <DialogCard
      title={intoName ? `Add to ${intoName} from OneDrive` : 'Open from OneDrive'}
      message="Pick a PDF. Survey saves your marks back to it in OneDrive."
      onClose={onClose}
      busy={Boolean(busy) && busy !== 'connect'}
      width={420}
      atRoot
      zIndex={Z_INDEX.modalOverlay}
      cardProps={{ 'data-drive-picker': 'true' }}
    >
      {needsConnect ? (
        <div className="sheet-sync-body">
          <p className="sheet-sync-empty">{problem.code === 'reconnect' ? 'Your Microsoft sign-in has ended.' : 'Connect your Microsoft account to see your OneDrive files.'}</p>
          <div className="sheet-sync-row">
            <button type="button" className="sheet-sync-btn sheet-sync-btn--primary sheet-sync-btn--block" disabled={busy === 'connect'} onClick={connectNow}>
              {busy === 'connect' ? (<><Spinner size={14} color="currentColor" />Waiting for Microsoft…</>) : (<><Icon name="microsoft" size={14} />Connect Microsoft</>)}
            </button>
          </div>
          <div className="drive-connect-words">
            {busy === 'connect' && <ConnectWaiting who="Microsoft" page={page} />}
            {busy !== 'connect' && problem.error && problem.code === 'not_connected' && !/^Connect Microsoft first/i.test(problem.error) && (
              <p className="sheet-sync-paste-error" role="alert">{problem.error}</p>
            )}
          </div>
          <ClaimCodeBox provider="msgraph" onClaim={claimCode} />
        </div>
      ) : (
        <div className="sheet-sync-body sheet-sync-folders">
          <div className="sheet-sync-code drive-picker-search">
            <input
              type="search"
              aria-label="Find a PDF"
              placeholder="Find a PDF by name"
              autoComplete="off"
              spellCheck={false}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Escape' && query) { e.stopPropagation(); setQuery(''); } }}
            />
          </div>
          <div className="drive-picker-lists">
          {searchBody ? (
            <>
              {noDrive && !searchText && found?.files?.length ? (
                <p className="sheet-sync-empty" role="note">{problem.error} Shared with you:</p>
              ) : null}
              <div className="sheet-sync-folder-list" role="list" aria-label={searchText ? 'Search results' : 'Shared with you'} aria-busy={found === 'loading' || undefined}>
                {searchBody}
              </div>
            </>
          ) : (<>
          {!at && recent?.length ? (
            <>
              <p className="sheet-sync-crumbs drive-picker-recent-head" id="drive-picker-recent">Recent</p>
              <div className="sheet-sync-folder-list drive-picker-recent" role="list" aria-labelledby="drive-picker-recent">
                {recent.map((f) => fileRow(f, f.where || sizeText(f.size)))}
              </div>
            </>
          ) : null}
          <nav className="sheet-sync-crumbs" aria-label="Folder">
            <button type="button" className="sheet-sync-crumb" onClick={() => setAt('')}>OneDrive</button>
            {place && (
              <span>
                <span aria-hidden="true"> › </span>
                <button type="button" className="sheet-sync-crumb" onClick={() => setAt(parts[0])}>{placeName || 'SharePoint'}</button>
              </span>
            )}
            {crumbs.map((name, i) => (
              <span key={i}>
                <span aria-hidden="true"> › </span>
                <button type="button" className="sheet-sync-crumb" onClick={() => setAt([...head, ...crumbs.slice(0, i + 1)].join('/'))}>{name}</button>
              </span>
            ))}
          </nav>
          <div className="sheet-sync-folder-list" role="list" aria-busy={listing === null || undefined}>
            {listing === null ? (
              <>
                <span className="sheet-sync-skeleton" />
                <span className="sheet-sync-skeleton is-short" />
              </>
            ) : empty ? (
              <p className="sheet-sync-empty">
                {problem ? problem.error : 'No folders or PDFs here.'}
                {problem ? <>{' '}<button type="button" className="sheet-sync-link" onClick={() => setRound((n) => n + 1)}>Try again</button></> : null}
              </p>
            ) : (
              <>
                {listing.places.map((p) => (
                  <button key={p.folder} type="button" role="listitem" className="sheet-sync-folder" onClick={() => { setPlaceName(p.name); setAt(p.folder); }}>
                    <Icon name="folder" size={14} color="currentColor" />
                    <span>{p.name}</span>
                  </button>
                ))}
                {listing.folders.map((name) => (
                  <button key={name} type="button" role="listitem" className="sheet-sync-folder" onClick={() => setAt(at ? `${at}/${name}` : name)}>
                    <Icon name="folder" size={14} color="currentColor" />
                    <span>{name}</span>
                  </button>
                ))}
                {listing.files.map((f) => fileRow(f, sizeText(f.size)))}
                {listing.more && <p className="sheet-sync-empty">This folder has more files than Survey can list. Find yours by name above.</p>}
              </>
            )}
          </div>
          </>)}
          </div>
          <form className="sheet-sync-code" onSubmit={openLink}>
            <label htmlFor="drive-picker-link">File or folder in SharePoint or Teams? Paste its link.</label>
            <div className="sheet-sync-code__row">
              <input
                id="drive-picker-link"
                type="url"
                inputMode="url"
                placeholder="https://…sharepoint.com/…"
                autoComplete="off"
                spellCheck={false}
                value={pasted}
                onChange={(e) => { setPasted(e.target.value); setPasteError(''); }}
              />
              <button type="submit" className="sheet-sync-btn" disabled={!pasted.trim() || Boolean(busy)}>
                <BusyLabel busy={busy === 'link'} doing="Opening…">Open</BusyLabel>
              </button>
            </div>
          </form>
          <p className="sheet-sync-paste-error is-steady" role="alert">{pasteError}</p>
        </div>
      )}
    </DialogCard>
  );
}
