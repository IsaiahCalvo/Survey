/* KAL-31 Phase E — Manage Access modal (live behavior).
 *
 * Loads real collaborators + pending invites for a document, lets the owner
 * change a role, remove a collaborator, revoke a pending invite, or resend a
 * pending invite. Persists via documentAnnotationService + documentInviteService
 * and best-effort fires permission-changed / access-removed emails through
 * the Resend-backed `send-email` function.
 *
 * Locked spec (Linear comment 2026-05-21 16:59):
 *   - Only owners see / use this UI; the underlying RLS also enforces it.
 *   - Last owner cannot be demoted or removed — surfaced as inline error.
 *   - Pending invites show with `Pending` badge; revoke + resend available.
 *   - Active share links are listed grouped (link-only invites with no
 *     target_email).
 */
import { Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { latePanel } from '../utils/lateWindow.js';
import { AuthContext } from '../contexts/AuthContext';
import ShareModal from './ShareModal';
import { useFocusTrap } from '../hooks/useFocusTrap';
import {
  getDocumentCollaborators,
  updateCollaboratorRole,
  removeDocumentCollaborator,
  getDocumentOwnerProfile,
} from '../services/documentAnnotationService';
import {
  listDocumentInvites,
  revokeDocumentInvite,
  resendDocumentInvite,
  buildInviteUrl,
} from '../services/documentInviteService';
import { getProjectCollaborators, listProjectPeopleNames } from '../services/projectInviteService';
import {
  sendPermissionChangedEmail,
  sendAccessRemovedEmail,
} from '../services/shareEmailService';
import { copyTextToClipboard } from '../utils/clipboard';
import { grantRememberedDocumentTemplates } from '../services/sharedTemplates.js';
import { supabase } from '../supabaseClient';
import { accessInviteRows, memberIdentity, withOwnerRow, sortAccessMembers, openedLabel, projectAccessRows } from './accessRows';
import AccessSortSelect from './AccessSortSelect.jsx';
import MotionPresence from '../components/MotionPresence.jsx';
import { presenceInitials } from '../components/presenceIdentity.js';
import { USER_INITIALS_INK, userColorFill } from '../utils/userColors.js';
import { Icon } from './HubShell';
import { C } from '../uiPalette';
import { useTooltip } from '../components/Tooltip';
import DismissBarrier from '../components/DismissBarrier';
import MenuRows from '../components/MenuRows.jsx';
import { menuAtButton, menuRowHeight, menuCardWidth } from '../utils/menuItems.js';
import { isFeatureOn } from '../featureFlags.js';
import { roleNamesHighToLow } from '../utils/collaboratorRoles.js';
import { failureWords } from '../utils/failureWords.js';
import useLoadAgainWhenBack from '../hooks/useLoadAgainWhenBack.js';

// Invite dates read like the rest of the dialog ("Opened Nov 16"), not a
// lowercase "created 11/17/2026". The year only when it isn't this one: the
// status column is narrow, and "Created Nov 17, 2026" was cut off.
const shortDate = (value) => {
  const date = new Date(value);
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) });
};

// Guest links (Nightly) load only when an owner opens this with the flag on.
const GuestLinksSection = latePanel(() => import('../guest/GuestLinksSection.jsx'), 'the list of guest links');


// Commenter only where the Nightly flag is on (collaboratorRoles.js).
const ROLES_NOW = () => roleNamesHighToLow();
const MONO_FONT = '"JetBrains Mono", "SF Mono", ui-monospace, Menlo, monospace';

/* Avatar colours for collaborators: each person's own pastel from their user
   id (utils/userColors.js, owner 2026-10-07), the one palette ManageTeamModal,
   ProjectsFolderTree, the account button and the viewer use, so one person
   wears one colour everywhere - an owner too (no gold: gold means selected).
   These colours are identity, never state. A pending invite stays grey:
   nobody is active on it yet. */
const colorFor = (seed) => userColorFill(seed);

function roleLabel(role) {
  const r = String(role || '').toLowerCase();
  return r.charAt(0).toUpperCase() + r.slice(1);
}

/* The one app-wide initials rule (presenceIdentity.js): an email gives its
   first and last name part ("dana.smith@…" -> "DS"), not just "D". */
function initialsOf(name) {
  return String(name || '').trim() ? presenceInitials(name) : '-';
}

function labelForKind(kind) {
  if (kind === 'template') return 'Template access';
  if (kind === 'document') return 'Document access';
  return 'Access';
}

/* One person (or invite, or link) in the access list. Design review
   2026-10-27: Share and Manage team listed the same people two ways (a role
   drop-down, a Status column and a Remove button per row here; plain text and
   a More menu there), and here emails broke mid-word ("e2e-viewer@example.co /
   m") and the owner's row showed a dead Remove. Both now share Manage team's
   row: the name and email on one line each (cut with an ellipsis, the full
   text in the chip), the role as a word, and every action in the row's More
   menu (the shared action menu, components/MenuRows.jsx). */
function AccessRow({ rowProps, pending = false, avatar, primary, secondary, role, status, tip, menuOpen, onMenu, onCloseMenu, menuItems, you = false }) {
  // The menu is fixed to the window at the More button, so the scrolling list
  // never clips it.
  const [at, setAt] = useState(null);
  const rows = menuItems.filter(Boolean).length + (menuItems.some((it) => it?.danger) ? 1 : 0);
  const line = { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', lineHeight: 1.3 };
  return (
    <div {...rowProps} className="access-grid" style={{ position: 'relative', display: 'grid', gap: 14, alignItems: 'center', padding: '8px 10px', borderRadius: 6, minHeight: 50, boxSizing: 'border-box', ...(pending ? { background: 'var(--surface-2)' } : null) }}>
      <div data-user-avatar="" style={{ position: 'relative', width: 30, height: 30, borderRadius: '50%', background: avatar.background, color: avatar.color, display: 'grid', placeItems: 'center', fontSize: 11, fontWeight: 600, flex: 'none' }}>
        {avatar.text}
        {/* Share extras: you are here now, so your own row wears the online dot. */}
        {you ? <span data-online-dot="" aria-hidden="true" style={{ position: 'absolute', right: -1, bottom: -1, width: 9, height: 9, borderRadius: '50%', background: 'var(--success-text)', boxShadow: '0 0 0 2px var(--surface-1)' }} /> : null}
      </div>
      <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <div {...tip(primary)} style={{ ...line, fontSize: 13, fontWeight: 600 }}>{primary}{you ? <span data-you="" style={{ fontWeight: 400, color: C.muted }}> (you)</span> : null}</div>
        {/* Mono only for a link (it reads character by character); an email
            or a date is ordinary text, like the email rows below it. */}
        {secondary ? <div {...tip(secondary)} style={{ ...line, ...(/^https?:/.test(secondary) ? { fontFamily: MONO_FONT, fontSize: 11 } : { fontSize: 12 }), color: C.muted }}>{secondary}</div> : null}
      </div>
      <div style={{ ...line, fontSize: 12, color: C.inkSoft }}>{role}</div>
      <div style={{ ...line, fontSize: 12, fontWeight: 600 }}>{status}</div>
      <button type="button" aria-haspopup="menu" aria-expanded={menuOpen} aria-label="More" {...tip('More')} onClick={(e) => { e.stopPropagation(); setAt(menuAtButton(e.currentTarget.getBoundingClientRect(), { width: menuCardWidth(), height: rows * menuRowHeight() + 16, viewport: { width: window.innerWidth, height: window.innerHeight } })); onMenu(); }} className="hub-icon-btn dialog-close-touch-pad" style={{ justifySelf: 'end' }}>
        <Icon name="more" size={14} />
      </button>
      {menuOpen && at && (
        <div role="menu" aria-label={`${primary} actions`} data-access-menu-surface="true" className="hub-menu" onClick={(e) => e.stopPropagation()} style={{ left: at.left, top: at.top, zIndex: 1400, width: menuCardWidth() }}>
          <MenuRows items={menuItems} tip={tip} tipSide="left" onClose={onCloseMenu} />
        </div>
      )}
    </div>
  );
}

const NO_VIA = Object.freeze([]);
const NO_LIST = { documentId: null, members: [], invites: [], ownerProfile: null, activity: null };

export default function AccessManagementModal({ open, onClose, kind = 'document', item = null, user = null }) {
  const tip = useTooltip();
  const auth = useContext(AuthContext) || {};
  const currentUser = auth?.user || user || null;

  const documentId = useMemo(() => {
    if (!item) return null;
    return item.id || item.document_id || item.documentId || null;
  }, [item]);

  const [inviteOpen, setInviteOpen] = useState(false);
  // The real collaborator and invite rows, and whose they are. The dialog
  // stays mounted between opens, so a list loaded for another document is
  // never shown: this one shows "Loading" until its own rows come in.
  const [list, setList] = useState(NO_LIST);
  const fresh = list.documentId != null && list.documentId === documentId;
  const members = fresh ? list.members : NO_LIST.members;
  const invites = fresh ? list.invites : NO_LIST.invites;
  const ownerProfile = fresh ? list.ownerProfile : null;
  const activity = fresh ? list.activity : null;
  // r5b #8: people who reach this document through its project.
  const viaProject = fresh ? (list.viaProject || NO_VIA) : NO_VIA;
  // Share dialog extras (Nightly flag share-extras): the owner always listed
  // first, "(you)" on your row, sort by Role / Name / Activity.
  const [extrasOn] = useState(() => isFeatureOn('share-extras'));
  const [sortKey, setSortKey] = useState('role');
  const [loading, setLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [linksOpen, setLinksOpen] = useState(false);
  // The row whose More menu is open ('m:<id>', 'i:<id>' or 'l:<id>').
  const [openMenu, setOpenMenu] = useState(null);
  const cardRef = useRef(null);
  const [guestLinksOn] = useState(() => isFeatureOn('guest-links'));
  const [guestLinkCount, setGuestLinkCount] = useState(0);

  // Accessibility (KAL-66): the shared modal primitive — Tab stays inside the
  // dialog, Escape closes it, focus moves in on open and returns to the opener
  // on close. The nested ShareModal (Invite) registers on the same open-dialog
  // stack (src/hooks/modalStack.js), so while it is open Tab and Escape belong
  // to it and this dialog waits underneath.
  // Escape first closes an open row menu, then the dialog.
  // avoidTextFields: on a phone the Sort list is a native select, and opening
  // the window with it focused drew a ring nobody asked for.
  useFocusTrap(cardRef, Boolean(open), { avoidTextFields: true, onEscape: () => (openMenu ? setOpenMenu(null) : onClose?.()) });

  const refresh = useCallback(async () => {
    if (!documentId) { setList(NO_LIST); return; }
    setLoading(true);
    setError('');
    try {
      const projectId = kind === 'document' ? (item?.project_id || null) : null;
      const [colRes, invRes, owner, opens, projectTeam, projectPeople, projectRow] = await Promise.all([
        getDocumentCollaborators(documentId),
        listDocumentInvites(documentId),
        getDocumentOwnerProfile(documentId).catch(() => null),
        extrasOn
          ? Promise.resolve(supabase.rpc('get_document_member_activity', { doc_id: documentId })).catch(() => null)
          : null,
        projectId ? getProjectCollaborators(projectId).catch(() => null) : null,
        projectId ? listProjectPeopleNames([projectId]) : null,
        projectId
          ? Promise.resolve(supabase.from('projects').select('name').eq('id', projectId).maybeSingle()).catch(() => null)
          : null,
      ]);
      // The two lists answer with an error, they never throw: without this a
      // read that failed showed as "No collaborators yet".
      const unread = colRes?.error || invRes?.error;
      if (unread) throw unread;
      setLoadFailed('');
      const docMembers = Array.isArray(colRes?.data) ? colRes.data : [];
      setList({
        documentId,
        members: docMembers,
        viaProject: projectId ? projectAccessRows({
          team: projectTeam?.data,
          people: projectPeople,
          projectName: projectRow?.data?.name || '',
          exclude: [...docMembers.map((m) => m.user_id), item?.user_id, owner?.user_id],
        }) : NO_VIA,
        invites: Array.isArray(invRes?.data) ? invRes.data : [],
        ownerProfile: owner || null,
        activity: Array.isArray(opens?.data)
          ? new Map(opens.data.map((r) => [r.user_id, r.last_opened_at]))
          : null,
      });
    } catch (err) {
      console.error('[KAL-31] AccessManagementModal load failed:', err);
      setLoadFailed(failureWords('Could not load who has access', err));
    } finally {
      setLoading(false);
    }
  }, [documentId, extrasOn, kind, item?.project_id, item?.user_id]);

  useEffect(() => {
    if (!open) return;
    setStatus(''); setError(''); setLoadFailed('');
    refresh();
  }, [open, refresh]);
  useLoadAgainWhenBack(open && Boolean(loadFailed), refresh);

  // Opened again while it is still fading out, the dialog keeps its parts, so
  // guest links would go on showing the old list. A new key loads them again.
  const [timesClosed, setTimesClosed] = useState(0);
  useEffect(() => { if (!open) setTimesClosed((n) => n + 1); }, [open]);

  const ownerCount = members.filter((m) => String(m.role).toLowerCase() === 'owner').length;
  const isOwner = Boolean(currentUser?.id) && (item?.user_id === currentUser.id
    || members.some((m) => m.user_id === currentUser.id && String(m.role).toLowerCase() === 'owner'));
  const documentName = item?.name || item?.title || 'Untitled';
  const inviterName = currentUser?.user_metadata?.full_name || currentUser?.email || 'An owner';

  const handleRoleChange = async (member, newRole) => {
    setError(''); setStatus('');
    const oldRole = String(member.role || '').toLowerCase();
    const next = String(newRole || '').toLowerCase();
    if (oldRole === next) return;

    if (oldRole === 'owner' && next !== 'owner' && ownerCount <= 1) {
      setError('You cannot demote the last owner. Promote another collaborator first.');
      return;
    }
    setBusy(true);
    const res = await updateCollaboratorRole(documentId, member.user_id, next);
    setBusy(false);
    if (!res?.success) {
      setError(failureWords('Could not update role.', res?.error));
      return;
    }
    setStatus(`Updated ${member.email || 'collaborator'} to ${roleLabel(next)}.`);
    // Their survey template role follows (editor edits, viewer uses only);
    // the templates this device saw the document use. Fire-and-forget.
    void grantRememberedDocumentTemplates({ client: supabase, documentId, user: currentUser });

    // Email best-effort.
    if (member.email) {
      sendPermissionChangedEmail({
        email: member.email,
        documentName,
        changedByName: inviterName,
        newRole: roleLabel(next),
        oldRole: roleLabel(oldRole),
        documentId,
      }).catch(() => {});
    }
    refresh();
  };

  const handleRemove = async (member) => {
    setError(''); setStatus('');
    if (String(member.role).toLowerCase() === 'owner' && ownerCount <= 1) {
      setError('You cannot remove the last owner. Promote another collaborator first.');
      return;
    }
    setBusy(true);
    const res = await removeDocumentCollaborator(documentId, member.user_id);
    setBusy(false);
    if (!res?.success) {
      setError(failureWords('Could not remove collaborator.', res?.error));
      return;
    }
    setStatus(`Removed ${member.email || 'collaborator'}.`);
    // #2000: the template access this drawing gave them goes too (the
    // database also does this on its own when the row is deleted).
    void grantRememberedDocumentTemplates({ client: supabase, documentId, user: currentUser });
    if (member.email) {
      sendAccessRemovedEmail({
        email: member.email,
        documentName,
        removedByName: inviterName,
      }).catch(() => {});
    }
    refresh();
  };

  const handleRevoke = async (invite) => {
    setError(''); setStatus('');
    setBusy(true);
    const res = await revokeDocumentInvite(invite.id);
    setBusy(false);
    if (!res?.success) {
      setError(res?.error || 'Could not revoke invite.');
      return;
    }
    setStatus('Invite revoked.');
    refresh();
  };

  const handleResend = async (invite) => {
    setError(''); setStatus('');
    setBusy(true);
    const res = await resendDocumentInvite(invite.id, {
      documentName,
      inviterName,
      forceNewDelivery: true,
    });
    setBusy(false);
    if (!res?.success) {
      setError(res?.error || 'Could not resend invite.');
      return;
    }
    setStatus(`Invite to ${invite.target_email || 'recipient'} resent.`);
    refresh();
  };

  if (!open) {
    return <><MotionPresence open={false} /></>;
  }

  // One person, one row: an email invite for someone who is already an active
  // member (e.g. their invite email failed after access was granted) is not
  // listed again as Pending with Resend. See accessRows.js.
  const { links: activeLinks, emails: emailPending } = accessInviteRows(invites, members);
  const showGuestLinks = guestLinksOn && kind === 'document' && Boolean(documentId) && isOwner;
  const linkCount = activeLinks.length + (showGuestLinks ? guestLinkCount : 0);
  const docOwnerId = item?.user_id || ownerProfile?.user_id || null;
  const identOf = (m) => memberIdentity(m, { owner: ownerProfile, currentUser });
  const shownMembers = extrasOn && fresh
    ? sortAccessMembers(withOwnerRow(members, { ownerId: docOwnerId, ownerProfile, currentUser }), sortKey, {
      ownerId: docOwnerId,
      nameOf: (m) => identOf(m).primary,
      activity,
    })
    : members;
  const peopleCount = shownMembers.length + viaProject.length;

  const dialog = (
      <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: C.scrim, display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1300, fontFamily: 'var(--font-ui)' }}>
        <div ref={cardRef} role="dialog" aria-modal="true" aria-label={`${labelForKind(kind)}: ${documentName}`} onClick={(e) => e.stopPropagation()} style={{ width: 620, maxWidth: '94vw', background: C.card, border: `1px solid ${C.rule}`, borderRadius: 'var(--radius-dialog)', boxShadow: 'var(--shadow-dialog)', color: C.ink, overflow: 'hidden', display: 'flex', flexDirection: 'column', maxHeight: '88vh' }}>
          <div style={{ padding: '16px 18px 14px', borderBottom: `1px solid ${C.rule}`, display: 'flex', alignItems: 'center', gap: 12 }}>
            <div className="dialog-heading" style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 11, letterSpacing: 0, color: C.muted, fontWeight: 600 }}>{labelForKind(kind)}</div>
              <div style={{ fontSize: 17, fontWeight: 700, letterSpacing: '-0.015em', marginTop: 4, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{documentName}</div>
            </div>
            <button onClick={() => setInviteOpen(true)} data-kal31-invite-btn="true" className="hub-btn hub-btn--primary dialog-touch-pad">Invite</button>
            <button onClick={onClose} aria-label="Close" {...tip('Close')} className="hub-icon-btn"><Icon name="close" size={13} /></button>
          </div>

          {extrasOn && (
            <div data-access-sort="" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '8px 18px', borderBottom: `1px solid ${C.rule}` }}>
              <span style={{ fontSize: 12, fontWeight: 600 }}>People{fresh ? ` (${peopleCount})` : ''}</span>
              <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: C.muted }}>
                Sort by
                <AccessSortSelect value={sortKey} onChange={setSortKey} />
              </span>
            </div>
          )}

          <div className="access-grid access-grid--head" style={{ display: 'grid', gap: 14, alignItems: 'center', padding: '8px 18px 6px', borderBottom: `1px solid ${C.rule}`, fontSize: 11, letterSpacing: 0, color: C.muted, fontWeight: 600 }}>
            <span />
            <span>Users</span>
            <span>Role</span>
            <span>{extrasOn ? 'Last opened' : 'Status'}</span>
            <span />
          </div>

          <DismissBarrier active={openMenu != null} insideSelector="[data-access-menu-surface='true']" onDismiss={() => setOpenMenu(null)} />
          <div className="slim-scroll access-list" style={{ flex: 1, overflowY: 'auto', overflowX: 'hidden', padding: '6px 8px 12px', display: 'flex', flexDirection: 'column', gap: 2 }}>
            {/* Only before this document's rows first arrive: a refresh (on
                reopen, or after a change) keeps the rows where they are. */}
            {loadFailed ? (
              <div role="alert" className="list-load-error" style={{ padding: '10px 12px', color: C.muted, fontSize: 12 }}>
                {loadFailed}
                <button type="button" className="hub-btn dialog-touch-pad" disabled={loading} onClick={refresh}>Try again</button>
              </div>
            ) : null}
            {loading && !fresh && !loadFailed && <div style={{ padding: '20px 12px', color: C.muted, fontSize: 12 }}>Loading collaborators…</div>}

            {fresh && shownMembers.length === 0 && viaProject.length === 0 && emailPending.length === 0 && activeLinks.length === 0 && (
              <div style={{ padding: '20px 12px', color: C.muted, fontSize: 12 }}>No collaborators yet. Use Invite to add one.</div>
            )}

            {/* Active collaborators. */}
            {shownMembers.map((m) => {
              const rl = String(m.role || '').toLowerCase();
              const ident = identOf(m);
              const you = extrasOn && Boolean(currentUser?.id) && m.user_id === currentUser.id;
              const isLastOwner = rl === 'owner' && ownerCount <= 1;
              const menuKey = `m:${m.id || m.user_id}`;
              const email = m.email || m.user?.email || ident.secondary || (ident.primary.includes('@') ? ident.primary : '');
              return (
                <AccessRow
                  key={m.id || `${m.user_id}-${m.document_id}`}
                  rowProps={{ 'data-kal31-row': 'member', 'data-kal31-role': rl, ...(extrasOn ? { 'data-access-user': m.user_id || '' } : null) }}
                  you={you}
                  avatar={{ text: initialsOf(ident.primary), background: colorFor(m.user_id || m.user?.email || m.email), color: USER_INITIALS_INK }}
                  primary={ident.primary}
                  secondary={ident.secondary}
                  role={roleLabel(rl)}
                  status={extrasOn
                    ? <span data-access-opened="" style={{ color: 'var(--text-2)', fontWeight: 400 }}>{openedLabel(activity?.get(m.user_id))}</span>
                    : <span style={{ color: 'var(--text-2)' }}>{m.status === 'active' ? 'Active' : roleLabel(m.status || 'Active')}</span>}
                  tip={tip}
                  menuOpen={openMenu === menuKey}
                  onMenu={() => setOpenMenu(openMenu === menuKey ? null : menuKey)}
                  onCloseMenu={() => setOpenMenu(null)}
                  // The last owner can't lose the role or be removed; the rows
                  // say why instead of doing nothing (the old Remove button sat
                  // greyed out with no reason).
                  menuItems={[
                    // Share extras: the document's own owner keeps it whatever
                    // their row says, so their row offers only Copy email.
                    ...(extrasOn && docOwnerId && m.user_id === docOwnerId ? [] : ROLES_NOW()).filter((role) => role.toLowerCase() !== rl).map((role) => ({
                      label: `Make ${role.toLowerCase()}`,
                      disabled: busy,
                      reason: isLastOwner ? 'At least one owner must remain' : null,
                      onClick: () => handleRoleChange(m, role),
                    })),
                    { label: 'Copy email', disabled: !email, onClick: async () => {
                      const result = await copyTextToClipboard(email, { surface: 'document_access_member_email' });
                      if (result.ok) { setError(''); setStatus('Email copied.'); }
                      else { setStatus(''); setError('Survey could not copy this email.'); }
                    } },
                    (extrasOn && docOwnerId && m.user_id === docOwnerId) ? null
                      : { label: 'Remove access', danger: true, disabled: busy, reason: isLastOwner ? 'At least one owner must remain' : null, onClick: () => handleRemove(m) },
                  ]}
                />
              );
            })}

            {/* r5b #8: access through the project. Their role is changed on the
                project's team, so the row only says where it comes from. */}
            {viaProject.map((m) => {
              const ident = identOf(m);
              const menuKey = `p:${m.user_id}`;
              return (
                <AccessRow
                  key={`via-${m.user_id}`}
                  rowProps={{ 'data-kal31-row': 'project-member', 'data-kal31-role': m.role, 'data-access-user': m.user_id }}
                  you={Boolean(currentUser?.id) && m.user_id === currentUser.id}
                  avatar={{ text: initialsOf(ident.primary), background: colorFor(m.user_id || m.email), color: USER_INITIALS_INK }}
                  primary={ident.primary}
                  secondary={ident.secondary}
                  role={roleLabel(m.role)}
                  status={<span data-access-via="" style={{ color: 'var(--text-2)', fontWeight: 400 }}>{m.projectName ? `Via ${m.projectName}` : 'Via the project'}</span>}
                  tip={tip}
                  menuOpen={openMenu === menuKey}
                  onMenu={() => setOpenMenu(openMenu === menuKey ? null : menuKey)}
                  onCloseMenu={() => setOpenMenu(null)}
                  menuItems={[
                    { label: 'Copy email', disabled: !m.email, onClick: async () => {
                      const result = await copyTextToClipboard(m.email, { surface: 'document_access_member_email' });
                      if (result.ok) { setError(''); setStatus('Email copied.'); }
                      else { setStatus(''); setError('Survey could not copy this email.'); }
                    } },
                  ]}
                />
              );
            })}

            {/* Pending email invites. */}
            {emailPending.map((inv) => (
              <AccessRow
                key={inv.id}
                pending
                rowProps={{ 'data-kal31-row': 'invite' }}
                avatar={{ text: initialsOf(inv.target_email), background: 'var(--text-3)', color: 'var(--accent-text)' }}
                primary={inv.target_email}
                secondary={`Expires ${shortDate(inv.expires_at)}`}
                role={roleLabel(inv.intended_role)}
                status={<span style={{ color: C.gold }}>Pending</span>}
                tip={tip}
                menuOpen={openMenu === `i:${inv.id}`}
                onMenu={() => setOpenMenu(openMenu === `i:${inv.id}` ? null : `i:${inv.id}`)}
                onCloseMenu={() => setOpenMenu(null)}
                menuItems={[
                  { label: 'Resend invite', disabled: busy, onClick: () => handleResend(inv) },
                  { label: 'Revoke invite', danger: true, disabled: busy, onClick: () => handleRevoke(inv) },
                ]}
              />
            ))}

            {/* Active link-only invites group. */}
            {activeLinks.length > 0 && (
              <div style={{ marginTop: 6, padding: '6px 0', borderTop: `1px dashed ${C.rule}` }}>
                <button
                  type="button"
                  className="hub-btn hub-btn--tertiary"
                  aria-expanded={linksOpen}
                  onClick={() => setLinksOpen((o) => !o)}
                  style={{ height: 'auto', padding: '8px 14px', width: '100%', justifyContent: 'flex-start' }}
                >
                  {/* The app's own chevron, not the text triangles ▸ ▾, which
                      drew in a different weight from every other disclosure.
                      The quiet-word button: its ink brightens under the pointer
                      (it had no hover or pressed look at all). */}
                  <Icon name={linksOpen ? 'chevronDown' : 'chevronRight'} size={12} color="currentColor" />
                  Active share links ({activeLinks.length})
                </button>
                {linksOpen && activeLinks.map((inv) => (
                  <AccessRow
                    key={inv.id}
                    rowProps={{ 'data-kal31-row': 'link' }}
                    avatar={{ text: 'L', background: 'var(--surface-3)', color: C.ink }}
                    primary="Link invite"
                    secondary={buildInviteUrl(inv)}
                    role={roleLabel(inv.intended_role)}
                    status={<span style={{ color: C.muted, fontWeight: 400 }}>Created {shortDate(inv.created_at)}</span>}
                    tip={tip}
                    menuOpen={openMenu === `l:${inv.id}`}
                    onMenu={() => setOpenMenu(openMenu === `l:${inv.id}` ? null : `l:${inv.id}`)}
                    onCloseMenu={() => setOpenMenu(null)}
                    menuItems={[
                      { label: 'Copy link', disabled: busy, onClick: async () => {
                        const result = await copyTextToClipboard(buildInviteUrl(inv), { surface: 'document_access_link' });
                        if (result.ok) { setError(''); setStatus('Link copied.'); }
                        else { setStatus(''); setError('Survey could not copy this share link.'); }
                      } },
                      { label: 'Revoke link', danger: true, disabled: busy, onClick: () => handleRevoke(inv) },
                    ]}
                  />
                ))}
              </div>
            )}

            {/* Guest links (Nightly): owners only; the server checks too. */}
            {showGuestLinks && (
              <Suspense fallback={null}>
                <GuestLinksSection key={timesClosed} client={supabase} documentId={documentId} onLiveCount={setGuestLinkCount} />
              </Suspense>
            )}
          </div>

          {(error || status) && (
            <div data-on-ground="" style={{ padding: '8px 18px', borderTop: `1px solid ${C.rule}`, background: C.deep }}>
              {error && <div style={{ color: C.dangerText, fontSize: 12 }}>{error}</div>}
              {status && !error && <div style={{ color: C.gold, fontSize: 12 }}>{status}</div>}
            </div>
          )}

          <div data-on-ground="" style={{ padding: '12px 16px', borderTop: `1px solid ${C.rule}`, background: C.deep, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 11, color: C.muted, letterSpacing: 0, fontWeight: 600 }}>
              {/* A count of none is left out. */}
              {fresh ? [
                `${peopleCount} member${peopleCount === 1 ? '' : 's'}`,
                emailPending.length ? `${emailPending.length} pending` : '',
                linkCount ? `${linkCount} share link${linkCount === 1 ? '' : 's'}` : '',
              ].filter(Boolean).join(' · ') : null}
            </span>
            <button onClick={onClose} className="hub-btn dialog-touch-pad">Done</button>
          </div>
        </div>
      </div>
  );

  return (
    <>
      <MotionPresence open>{dialog}</MotionPresence>
      <ShareModal
        open={inviteOpen}
        onClose={() => { setInviteOpen(false); refresh(); }}
        kind={kind}
        name={documentName}
        item={item}
      />
    </>
  );
}
