/**
 * Settings > Sync and storage (KAL-1088): whether this device's work is
 * online, and the copies kept here for no internet. Words:
 * home/settingsSync.js. Files that save back to a drive are in Connected
 * services, beside the drive.
 */
import { useEffect, useState } from 'react';
import Icon from '../Icons';
import { isFeatureOn } from '../featureFlags.js';
import useBrowserOnline from '../hooks/useBrowserOnline.js';
import { OFFLINE_DOCS_CHANGED_EVENT, heldOfflineCopy, offlineDocuments } from '../services/offlineDocuments.js';
import { unsentDocuments } from '../services/offlineMarksSender.js';
import { isAnythingWaiting, sendWaitingNow } from '../services/offlineLibrary.js';
import { fileSizeLabel } from '../home/archiveScreenModel.js';
import { KEPT_HERE, syncWords } from '../home/settingsSync.js';
import { settingLabel } from '../home/settingsSections.js';
import Spinner from './Spinner';
import { Button, Empty, Part, Row, Waiting } from './settingsRows.jsx';

const LOOK_AGAIN_MS = 3000;
const SENDING_MS = 8000;

export const waitingHere = (userId) => Object.keys(unsentDocuments(userId)).length || (isAnythingWaiting(userId) ? 1 : 0);

function SyncState({ userId }) {
  const online = useBrowserOnline();
  const [waiting, setWaiting] = useState(() => waitingHere(userId));
  const [sending, setSending] = useState(false);
  useEffect(() => {
    const look = () => setWaiting(waitingHere(userId));
    look();
    const timer = setInterval(look, LOOK_AGAIN_MS);
    return () => clearInterval(timer);
  }, [userId]);
  useEffect(() => {
    if (!sending) return undefined;
    const timer = setTimeout(() => setSending(false), SENDING_MS);
    return () => clearTimeout(timer);
  }, [sending]);
  const words = syncWords({ online, waiting, sending });
  return (
    <Row
      id="sync-now" line={words.detail} data-sync-state={words.state} role="status"
      state={<>{words.state === 'saving' ? <Spinner size={12} color="var(--warning)" /> : <span className={`kvset-dot is-${words.state === 'ok' ? 'ok' : 'bad'}`} aria-hidden="true" />} {words.label}</>}
    >
      {words.canSend && <Button kind="accent" onClick={() => { setSending(true); sendWaitingNow(userId); }}>Sync now</Button>}
    </Row>
  );
}

function KeptHere({ userId }) {
  const [kept, setKept] = useState(null);
  useEffect(() => {
    let live = true;
    const read = async () => {
      const copies = await offlineDocuments().load(userId).catch(() => new Map());
      if (live) setKept([...(copies?.values?.() || [])].sort((a, b) => (b.openedAt || 0) - (a.openedAt || 0)));
    };
    void read();
    window.addEventListener(OFFLINE_DOCS_CHANGED_EVENT, read);
    return () => { live = false; window.removeEventListener(OFFLINE_DOCS_CHANGED_EVENT, read); };
  }, [userId]);
  const waits = (id) => heldOfflineCopy(id) || Boolean(unsentDocuments(userId)[id]);
  const total = (kept || []).reduce((sum, one) => sum + one.size, 0);
  const free = (kept || []).filter((one) => !waits(one.documentId));
  return (
    <Part title={settingLabel('kept-here')} data-setting="kept-here">
      {!kept ? <Waiting /> : kept.length === 0
        ? <Empty>Nothing yet. Choose Make available offline in a document’s menu to open it with no internet.</Empty>
        : (
          <>
            <Row name={`${kept.length} ${kept.length === 1 ? 'document' : 'documents'}, ${fileSizeLabel(total)}`} line={KEPT_HERE.hint}>
              {free.length > 1 && <Button onClick={async () => { for (const one of free) await offlineDocuments().unpin(userId, one.documentId); }}>Remove all</Button>}
            </Row>
            {kept.map((one) => {
              const name = one.row?.name || 'Untitled';
              const stays = waits(one.documentId);
              return (
                <Row key={one.documentId} name={name} service logo={<Icon name="filePdf" size={20} />} line={stays ? KEPT_HERE.waiting : fileSizeLabel(one.size)}>
                  {!stays && <Button aria-label={`Remove ${name} from this device`} onClick={() => offlineDocuments().unpin(userId, one.documentId)}>Remove</Button>}
                </Row>
              );
            })}
          </>
        )}
    </Part>
  );
}

export default function SettingsSync({ userId }) {
  const [offlineOn] = useState(() => isFeatureOn('offline-docs'));
  return (
    <>
      <Part><SyncState userId={userId} /></Part>
      {offlineOn && <KeptHere userId={userId} />}
    </>
  );
}
