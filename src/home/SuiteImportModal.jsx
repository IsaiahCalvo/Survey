import { useEffect, useRef, useState } from 'react';
import DialogCard from '../components/DialogCard.jsx';
import { readSuiteTransferLink } from '../suite/suiteTransfer.js';

export default function SuiteImportModal({
  project, actions, signedIn, onSignIn, loadAccount, loadDrives, onWalk, onTransfer,
  onLocal, accept, onMicrosoft, onLinkMicrosoft, onGoogle, onClose,
}) {
  const [account, setAccount] = useState(null);
  const [drives, setDrives] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [link, setLink] = useState('');
  const running = useRef(false);
  useEffect(() => {
    if (!signedIn) return;
    let active = true;
    loadAccount().then((data) => { if (active) setAccount(data); }).catch(() => {
      if (active) setAccount({ error: true });
    });
    loadDrives().then((data) => { if (active) setDrives(data); }).catch(() => {});
    return () => { active = false; };
  }, [signedIn, loadAccount, loadDrives]);

  async function run(action) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    try {
      await action();
      onClose();
    } catch (err) {
      setError(err.message || 'Import failed. Try again.');
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  const accountRows = (app, rows, onImport, failed) => (
    <section>
      <h4>{app}</h4>
      {!account ? <p role="status">Loading…</p> : failed || account.error ? (
        <p>Could not load {app} files.</p>
      ) : rows?.length ? (
        <ul>{rows.map((row) => (
          <li key={row.id}>
            <span>{row.name || row.title || 'Untitled'}{row.projectName && <small>{row.projectName}</small>}</span>
            <button className="hub-btn dialog-touch-pad" type="button" disabled={busy} onClick={() => run(() => onImport(row))}>Import into Survey</button>
          </li>
        ))}</ul>
      ) : <p>{app === 'Plot' ? 'No jobs sent to Survey yet.' : 'No Walkthru documents yet.'}</p>}
      <a href={`https://${app.toLowerCase()}.kalvoe.com`}>Open {app}</a>
    </section>
  );

  return (
    <DialogCard title="New or import" message={project ? `Add to ${project.name}` : undefined} width={660} atRoot busy={busy} onClose={onClose} cardProps={{ 'data-home-new-sheet': 'true' }}>
      <div className="suite-import">
        {actions.length > 0 && <section>
          <h3>Create in Survey</h3>
          <div className="suite-import-actions">{actions.map((action) => (
            <button key={action.key} className="hub-btn dialog-touch-pad" type="button" disabled={busy} onClick={() => { onClose(); action.run(); }}>{action.label}</button>
          ))}</div>
        </section>}
        <section>
          <h3>From your Kal Voe account</h3>
          {signedIn ? <>
            <div className="suite-import-sources">
              {accountRows('Walkthru', account?.walks, onWalk, account?.walkError)}
              {accountRows('Plot', account?.plot, onTransfer, account?.plotError)}
            </div>
            <form className="suite-import-link" onSubmit={(event) => {
              event.preventDefault();
              run(() => {
                let transfer;
                try { transfer = readSuiteTransferLink(link.trim()); } catch { /* Invalid URL */ }
                if (!transfer) throw new Error('Enter a valid Kal Voe transfer link.');
                return onTransfer(transfer);
              });
            }}>
              <label htmlFor="suite-import-link">Kal Voe transfer link</label>
              <input id="suite-import-link" type="url" value={link} onChange={(event) => setLink(event.target.value)} />
              <button className="hub-btn dialog-touch-pad" type="submit" disabled={busy || !link.trim()}>Import link</button>
            </form>
          </> : <button className="hub-btn dialog-touch-pad" type="button" onClick={() => { onClose(); onSignIn(); }}>Sign in to see your Kal Voe files</button>}
        </section>
        <section>
          <h3>From cloud storage</h3>
          {signedIn ? <div className="suite-import-actions">
            <button className="hub-btn dialog-touch-pad" type="button" disabled={busy} onClick={() => { onClose(); onMicrosoft(); }}>{drives?.microsoft?.connected ? 'OneDrive / SharePoint' : drives ? 'Connect OneDrive / SharePoint' : 'Open OneDrive / SharePoint'}</button>
            {drives?.microsoft?.connected && onLinkMicrosoft && <button className="hub-btn dialog-touch-pad" type="button" disabled={busy} onClick={() => { onClose(); onLinkMicrosoft(); }}>Link PDF from OneDrive</button>}
            <button className="hub-btn dialog-touch-pad" type="button" disabled={busy} onClick={() => { onClose(); onGoogle(); }}>{drives?.google?.connected ? 'Google Drive' : drives ? 'Connect Google Drive' : 'Open Google Drive'}</button>
          </div> : <p>Sign in to connect OneDrive / SharePoint or Google Drive.</p>}
        </section>
        <section>
          <h3>From this device</h3>
          <label htmlFor="suite-import-file">Upload PDF, Visio, Excel or a Kal Voe job (.kvjob)</label>
          <input id="suite-import-file" type="file" accept={accept} disabled={busy} onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) run(() => onLocal(file));
          }} />
        </section>
        {busy && <p role="status">Importing into Survey…</p>}
        {error && <p role="alert">{error}</p>}
      </div>
    </DialogCard>
  );
}
