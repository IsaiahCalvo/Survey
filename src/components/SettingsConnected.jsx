/**
 * Settings > Connected services (KAL-1088): where files come from (OneDrive
 * and SharePoint, Google Drive), the files that save back there, the live
 * sheets, and the AI agents let into the account. The logins with Google and
 * Microsoft are in Sign-in and security: a drive can be linked without them.
 */
import { useCallback, useEffect, useState } from 'react';
import Icon from '../Icons';
import { useAuth } from '../contexts/AuthContext';
import { useMSGraph } from '../contexts/MSGraphContext';
import { supabase } from '../supabaseClient';
import { isFeatureOn } from '../featureFlags.js';
import { AGENT_APP_LABELS } from '../utils/agentAppLabels.js';
import { connectForDrive, announceDriveLinkChanged, driveCall } from '../services/driveFilesClient.js';
import { syncedAgo } from '../services/sheetSyncClient.js';
import { useProLock } from '../hooks/useProLock.js';
import useLoadAgainWhenBack from '../hooks/useLoadAgainWhenBack.js';
import { driveIcon, drivePlace } from '../utils/driveLinks.js';
import { failureWords } from '../utils/failureWords.js';
import { isElectronApp } from '../utils/layoutMode.js';
import { shortDate } from '../utils/dateWords.js';
import { SAVE_BACK, SAVE_BACK_CHOICES, saveBackChoice, saveBackLine, saveBackPatch } from '../home/settingsSync.js';
import { driveRows, disconnectWords } from '../home/settingsConnected.js';
import { settingLabel } from '../home/settingsSections.js';
import BrowserSignInWait from './BrowserSignInWait.jsx';
import { Button, Empty, Failed, Part, Pick, Row, Waiting, useSettings } from './settingsRows.jsx';

function Drives() {
  const { fail, ask, showValue } = useSettings();
  const ms = useMSGraph();
  const proLocked = useProLock();
  const [drives, setDrives] = useState({ checking: true });
  const [look, setLook] = useState(0);
  const [busy, setBusy] = useState('');
  useEffect(() => {
    let current = true;
    setDrives((was) => (was.microsoft ? was : { checking: true }));
    driveCall('status').then((status) => { if (current) setDrives(status?.error ? { failed: true } : status); });
    return () => { current = false; };
  }, [look]);
  useLoadAgainWhenBack(Boolean(drives.failed), () => setLook((n) => n + 1));
  const rows = driveRows({ drives, ms: { linked: ms.isAuthenticated, ranOut: ms.needsReconnect, unknown: ms.linkUnknown, checking: ms.isLoading, email: ms.account?.username || ms.account?.name || '' } });
  useEffect(() => { for (const row of rows) showValue(row.key, row.on ? 'Connected' : row.state === 'none' ? 'Not connected' : ''); });

  const connect = async (row) => {
    fail('');
    if (row.provider === 'msgraph' && proLocked('onedrive')) return;
    if (row.provider === 'msgraph' && isElectronApp()) {
      setBusy(row.key);
      try { if (await ms.login() === false) fail('Microsoft sign-in did not finish. Try again.'); } finally { setBusy(''); }
      return;
    }
    // The server keeps this one. A browser's own Microsoft sign-in ends after
    // a day, so "Sign-in ran out" came back every morning (KAL-1088).
    const linked = await connectForDrive(row.provider);
    if (linked?.ok) setLook((n) => n + 1);
    else if (linked?.error) fail(linked.error);
  };
  const disconnect = async (row) => {
    if (!(await ask(disconnectWords(row)))) return;
    fail('');
    setBusy(row.key);
    try {
      if (row.kept) {
        const off = await driveCall('disconnect', { provider: row.provider });
        if (off?.error) throw new Error(off.error);
        setDrives((now) => ({ ...now, [row.service]: { connected: false } }));
      }
      if (row.provider === 'msgraph' && (ms.isAuthenticated || ms.needsReconnect)) await ms.logout();
    } catch (error) {
      fail(failureWords(`Could not disconnect ${row.name}.`, error));
    } finally { setBusy(''); }
  };
  const again = () => { if (ms.linkUnknown) ms.recheckLink(); setLook((n) => n + 1); };
  return (
    <Part title="Your files">
      {rows.map((row) => (
        <Row key={row.key} id={row.key} service logo={<Icon name={row.icon} size={24} />} line={row.line} bad={row.bad} data-connected={row.state}>
          {row.action === 'connect' && <Button disabled={Boolean(busy)} onClick={() => connect(row)}>Connect</Button>}
          {row.action === 'reconnect' && <Button kind="accent" disabled={Boolean(busy)} onClick={() => connect(row)}>Reconnect</Button>}
          {row.action === 'disconnect' && <Button disabled={Boolean(busy)} onClick={() => disconnect(row)}>Disconnect</Button>}
          {row.action === 'retry' && <Button onClick={again}>Try again</Button>}
        </Row>
      ))}
    </Part>
  );
}

function SaveBackRow({ link, onChanged }) {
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
  return (
    <Row wide
      name={name} service logo={<Icon name={driveIcon(link)} size={20} />} bad={Boolean(problem)} data-save-back={choice}
      line={problem || saveBackLine({ place, off: choice === 'off', error: link.last_error, savedAt: link.last_pushed_at }, (at) => syncedAgo(at))}
    >
      <Pick label={`Save ${name} back to ${place}`} value={choice} options={SAVE_BACK_CHOICES} onChange={pick} />
    </Row>
  );
}

// A list that is read from the server: { rows, error, read, set }.
function useServerList(read) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    try { setRows(await read()); } catch (failure) { setError(failureWords('We couldn’t load this list.', failure)); }
  }, [read]);
  useEffect(() => { void load(); }, [load]);
  useLoadAgainWhenBack(Boolean(error) && !rows, load);
  return { rows, error, load, setRows };
}

function SaveBack({ userId }) {
  const { rows, error, load, setRows } = useServerList(useCallback(async () => {
    const { data, error: failure } = await supabase.from('document_drive_links')
      .select('document_id, provider, name, sync_minutes, sync_off, last_pushed_at, last_error')
      .eq('linked_by', userId)
      .order('updated_at', { ascending: false });
    if (failure) throw failure;
    return data || [];
  }, [userId]));
  return (
    <Part title={settingLabel('save-back')} data-setting="save-back">
      {error && !rows ? <Failed onRetry={load}>{error}</Failed> : !rows ? <Waiting rows={2} /> : rows.length === 0
        ? <Empty>None yet. Open a PDF from OneDrive or Google Drive, and your marks can save back into it.</Empty>
        : rows.map((link) => (
          <SaveBackRow
            key={link.document_id}
            link={link}
            onChanged={(id, next) => setRows((now) => now.map((one) => (one.document_id === id
              ? { ...one, last_error: null, sync_off: next === 'off', ...(next === 'off' ? {} : { sync_minutes: Number(next) }) } : one)))}
          />
        ))}
    </Part>
  );
}

function Sheets({ userId }) {
  const { rows, error, load } = useServerList(useCallback(async () => {
    const { data, error: failure } = await supabase.from('sheet_sync_links')
      .select('id, provider, title, file_url, status, last_round_at, last_error, documents(name)')
      .eq('created_by', userId)
      .order('created_at', { ascending: false });
    if (failure) throw failure;
    return data || [];
  }, [userId]));
  return (
    <Part title={settingLabel('sheets')} data-setting="sheets">
      {error && !rows ? <Failed onRetry={load}>{error}</Failed> : !rows ? <Waiting /> : rows.length === 0
        ? <Empty>None yet. In a document, choose Share, then Sync Excel or Google Sheets.</Empty>
        : rows.map((sheet) => (
          <Row
            key={sheet.id} name={sheet.title || 'Untitled sheet'} service logo={<Icon name={sheet.provider === 'google' ? 'googleSheets' : 'excel'} size={20} />}
            bad={sheet.status === 'broken' || Boolean(sheet.last_error)}
            line={sheet.last_error || [sheet.documents?.name, sheet.status === 'paused' ? 'Paused' : sheet.last_round_at ? `Updated ${syncedAgo(sheet.last_round_at)}` : ''].filter(Boolean).join(' · ') || 'Live'}
          >
            {sheet.file_url && <a className="kvset-btn" href={sheet.file_url} target="_blank" rel="noreferrer" aria-label={`Open ${sheet.title || 'the sheet'}`}>Open</a>}
          </Row>
        ))}
    </Part>
  );
}

function Agents() {
  const { fail, ask, showValue } = useSettings();
  const [removing, setRemoving] = useState('');
  const { rows, error, load, setRows } = useServerList(useCallback(async () => {
    const { data, error: failure } = await supabase.rpc('list_connected_agent_links');
    if (failure) throw failure;
    return data ?? [];
  }, []));
  useEffect(() => { if (rows) showValue('agents', String(rows.length || 'None')); }, [rows, showValue]);
  const remove = async (agent) => {
    if (!(await ask({ title: `Remove ${agent.agent_name}?`, message: 'It loses access to your account at once. You can let it in again later.', confirmLabel: 'Remove', danger: true }))) return;
    fail('');
    setRemoving(agent.id);
    try {
      const { error: failure } = await supabase.rpc('revoke_agent_link', { p_id: agent.id });
      if (failure) throw failure;
      setRows((now) => now.filter((one) => one.id !== agent.id));
    } catch (failure) {
      fail(failureWords(`Could not remove ${agent.agent_name}.`, failure));
    } finally { setRemoving(''); }
  };
  return (
    <Part title={settingLabel('agents')} data-setting="agents">
      {error && !rows ? <Failed onRetry={load}>{error}</Failed> : !rows ? <Waiting /> : rows.length === 0
        ? <Empty>None. An AI agent, such as Claude or ChatGPT, shows here once you let it in.</Empty>
        : rows.map((agent) => (
          <Row
            key={agent.id} name={agent.agent_name}
            line={[
              agent.scopes?.includes('write') ? 'Can read and change' : 'Can only read',
              (agent.allowed_apps || []).map((app) => AGENT_APP_LABELS[app]).filter(Boolean).join(', '),
              agent.last_used_at ? `last used ${shortDate(new Date(agent.last_used_at))}` : 'never used',
            ].filter(Boolean).join(' · ')}
          >
            <Button kind="danger" disabled={Boolean(removing)} busy={removing === agent.id} doing="Removing…" aria-label={`Remove ${agent.agent_name}`} onClick={() => remove(agent)}>Remove</Button>
          </Row>
        ))}
    </Part>
  );
}

export default function SettingsConnected() {
  const { user } = useAuth();
  const { signIn } = useSettings();
  const [driveOn] = useState(() => isFeatureOn('drive-sync-back'));
  if (!user) {
    return (
      <Part title="Your files">
        <Row name="Not signed in" line="Sign in to connect OneDrive, SharePoint and Google Drive."><Button kind="accent" onClick={signIn}>Sign in</Button></Row>
      </Part>
    );
  }
  return (
    <>
      <BrowserSignInWait />
      <Drives />
      {driveOn && supabase && <SaveBack key={`files-${user.id}`} userId={user.id} />}
      {supabase && <Sheets key={`sheets-${user.id}`} userId={user.id} />}
      {supabase && <Agents key={`agents-${user.id}`} />}
    </>
  );
}
