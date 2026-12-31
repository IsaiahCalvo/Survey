/* KAL-31 — Phase D: Invite accept landing page.
 *
 * Renders the six branches required by the locked spec when a user opens
 * `/invite/:token`:
 *   1. valid          → "Open document" CTA; signed-in user already had access.
 *   2. accepted       → success, optional "Viewer (upgrade required)" banner.
 *   3. expired        → expired card.
 *   4. revoked        → revoked card.
 *   5. already_accepted → "You already have access" card.
 *   6. wrong_account  → "Switch account" card with sign-out CTA.
 *   7. invalid        → "Invite link looks invalid" card.
 *
 * Sign-in/sign-up gating: if the visitor is unauthenticated we show a
 * "Sign in to accept" card with a button that flips into the normal login
 * flow. We carry the token through localStorage so the user lands back on
 * the same invite after auth.
 *
 * Token resolution: document, project, and template invites all share the
 * /invite/<token> URL space. We try the document accept first; only a hard
 * 'invalid' falls through to project, then template (see acceptAnyInvite).
 */
import { useContext, useEffect, useState } from 'react';
import { AuthContext } from '../contexts/AuthContext';
import { acceptDocumentInvite } from '../services/documentInviteService';
import { acceptProjectInvite } from '../services/projectInviteService';
import { acceptTemplateInvite } from '../services/templateInviteService';
import { supabase } from '../supabaseClient';
import { buildAppDestination, withUpgradeHint } from '../utils/accountPlatform';
import { PENDING_INVITE_KEY as PENDING_KEY } from '../utils/pendingInvite';
import { C } from '../uiPalette';
import { SUITE_ACCOUNT_NAME } from '../suite/suiteName.js';
import FinishAccountCard from './FinishAccountCard';
import { needsAccountFinish } from './finishAccount';
import { failureReason } from '../utils/failureWords.js';
import useLoadAgainWhenBack from '../hooks/useLoadAgainWhenBack.js';
import './lonePage.css';



function getTokenFromPath() {
  if (typeof window === 'undefined') return null;
  const m = window.location.pathname.match(/\/invite\/([^/?#]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}

// A Plot job's invite links here with ?app=plot: the apps share one sign-in,
// and this page is where invites are accepted. Kept per token through the sign-in round trip, which drops the
// query.
const PLOT_INVITE_STORE = 'survey.invite.fromPlot.v1';
function inviteFromPlot(token) {
  if (typeof window === 'undefined' || !token) return false;
  try {
    if (new URLSearchParams(window.location.search).get('app') === 'plot') {
      window.localStorage.setItem(PLOT_INVITE_STORE, token);
      return true;
    }
    return window.localStorage.getItem(PLOT_INVITE_STORE) === token;
  } catch (_e) {
    return false;
  }
}

// The same for a Project shared from Walkthru: what the link opens is
// Walkthru, not Survey.
const WALKTHRU_INVITE_STORE = 'survey.invite.fromWalkthru.v1';
function inviteFromWalkthru(token) {
  if (typeof window === 'undefined' || !token) return false;
  try {
    if (new URLSearchParams(window.location.search).get('app') === 'walkthru') {
      window.localStorage.setItem(WALKTHRU_INVITE_STORE, token);
      return true;
    }
    return window.localStorage.getItem(WALKTHRU_INVITE_STORE) === token;
  } catch (_e) {
    return false;
  }
}

function goHome() {
  if (typeof window !== 'undefined') {
    try { window.localStorage.removeItem(PENDING_KEY); } catch (_e) { /* ignore */ }
    window.location.assign(buildAppDestination());
  }
}

/* Resolve a token across all three invite kinds. Document, project, and
 * template invites share the /invite/<token> URL space, so we try document
 * first (the common case), and only on a hard 'invalid' fall through to
 * project, then template. Any non-invalid status (expired, revoked,
 * wrong_account, …) is a definitive answer for that kind — stop there. */
async function acceptAnyInvite(token) {
  const doc = await acceptDocumentInvite(token);
  if (doc.status !== 'invalid') return { ...doc, kind: 'document' };
  const proj = await acceptProjectInvite(token);
  if (proj.status !== 'invalid') return { ...proj, kind: 'project' };
  const tpl = await acceptTemplateInvite(token);
  if (tpl.status !== 'invalid') return { ...tpl, kind: 'template' };
  return { ...doc, status: 'invalid', kind: 'document' };
}

// What the invite is for, by its own name, on the card's top line. Readable
// only once accepted; a name that can't be read is left out.
const NAMED_IN = { document: ['documents', 'documentId'], project: ['projects', 'projectId'], template: ['templates', 'templateId'] };
async function readInvitedName(result) {
  const [table, key] = NAMED_IN[result?.kind] || [];
  if (!table || !result[key]) return '';
  try {
    const { data } = await supabase.from(table).select('name').eq('id', result[key]).maybeSingle();
    return data?.name?.trim() || '';
  } catch (_e) {
    return '';
  }
}

const roleWord = (role) => {
  const word = String(role || 'viewer').toLowerCase();
  return word.charAt(0).toUpperCase() + word.slice(1);
};

export default function InviteAcceptPage() {
  const auth = useContext(AuthContext) || {};
  const user = auth.user?.is_anonymous ? null : auth.user;
  const authPending = auth.loading || auth.restoringStoredSession;
  const [token] = useState(getTokenFromPath);
  const [fromPlot] = useState(() => inviteFromPlot(token));
  const [fromWalkthru] = useState(() => !fromPlot && inviteFromWalkthru(token));
  const [phase, setPhase] = useState('loading'); // loading | needs-auth | result
  const [result, setResult] = useState(null); // { status, effectiveRole, intendedRole, upgradeRequired, documentId }
  const [invitedName, setInvitedName] = useState('');
  const [attempt, setAttempt] = useState(0);
  // Joined from an invite email: no name or password yet (finishAccount.js).
  const [finished, setFinished] = useState(false);
  const showFinish = phase === 'result' && !finished && needsAccountFinish(user)
    && (result?.status === 'accepted' || result?.status === 'already_accepted');

  // Persist token for round-trip through sign-in/sign-up.
  useEffect(() => {
    if (!token) return;
    try { window.localStorage.setItem(PENDING_KEY, token); } catch (_e) { /* ignore */ }
  }, [token]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!token) {
        setPhase('result');
        setResult({ status: 'invalid' });
        return;
      }
      // A cached user may appear before Supabase can use that session.
      // Wait for auth to settle before showing sign-in or calling an RPC.
      if (authPending) return;
      if (!user) {
        setResult(null);
        setPhase('needs-auth');
        return;
      }
      setPhase('loading');
      try {
        const r = await acceptAnyInvite(token);
        if (cancelled) return;
        setResult(r);
        setPhase('result');
        // The server never answered: the invite may be fine, so keep its token
        // and offer another try.
        if (r.status === 'failed') return;
        // Any answer ends the sign-in round trip; a kept token would send the
        // app back here after every later sign-in.
        try { window.localStorage.removeItem(PENDING_KEY); } catch (_e) { /* ignore */ }
      } catch (err) {
        if (cancelled) return;
        console.error('[KAL-31] InviteAcceptPage error:', err);
        setResult({ status: 'failed', error: err });
        setPhase('result');
      }
    })();
    return () => { cancelled = true; };
  }, [token, authPending, user?.id, attempt]);
  useLoadAgainWhenBack(result?.status === 'failed', () => setAttempt((n) => n + 1));

  const accepted = result?.status === 'accepted' || result?.status === 'already_accepted';
  useEffect(() => {
    if (!accepted) return undefined;
    let cancelled = false;
    void readInvitedName(result).then((name) => { if (!cancelled) setInvitedName(name); });
    return () => { cancelled = true; };
  }, [accepted, result]);

  const heading = (() => {
    if (phase === 'loading') return 'Checking invite…';
    if (phase === 'needs-auth') return 'Sign in to accept this invite';
    if (!result) return 'Invite';
    switch (result.status) {
      case 'accepted': return result.upgradeRequired ? 'Welcome. You have view access' : 'Welcome!';
      case 'already_accepted': return 'You already accepted this invite';
      case 'wrong_account': return 'Wrong account';
      case 'expired': return 'This invite has expired';
      case 'revoked': return 'This invite was revoked';
      case 'failed': return 'We couldn’t check your invite';
      case 'invalid':
      default: return 'Invite link looks invalid';
    }
  })();

  // Which kind of thing the token resolved to — names the noun in the copy
  // and decides what "Open" does. Defaults to 'document' pre-resolution.
  const kindNoun = result?.kind || 'document';

  const what = `this ${fromPlot && kindNoun === 'project' ? 'Plot job' : kindNoun}`;

  const description = (() => {
    if (phase === 'loading') return 'Validating your invite. One moment…';
    if (phase === 'needs-auth') return `Sign in or create a free ${SUITE_ACCOUNT_NAME} to accept this invite.`;
    if (!result) return '';
    switch (result.status) {
      case 'accepted':
        // A Plot job's invite always keeps the Open Plot step: it is what
        // makes the job show up (#2364). The upgrade note sits under it.
        if (fromPlot && kindNoun === 'project') {
          const plotStep = `Open Plot on your computer and sign in with ${user?.email || 'this email'}: the job shows on Plot's Projects page.`;
          if (result.upgradeRequired) return `You have Viewer access to this Plot job for now. ${plotStep}`;
          return `You now have ${(result.effectiveRole || 'viewer')} access to ${what}. ${plotStep}`;
        }
        if (result.upgradeRequired) {
          return withUpgradeHint(`You have Viewer access to ${what} for now.`, `Upgrade to Pro or higher to unlock ${roleWord(result.intendedRole || 'editor')} access.`);
        }
        return `You now have ${(result.effectiveRole || 'viewer')} access to this ${kindNoun}.`;
      case 'already_accepted':
        if (fromPlot && kindNoun === 'project') {
          return `Your access is still active. Open Plot on your computer and sign in with ${user?.email || 'this email'} to see the job.`;
        }
        return `Your access to ${what} is still active.`;
      case 'wrong_account':
        return 'This invite was sent to a different email address. Sign out and sign back in with the invited email to accept.';
      case 'expired':
        return 'This invite expired. Ask the owner to send a new one.';
      case 'revoked':
        return 'The owner revoked this invite before you accepted it. Ask them for a new one if you need access.';
      case 'failed':
        return failureReason(result.error);
      case 'invalid':
      default:
        return 'We couldn\'t find that invite. The link may be mistyped or the invite was deleted.';
    }
  })();

  const accent = (() => {
    if (!result) return C.gold;
    if (result.status === 'accepted') return C.good;
    if (result.status === 'wrong_account' || result.status === 'expired' || result.status === 'revoked' || result.status === 'invalid') return C.danger;
    return C.gold;
  })();

  const openTarget = () => {
    if (fromPlot && kindNoun === 'project') {
      window.location.assign(`https://plot.kalvoe.com/${result?.projectId ? `?project=${encodeURIComponent(result.projectId)}` : ''}`);
      return;
    }
    if (fromWalkthru && kindNoun === 'project') {
      window.location.assign(`https://walkthru.kalvoe.com/${result?.projectId ? `?project=${encodeURIComponent(result.projectId)}` : ''}`);
      return;
    }
    if (kindNoun === 'document' && result?.documentId) {
      window.location.assign(buildAppDestination({ params: { docId: result.documentId } }));
    } else if (kindNoun === 'project' && result?.projectId) {
      window.location.assign(buildAppDestination({ params: { project: result.projectId } }));
    } else {
      goHome();
    }
  };

  const openLabel = fromPlot && kindNoun === 'project' ? 'Open Plot' : fromWalkthru && kindNoun === 'project' ? 'Open Walkthru' : kindNoun === 'document' ? 'Open document'
    : kindNoun === 'project' ? 'Open project' : 'Go to Survey';

  const switchAccount = async () => {
    try { await supabase.auth.signOut({ scope: 'local' }); } catch (_e) { /* ignore */ }
    if (typeof window !== 'undefined') window.location.reload();
  };

  // Most people who open an invite signed out have no account yet.
  const signUp = () => {
    if (typeof window !== 'undefined') {
      window.location.assign(buildAppDestination({ params: { signup: '1', invite: token || '' } }));
    }
  };

  const signIn = () => {
    // Bounce to root with `?signIn=1`; AuthContext will pop the login UI.
    // If the app doesn't honor that query, simply reload so the AuthProvider
    // re-evaluates and the standard sign-in surface shows.
    if (typeof window !== 'undefined') {
      window.location.assign(buildAppDestination({ params: { signIn: '1', invite: token || '' } }));
    }
  };

  return (
    <div
      data-kal31-invite-page="true"
      style={{
        position: 'fixed', inset: 0, background: C.bg, color: C.ink,
        fontFamily: 'var(--font-ui)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: '24px',
      }}
    >
      <div
        style={{
          width: 460, maxWidth: '94vw', background: C.card,
          border: `1px solid ${C.rule}`, borderRadius: 'var(--radius-dialog)',
          boxShadow: 'var(--shadow-dialog)', overflow: 'hidden',
        }}
        data-kal31-status={result?.status || phase}
      >
        <div style={{ padding: '20px 22px 14px', borderBottom: `1px solid ${C.rule}`, display: 'flex', alignItems: 'center', gap: 12 }}>
          <span style={{ width: 4, height: 32, background: accent, borderRadius: 2, flex: 'none' }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 11, letterSpacing: 0, color: C.muted, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{fromPlot ? 'Plot' : fromWalkthru ? 'Walkthru' : 'Survey'} · Invite{invitedName ? ` · ${invitedName}` : ''}</div>
            <div style={{ fontSize: 18, fontWeight: 700, letterSpacing: '-0.015em', marginTop: 4 }}>{heading}</div>
          </div>
        </div>

        <div style={{ padding: '18px 22px 22px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ color: C.inkSoft, fontSize: 13, lineHeight: 1.5 }}>{description}</div>

          {result?.status === 'accepted' && result.upgradeRequired && (
            <div style={{ background: 'var(--accent-soft)', border: `1px solid ${C.gold}`, borderRadius: 8, padding: '10px 12px', color: C.gold, fontSize: 13, lineHeight: 1.45 }}>
              {`Your ${roleWord(result.intendedRole || 'editor')} role is saved and turns on when your plan includes it.`}
            </div>
          )}

          {showFinish && (
            <FinishAccountCard
              user={user}
              updatePassword={auth.updatePassword}
              updateProfile={auth.updateProfile}
              onDone={() => setFinished(true)}
              accent={accent}
              skip={<button type="button" onClick={openTarget} style={btnGhost()}>Skip for now</button>}
            />
          )}

          {!showFinish && (
          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 4, flexWrap: 'wrap' }}>
            {phase === 'needs-auth' && (
              <>
                <button onClick={signIn} style={btnGhost()}>Sign in</button>
                <button onClick={signUp} style={btnPrimary(accent)}>Create free account</button>
              </>
            )}
            {phase === 'result' && fromPlot && !accepted && result?.status !== 'wrong_account' && result?.status !== 'failed' && (
              <span style={{ color: C.muted, fontSize: 12 }}>You can close this tab.</span>
            )}
            {phase === 'result' && fromPlot && result?.status === 'wrong_account' && (
              <button onClick={switchAccount} style={btnPrimary(accent)}>Sign out and switch</button>
            )}
            {phase === 'result' && result?.status === 'failed' && (
              <button onClick={() => setAttempt((n) => n + 1)} style={btnPrimary(C.gold)}>Try again</button>
            )}
            {phase === 'result' && !fromPlot && (
              <>
                {!(fromWalkthru && accepted) && <button onClick={goHome} style={btnGhost()}>Back to Survey</button>}
                {result?.status === 'accepted' && (
                  <button onClick={openTarget} style={btnPrimary(accent)}>{openLabel}</button>
                )}
                {result?.status === 'already_accepted' && (
                  <button onClick={openTarget} style={btnPrimary(accent)}>{openLabel}</button>
                )}
                {result?.status === 'wrong_account' && (
                  <button onClick={switchAccount} style={btnPrimary(accent)}>Sign out and switch</button>
                )}
              </>
            )}
            {phase === 'result' && fromPlot && accepted && (
              <button onClick={openTarget} style={btnPrimary(accent)}>{openLabel}</button>
            )}
            {phase === 'loading' && (
              <span style={{ color: C.muted, fontSize: 12 }}>Loading…</span>
            )}
          </div>
          )}
        </div>
      </div>
    </div>
  );
}

function btnPrimary(color) {
  return {
    background: color, color: 'var(--accent-text)', border: 0, borderRadius: 6,
    padding: '6px 14px', height: 32, fontSize: 13, fontWeight: 600, cursor: 'pointer',
    fontFamily: 'inherit',
  };
}

function btnGhost() {
  return {
    background: 'transparent', color: C.ink, border: `1px solid ${C.ruleStrong}`,
    borderRadius: 6, padding: '6px 12px', height: 32, fontSize: 13, fontWeight: 600,
    cursor: 'pointer', fontFamily: 'inherit',
  };
}
