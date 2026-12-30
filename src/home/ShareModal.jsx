/* Survey Hub — Share / Invite popup (KAL-31).
 *
 * Locked product spec (see KAL-31 Linear comment 2026-05-21 17:00 + doc 9164fae3):
 *   - Roles are exactly Viewer | Editor | Owner. Default is Viewer.
 *   - One role selector controls BOTH the link role and the email role
 *     (per "Final locked permission preferences"). The displayed sentence
 *     explicitly names the effective role: "The first person to open this link
 *     joins as <role>".
 *   - Only owners may create invites.
 *   - Free-tier users cannot create invite emails or invite links — block before
 *     send with a clear upgrade prompt.
 *   - Invite link/email creation hits the backend (`document_invites` table +
 *     `kal31_*` RPCs from migration 20260521000100). Real Resend email delivery
 *     is wired in Phase C.
 *   - kind='project' and kind='template' route to project_invites /
 *     template_invites and their kal31_* RPCs (migration 20260701120000) —
 *     same token shape, same /invite/<token> URL space, same tier gate.
 *
 * UI structure is preserved from the approved design — do not redesign.
 */
import { withUpgradeHint } from '../utils/accountPlatform.js';
import SeePlansLink from './SeePlansLink.jsx';
import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useDialogExit } from '../hooks/useMenuExit.js';
import { useWalkthruPlan } from '../hooks/useWalkthruPlan.js';
import { AuthContext } from '../contexts/AuthContext';
import { createDocumentInvite, buildInviteUrl, resendDocumentInvite } from '../services/documentInviteService';
import { createProjectInvite, resendProjectInvite } from '../services/projectInviteService';
import { createTemplateInvite, resendTemplateInvite } from '../services/templateInviteService';
import { badInviteEmailsText, mergeRetryResult, ownInviteEmailText, splitInviteEmails, summarizeInviteSend } from './inviteSendSummary';
import InviteSendNotice from './InviteSendNotice';
import { grantRememberedDocumentTemplates } from '../services/sharedTemplates.js';
import { supabase } from '../supabaseClient';
import { copyTextToClipboard } from '../utils/clipboard';
import { Icon } from './HubShell';
import Spinner from '../components/Spinner';
import useModalFocusTrap from './useModalFocusTrap';
import useVisibleViewportBox from './useVisibleViewportBox';
import { C } from '../uiPalette';
import { useTooltip } from '../components/Tooltip';
import ValueSelect from '../components/ValueSelect.jsx';
import { isFeatureOn } from '../featureFlags.js';
import { freeInviteNote, roleNamesHighToLow } from '../utils/collaboratorRoles.js';
import { cleanInviteMessage, INVITE_MESSAGE_MAX } from './accessRows.js';

// A phone's keyboard has no Shift+Enter, so the hint stays off touch screens.
const hasKeyboard = () => !(typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse), (hover: none)')?.matches);


const KIND_LABEL = { document: 'document', project: 'project', template: 'template' };

// Commenter only where the Nightly flag is on (collaboratorRoles.js).
const roleOptionsNow = () => roleNamesHighToLow().slice().reverse();

const PAID_TIERS = new Set(['pro', 'enterprise', 'developer']);

export default function ShareModal({
  open,
  onClose,
  kind = 'project',
  name = '',
  item = null,
}) {
  const tip = useTooltip();
  // #2407: the dialog fades out when it closes, whether its caller unmounts it or `open` turns false.
  const scrimRef = useRef(null);
  useDialogExit(scrimRef, open);
  // Tolerant of missing provider — direct context read so tests/standalone
  // renders don't throw the way `useAuth` does.
  const auth = useContext(AuthContext) || {};
  const currentUser = auth?.user || null;
  const tier = (auth?.tier || auth?.plan || 'free').toLowerCase();
  const walkthruPlan = useWalkthruPlan(kind === 'project' ? currentUser?.id : null, tier);
  const canInvite = PAID_TIERS.has(tier) || walkthruPlan;

  // Locked spec: single role selector, default Viewer.
  const [role, setRole] = useState('Viewer');
  const [emails, setEmails] = useState('');
  // Share dialog extras (Nightly flag share-extras): the inviter's own words
  // on the invite email, as in Drawboard's Add people.
  const [extrasOn] = useState(() => isFeatureOn('share-extras'));
  const [message, setMessage] = useState('');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [activeInvite, setActiveInvite] = useState(null); // last link-invite for share-link display
  // inviteFix: the last email send that needs a follow-up ([{ email, result }]),
  // drawn by InviteSendNotice with words from inviteSendSummary.js.
  const [sendEntries, setSendEntries] = useState(null);
  const dialogRef = useRef(null);
  const closeRef = useRef(null);
  const bodyRef = useRef(null);
  // Polish round 6: with the keyboard up, the dialog centres in (and is capped
  // to) the part of the screen still visible, its body scrolls, and Send stays
  // on screen. null at rest: the plain full-window centring.
  const visibleBox = useVisibleViewportBox();
  useEffect(() => {
    const body = bodyRef.current;
    const field = typeof document === 'undefined' ? null : document.activeElement;
    if (!visibleBox || !body || !field || !body.contains(field)) return;
    const r = field.getBoundingClientRect();
    const b = body.getBoundingClientRect();
    if (r.bottom > b.bottom) body.scrollTop += r.bottom - b.bottom + 8;
    else if (r.top < b.top) body.scrollTop -= b.top - r.top + 8;
  }, [visibleBox]);

  useEffect(() => {
    if (!open) {
      setRole('Viewer');
      setEmails('');
      setMessage('');
      setError('');
      setSuccess('');
      setActiveInvite(null);
      setSendEntries(null);
      setCopied(false);
      setBusy(false);
    }
  }, [open]);

  useModalFocusTrap({
    active: open,
    containerRef: dialogRef,
    initialFocusRef: closeRef,
    onClose,
  });

  const noun = KIND_LABEL[kind] || 'item';
  const targetId = useMemo(() => {
    if (!item) return null;
    return item.id || item.document_id || item.documentId || null;
  }, [item]);

  // Route the invite mint to the right backend by kind. All three share the
  // same token shape, RPC contract, and /invite/<token> URL space.
  const mintInvite = (email) => {
    const common = {
      role: role.toLowerCase(),
      email,
      currentUser,
      inviterName: currentUser?.user_metadata?.full_name || currentUser?.email || null,
      // Only email invites carry the message; a link invite has no email.
      ...(email && extrasOn ? { message: cleanInviteMessage(message) } : null),
    };
    if (kind === 'project') {
      return createProjectInvite({ projectId: targetId, projectName: name || '', ...common });
    }
    if (kind === 'template') {
      return createTemplateInvite({ templateId: targetId, templateName: name || '', ...common });
    }
    return createDocumentInvite({ documentId: targetId, documentName: name || '', ...common });
  };

  // Try again for an invite whose email did not send: an ordinary (idempotent)
  // retry of the same invite, never a forced extra copy.
  const retryInviteEmail = (invite) => {
    const inviterName = currentUser?.user_metadata?.full_name || currentUser?.email || null;
    // The note typed with the invite goes with the retry too (it stays in the
    // box until every email sends).
    const note = extrasOn ? cleanInviteMessage(message) : '';
    if (kind === 'project') return resendProjectInvite(invite.id, { projectName: name || '', inviterName, message: note });
    if (kind === 'template') return resendTemplateInvite(invite.id, { templateName: name || '', inviterName, message: note });
    return resendDocumentInvite(invite.id, { documentName: name || '', inviterName, message: note });
  };

  // Honest placeholder until a real token is minted — never show a fake URL
  // that differs from what "Copy link" actually copies.
  const linkText = activeInvite
    ? buildInviteUrl(activeInvite)
    : 'No link yet';

  if (!open) return null;

  const blockedReason = !canInvite
    ? withUpgradeHint('Free plan accounts cannot create invite links.', 'Upgrade to Pro or higher to share.')
    : (!targetId
        ? `This share dialog needs a target ${noun} id. Select the ${noun} and share from there.`
        : '');

  // A link is used up by the first person who joins; each Copy link makes a new one.
  const explicitLinkText = `The first person to open this link joins as ${role.toLowerCase()}. Copy a new link for each person.`;
  const freeNote = freeInviteNote(role);
  const inviteLinkText = explicitLinkText + freeNote;

  const copyLink = async () => {
    setError(''); setSuccess('');
    if (blockedReason) { setError(blockedReason); return; }
    setBusy(true);
    const res = await mintInvite(null); // link-only
    setBusy(false);
    if (!res.success) { setError(res.error || 'Could not create invite link.'); return; }
    setActiveInvite(res.invite);
    const url = buildInviteUrl(res.invite);
    const copyResult = await copyTextToClipboard(url, { surface: `${kind}_share_link` });
    if (!copyResult.ok) {
      setError('Invite link created, but Survey could not copy it. Select the link and copy it manually.');
      return;
    }
    setCopied(true);
    setSuccess(`Link copied. ${inviteLinkText}`);
    setTimeout(() => setCopied(false), 1800);
  };

  const sendInvite = async () => {
    setError(''); setSuccess('');
    if (blockedReason) { setError(blockedReason); return; }
    const { emails: list, bad } = splitInviteEmails(emails);
    const notEmails = badInviteEmailsText(bad);
    if (notEmails) { setError(notEmails); return; }
    if (!list.length) { setError('Enter at least one valid email.'); return; }
    const own = ownInviteEmailText(list, currentUser?.email);
    if (own) { setError(own); return; }
    setSendEntries(null);
    setBusy(true);
    const results = await Promise.all(list.map((addr) => mintInvite(addr)));
    setBusy(false);
    // Owner 2026-10-07: people a document is shared with get its survey
    // templates. Existing accounts are members now, so give them the
    // templates this device saw the document use (fire-and-forget; the open
    // document grants the rest the next time its owner opens it).
    if (kind === 'document' && results.some((r) => r.success || r.accessGranted)) {
      void grantRememberedDocumentTemplates({ client: supabase, documentId: targetId, user: currentUser });
    }
    showSendOutcome(list.map((email, i) => ({ email, result: results[i] })));
  };

  // Drawboard: Shift+Enter sends the invite; Enter alone still starts a line.
  const sendOnShiftEnter = (e) => {
    if (e.key !== 'Enter' || !e.shiftKey || e.nativeEvent?.isComposing) return;
    e.preventDefault();
    if (!busy && emails.trim() && !blockedReason) sendInvite();
  };

  const showSendOutcome = (entries) => {
    const summary = summarizeInviteSend(entries, { roleLabel: role });
    if (summary.tone === 'success') {
      setSendEntries(null);
      setSuccess(summary.message);
      setEmails('');
      setMessage('');
    } else {
      setSendEntries(entries);
    }
  };

  const retrySend = async () => {
    if (!sendEntries) return;
    const summary = summarizeInviteSend(sendEntries);
    const retryEmails = new Set(summary.items.filter((i) => i.canRetry).map((i) => i.email));
    setError(''); setSuccess('');
    setBusy(true);
    const next = await Promise.all(sendEntries.map(async (entry) => {
      if (!retryEmails.has(entry.email) || !entry.result?.invite?.id) return entry;
      let retry;
      try { retry = await retryInviteEmail(entry.result.invite); } catch (err) { retry = { success: false, error: err?.message || String(err) }; }
      return mergeRetryResult(entry, retry);
    }));
    setBusy(false);
    showSendOutcome(next);
  };

  const copyFailedInviteLink = async (item) => {
    const copyResult = await copyTextToClipboard(buildInviteUrl(item.invite), { surface: `${kind}_share_unsent_invite_link` });
    if (!copyResult.ok) {
      setError('Survey could not copy the invite link. Try again.');
      return false;
    }
    setError('');
    return true;
  };

  const fieldLabel = { fontSize: 11, letterSpacing: 0, color: C.muted, fontWeight: 600, marginBottom: 8, userSelect: 'none' };

  return (
    <div
      ref={scrimRef}
      onClick={onClose}
      style={{
        position: 'fixed', inset: 0, background: C.scrim,
        ...(visibleBox ? { bottom: 'auto', top: visibleBox.top, height: visibleBox.height } : null),
        display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1300,
        fontFamily: 'var(--font-ui)',
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={`Share ${noun}`}
        data-modal-focus-layer="true"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        style={{ width: 440, maxWidth: '92vw', maxHeight: 'calc(100% - 16px)', display: 'flex', flexDirection: 'column', background: C.card, border: `1px solid ${C.rule}`, borderRadius: 'var(--radius-dialog)', boxShadow: 'var(--shadow-dialog)', color: C.ink, overflow: 'hidden' }}
      >
        {/* Header */}
        <div style={{ padding: '16px 18px 14px', borderBottom: `1px solid ${C.rule}`, display: 'flex', alignItems: 'center', gap: 12, flex: 'none' }}>
          <div className="dialog-heading" style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 11, letterSpacing: 0, color: C.muted, fontWeight: 600 }}>Share {noun}</div>
            <div style={{ fontSize: 17, fontWeight: 700, letterSpacing: '-0.015em', marginTop: 4, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{name || 'Untitled'}</div>
          </div>
          <button ref={closeRef} onClick={onClose} aria-label="Close" {...tip('Close')} className="hub-icon-btn"><Icon name="close" size={13} /></button>
        </div>

        {/* Single role selector — applies to both link and email per locked spec. */}
        <div style={{ padding: '14px 18px 0', display: 'flex', alignItems: 'center', gap: 12, flex: 'none' }}>
          <div style={fieldLabel}>Permission</div>
          <div style={{ marginBottom: 8 }}>
            <ValueSelect
              label="Permission"
              value={role}
              onChange={setRole}
              options={roleOptionsNow().map((r) => ({ value: r, label: r }))}
              size="sm"
              width="104px"
            />
          </div>
        </div>

        {/* Body */}
        <div ref={bodyRef} style={{ padding: '4px 18px 16px', display: 'flex', flexDirection: 'column', gap: 18, flex: '0 1 auto', minHeight: 0, overflowY: 'auto' }}>
          <div>
            <div style={fieldLabel}>Invite link</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 82px', gap: 6 }}>
              {/* A block with a 28px line, not a flex box: text-overflow only
                  works on a block's own line, so the hint used to be cut
                  mid-letter on a phone instead of ending in an ellipsis. */}
              <div style={{ minWidth: 0, boxSizing: 'border-box', background: C.deep, border: `1px solid ${C.rule}`, borderRadius: 6, padding: '0 11px', height: 30, lineHeight: '28px', fontSize: 12, color: activeInvite ? C.inkSoft : C.muted, fontFamily: activeInvite ? 'var(--font-mono)' : 'inherit', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{linkText}</div>
              <button onClick={copyLink} disabled={busy || !!blockedReason} className="hub-btn share-dialog-touch-pad">{copied ? 'Copied' : 'Copy link'}</button>
            </div>
            <div style={{ fontSize: 11, color: C.muted, marginTop: 8, lineHeight: 1.4 }}>{inviteLinkText}</div>
          </div>

          <div>
            <div style={fieldLabel}>Invite by email</div>
            <textarea
              value={emails}
              onChange={(e) => setEmails(e.target.value)}
              onKeyDown={extrasOn ? sendOnShiftEnter : undefined}
              placeholder="name@example.com, name@example.com"
              rows={3}
              style={{ width: '100%', background: C.deep, border: `1px solid ${C.ruleStrong}`, borderRadius: 6, padding: '9px 11px', fontSize: 13, fontFamily: 'inherit', color: C.ink, resize: 'vertical', outline: 'none', minHeight: 72, lineHeight: 1.45, boxSizing: 'border-box' }}
            />
            <div style={{ fontSize: 11, color: C.muted, marginTop: 8, lineHeight: 1.4 }}>Separate addresses with commas. New users get an invite link; existing users get a direct-access link as {role.toLowerCase()}.</div>
          </div>

          {extrasOn && (
            <div data-share-message="">
              <div style={{ ...fieldLabel, display: 'flex', justifyContent: 'space-between' }}>
                <span>Message (optional)</span>
                <span style={{ fontWeight: 400 }}>{message.length}/{INVITE_MESSAGE_MAX}</span>
              </div>
              <textarea
                value={message}
                onChange={(e) => setMessage(e.target.value.slice(0, INVITE_MESSAGE_MAX))}
                onKeyDown={sendOnShiftEnter}
                maxLength={INVITE_MESSAGE_MAX}
                aria-label="Message"
                data-testid="share-message"
                placeholder="Add a note to the invite email"
                rows={2}
                style={{ width: '100%', background: C.deep, border: `1px solid ${C.ruleStrong}`, borderRadius: 6, padding: '9px 11px', fontSize: 13, fontFamily: 'inherit', color: C.ink, resize: 'vertical', outline: 'none', minHeight: 52, lineHeight: 1.45, boxSizing: 'border-box' }}
              />
              <div style={{ fontSize: 11, color: C.muted, marginTop: 8, lineHeight: 1.4 }}>Shows in the email as a note from you.{hasKeyboard() ? ' Shift+Enter sends.' : ''}</div>
            </div>
          )}

          {/* One line is kept for the message, so the window does not grow and
              shift under the pointer as it comes. */}
          <div data-share-notice="" style={{ minHeight: 35, display: 'flex', flexDirection: 'column', gap: 18 }}>
            {blockedReason && (
              <div style={{ background: 'var(--alert-danger-bg)', border: 'var(--alert-danger-border)', borderRadius: 'var(--alert-radius)', padding: '8px 10px', color: C.ink, fontSize: 12 }}>
                {blockedReason}{!canInvite && <SeePlansLink />}
              </div>
            )}
            {error && !blockedReason && (
              <div style={{ background: 'var(--alert-danger-bg)', border: 'var(--alert-danger-border)', borderRadius: 'var(--alert-radius)', padding: '8px 10px', color: C.ink, fontSize: 12 }}>
                {error}
              </div>
            )}
            {sendEntries && !blockedReason && (
              <InviteSendNotice
                summary={summarizeInviteSend(sendEntries, { roleLabel: role })}
                busy={busy}
                onCopyLink={copyFailedInviteLink}
                onRetry={retrySend}
              />
            )}
            {success && (
              <div style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 6, padding: '8px 10px', color: 'var(--success-text)', fontSize: 12 }}>
                {success}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div data-on-ground="" style={{ padding: '12px 16px', borderTop: `1px solid ${C.rule}`, background: C.deep, display: 'flex', gap: 8, justifyContent: 'flex-end', alignItems: 'center', flex: 'none' }}>
          <button onClick={onClose} className="hub-btn share-dialog-touch-pad">Cancel</button>
          <button
            disabled={busy || !emails.trim() || !!blockedReason}
            onClick={sendInvite}
            className="hub-btn hub-btn--primary share-dialog-touch-pad"
          >
            {/* UX (KAL-73): sending an invite is a network round-trip well over
                500ms, so it takes the shared button loading treatment — 14px ring
                on the left, label in its present-participle form, stays disabled. */}
            {busy && <Spinner size={14} color="var(--accent-text)" trackColor="var(--accent-text-track)" />}
            {busy ? 'Sending invite…' : `Send ${role.toLowerCase()} invite`}
          </button>
        </div>
      </div>
    </div>
  );
}
