/* Save to OneDrive and Save to Google Drive (KAL-1073): the one small window
   all three apps share (src/home/saveToDrive.js), in Survey's dialog, with
   what talks to each drive. ExportPdfDialog hands in the marks and the pages. */
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import DialogCard from './DialogCard.jsx';
import Icon from '../Icons';
import { mountSaveToDrive } from '../home/saveToDrive.js';
import '../home/saveToDrive.css';
import ConnectWaiting from './ConnectWaiting.jsx';
import { ClaimCodeBox } from './SheetSyncButton.jsx';
import {
  getDriveType, getSharedDriveFolder, listDriveItems, listFolders, listSharePointSites, listSiteDocumentLibraries,
} from '../services/excelGraphService.js';
import { checkOfficeDestination, safeHttpsUrl, saveOfficeExport } from '../services/officeDriveExport.js';
import { isMicrosoftConflict, microsoftProblem } from '../services/microsoftProblem.js';
import { connectForDrive, driveCall } from '../services/driveFilesClient.js';
import { googleDriveToken, saveToGoogleDrive } from '../services/googleDriveSave.js';
import { failureWords } from '../utils/failureWords.js';
import { showToast } from '../utils/toast';

const FOLDER = 'Survey';
const TYPES = [
  { id: 'pdf', label: 'PDF', ending: '.pdf' },
  { id: 'pptx', label: 'PowerPoint', ending: '.pptx' },
  { id: 'xlsx', label: 'Excel', ending: '.xlsx' },
];
const problem = (kind, message, more) => Object.assign(new Error(message), { kind, ...more });

/** Microsoft's refusals as the window's own: connect again, or the folder has gone. */
async function asked(work) {
  try {
    return await work();
  } catch (err) {
    const status = Number(err?.statusCode);
    if (status === 401) throw problem('connect', microsoftProblem(err));
    if (status === 404 || status === 410) throw problem('gone', microsoftProblem(err));
    throw err;
  }
}

/** OneDrive's places. A `folder` is what officeDriveExport.js takes. */
export function oneDrivePlaces(graph) {
  const mine = (folderPath, title) => ({ title, id: { type: 'mine', folder: { type: 'myDrive', driveId: null, folderPath } }, save: true });
  const inDrive = (driveId, folderId, title) => ({ title, id: { type: 'drive', folder: { driveId, folderId } }, save: true });
  const top = mine('/', 'OneDrive');
  // SharePoint is for work and school accounts: Microsoft refuses a personal one there.
  let personal = false;
  const byName = (a, b) => a.title.localeCompare(b.title, undefined, { numeric: true });
  return {
    learnAccount: async () => { personal = (await getDriveType(graph()).catch(() => null)) === 'personal'; },
    start: [top, mine(`/${FOLDER}`, FOLDER)],
    sources: [
      { id: 'mine', label: 'My files', place: top },
      { id: 'sites', label: 'SharePoint', place: { title: 'SharePoint', id: { type: 'sites' }, save: false }, hidden: () => personal },
      { id: 'link', label: 'Shared link', link: true },
    ],
    browse: ({ id }) => asked(async () => {
      if (id.type === 'sites') {
        return (await listSharePointSites(graph())).map((site) => ({ title: site.displayName || site.name, id: { type: 'site', site: site.id }, save: false })).sort(byName);
      }
      if (id.type === 'site') {
        return (await listSiteDocumentLibraries(graph(), id.site)).map((library) => inDrive(library.id, 'root', library.name)).sort(byName);
      }
      if (id.type === 'mine') {
        const at = id.folder.folderPath;
        return (await listFolders(graph(), at)).map((item) => (item.remoteItem?.parentReference?.driveId && item.remoteItem.id
          // A shared folder kept in OneDrive lives in its owner's drive.
          ? inDrive(item.remoteItem.parentReference.driveId, item.remoteItem.id, item.name)
          : mine(`${at === '/' ? '' : at}/${item.name}`, item.name))).sort(byName);
      }
      return (await listDriveItems(graph(), id.folder.driveId, id.folder.folderId, true)).map((item) => inDrive(id.folder.driveId, item.id, item.name)).sort(byName);
    }),
    openLink: async (url) => {
      let folder;
      try { folder = await getSharedDriveFolder(graph(), url); } catch (err) {
        if (Number(err?.statusCode) === 401) throw problem('connect', microsoftProblem(err));
        throw new Error('Could not open this shared folder. Check the link and your Microsoft access.');
      }
      return inDrive(folder.driveId, folder.id, folder.name);
    },
  };
}

/** Save `file` in OneDrive; a name in use is asked about, never written over. */
export async function saveInOneDrive(graph, file, { name, place, taken }) {
  const to = { folder: place.id.folder, fileName: name };
  const inUse = (existing) => problem('taken', 'That name is taken.', { replace: Boolean(existing?.isFile && existing.eTag) });
  return asked(async () => {
    const existing = taken === 'copy' ? null : await checkOfficeDestination(graph, to);
    if (taken === 'ask' && existing?.exists) throw inUse(existing);
    try {
      const saved = await saveOfficeExport(graph, to, file, { existing: existing?.exists ? existing : undefined, copy: taken === 'copy' });
      return { name: saved?.name || name, url: safeHttpsUrl(saved?.webUrl) };
    } catch (err) {
      // It changed, or came, since it was looked at: ask again.
      if (isMicrosoftConflict(err)) throw inUse(await checkOfficeDestination(graph, to).catch(() => null));
      throw err;
    }
  });
}

/**
 * @param {object} props
 * @param {'onedrive' | 'google'} props.drive
 * @param {(type: string) => string} props.startName what a file of this type starts as, no ending
 * @param {import('react').ReactNode} props.choices the marks and pages
 * @param {string} props.choiceWords what they say now
 * @param {(type: string) => void} props.onType
 * @param {(type: string) => Promise<{ bytes: Uint8Array, contentType: string }>} props.make
 */
export default function SaveToDriveWindow(props) {
  const { drive, choices, choiceWords, onClose } = props;
  const google = drive === 'google';
  const where = google ? 'Google Drive' : 'OneDrive';
  const latest = useRef(props);
  useLayoutEffect(() => { latest.current = props; });
  const body = useRef(null);
  const foot = useRef(null);
  const view = useRef(null);
  const [slots, setSlots] = useState({});
  const [busy, setBusy] = useState(false);
  const [page, setPage] = useState(null);
  const slot = (key) => (host) => { setSlots((now) => ({ ...now, [key]: host })); };

  const adapter = useMemo(() => {
    const graph = () => latest.current.graphClient;
    if (google) return {
      start: [{ title: 'My Drive', id: 'root', save: true }, { title: FOLDER, id: 'app', save: true }],
      connected: async () => {
        try { await googleDriveToken(); return true; } catch (err) { if (['not_connected', 'reconnect'].includes(err?.code)) return false; throw err; }
      },
      connect: async ({ signal }) => {
        setPage(null);
        const done = await connectForDrive('google', { signal, onPage: (next) => { if (!signal.aborted) setPage(next); } });
        setPage(null);
        if (!done?.ok) throw new Error(done?.error || 'Google was not connected.');
      },
      connectHelp: slot('help'),
      save: async (file, { name }) => {
        try {
          const saved = await saveToGoogleDrive({ ...file, fileName: name });
          return { name: saved.name, url: safeHttpsUrl(saved.webViewLink) };
        } catch (err) {
          throw ['not_connected', 'reconnect'].includes(err?.code) ? problem('connect', err.message) : err;
        }
      },
      words: (err, fallback) => failureWords(fallback, err),
    };
    const { learnAccount, ...places } = oneDrivePlaces(graph);
    return {
      ...places,
      keep: 'survey',
      connected: async () => {
        if (!graph()) return false;
        await learnAccount();
        return true;
      },
      connect: async ({ signal }) => {
        const done = await latest.current.connectMicrosoft({ signal });
        // The sign-in reaches this window with the next draw.
        for (let tries = 0; done && !graph() && tries < 40; tries += 1) await new Promise((r) => { setTimeout(r, 50); });
        if (graph()) await learnAccount();
        return Boolean(done || graph());
      },
      save: async (file, to) => {
        // A sign-in that ended or a lost connection is told by the calls below.
        await latest.current.ensureFreshToken?.();
        return saveInOneDrive(graph(), file, to);
      },
      words: microsoftProblem,
    };
  }, [google]);

  useLayoutEffect(() => {
    const window_ = mountSaveToDrive({ body: body.current, foot: foot.current }, {
      ...adapter,
      drive: where,
      company: google ? 'Google' : 'Microsoft',
      types: TYPES.map((type) => ({ ...type, get name() { return latest.current.startName(type.id); } })),
      choices: { label: 'Pages', words: () => latest.current.choiceWords, mount: slot('choices'), fixed: (type) => type === 'xlsx' },
      onType: (type) => latest.current.onType(type),
      make: (type) => latest.current.make(type),
      saved: ({ name, url, place }) => {
        showToast(`Saved ${name} to ${where}, in ${place}.`, 'success', url ? {
          action: { label: `Open in ${where}`, onClick: () => window.open(url, '_blank', 'noopener,noreferrer') },
        } : {});
        latest.current.onClose();
      },
      close: () => latest.current.onClose(),
      onBusy: setBusy,
      classes: { button: 'hub-btn dialog-touch-pad', primary: 'hub-btn hub-btn--primary dialog-touch-pad', field: 'pdft-input' },
    });
    view.current = window_;
    return () => window_.destroy();
  }, [adapter, google, where]);

  // The marks or the pages changed: the words follow, and the file is made again.
  const starts = TYPES.map((type) => props.startName(type.id)).join('\n');
  useLayoutEffect(() => { view.current?.changed(); }, [choiceWords, starts]);

  const claim = async (_provider, code) => {
    const done = await driveCall('claim', { provider: 'google', code });
    if (!done || done.error) return failureWords('That code did not work', done?.error);
    view.current?.connected();
    return true;
  };

  return (
    <DialogCard
      title={<span className="save-drive-title"><Icon name={google ? 'googleDrive' : 'oneDrive'} size={20} />{`Save to ${where}`}</span>}
      ariaLabel={`Save to ${where}`}
      onClose={onClose}
      busy={busy}
      width={420}
      cardProps={{ 'data-save-to-drive': drive }}
      footer={<div ref={foot} style={{ display: 'contents' }} />}
    >
      <div ref={body} />
      {slots.choices && createPortal(choices, slots.choices)}
      {slots.help && createPortal(
        <>
          {page && <ConnectWaiting who="Google" page={page} />}
          <ClaimCodeBox provider="google" onClaim={claim} />
        </>, slots.help)}
    </DialogCard>
  );
}
