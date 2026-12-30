import { useEffect, useId, useRef, useState } from 'react';
import DialogCard from '../components/DialogCard.jsx';
import Icon from '../Icons.jsx';
import Spinner from '../components/Spinner.jsx';
import { releaseChannel } from '../featureFlags.js';
import { plotImportLabel } from '../suite/plotImports.js';
import { plotAppUrl, plotJobUrl, walkthruAppUrl } from '../suite/suiteApps.js';
import { readSuiteTransferLink } from '../suite/suiteTransfer.js';
import { isFileDrag, nextDragDepth } from '../utils/fileDrop.js';
import { failureWords } from '../utils/failureWords.js';
import BusyLabel from '../components/BusyLabel';

export function PlotImportActions({ row, busy, importing, onImport }) {
  const label = plotImportLabel(row);
  return (
    <div className="suite-import-row-actions">
      {label && onImport && (
        <button className="hub-btn dialog-touch-pad" type="button" disabled={busy} onClick={() => onImport(row)}>
          <BusyLabel busy={importing} doing="Importing…">{label}</BusyLabel>
        </button>
      )}
      {row.jobId && row.hasFile === false && !row.transferId && (
        <a href={plotJobUrl(releaseChannel(), row)} target="_blank" rel="noreferrer">Open in Plot to export</a>
      )}
      {!label && row.hasFile && <small>No source PDFs available.</small>}
    </div>
  );
}

// Rows already on screen keep their place while more come in; new ones go below.
function inPlace(shown = [], next = []) {
  const byId = new Map(next.map((row) => [row.id, row]));
  const kept = shown.filter((row) => byId.has(row.id)).map((row) => byId.get(row.id));
  const had = new Set(kept.map((row) => row.id));
  return [...kept, ...next.filter((row) => !had.has(row.id))];
}

export default function SuiteImportModal({
  project, actions, storageOnly = false, signedIn, onSignIn, loadAccount, loadDrives, progress = '', onWalk, onPlot, onTransfer,
  onLocal, accept, onMicrosoft, onLinkMicrosoft, onGoogle, onClose, suspended = false,
}) {
  const id = useId();
  const [lists, setLists] = useState({}); // { Walkthru, Plot }: { rows, error, done }
  const asked = useRef({});
  const [source, setSource] = useState('Walkthru');
  const [drives, setDrives] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [link, setLink] = useState('');
  const [dragDepth, setDragDepth] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const running = useRef(false);
  const input = useRef(null);

  useEffect(() => {
    if (!signedIn) return;
    let active = true;
    loadDrives().then((data) => { if (active) setDrives(data); }).catch(() => {});
    return () => { active = false; };
  }, [signedIn, loadDrives]);

  // Each app's files load when its tab first shows.
  useEffect(() => {
    if (!signedIn || storageOnly || asked.current[source] === loadAccount) return;
    asked.current[source] = loadAccount;
    const show = (rows, rest) => {
      if (asked.current[source] !== loadAccount) return;
      setLists((all) => ({ ...all, [source]: { rows: inPlace(all[source]?.rows, rows), ...rest } }));
    };
    loadAccount(source, (rows) => show(rows)).then(
      ({ rows, error: failed }) => show(rows, { error: failed, done: true }),
      () => show([], { error: true, done: true }),
    );
  }, [signedIn, storageOnly, loadAccount, source, attempt]);

  function loadAgain() {
    asked.current[source] = null;
    setLists((all) => ({ ...all, [source]: { rows: all[source]?.rows } }));
    setAttempt((n) => n + 1);
  }

  async function run(action) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    try {
      if (await action() !== false) onClose();
    } catch (err) {
      setError(failureWords('Import failed. Try again.', err));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  function pickFile(files) {
    if (running.current || !files.length) return;
    if (files.length > 1) {
      setError('Choose one file at a time.');
      return;
    }
    void run(() => onLocal(files[0]));
  }

  function trackDrag(event, type) {
    if (!isFileDrag(event.dataTransfer)) return;
    event.preventDefault();
    event.stopPropagation();
    if (!running.current) setDragDepth((depth) => nextDragDepth(depth, type));
  }

  function leaveFor(action) {
    onClose();
    action();
  }

  const plot = source === 'Plot';
  const { rows, error: loadError, done } = lists[source] || {};
  const appUrl = plot ? plotAppUrl(releaseChannel()) : walkthruAppUrl(releaseChannel());
  return (
    <DialogCard open={!suspended} title={storageOnly ? 'Connected Storage' : 'New / Import'} message={project ? `Add to ${project.name}` : undefined} width={640} atRoot busy={busy} onClose={onClose} cardProps={storageOnly ? undefined : { 'data-home-new-sheet': 'true' }}
    >
      <div className="suite-import">
        {!storageOnly && actions.length > 0 && <section aria-label="Create in Survey">
          <div className="suite-import-actions">{actions.map((action, index) => (
            // Focus starts here, not in the link field far down: in a short window that
            // field pulled the list up, and on a phone it threw the keyboard over it.
            <button key={action.key} data-autofocus={index === 0 ? '' : undefined} className="hub-btn dialog-touch-pad" type="button" disabled={busy} onClick={() => leaveFor(action.run)}>{action.label}</button>
          ))}</div>
        </section>}
        {!storageOnly && <section>
          <h3>From your Kal Voe account</h3>
          {signedIn ? <>
            <div className="suite-import-account">
              <div className="suite-import-account-nav">
                <div role="group" aria-label="Kal Voe source" className="suite-import-sources">
                  {['Walkthru', 'Plot'].map((app) => <button key={app} className="hub-btn" type="button" aria-pressed={source === app} disabled={busy} onClick={() => setSource(app)}>{app}</button>)}
                </div>
                <a className="dialog-touch-pad" href={appUrl} target="_blank" rel="noreferrer">Open {source}</a>
              </div>
              <section aria-label={`${source} files`} className="suite-import-results">
                {!done && !rows?.length && <p role="status">Loading {source} files…</p>}
                {loadError && <div className="suite-import-failed" role="status">
                  <span>{rows?.length ? `Some ${source} files could not be loaded.` : `Your ${source} files could not be loaded.`}</span>
                  <button className="hub-btn dialog-touch-pad" type="button" disabled={busy} onClick={loadAgain}>Try again</button>
                </div>}
                {done && !loadError && !rows?.length && <p>{plot ? 'No Plot jobs in your shared projects.' : 'No Walkthru documents yet.'}</p>}
                {!!rows?.length && <ul className="suite-import-list">
                  {rows.map((row) => (
                    <li key={row.id}>
                      <span>{row.name || row.title || 'Untitled'}{row.projectName && <small>{row.projectName}</small>}</span>
                      {plot ? <PlotImportActions row={row} busy={busy} onImport={(job) => run(() => onPlot(job))} /> :
                        <button className="hub-btn dialog-touch-pad" type="button" disabled={busy} onClick={() => run(() => onWalk(row))}>Import into Survey</button>}
                    </li>
                  ))}
                </ul>}
                {!done && !!rows?.length && <p role="status">Loading more {source} files…</p>}
                {plot && rows?.some((row) => plotImportLabel(row) === 'Import source PDFs') &&
                  <p className="suite-import-note">Source PDFs are the original plans. Export from Plot for drawings with Plot’s changes.</p>}
              </section>
            </div>
            <form className="suite-import-link" noValidate onSubmit={(event) => {
              event.preventDefault();
              run(() => {
                let transfer;
                try { transfer = readSuiteTransferLink(link.trim()); } catch { /* Show a clear error below. */ }
                if (!transfer) throw new Error('Enter a valid Kal Voe transfer link.');
                return onTransfer(transfer);
              });
            }}>
              <label htmlFor={`${id}-link`}>Kal Voe transfer link</label>
              <input id={`${id}-link`} className="dialog-prompt-input" type="url" value={link} disabled={busy} onChange={(event) => setLink(event.target.value)} />
              <button className="hub-btn dialog-touch-pad" type="submit" disabled={busy || !link.trim()}>Import link</button>
            </form>
          </> : <button className="hub-btn dialog-touch-pad" type="button" disabled={busy} onClick={() => leaveFor(onSignIn)}>Sign in to see your Kal Voe files</button>}
        </section>}
        <section>
          <h3>From Cloud Storage</h3>
          {signedIn ? <>
            <div className="suite-import-actions">
              <button className="hub-btn dialog-touch-pad" type="button" disabled={busy} onClick={() => leaveFor(onMicrosoft)}>{drives?.microsoft?.connected ? 'OneDrive / SharePoint' : 'Connect OneDrive / SharePoint'}</button>
              <button className="hub-btn dialog-touch-pad" type="button" disabled={busy || !onGoogle} aria-describedby={!onGoogle ? `${id}-google-note` : undefined} onClick={() => run(onGoogle)}>
                {!onGoogle || drives?.google?.connected ? 'Google Drive' : 'Connect Google Drive'}
              </button>
              {drives?.microsoft?.connected && onLinkMicrosoft && <button className="hub-btn dialog-touch-pad" type="button" disabled={busy} onClick={() => leaveFor(onLinkMicrosoft)}>Link PDF from OneDrive</button>}
            </div>
            {!onGoogle && <p id={`${id}-google-note`} className="suite-import-note">Google Drive is unavailable in this build.</p>}
          </> : <>
            <p>Sign in to use OneDrive, SharePoint, or Google Drive.</p>
            {storageOnly && <div className="suite-import-actions"><button className="hub-btn dialog-touch-pad" type="button" onClick={() => leaveFor(onSignIn)}>Sign in</button></div>}
          </>}
        </section>
        {!storageOnly && <section>
          <h3>From this device</h3>
          <input ref={input} type="file" hidden accept={accept} disabled={busy} onChange={(event) => {
            const files = Array.from(event.target.files || []);
            event.target.value = '';
            pickFile(files);
          }} />
          <button className="suite-import-drop" type="button" data-dragging={dragDepth > 0} disabled={busy}
            aria-label="Choose a file" aria-describedby={`${id}-file-formats`}
            onClick={() => input.current?.click()}
            onDragEnter={(event) => trackDrag(event, 'dragenter')}
            onDragOver={(event) => {
              trackDrag(event, 'dragover');
              if (isFileDrag(event.dataTransfer)) event.dataTransfer.dropEffect = busy ? 'none' : 'copy';
            }}
            onDragLeave={(event) => trackDrag(event, 'dragleave')}
            onDrop={(event) => {
              event.preventDefault();
              event.stopPropagation();
              setDragDepth(0);
              pickFile(event.dataTransfer.files || []);
            }}
          >
            <Icon name="upload" size={19} />
            <span><strong>Choose a file</strong><span className="suite-import-drop-hint"> or drop it here</span>
              <small id={`${id}-file-formats`}>PDF, Visio, Excel{accept.includes('.kvjob') ? ', Kal Voe job (.kvjob)' : ''}{accept.includes('image/') ? ', or photo' : ''}</small>
            </span>
          </button>
        </section>}
        {/* Always here, so the window never grows when words come (KAL-1001). */}
        <div className={`suite-import-feedback${busy || error ? ' is-on' : ''}`}>
          {busy && <p className="suite-import-progress" role="status"><Spinner size={14} color="currentColor" />{progress || 'Importing into Survey…'}</p>}
          {error && !busy && <p className="suite-import-error" role="alert">{error}</p>}
        </div>
      </div>
    </DialogCard>
  );
}
