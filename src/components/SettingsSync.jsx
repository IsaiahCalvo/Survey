/**
 * Settings > Sync (KAL-1088): whether this device's work is online, the files
 * that save back to OneDrive or Google Drive (how often, or off), and the
 * copies kept here for no internet. Words and choices: home/settingsSync.js.
 */
import { useCallback, useEffect, useState } from 'react';
import Icon from '../Icons';
import { supabase } from '../supabaseClient';
import { isFeatureOn } from '../featureFlags.js';
import useBrowserOnline from '../hooks/useBrowserOnline.js';
import useLoadAgainWhenBack from '../hooks/useLoadAgainWhenBack.js';
import { OFFLINE_DOCS_CHANGED_EVENT, heldOfflineCopy, offlineDocuments } from '../services/offlineDocuments.js';
import { unsentDocuments } from '../services/offlineMarksSender.js';
import { isAnythingWaiting, sendWaitingNow } from '../services/offlineLibrary.js';
import { announceDriveLinkChanged, driveCall } from '../services/driveFilesClient.js';
import { syncedAgo } from '../services/sheetSyncClient.js';
import { fileSizeLabel } from '../home/archiveScreenModel.js';
import { KEPT_HERE, SAVE_BACK, SAVE_BACK_CHOICES, saveBackChoice, saveBackLine, saveBackPatch, syncWords } from '../home/settingsSync.js';
import { driveIcon, drivePlace } from '../utils/driveLinks.js';
import { failureWords } from '../utils/failureWords.js';
import usePhoneLayout from '../hooks/usePhoneLayout.js';
import ValueSelect from './ValueSelect.jsx';
import Spinner from './Spinner';

const LOOK_AGAIN_MS = 3000;
const SENDING_MS = 8000;
const DOT = { ok: 'var(--success)', waiting: 'var(--danger)', offline: 'var(--danger)' };

const waitingHere = (userId) => Object.keys(unsentDocuments(userId)).length || (isAnythingWaiting(userId) ? 1 : 0);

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
    <div className="account-pref-row account-action-row" data-sync-state={words.state}>
      <div className="account-pref-copy" role="status">
        <div className="account-pref-title account-sync-title">
          <span className="account-sync-dot" aria-hidden="true">
            {words.state === 'saving' ? <Spinner size={12} color="var(--warning)" /> : <span style={{ background: DOT[words.state] }} />}
          </span>
          {words.label}
        </div>
        <p className="account-pref-description">{words.detail}</p>
      </div>
      {words.canSend && (
        <button type="button" className="account-btn-secondary account-btn-sm" onClick={() => { setSending(true); sendWaitingNow(userId); }}>Sync now</button>
      )}
    </div>
  );
}

function SaveBackRow({ link, onChanged }) {
  const phone = usePhoneLayout();
  const [choice, setChoice] = useState(() => saveBackChoice({ off: link.sync_off, minutes: link.sync_minutes }));
  const [problem, setProblem] = useState('');
  const name = link.name || 'Untitled';
  const place = drivePlace(link);
  const pick = async (next) => {
    const before = choice;
    setChoice(next); // at once, and back if the server says no
    setProblem('');
    const answer = await driveCall('driveSettings', { documentId: link.document_id, ...saveBackPatch(next) });
    if (answer?.error) {
      setChoice(before);
      setProblem(failureWords(SAVE_BACK.notSaved, answer.error));
      return;
    }
    onChanged(link.document_id, next);
    announceDriveLinkChanged(link.document_id); // the document may be open behind this window
  };
  const label = `Save ${name} back to ${place}`;
  return (
    <li className="account-file-row" data-save-back={choice}>
      <span className="account-file-icon" aria-hidden="true"><Icon name={driveIcon(link)} size={18} /></span>
      <span className="account-file-words">
        <span className="account-file-name">{name}</span>
        <span className="account-pref-description" role={problem ? 'alert' : undefined}>
          {problem || saveBackLine({ place, off: choice === 'off', error: link.last_error, savedAt: link.last_pushed_at }, (at) => syncedAgo(at))}
        </span>
      </span>
      <span className="account-file-action">
        {phone ? (
          <select className="phone-pick account-file-select" aria-label={label} value={choice} onChange={(event) => pick(event.target.value)}>
            {SAVE_BACK_CHOICES.map((one) => <option key={one.value} value={one.value}>{one.label}</option>)}
          </select>
        ) : <ValueSelect label={label} size="sm" width={124} value={choice} options={SAVE_BACK_CHOICES} onChange={pick} />}
      </span>
    </li>
  );
}

function SaveBack({ userId }) {
  const [links, setLinks] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    const { data, error: failure } = await supabase.from('document_drive_links')
      .select('document_id, provider, name, sync_minutes, sync_off, last_pushed_at, last_error')
      .eq('linked_by', userId)
      .order('updated_at', { ascending: false });
    if (failure) setError(failureWords(SAVE_BACK.failed, failure)); else setLinks(data || []);
  }, [userId]);
  useEffect(() => { void load(); }, [load]);
  useLoadAgainWhenBack(Boolean(error) && !links, load);
  return (
    <section className="account-section" aria-labelledby="account-save-back-heading">
      <h3 id="account-save-back-heading">{SAVE_BACK.title}</h3>
      {error && !links ? (
        <>
          <p role="alert" className="account-connected-error">{error}</p>
          <button type="button" className="account-btn-secondary account-btn-sm" onClick={load}>Try again</button>
        </>
      ) : !links ? <p role="status" className="account-panel-note">Loading your linked files…</p>
        : links.length === 0 ? <p className="account-panel-note">No files yet. Open a PDF from OneDrive or Google Drive, and your marks can save back into it.</p>
          : (
            <>
              <p className="account-section-description">{SAVE_BACK.hint}</p>
              <ul className="account-file-list">
                {links.map((link) => (
                  <SaveBackRow
                    key={link.document_id}
                    link={link}
                    onChanged={(id, next) => setLinks((now) => now.map((one) => (one.document_id === id
                      ? { ...one, last_error: null, sync_off: next === 'off', ...(next === 'off' ? {} : { sync_minutes: Number(next) }) } : one)))}
                  />
                ))}
              </ul>
            </>
          )}
    </section>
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
    <section className="account-section" aria-labelledby="account-kept-heading">
      <div className="account-section-head">
        <h3 id="account-kept-heading">{KEPT_HERE.title}</h3>
        {free.length > 1 && (
          <button type="button" className="account-btn-secondary account-btn-sm" onClick={async () => { for (const one of free) await offlineDocuments().unpin(userId, one.documentId); }}>Remove all</button>
        )}
      </div>
      {!kept ? <p role="status" className="account-panel-note">Looking…</p>
        : kept.length === 0 ? <p className="account-panel-note">Nothing yet. Choose Make available offline in a document’s menu to open it with no internet.</p>
          : (
            <>
              <p className="account-panel-note account-note-above">{kept.length} {kept.length === 1 ? 'document' : 'documents'}, {fileSizeLabel(total)}. {KEPT_HERE.hint}</p>
              <ul className="account-file-list">
                {kept.map((one) => {
                  const name = one.row?.name || 'Untitled';
                  const stays = waits(one.documentId);
                  return (
                    <li key={one.documentId} className="account-file-row">
                      <span className="account-file-icon" aria-hidden="true"><Icon name="filePdf" size={18} /></span>
                      <span className="account-file-words">
                        <span className="account-file-name">{name}</span>
                        <span className="account-pref-description">{stays ? KEPT_HERE.waiting : fileSizeLabel(one.size)}</span>
                      </span>
                      {!stays && (
                        <button type="button" className="account-btn-secondary account-btn-sm" aria-label={`Remove ${name} from this device`} onClick={() => offlineDocuments().unpin(userId, one.documentId)}>Remove</button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
    </section>
  );
}

export default function SettingsSync({ userId }) {
  const [driveOn] = useState(() => isFeatureOn('drive-sync-back'));
  const [offlineOn] = useState(() => isFeatureOn('offline-docs'));
  return (
    <>
      <section className="account-section" aria-labelledby="account-sync-heading">
        <h3 id="account-sync-heading">Your work</h3>
        <SyncState userId={userId} />
      </section>
      {driveOn && supabase && <SaveBack userId={userId} />}
      {offlineOn && <KeptHere userId={userId} />}
    </>
  );
}
