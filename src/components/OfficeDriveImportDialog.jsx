import { Fragment, useEffect, useRef, useState } from 'react';
import { isElectronApp } from '../utils/layoutMode.js';
import DialogCard from './DialogCard.jsx';
import Icon from '../Icons';
import { browseOfficeDrive, resolveOfficeDriveLink } from '../services/officeDriveImport.js';
import { microsoftProblem } from '../services/microsoftProblem.js';
import './SheetSyncButton.css';

const SOURCES = [
  { kind: 'my', name: 'My OneDrive' },
  { kind: 'shared', name: 'Shared' },
  { kind: 'sites', name: 'SharePoint Sites' },
];

export default function OfficeDriveImportDialog({ graph, connect, onClose, onImport, onLinkFile = null, projectName }) {
  const [path, setPath] = useState([SOURCES[0]]);
  const [listed, setListed] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [readAgain, setReadAgain] = useState(0);
  const [link, setLink] = useState('');
  const location = path.at(-1);
  // A list belongs to the folder it came from: the old one goes the moment
  // another folder opens, so a double-click opens a folder once.
  const items = listed?.location === location ? listed.items : null;
  const listFailed = Boolean(items && listed.failed);
  const openFolder = (item) => setPath((now) => (now.at(-1) === location ? [...now, item] : now));

  useEffect(() => {
    if (!graph) return undefined;
    let live = true;
    setListed(null);
    setError('');
    browseOfficeDrive(graph, location).then((next) => {
      if (live) setListed({ location, items: next.sort((a, b) => a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'file' ? 1 : -1) });
    }).catch((err) => {
      if (live) {
        setError(microsoftProblem(err, 'Microsoft could not list these files. Try again.'));
        setListed({ location, items: [], failed: true });
      }
    });
    return () => { live = false; };
  }, [graph, location, readAgain]);

  const run = async (action) => {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (err) {
      setError(microsoftProblem(err, 'Could not import this file. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  // The button stays live while Microsoft's own tab is open: a second press starts over.
  const closed = useRef(null);
  useEffect(() => {
    const window = new AbortController();
    closed.current = window.signal;
    return () => window.abort();
  }, []);
  const signIn = async () => {
    setError('');
    try {
      await connect({ signal: closed.current });
    } catch (err) {
      setError(microsoftProblem(err, 'Microsoft sign-in did not finish. Try again.'));
    }
  };

  const importFile = async (item) => {
    await onImport(item);
    onClose();
  };

  const openLink = (event) => {
    event.preventDefault();
    void run(async () => {
      const item = await resolveOfficeDriveLink(graph, link.trim());
      if (item.kind === 'folder') {
        setPath([SOURCES[1], item]);
        setLink('');
      } else {
        await importFile(item);
      }
    });
  };

  return (
    <DialogCard
      title="Import from OneDrive / SharePoint"
      message={projectName ? `Choose a PDF, Excel workbook, or Visio drawing for ${projectName}.` : 'Choose a PDF, Excel workbook, or Visio drawing.'}
      onClose={onClose}
      busy={busy}
      width={510}
      atRoot
    >
      {!graph ? (
        // This list reads the drive from the browser itself, so it needs its own
        // Microsoft sign-in, even when the account's OneDrive link is on.
        <div className="sheet-sync-body">
          <p style={{ margin: '0 0 10px' }}>Sign in to Microsoft once {isElectronApp() ? 'on this computer' : 'in this browser'} to see your files here.</p>
          <button type="button" className="hub-btn hub-btn--primary" disabled={busy} onClick={signIn}>Sign in to Microsoft</button>
        </div>
      ) : (
        <div className="sheet-sync-body">
          <div className="sheet-sync-row" style={{ flexWrap: 'wrap' }} role="group" aria-label="Microsoft file source">
            {SOURCES.map((source) => (
              <button key={source.kind} type="button" className="hub-btn sheet-sync-source" aria-pressed={path[0] === source} disabled={busy} onClick={() => setPath([source])}>{source.name}</button>
            ))}
          </div>
          <nav aria-label="Folder" className="sheet-sync-crumbs">
            {path.map((part, index) => (
              <Fragment key={index}>
                {index > 0 && <span aria-hidden="true"> › </span>}
                <button type="button" className="sheet-sync-crumb" disabled={busy} onClick={() => setPath(path.slice(0, index + 1))}>{part.name}</button>
              </Fragment>
            ))}
          </nav>
          <div className="sheet-sync-folder-list is-steady" aria-busy={items === null || busy}>
            {items === null && <><span className="sheet-sync-skeleton" /><span className="sheet-sync-skeleton is-short" /></>}
            {listFailed && (
              <p className="sheet-sync-empty">
                Could not open this folder.{' '}
                <button type="button" className="sheet-sync-link" onClick={() => setReadAgain((n) => n + 1)}>Try again</button>
              </p>
            )}
            {items?.length === 0 && !listFailed && <p className="sheet-sync-empty">No supported files or folders here.</p>}
            {items?.map((item) => (
              <button
                key={`${item.driveId}/${item.itemId}`}
                type="button"
                className="sheet-sync-folder"
                disabled={busy}
                onClick={() => item.kind === 'file'
                  ? run(() => importFile(item))
                  : openFolder(item)}
              >
                <Icon name={item.kind === 'file' ? 'document' : 'folder'} size={14} color="currentColor" />
                <span>{item.name}</span>
              </button>
            ))}
          </div>
          <form className="sheet-sync-code" noValidate onSubmit={openLink}>
            <label htmlFor="office-drive-link">Shared file or folder link</label>
            <div className="sheet-sync-code__row">
              <input id="office-drive-link" type="url" value={link} onChange={(e) => setLink(e.target.value)} disabled={busy} />
              <button type="submit" className="hub-btn" disabled={busy || !link.trim()}>Open link</button>
            </div>
          </form>
        </div>
      )}
      {onLinkFile && (
        <p className="sheet-sync-link-file">
          This makes a copy. To save marks back to the file:{' '}
          <button type="button" className="sheet-sync-link dialog-touch-pad" disabled={busy} onClick={() => { onClose(); onLinkFile(); }}>Link PDF from OneDrive</button>
        </p>
      )}
      <p className="sheet-sync-paste-error is-steady" role="alert">{error}</p>
    </DialogCard>
  );
}
