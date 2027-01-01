import { AGENT_APP_LABELS } from '../utils/agentAppLabels.js';
/* `/agent-link`: the user lets an AI agent in by typing the code the agent
 * showed them (the "user claimed" flow in /auth.md). `/oauth/consent`: the
 * consent screen for outside agents signing in through the Supabase OAuth
 * server; they then act as the person, with the person's role and plan, under
 * RLS. Both list agents with access and let the user cut them off. */
import { useCallback, useContext, useEffect, useState } from 'react';
import { AuthContext } from '../contexts/AuthContext';
import { supabase } from '../supabaseClient';
import { buildAppDestination } from '../utils/accountPlatform';
import { AuthModal } from '../components/AuthModal';
import { C } from '../uiPalette';
// This page renders outside the app shell, so the modal's scrim and motion
// variables are not loaded unless we pull them in here.
import '../styles/tokens.css';
import '../styles/motion.css';
import {
  readPendingAgentCode, savePendingAgentCode, clearPendingAgentCode,
  isConsentId, readPendingConsent, savePendingConsent, clearPendingConsent,
} from './agentLinkPending';
import { SUITE_ACCOUNT_NAME } from '../suite/suiteName.js';
import BusyLabel from '../components/BusyLabel';

export function normalizeAgentCode(value) {
  return String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

// `user_code` is ours. A bare `code` is only ours when it looks like one: on
// the way back from sign-in, Supabase also uses `code` for its own exchange.
function codeFromUrl() {
  if (typeof window === 'undefined') return '';
  const params = new URLSearchParams(window.location.search);
  const own = normalizeAgentCode(params.get('user_code'));
  if (own) return own;
  const bare = params.get('code') || '';
  if (/^[A-Za-z0-9]{8}$/.test(bare)) return normalizeAgentCode(bare);
  return readPendingAgentCode(window.localStorage);
}

function consentIdFromUrl() {
  if (typeof window === 'undefined') return '';
  const params = new URLSearchParams(window.location.search);
  const id = params.get('authorization_id');
  if (isConsentId(id)) return id;
  // A link carrying an agent code starts that flow, not an older consent.
  if (params.get('user_code') || /^\/agent-link(?:\/|$)/.test(window.location.pathname)) return '';
  try { return readPendingConsent(window.localStorage); } catch { return ''; }
}

// What an outside agent may do, shown before the person says yes.
export const AGENT_RULES = [
  'It acts as you, with your rights on each document: where you can only view, it can only view.',
  'It gets your plan, nothing more.',
  'It cannot pay, change your plan, delete your account, use your linked accounts, or let other agents in.',
];

const card = {
  // The width calc keeps a 16px gutter on phones instead of touching the edges.
  maxWidth: 440, width: 'calc(100% - 32px)', boxSizing: 'border-box', margin: '64px auto', padding: 24, borderRadius: 12,
  background: C.card, color: C.ink, border: `1px solid ${C.rule}`, fontFamily: 'system-ui, sans-serif',
  boxShadow: '0 4px 24px rgba(0,0,0,0.12)',
};
const btn = { padding: '10px 16px', borderRadius: 8, border: 'none', background: C.gold, color: C.onGold, cursor: 'pointer', fontSize: 14, fontWeight: 600, minHeight: 44 };
const plain = { ...btn, background: 'transparent', color: C.ink, border: `1px solid ${C.ruleStrong}` };
const THING = {
  document_annotations: 'markup', survey_items: 'survey item', documents: 'document', projects: 'project',
  spaces: 'space', templates: 'template', kits: 'kit', document_collaborators: 'sharing', project_collaborators: 'sharing',
  template_collaborators: 'sharing', document_invites: 'invite', project_invites: 'invite', template_invites: 'invite',
  excel_schema_mapping: 'Excel mapping', 'send-email': 'email sending', 'send-invite-email': 'invite email',
  'send-profile-change-notification': 'profile change email', 'excel-apply-changeset': 'Excel sync',
};
const DID = { insert: 'added', update: 'changed', delete: 'removed', call: 'used' };
const when = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '');
export function describeActivity(row) {
  const thing = THING[row.table_name] || row.table_name;
  if (row.action === 'call') return `used ${thing}${row.row_label ? ` (${row.row_label})` : ''}`;
  return `${DID[row.action] || row.action} ${thing}${row.row_label ? ` "${row.row_label}"` : ''}`;
}

// A checked AgentID says which agent this is and who answers for it.
export function identityNote(id) {
  if (!id) return '';
  const agent = id.agent_email || id.agent_name || id.agentid_sub;
  const owner = id.owner_email ? `, owned by ${id.owner_email}${id.owner_human_verified ? ' (verified human)' : ''}` : '';
  return `AgentID ${agent}${owner}`;
}

const ghost = { ...btn, background: 'transparent', color: C.dangerText, border: `1px solid ${C.ruleStrong}`, padding: '4px 10px', fontSize: 12, fontWeight: 400, minHeight: 32 };
const undoBtn = { ...btn, background: 'transparent', color: C.ink, border: `1px solid ${C.ruleStrong}`, padding: '4px 10px', fontSize: 12, fontWeight: 400, minHeight: 32 };

const letThisOneIn = (authorizationId) => supabase
  .rpc('begin_auth_change', { p_action: 'consent', p_target: authorizationId }).then(() => {}, () => {});

function Consent({ authorizationId }) {
  const [details, setDetails] = useState(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [canWrite, setCanWrite] = useState(false);

  useEffect(() => {
    let live = true;
    (async () => {
      // An agent let in before gets in again right here. With two-step sign-in on
      // the server wants the finished sign-in to say so (KAL-1086).
      await letThisOneIn(authorizationId);
      const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(authorizationId);
      if (!live) return;
      if (error || !data) { setMessage('This request is old or not valid. Start again from your agent.'); return; }
      // Allowed before: go straight back to the agent.
      if (!('authorization_id' in data)) {
        try { clearPendingConsent(window.localStorage); } catch { /* storage blocked */ }
        window.location.assign(data.redirect_url);
        return;
      }
      setDetails(data);
    })();
    return () => { live = false; };
  }, [authorizationId]);

  const decide = async (allow) => {
    setBusy(true);
    // The database lets a consent through only after the person's own session
    // asks for this agent (begin_auth_change), so an agent cannot let in another.
    if (allow) {
      const { error: askError } = await supabase.rpc('begin_auth_change', { p_action: 'consent', p_target: String(details?.client?.id || '') });
      if (askError) { setBusy(false); setMessage('Could not finish. Start again from your agent.'); return; }
      await letThisOneIn(authorizationId);
      const { error: accessError } = await supabase.rpc('set_agent_access', { p_client_id: details?.client?.id, p_write: canWrite });
      if (accessError) { setBusy(false); setMessage('Could not finish. Start again from your agent.'); return; }
    }
    const { data, error } = allow
      ? await supabase.auth.oauth.approveAuthorization(authorizationId, { skipBrowserRedirect: true })
      : await supabase.auth.oauth.denyAuthorization(authorizationId, { skipBrowserRedirect: true });
    setBusy(false);
    try { clearPendingConsent(window.localStorage); } catch { /* storage blocked */ }
    if (error || !data?.redirect_url) { setMessage('Could not finish. Start again from your agent.'); return; }
    window.location.assign(data.redirect_url);
  };

  if (!details) return <p style={{ fontSize: 14, color: C.inkSoft }}>{message || 'Loading…'}</p>;
  const name = details.client?.name || 'An AI agent';
  return (
    <>
      <p style={{ fontSize: 15, margin: '8px 0' }}><strong>{name}</strong> wants to use Survey as you.</p>
      <ul style={{ fontSize: 14, paddingLeft: 18, color: C.inkSoft, margin: '8px 0 16px' }}>
        {AGENT_RULES.map((rule) => <li key={rule} style={{ margin: '4px 0' }}>{rule}</li>)}
      </ul>
      <fieldset style={{ border: 0, padding: 0, margin: '0 0 12px', fontSize: 14 }}>
        <legend style={{ fontWeight: 600, marginBottom: 4 }}>What may it do?</legend>
        <label style={{ display: 'block', margin: '4px 0' }}>
          <input type="radio" name="agent-access" checked={!canWrite} onChange={() => setCanWrite(false)} /> Read only
        </label>
        <label style={{ display: 'block', margin: '4px 0' }}>
          <input type="radio" name="agent-access" checked={canWrite} onChange={() => setCanWrite(true)} /> Read and make changes
        </label>
      </fieldset>
      <p style={{ fontSize: 13, color: C.inkSoft }}>Only allow agents you started. You can remove it here at any time.</p>
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <button style={btn} disabled={busy} onClick={() => decide(true)}>Allow</button>
        <button style={plain} disabled={busy} onClick={() => decide(false)}>Deny</button>
      </div>
      {message && <p style={{ fontSize: 14 }}>{message}</p>}
    </>
  );
}

// Another Kal Voe app (Walkthru, Plot) signing the person in with their Survey
// account: one login for every app. These apps are listed in login_only_apps
// and the database refuses their tokens any Survey data, so there is nothing
// to choose: just confirm the app and the account, then go back to it.
export function AppSignIn({ authorizationId, app, email }) {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const decide = async (allow) => {
    setBusy(true);
    // Same human-only guard as an agent consent (begin_auth_change), so a token
    // an app holds can never let itself or anything else in.
    if (allow) {
      const { error: askError } = await supabase.rpc('begin_auth_change', { p_action: 'consent', p_target: String(app.clientId) });
      if (askError) { setBusy(false); setMessage(`Could not finish. Go back to ${app.name} and try again.`); return; }
    }
    const { data, error } = allow
      ? await supabase.auth.oauth.approveAuthorization(authorizationId, { skipBrowserRedirect: true })
      : await supabase.auth.oauth.denyAuthorization(authorizationId, { skipBrowserRedirect: true });
    setBusy(false);
    try { clearPendingConsent(window.localStorage); } catch { /* storage blocked */ }
    if (error || !data?.redirect_url) { setMessage(`Could not finish. Go back to ${app.name} and try again.`); return; }
    window.location.assign(data.redirect_url);
  };

  return (
    <div style={card}>
      <h2 style={{ marginTop: 0 }}>Sign in to {app.name}</h2>
      <p style={{ fontSize: 16, margin: '8px 0' }}>
        Continue to <strong>{app.name}</strong> as <strong>{email || 'you'}</strong>?
      </p>
      <p style={{ fontSize: 13, color: C.inkSoft, margin: '8px 0 16px' }}>
        One Kal Voe account works in every Kal Voe app. {app.name} learns your name and email. It cannot see or change anything in Survey.
      </p>
      <div style={{ display: 'flex', gap: 8 }}>
        <button style={btn} disabled={busy} onClick={() => decide(true)}>Continue</button>
        <button style={plain} disabled={busy} onClick={() => decide(false)}>Cancel</button>
      </div>
      {message && <p style={{ fontSize: 14 }}>{message}</p>}
    </div>
  );
}

// AgentID (AgentMail) sends the agent's own browser back here after it signs
// in to AgentID; the agent reads the code from the address and finishes on its
// side (see /auth.md). Nothing for the person to do.
function AgentIdCallback() {
  return (
    <div style={card}>
      <h2 style={{ marginTop: 0 }}>Agent sign-in received</h2>
      <p style={{ color: C.inkSoft }}>An AI agent is proving who it is to Survey. It reads what it needs from this page's address. You can close this tab.</p>
    </div>
  );
}

export default function AgentLinkPage() {
  if (typeof window !== 'undefined' && /^\/agentid\/callback(?:\/|$)/.test(window.location.pathname)) return <AgentIdCallback />;
  return <AgentLinkScreen />;
}

function AgentLinkScreen() {
  const auth = useContext(AuthContext) || {};
  const user = auth.user || null;
  const [consentId] = useState(consentIdFromUrl);
  const [code, setCode] = useState(codeFromUrl);
  const [request, setRequest] = useState(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [links, setLinks] = useState([]);
  const [grants, setGrants] = useState([]);
  const [activity, setActivity] = useState([]);
  const [changes, setChanges] = useState([]);
  const [undoing, setUndoing] = useState({});
  const [lastActive, setLastActive] = useState({});
  const [identities, setIdentities] = useState({});
  // Kal Voe apps that only sign people in ({ [clientId]: name }); null until known.
  const [loginOnly, setLoginOnly] = useState(null);
  // For a consent request: the Kal Voe app asking, if it is one (null until known).
  const [consentApp, setConsentApp] = useState(null);
  // Closed at first so the person reads why they're here before signing in.
  const [authOpen, setAuthOpen] = useState(false);

  // Keep the code or consent request through sign-up's email check or a
  // Google sign-in, which come back to the app's front page (see main.jsx).
  // Only one flow is kept: starting one drops the other's leftover.
  useEffect(() => {
    try {
      if (consentId) {
        if (!user) savePendingConsent(window.localStorage, consentId);
        clearPendingAgentCode(window.localStorage);
      } else if (code) {
        if (!user) savePendingAgentCode(window.localStorage, code);
        clearPendingConsent(window.localStorage);
      }
    } catch { /* storage blocked */ }
  }, [code, consentId, user]);

  const loadLinks = useCallback(async () => {
    if (!user) return;
    const { data } = await supabase.from('agent_links')
      .select('id, agent_name, status, token_expires_at, approved_at, scopes')
      .neq('status', 'revoked')
      .order('approved_at', { ascending: false });
    setLinks(data || []);
    // Fails quietly while the project's OAuth server is off.
    const grantResult = await supabase.auth.oauth.listGrants().catch(() => null);
    setGrants(Array.isArray(grantResult?.data) ? grantResult.data : []);
    const [{ data: log }, { data: seen }, { data: ids }, { data: undoable }] = await Promise.all([
      supabase.from('agent_activity').select('id, client_id, action, table_name, row_label, created_at')
        .order('created_at', { ascending: false }).limit(50),
      supabase.rpc('my_agent_last_active'),
      supabase.from('agent_identities').select('client_id, agentid_sub, agent_email, agent_name, owner_email, owner_human_verified'),
      // The recorded survey changes the person can take back (agent_change);
      // fails quietly to [] while the feature was never used. Undone rows drop off.
      supabase.from('agent_change').select('id, client_id, summary, created_at, undone_at')
        .is('undone_at', null).order('created_at', { ascending: false }).limit(50).then((r) => r, () => ({ data: [] })),
    ]);
    setIdentities(Object.fromEntries((ids || []).map((r) => [r.client_id, r])));
    setActivity(log || []);
    setChanges(undoable || []);
    setLastActive(Object.fromEntries((seen || []).map((r) => [r.client_id, r.last_active])));
  }, [user]);

  useEffect(() => { loadLinks(); }, [loadLinks]);

  useEffect(() => {
    if (!user) return undefined;
    let live = true;
    (async () => {
      const { data: apps } = await supabase.rpc('login_only_apps').then((r) => r, () => ({ data: [] }));
      const map = Object.fromEntries((apps || []).map((a) => [a.client_id, a.app_name]));
      let asking = false;
      if (consentId) {
        const { data } = await supabase.auth.oauth.getAuthorizationDetails(consentId).catch(() => ({ data: null }));
        const clientId = data?.client?.id;
        if (data && 'authorization_id' in data && clientId && map[clientId]) asking = { clientId, name: map[clientId] };
      }
      if (!live) return;
      setLoginOnly(map);
      setConsentApp(asking);
    })();
    return () => { live = false; };
  }, [user, consentId]);

  const review = async () => {
    if (code.length !== 8) { setMessage('The code has 8 letters and numbers.'); return; }
    setBusy(true);
    const { data, error } = await supabase.rpc('preview_agent_link', { p_user_code: code });
    setBusy(false);
    if (error || !data?.[0]) {
      setMessage('Could not find an active request for that code.');
      return;
    }
    setRequest(data[0]);
    setMessage('');
  };

  const approve = async (write) => {
    if (!request) return;
    setBusy(true);
    const { data, error } = await supabase.rpc('approve_agent_link', {
      p_user_code: code,
      p_write: write,
      p_allowed_apps: request.requested_apps,
    });
    setBusy(false);
    if (error) setMessage('Could not check that code. Try again.');
    else if (!data) setMessage('That code is wrong, used, or more than 10 minutes old. Ask the agent for a new one.');
    else {
      setMessage(`Done. "${data}" can now access the approved apps. Remove it below at any time.`);
      setCode('');
      setRequest(null);
      try { clearPendingAgentCode(window.localStorage); } catch { /* storage blocked */ }
      loadLinks();
    }
  };

  const revoke = async (id) => {
    await supabase.rpc('revoke_agent_link', { p_id: id });
    loadLinks();
  };

  const revokeGrant = async (clientId) => {
    await supabase.auth.oauth.revokeGrant({ clientId });
    loadLinks();
  };

  // Take back one change an agent made. survey-undo reverses it on the person's
  // own token (their action, so no connector flag) and marks the row undone.
  const undoChange = async (id) => {
    setUndoing((u) => ({ ...u, [id]: true }));
    const { data, error } = await supabase.functions.invoke('survey-undo', { body: { change_id: id } });
    if (error || !data?.ok) {
      setUndoing((u) => ({ ...u, [id]: false }));
      setMessage(error ? 'Could not undo that change. Try again.' : 'That change could not be undone — you may no longer have edit access to the document.');
      return;
    }
    // Drop it from the list; the reversal is in the document's history now.
    setChanges((rows) => rows.filter((r) => r.id !== id));
  };

  // Until sign-in is known, show neither form: a consent return must not
  // flash the code form with a leftover code in it.
  if (auth.loading) return <div style={card}><p style={{ margin: 0, color: C.inkSoft }}>Loading…</p></div>;

  if (!user) {
    return (
      <div style={card}>
        <h2 style={{ marginTop: 0 }}>Sign in or create a free account</h2>
        <p style={{ margin: '8px 0 16px', color: C.inkSoft }}>
          {consentId ? `A Kal Voe app or an AI agent asked to use your ${SUITE_ACCOUNT_NAME}.` : 'An AI agent asked to use Survey for you.'} The account is yours: it uses your email, starts on the free plan, and only you can pay or change it.
          {consentId ? ' After you sign in, you\'ll see which one is asking and choose.'
            : code ? ` After you sign in, you can review the request for code ${code}.` : ''}
        </p>
        <button style={btn} onClick={() => setAuthOpen(true)}>Sign in or sign up</button>
        <AuthModal isOpen={authOpen} onClose={() => setAuthOpen(false)} initialMode="signup" />
      </div>
    );
  }

  if (loginOnly === null || (consentId && consentApp === null)) {
    return <div style={card}><p style={{ margin: 0, color: C.inkSoft }}>Loading…</p></div>;
  }
  if (consentId && consentApp) {
    return <AppSignIn authorizationId={consentId} app={consentApp} email={user.email} />;
  }

  const agents = [
    ...grants.filter((g) => !loginOnly[g.client?.id]).map((g) => ({
      key: `g:${g.client?.id}`, name: g.client?.name || 'AI agent', remove: () => revokeGrant(g.client?.id),
      note: [
        identityNote(identities[g.client?.id]),
        g.granted_at && `allowed ${when(g.granted_at)}`,
        lastActive[g.client?.id] && `last active ${when(lastActive[g.client?.id])}`,
      ].filter(Boolean).join(', '),
    })),
    ...links.map((l) => ({ key: `l:${l.id}`, name: l.agent_name, remove: () => revoke(l.id), note: l.approved_at ? `allowed ${when(l.approved_at)}, ${l.scopes?.includes('write') ? 'read and write' : 'read only'}` : 'pending' })),
  ];
  // An agent let in by a code signs its work as `sat:<its link>`.
  const agentName = (clientId) => grants.find((g) => g.client?.id === clientId)?.client?.name
    || links.find((l) => `sat:${l.id}` === clientId)?.agent_name || 'Removed agent';

  return (
    <div style={card}>
      <h2 style={{ marginTop: 0 }}>Let an AI agent access your apps</h2>
      {consentId && user ? (
        <Consent authorizationId={consentId} />
      ) : (
        <>
          <p style={{ fontSize: 14, margin: '8px 0 16px', color: C.inkSoft }}>Type the code your agent showed you. Choose read access, or allow workspace changes if the agent requested them. Access lasts until you remove it (at most 30 days without being used). Only enter codes from agents you started.</p>
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              aria-label="Agent code"
              value={code}
              disabled={busy}
              onChange={(e) => {
                setCode(normalizeAgentCode(e.target.value));
                setRequest(null);
                setMessage('');
              }}
              placeholder="ABCD2345"
              style={{ flex: 1, minWidth: 0, padding: 10, fontSize: 18, letterSpacing: 2, borderRadius: 8, border: `1px solid ${C.ruleStrong}`, background: C.bg, color: C.ink }}
            />
            <button style={btn} disabled={busy} onClick={review}>Review request</button>
          </div>
          {request && (
            <div style={{ marginTop: 16 }}>
              <p style={{ fontSize: 14, margin: '0 0 12px' }}>{request.agent_name} requests access to {request.requested_apps.map((app) => AGENT_APP_LABELS[app]).join(', ')}.</p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <button style={btn} disabled={busy} onClick={() => approve(false)}>Allow reading</button>
                {request.requested_write && (
                  <button style={plain} disabled={busy} onClick={() => approve(true)}>Allow workspace changes</button>
                )}
              </div>
            </div>
          )}
          {message && <p role="status" style={{ fontSize: 14, margin: '12px 0 0' }}>{message}</p>}
        </>
      )}
      {agents.length > 0 && (
        <>
          <h3 style={{ fontSize: 15, marginTop: 24 }}>Agents with access</h3>
          {agents.map((a) => (
            <div key={a.key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 14, padding: '6px 0' }}>
              <span>{a.name}{a.note && <span style={{ display: 'block', fontSize: 12, color: C.inkSoft }}>{a.note}</span>}</span>
              <button style={ghost} onClick={a.remove}>Remove</button>
            </div>
          ))}
        </>
      )}
      {changes.length > 0 && (
        <>
          <h3 style={{ fontSize: 15, marginTop: 24 }}>Changes you can undo</h3>
          <ul style={{ listStyle: 'none', padding: 0, margin: 0, fontSize: 13 }}>
            {changes.map((r) => (
              <li key={r.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: '6px 0', borderTop: `1px solid ${C.rule}` }}>
                <span>
                  {r.summary || 'A change'}
                  <span style={{ display: 'block', fontSize: 12, color: C.inkSoft }}>{agentName(r.client_id)} · {when(r.created_at)}</span>
                </span>
                <button style={undoBtn} disabled={undoing[r.id]} onClick={() => undoChange(r.id)}><BusyLabel busy={undoing[r.id]} doing="Undoing…">Undo</BusyLabel></button>
              </li>
            ))}
          </ul>
        </>
      )}
      {(agents.length > 0 || activity.length > 0) && (
        <>
          <h3 style={{ fontSize: 15, marginTop: 24 }}>What agents changed</h3>
          {activity.length === 0 ? (
            <p style={{ fontSize: 13, color: C.inkSoft }}>Nothing yet. Changes an agent makes show here for 90 days.</p>
          ) : (
            <ul style={{ listStyle: 'none', padding: 0, margin: 0, fontSize: 13 }}>
              {activity.map((r) => (
                <li key={r.id} style={{ padding: '4px 0', borderTop: `1px solid ${C.rule}` }}>
                  <span style={{ color: C.inkSoft }}>{when(r.created_at)}</span> · <strong>{agentName(r.client_id)}</strong> {describeActivity(r)}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <p style={{ marginTop: 24 }}><a href={buildAppDestination()} style={{ color: C.gold }}>Back to Survey</a></p>
    </div>
  );
}
