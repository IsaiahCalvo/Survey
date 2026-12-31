/* Open a file from OneDrive, SharePoint or Google Drive (KAL-1082): the one
   window all three apps share (src/home/fileBrowser.js), in Survey's dialog,
   over the account's Microsoft and Google sign-ins on the server. Nothing here
   sees a Microsoft token. */
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import DialogCard from './DialogCard.jsx';
import ConnectWaiting from './ConnectWaiting.jsx';
import { ClaimCodeBox } from './SheetSyncButton.jsx';
import { mountFileBrowser, warmPlace } from '../home/fileBrowser.js';
import { driveSource } from '../home/driveSource.js';
import './PdfToolsDialog.css';
import '../home/fileBrowser.css';
import { connectForDrive, driveCall, pickInGoogleDrive } from '../services/driveFilesClient.js';
import { useBackLayer } from '../utils/backNavigation.js';
import { failureWords } from '../utils/failureWords.js';
import { iconChevronLeft, iconClock, iconClose, iconFolder, iconSearch, iconUsers } from '../utils/suiteIcons.js';
import { logoExcel, logoGoogleDrive, logoOneDrive, logoPdf, logoSharePoint, logoVisio } from '../utils/brandLogos.js';

const svg = ({ box, body }, size) => `<svg width="${size}" height="${size}" viewBox="${box}" xmlns="http://www.w3.org/2000/svg">${body}</svg>`;
const logo = ({ src }, size) => `<img src="${src}" width="${size}" height="${size}" alt="" draggable="false">`;
const ICONS = {
  recent: svg(iconClock, 16), onedrive: logo(logoOneDrive, 18), shared: svg(iconUsers, 16), sharepoint: logo(logoSharePoint, 18), google: logo(logoGoogleDrive, 18),
  folder: svg(iconFolder, 18), site: logo(logoSharePoint, 18), pdf: svg(logoPdf, 20), excel: logo(logoExcel, 20), visio: logo(logoVisio, 20),
  search: svg(iconSearch, 14), back: svg(iconChevronLeft, 16), clear: svg(iconClose, 12),
};
const DRIVES = { microsoft: { company: 'Microsoft', name: 'OneDrive and SharePoint' }, google: { company: 'Google', name: 'Google Drive' } };
const providerOf = (drive) => (drive === 'google' ? 'google' : 'msgraph');

/** The places and what reads them. New / Import loads them ahead with this too. */
const fileSource = (options, call = driveCall) => driveSource(call, { macros: true, ...options });

/** The first list of each connected drive, read before the window opens. */
export function warmFileLists(kept, { microsoft, google }, call = driveCall) {
  const source = { ...fileSource({}, call), kept };
  return Promise.all([microsoft && warmPlace(source, 'recent'), google && warmPlace(source, 'google')]);
}

/**
 * @param {object} props
 * @param {'recent' | 'mine' | 'shared' | 'sites' | 'google'} [props.start]
 * @param {string | null} [props.intoName] the project a file is added to
 * @param {object} props.kept fileListsFor(this account)
 * @param {(file: { provider: string, driveId: string, itemId: string, name: string }) => Promise<any>} props.onPick
 *   throws to say what went wrong; `kind: 'connect'` asks for the sign-in
 * @param {string} props.note what happens to the file
 * @param {boolean} [props.googlePicker] this build can show Google's own window
 * @param {() => void} props.onClose
 */
export default function FileBrowserWindow(props) {
  const { start = 'recent', intoName = null, kept, note, googlePicker = false, onClose, call = driveCall, connect = connectForDrive, pickGoogle = pickInGoogleDrive } = props;
  const latest = useRef(props);
  useLayoutEffect(() => { latest.current = props; });
  const body = useRef(null);
  const foot = useRef(null);
  const view = useRef(null);
  const wait = useRef(null); // the sign-in being waited for
  const [help, setHelp] = useState(null); // { host, drive }
  const [page, setPage] = useState(null);
  const [busy, setBusy] = useState(false);
  const [aside, setAside] = useState(false); // Google's own window is up

  const source = useMemo(() => fileSource({
    browseGoogle: googlePicker ? {
      label: 'Browse Google Drive',
      run: async () => {
        let picked;
        try { picked = await pickGoogle({ call, onShown: () => setAside(true) }); } finally { setAside(false); }
        return picked ? latest.current.onPick(picked) : false;
      },
    } : null,
  }, call), [call, googlePicker, pickGoogle]);

  useLayoutEffect(() => {
    const window_ = mountFileBrowser({ body: body.current, foot: foot.current }, {
      ...source,
      start,
      kept,
      note,
      open: (file) => latest.current.onPick(file),
      connect: async (drive, { signal }) => {
        wait.current?.abort();
        const mine = new AbortController();
        wait.current = mine;
        signal.addEventListener('abort', () => mine.abort(), { once: true });
        setPage(null);
        const done = await connect(providerOf(drive), { signal: mine.signal, onPage: (next) => { if (!mine.signal.aborted) setPage(next); } });
        if (mine.signal.aborted) return false; // closed, or a typed code finished it
        setPage(null);
        if (!done?.ok) throw new Error(done?.error || `${DRIVES[drive].company} was not connected.`);
        return true;
      },
      connectHelp: (host, drive) => {
        setHelp({ host, drive });
        return () => { setHelp(null); setPage(null); };
      },
      drives: DRIVES,
      kinds: 'PDF, Excel or Visio',
      kindWords: { folder: 'Folder', site: 'Site', pdf: 'PDF', excel: 'Excel workbook', visio: 'Visio drawing' },
      icons: ICONS,
      words: (error, fallback) => failureWords(fallback, error),
      close: () => latest.current.onClose(),
      onBusy: setBusy,
      classes: { button: 'hub-btn dialog-touch-pad', primary: 'hub-btn hub-btn--primary dialog-touch-pad', field: 'pdft-input' },
    });
    view.current = window_;
    return () => window_.destroy();
  }, [source, kept, start, note, connect]);

  // Back clears a search, then goes one folder up, then shuts the window (Escape shuts it from any folder).
  useBackLayer(true, () => { if (!busy && !view.current?.back()) onClose(); });

  const claim = async (provider, code) => {
    const done = await call('claim', { provider, code });
    if (!done || done.error) return failureWords('That code did not work', done?.error);
    wait.current?.abort();
    view.current?.connected();
    return true;
  };

  return (
    <DialogCard
      title={intoName ? `Add a file to ${intoName}` : 'Open a file'}
      onClose={onClose}
      busy={busy}
      width={720}
      cardProps={{ 'data-file-browser': 'true', 'data-set-aside': aside ? '' : undefined }}
      footer={<div ref={foot} style={{ display: 'contents' }} />}
    >
      <div ref={body} />
      {help && createPortal(
        <>
          {page && <ConnectWaiting who={DRIVES[help.drive].company} page={page} />}
          <ClaimCodeBox provider={providerOf(help.drive)} onClaim={claim} />
        </>, help.host)}
    </DialogCard>
  );
}
