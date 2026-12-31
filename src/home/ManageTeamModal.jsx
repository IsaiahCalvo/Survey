/* Survey Hub — Manage Team modal + Invite / Activity sub-modals.
   Visual design is a faithful 1:1 port of the Claude Design prototype
   (survey-hub/manage-team.jsx — ManageTeam, InviteModal, ActivityModal).

   Behavior is REAL (2026-07-01): the member list loads live rows from
   `project_collaborators` (getProjectCollaborators), pending invites load
   from `project_invites` (listProjectInvites), the Invite sub-dialog mints
   real tokens + sends real emails through createProjectInvite (same path as
   ShareModal), and role-change / remove write through the collaborator
   helpers. Last-owner protection mirrors AccessManagementModal: the project
   creator counts as an owner and can never be demoted or removed here.

   Colors are literal hex (the hub palette) because this overlay renders
   outside the `.survey-hub` root, where the CSS variables are not in scope.
   Palette mapping from survey-hub/styles.css:
     --ink-800 #12151c  --ink-700 #181c24  --ink-500 #2a3140
     --ink-400 #3a4252  --ink-300 #5a6473  --ink-200 #8d96a6
     --bone-100 #f4f1ea --bone-200 #e8e2d4 --gold #d8a84e
*/
import SortArrow from './SortArrow.jsx';
import { withUpgradeHint } from '../utils/accountPlatform.js';
import SeePlansLink from './SeePlansLink.jsx';
import React from 'react';
import ClearSearch from '../components/ClearSearch.jsx';
import { presenceInitials } from '../components/presenceIdentity.js';
import { USER_INITIALS_INK, userColorFill } from '../utils/userColors.js';
import { Icon } from './HubShell';
import { AuthContext } from '../contexts/AuthContext';
import Spinner from '../components/Spinner';
import BusyLabel from '../components/BusyLabel';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useDialogGrow } from '../hooks/useDialogGrow.js';
import { useWalkthruPlan } from '../hooks/useWalkthruPlan.js';
import { checkboxProps } from '../utils/keyActivate';
import { keyboardControlProps } from '../utils/keyboardActivation.js';
import DismissBarrier from '../components/DismissBarrier';
import { searchBoxPasses } from '../components/dismissRules.js';
import MotionPresence from '../components/MotionPresence.jsx';
import { copyTextToClipboard } from '../utils/clipboard';
import { useVisibleProjectSelection } from './useVisibleProjectSelection.js';
import { visibleOpenInvites } from './accessRows';
import { badInviteEmailsText, mergeRetryResult, ownInviteEmailText, splitInviteEmails, summarizeInviteSend } from './inviteSendSummary';
import InviteSendNotice from './InviteSendNotice';
import useVisibleViewportBox from './useVisibleViewportBox';
import { C } from '../uiPalette';
import { useTooltip } from '../components/Tooltip';
import ValueSelect from '../components/ValueSelect.jsx';
import { listMemberProjectEdits } from '../services/memberActivity.js';
import { isFeatureOn } from '../featureFlags.js';
import { saveFile } from '../tools/browser.js';
import { COMMENTER_ROLE_FLAG, freeInviteNote, roleNamesHighToLow } from '../utils/collaboratorRoles.js';
import {
  INVITE_CSV_EXAMPLE, INVITE_NOTE_MAX, csvRoleSummary, parseInviteCsv, teamCsv, teamCsvFileName,
} from '../teamPlus/teamCsv.js';
import { menuAtButton, menuCardWidth, menuIconFor, menuRowHeight } from '../utils/menuItems.js';
import {
  createProjectInvite,
  listProjectInvites,
  revokeProjectInvite,
  resendProjectInvite,
  getProjectCollaborators,
  updateProjectCollaboratorRole,
  removeProjectCollaborator,
  buildInviteUrl,
} from '../services/projectInviteService';
import {
  sendPermissionChangedEmail,
  sendAccessRemovedEmail,
} from '../services/shareEmailService';
import { failureWords } from '../utils/failureWords.js';
import { textOfBytes } from '../utils/textOfBytes.js';
import useLoadAgainWhenBack from '../hooks/useLoadAgainWhenBack.js';

/* Hub palette — literal hex, see header note. */
const INK_800 = 'var(--surface-1)';
// UX 2026-09-22: these eight names are the shared palette's, aliased for the
// rules below rather than re-declared. See src/uiPalette.js.
const INK_700 = C.card;
const INK_500 = C.rule;
/* UX 2026-09-22 (tokens.css revision 4): borders here split by JOB. INK_500 is
   the subtle, decorative hairline — the modal edge, its header/footer rules,
   the row separators, the popup menus, everything a surface step already
   separates. INK_500_FIELD is the identifying edge, and only the controls the
   token file names may use it: the selects, the email textarea, the search
   field, the checkbox, and the buttons that have no resting fill of their own
   (Close, Copy link, All/None, the icon button). */
const INK_500_FIELD = C.ruleStrong;
const INK_200 = C.muted;
const BONE_100 = C.ink;
const BONE_200 = C.inkSoft;
const GOLD = C.gold;
const DANGER = C.danger;

// Commenter only where the Nightly flag is on (collaboratorRoles.js).
const ROLES_NOW = () => roleNamesHighToLow();
const ROLE_CHOICES_NOW = () => ROLES_NOW().slice().reverse().map((r) => ({ value: r, label: r }));
const ROLE_ORDER = { Owner: 0, Editor: 1, Commenter: 2, Viewer: 3 };
const PAID_TIERS = new Set(['pro', 'enterprise', 'developer']);

/* Every member's face is their own pastel from their user id
   (utils/userColors.js, owner 2026-10-07) with dark initials - the creator
   too, so a person looks the same here as in the viewer and the account
   button. A pending invite stays grey: nobody is active on it yet. */
const colorFor = (seed) => userColorFill(seed);

/* Two-letter initials from a display name — used for the avatar glyph so the
   circle shows real initials, never a raw user id. The one app-wide rule
   (presenceIdentity.js); "—" when there is no name at all. */
const initialsOf = (name) => (String(name || '').trim() ? presenceInitials(name) : '—');

const roleLabel = (role) => {
  const r = String(role || 'viewer').toLowerCase();
  return r.charAt(0).toUpperCase() + r.slice(1);
};

const MONO_FONT = '"JetBrains Mono", "SF Mono", ui-monospace, Menlo, monospace';

const activityTime = (ms) => new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const activityDate = (ms) => new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

const fmtDate = (iso) => (iso
  ? new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
  : '');

/* ============ Activity sub-modal ============ */
const ActivityModal = ({ member, projectId, onClose }) => {
  const tip = useTooltip();
  const [sortKey, setSortKey] = React.useState("edited");
  const [sortDir, setSortDir] = React.useState("desc");
  const [edits, setEdits] = React.useState(null); // null while loading
  const [loadError, setLoadError] = React.useState("");
  const [readAgain, setReadAgain] = React.useState(0);
  const cardRef = React.useRef(null);
  const memberUserId = member?.userId || null;

  React.useEffect(() => {
    if (!memberUserId) return undefined;
    let live = true;
    setEdits(null); setLoadError("");
    listMemberProjectEdits(projectId, memberUserId)
      .then((rows) => { if (live) setEdits(rows); })
      .catch((err) => {
        console.error('[ManageTeam] activity load failed:', err);
        if (live) { setEdits([]); setLoadError(failureWords('Survey could not load this activity', err)); }
      });
    return () => { live = false; };
  }, [projectId, memberUserId, readAgain]);

  // Accessibility (KAL-66): the shared modal primitive — Tab stays inside the
  // dialog, Escape closes it, and focus returns to whatever opened it.
  useFocusTrap(cardRef, Boolean(member), { onEscape: onClose });

  if (!member) return null;
  const arrow = (key) => <SortArrow on={sortKey === key} dir={sortDir} />;
  const click = (k) => {
    if (sortKey === k) setSortDir(d => d === "asc" ? "desc" : "asc");
    else { setSortKey(k); setSortDir(k === "file" ? "asc" : "desc"); }
  };
  const items = (edits || []).map((e) => ({ ...e, time: activityTime(e.at), date: activityDate(e.at) }));
  const sign = sortDir === "asc" ? 1 : -1;
  if (sortKey === "file") items.sort((a, b) => sign * a.file.localeCompare(b.file));
  else items.sort((a, b) => sign * (a.at - b.at));

  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "var(--overlay-scrim)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 120, fontFamily: "var(--font-ui)" }}>
      <div ref={cardRef} role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()} style={{ width: 520, background: INK_700, border: `1px solid ${INK_500}`, borderRadius: "var(--radius-dialog)", boxShadow: "var(--shadow-dialog)", color: BONE_100, overflow: "hidden", display: "flex", flexDirection: "column" }}>
        <div style={{ padding: "16px 18px 14px", borderBottom: `1px solid ${INK_500}`, display: "flex", alignItems: "center", gap: 12 }}>
          <span style={{ width: 3, height: 30, background: member.color, borderRadius: 2, flex: "none", marginRight: 10 }}></span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 11, letterSpacing: 0, color: INK_200, fontWeight: 600 }}>Activity</div>
            <div style={{ fontSize: 17, fontWeight: 700, letterSpacing: -0.015, marginTop: 4 }}>{member.name} · activity</div>
          </div>
          <button onClick={onClose} aria-label="Close" {...tip('Close')} className="hub-icon-btn"><Icon name="close" size={13} /></button>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 130px", gap: 14, padding: "8px 18px 6px", borderBottom: `1px solid ${INK_500}`, fontSize: 11, letterSpacing: 0, color: INK_200, fontWeight: 600 }}>
          <span onClick={() => click("file")} {...keyboardControlProps()} style={{ cursor: "pointer", userSelect: "none", color: sortKey === "file" ? BONE_100 : "inherit" }}>File{arrow("file")}</span>
          <span onClick={() => click("edited")} {...keyboardControlProps()} style={{ cursor: "pointer", userSelect: "none", color: sortKey === "edited" ? BONE_100 : "inherit" }}>Edited{arrow("edited")}</span>
        </div>
        <div className="slim-scroll" style={{ maxHeight: 420, overflowY: "auto", padding: "6px 8px 12px", display: "flex", flexDirection: "column", gap: 2 }}>
          {edits === null ? (
            <div style={{ padding: "24px 10px", display: "flex", justifyContent: "center" }}><Spinner size={16} /></div>
          ) : items.length === 0 ? (
            <div style={{ padding: "24px 10px", textAlign: "center", color: INK_200, fontSize: 12 }}>
              {loadError || "No edits in this project yet."}
              {loadError ? <div style={{ marginTop: 10 }}><button type="button" className="hub-btn" onClick={() => setReadAgain((n) => n + 1)}>Try again</button></div> : null}
            </div>
          ) : items.map((ev) => (
            <div key={ev.documentId} style={{ display: "grid", gridTemplateColumns: "1fr 130px", gap: 14, alignItems: "center", padding: "8px 10px", borderRadius: 6, height: 42, boxSizing: "border-box" }}>
              <div style={{ fontSize: 13, fontWeight: 500, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{ev.file}</div>
              <div className="nums" style={{ display: "flex", flexDirection: "column", gap: 1, lineHeight: 1.25 }}>
                <span style={{ fontSize: 12, color: BONE_200, fontWeight: 600 }}>{ev.time}</span>
                <span style={{ fontSize: 11, color: INK_200 }}>{ev.date}</span>
              </div>
            </div>
          ))}
        </div>
        <div data-on-ground="" style={{ padding: "12px 16px", borderTop: `1px solid ${INK_500}`, background: INK_800, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span style={{ fontSize: 11, color: INK_200, letterSpacing: 0, fontWeight: 600 }}>{items.length} file{items.length === 1 ? "" : "s"}</span>
          <button onClick={onClose} className="hub-btn hub-btn--primary">Done</button>
        </div>
      </div>
    </div>
  );
};

/* ============ Invite User sub-modal (REAL) ============
   Mints real project invite tokens via createProjectInvite — the exact path
   ShareModal uses. "Copy link" creates a link-only invite and copies its real
   /invite/<token> URL; "Send invite" creates one email-bound invite per
   address (the service fires the Resend-backed email). */
const InviteModal = ({ project, onClose, currentUser, canInvite, onChanged }) => {
  const tip = useTooltip();
  const [emails, setEmails] = React.useState("");
  const [copied, setCopied] = React.useState(false);
  const [linkRole, setLinkRole] = React.useState("Viewer");
  const [emailRole, setEmailRole] = React.useState("Editor");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [success, setSuccess] = React.useState("");
  const [activeInvite, setActiveInvite] = React.useState(null); // last minted link invite
  const [sendEntries, setSendEntries] = React.useState(null); // last send needing a follow-up
  // Nightly team-plus: a note in the email and a CSV of people (Email, Role).
  const [teamPlusOn] = React.useState(() => isFeatureOn('team-plus'));
  const [note, setNote] = React.useState("");
  const [csv, setCsv] = React.useState(null); // { name, rows, problems } | null
  const csvInputRef = React.useRef(null);
  const cardRef = React.useRef(null);
  // As the Share dialog: with a phone's keyboard up the card fits the part of
  // the screen still showing, its body scrolls and Send stays in view.
  const visibleBox = useVisibleViewportBox();

  // Accessibility (KAL-66): the shared modal primitive — Tab stays inside the
  // dialog, Escape closes it, and focus returns to whatever opened it. This
  // component is only mounted while open (the parent gates it behind
  // `inviteOpen &&`), so `true` is the correct isOpen.
  useFocusTrap(cardRef, true, { onEscape: onClose });
  useDialogGrow(cardRef, true);

  const projectId = project?.id || null;
  const inviterName = currentUser?.user_metadata?.full_name || currentUser?.email || null;
  const blockedReason = !canInvite
    ? withUpgradeHint('Free plan accounts cannot create invite links.', 'Upgrade to Pro or higher to share.')
    : (!projectId ? 'This project has no id yet — save it before inviting.' : '');

  // Honest placeholder until a real token is minted — never show a fake URL
  // that differs from what "Copy link" actually copies.
  const url = activeInvite
    ? buildInviteUrl(activeInvite)
    : 'No link yet';

  const copyLink = async () => {
    setError(""); setSuccess("");
    if (blockedReason) { setError(blockedReason); return; }
    setBusy(true);
    const res = await createProjectInvite({
      projectId,
      role: linkRole.toLowerCase(),
      email: null, // link-only
      currentUser,
      projectName: project?.name || '',
      inviterName,
    });
    setBusy(false);
    if (!res.success) { setError(res.error || 'Could not create invite link.'); return; }
    setActiveInvite(res.invite);
    const link = buildInviteUrl(res.invite);
    const copyResult = await copyTextToClipboard(link, { surface: 'project_invite_link' });
    if (!copyResult.ok) {
      setError('Invite link created, but Survey could not copy it. Select the link and copy it manually.');
      onChanged?.();
      return;
    }
    setCopied(true);
    setSuccess(`Link copied. The first person to open it joins as ${linkRole.toLowerCase()}.`);
    setTimeout(() => setCopied(false), 1800);
    onChanged?.();
  };

  const sendInvites = async () => {
    setError(""); setSuccess("");
    if (blockedReason) { setError(blockedReason); return; }
    const typed = splitInviteEmails(emails);
    const notEmails = badInviteEmailsText(typed.bad);
    if (notEmails) { setError(notEmails); return; }
    // The file's people and the typed ones go out together.
    const fromFile = csv?.rows || [];
    const people = [
      ...fromFile,
      ...typed.emails.filter((email) => !fromFile.some((r) => r.email === email)).map((email) => ({ email, role: emailRole })),
    ];
    if (!people.length) { setError('Enter at least one valid email.'); return; }
    const own = ownInviteEmailText(people.map((r) => r.email), currentUser?.email);
    if (own) { setError(own); return; }
    setSendEntries(null);
    setBusy(true);
    const message = teamPlusOn ? note.trim().slice(0, INVITE_NOTE_MAX) : '';
    const results = await Promise.all(people.map(({ email: addr, role }) => createProjectInvite({
      projectId,
      role: role.toLowerCase(),
      email: addr,
      currentUser,
      projectName: project?.name || '',
      inviterName,
      message,
    })));
    setBusy(false);
    showSendOutcome(people.map(({ email }, i) => ({ email, result: results[i] })));
    if (csv && results.every((r) => r?.success)) setCsv(null);
    onChanged?.();
  };

  // With a file, the button counts everyone the press invites.
  const sendCount = csv?.rows?.length
    ? new Set([...csv.rows.map((r) => r.email), ...splitInviteEmails(emails).emails]).size
    : 0;

  const pickCsv = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(""); setSuccess("");
    let text = '';
    try { text = textOfBytes(await file.arrayBuffer()); } catch { setError('That file could not be read.'); return; }
    const parsed = parseInviteCsv(text, { fallbackRole: emailRole, commenterOn: isFeatureOn(COMMENTER_ROLE_FLAG) });
    if (!parsed.rows.length) { setCsv(null); setError(parsed.problems[0] || 'No email addresses in that file.'); return; }
    setCsv({ name: file.name, ...parsed });
  };

  const downloadCsvExample = () => {
    void saveFile(new Blob([INVITE_CSV_EXAMPLE], { type: 'text/csv' }), 'invite-example.csv');
  };

  /* inviteFix: one plain summary (inviteSendSummary.js) instead of
     the old "Sent X of Y" + raw error line, with Copy link / Try again. */
  const showSendOutcome = (entries) => {
    // A file's people can have different roles, so no one role is named.
    const summary = summarizeInviteSend(entries, { roleLabel: csv?.rows?.length ? '' : emailRole });
    if (summary.tone === 'success') {
      setSendEntries(null);
      setSuccess(summary.message);
      setEmails("");
    } else {
      setSendEntries(entries);
    }
  };

  const retrySend = async () => {
    if (!sendEntries) return;
    const retryEmails = new Set(summarizeInviteSend(sendEntries).items.filter((i) => i.canRetry).map((i) => i.email));
    setError(""); setSuccess("");
    setBusy(true);
    const next = await Promise.all(sendEntries.map(async (entry) => {
      if (!retryEmails.has(entry.email) || !entry.result?.invite?.id) return entry;
      let retry;
      try {
        retry = await resendProjectInvite(entry.result.invite.id, { projectName: project?.name || '', inviterName });
      } catch (err) {
        retry = { success: false, error: err?.message || String(err) };
      }
      return mergeRetryResult(entry, retry);
    }));
    setBusy(false);
    showSendOutcome(next);
    onChanged?.();
  };

  const copyFailedInviteLink = async (item) => {
    const copyResult = await copyTextToClipboard(buildInviteUrl(item.invite), { surface: 'project_unsent_invite_link' });
    if (!copyResult.ok) {
      setError('Survey could not copy the invite link. Try again.');
      return false;
    }
    setError("");
    return true;
  };

  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, ...(visibleBox ? { bottom: "auto", top: visibleBox.top, height: visibleBox.height } : null), background: "var(--overlay-scrim)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 130, fontFamily: "var(--font-ui)" }}>
      <div ref={cardRef} role="dialog" aria-modal="true" aria-label="Share project" data-kal31-project-invite-modal="true" onClick={(e) => e.stopPropagation()} style={{ width: 440, maxWidth: "92vw", maxHeight: "calc(100% - 16px)", display: "flex", flexDirection: "column", background: INK_700, border: `1px solid ${INK_500}`, borderRadius: "var(--radius-dialog)", boxShadow: "var(--shadow-dialog)", color: BONE_100, overflow: "hidden" }}>
        <div style={{ padding: "16px 18px 14px", borderBottom: `1px solid ${INK_500}`, display: "flex", alignItems: "center", gap: 12, flex: "none" }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 11, letterSpacing: 0, color: INK_200, fontWeight: 600 }}>Share project</div>
            <div style={{ fontSize: 17, fontWeight: 700, letterSpacing: -0.015, marginTop: 4, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{project.name}</div>
          </div>
          <button onClick={onClose} aria-label="Close" {...tip('Close')} className="hub-icon-btn"><Icon name="close" size={13} /></button>
        </div>
        <div style={{ padding: "16px 18px", display: "flex", flexDirection: "column", gap: 18, flex: "0 1 auto", minHeight: 0, overflowY: "auto" }}>
          <div>
            <div style={{ fontSize: 11, letterSpacing: 0, color: INK_200, fontWeight: 600, marginBottom: 8 }}>Invite link</div>
            <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 96px 82px", gap: 6, alignItems: "stretch" }}>
              <div className="nums" style={{ fontFamily: activeInvite ? MONO_FONT : "inherit", flex: 1, minWidth: 0, background: INK_800, border: `1px solid ${INK_500}`, borderRadius: 6, boxSizing: "border-box", padding: "0 11px", minHeight: 30, display: "flex", alignItems: "center", fontSize: 12, color: activeInvite ? BONE_200 : INK_200 }}>
                {/* The ellipsis needs a plain block: on the flex box the hint was cut mid-letter. */}
                <span style={{ minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{url}</span>
              </div>
              <ValueSelect label="Link permission" value={linkRole} onChange={setLinkRole} options={ROLE_CHOICES_NOW()} size="sm" />
              <button onClick={copyLink} disabled={busy || !!blockedReason} className="hub-btn share-dialog-touch-pad" style={{ height: "auto" }}>{copied ? "Copied" : "Copy link"}</button>
            </div>
            <div style={{ fontSize: 11, color: INK_200, marginTop: 8, lineHeight: 1.4 }}>The first person to open this link joins as {linkRole.toLowerCase()}. Copy a new link for each person.{freeInviteNote(linkRole)}</div>
          </div>
          <div>
            <div style={{ fontSize: 11, letterSpacing: 0, color: INK_200, fontWeight: 600, marginBottom: 8 }}>Invite by email</div>
            <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 96px", gap: 6 }}>
              <textarea value={emails} onChange={(e) => setEmails(e.target.value)} placeholder="name@example.com, name@example.com" rows={3} style={{ width: "100%", background: INK_800, border: `1px solid ${INK_500_FIELD}`, borderRadius: 6, padding: "9px 11px", fontSize: 13, fontFamily: "inherit", color: BONE_100, resize: "vertical", outline: "none", minHeight: 72, lineHeight: 1.45, boxSizing: "border-box" }}/>
              <div style={{ alignSelf: "start", minWidth: 0 }}>
                <ValueSelect label="Email invite permission" value={emailRole} onChange={setEmailRole} options={ROLE_CHOICES_NOW()} size="sm" />
              </div>
            </div>
            <div style={{ fontSize: 11, color: INK_200, marginTop: 8, lineHeight: 1.4 }}>Separate addresses with commas. Each invitee gets an email with a link to join as {emailRole.toLowerCase()}.</div>
            {teamPlusOn && (
              <>
                <textarea value={note} maxLength={INVITE_NOTE_MAX} onChange={(e) => setNote(e.target.value)} placeholder="Add a note to the email (optional)" rows={2} aria-label="Note in the invite email" data-invite-note
                  style={{ width: "100%", marginTop: 10, background: INK_800, border: `1px solid ${INK_500_FIELD}`, borderRadius: 6, padding: "8px 11px", fontSize: 13, fontFamily: "inherit", color: BONE_100, resize: "vertical", outline: "none", lineHeight: 1.45, boxSizing: "border-box" }} />
                <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 8, flexWrap: "wrap" }}>
                  <button type="button" className="hub-btn" data-invite-csv-pick onClick={() => csvInputRef.current?.click()} disabled={busy}>
                    <Icon name="upload" size={12} />Invite from a CSV file
                  </button>
                  <button type="button" className="hub-link-btn" data-invite-csv-example onClick={downloadCsvExample} style={{ border: 0, background: "transparent", color: INK_200, fontSize: 12, padding: 0, cursor: "pointer", textDecoration: "underline", textUnderlineOffset: 2 }}>Download an example</button>
                  <input ref={csvInputRef} type="file" accept=".csv,text/csv,text/plain" hidden data-invite-csv onChange={pickCsv} />
                </div>
                {csv && (
                  <div data-invite-csv-summary style={{ marginTop: 8, fontSize: 12, color: BONE_200, lineHeight: 1.45 }}>
                    <span>{csv.rows.length} {csv.rows.length === 1 ? 'person' : 'people'} from {csv.name}: {csvRoleSummary(csv.rows)}. </span>
                    <button type="button" onClick={() => setCsv(null)} style={{ border: 0, background: "transparent", color: INK_200, fontSize: 12, padding: 0, cursor: "pointer", textDecoration: "underline", textUnderlineOffset: 2 }}>Clear</button>
                    {csv.problems.slice(0, 3).map((p) => <div key={p} style={{ color: INK_200, fontSize: 11 }}>{p}</div>)}
                    {csv.problems.length > 3 && <div style={{ color: INK_200, fontSize: 11 }}>And {csv.problems.length - 3} more.</div>}
                  </div>
                )}
              </>
            )}
          </div>
          {(blockedReason || error) && (
            <div style={{ background: "var(--alert-danger-bg)", border: "var(--alert-danger-border)", borderRadius: "var(--alert-radius)", padding: "8px 10px", color: BONE_100, fontSize: 12 }}>
              {blockedReason || error}{!canInvite && <SeePlansLink />}
            </div>
          )}
          {sendEntries && !blockedReason && (
            <InviteSendNotice
              summary={summarizeInviteSend(sendEntries, { roleLabel: emailRole })}
              busy={busy}
              onCopyLink={copyFailedInviteLink}
              onRetry={retrySend}
            />
          )}
          {success && !error && (
            <div style={{ background: "var(--surface-2)", border: "1px solid var(--border)", borderRadius: 6, padding: "8px 10px", color: "var(--success-text)", fontSize: 12 }}>
              {success}
            </div>
          )}
        </div>
        <div data-on-ground="" style={{ padding: "12px 16px", borderTop: `1px solid ${INK_500}`, background: INK_800, display: "flex", gap: 8, justifyContent: "flex-end", alignItems: "center", flex: "none" }}>
          <button onClick={onClose} className="hub-btn share-dialog-touch-pad">Cancel</button>
          {/* UX (KAL-73): invite sends are a network round-trip over 500ms, so the
              button takes the shared loading treatment: a ring over the words,
              disabled until the request resolves. */}
          <button disabled={busy || (!emails.trim() && !csv?.rows?.length) || !!blockedReason} onClick={sendInvites} className="hub-btn hub-btn--primary share-dialog-touch-pad" data-invite-send><BusyLabel busy={busy} doing="Sending invite…">{sendCount ? `Send ${sendCount} ${sendCount === 1 ? 'invite' : 'invites'}` : `Send ${emailRole.toLowerCase()} invite`}</BusyLabel></button>
        </div>
      </div>
    </div>
  );
};

/* ============ Manage Team modal ============ */
// A row's More menu wears the shared action menu (hub.css .hub-menu, the icon
// from the label, utils/menuItems.js) like Document access and the home menus.
// Its rows stay plain buttons: the team harness presses them by role=button.
const TeamMenuIcon = ({ label }) => {
  const name = menuIconFor(label);
  return name ? <Icon name={name} size={14} color="currentColor" /> : <span className="hub-menu__icon-gap" aria-hidden="true" />;
};

// The list of roles under a role button, in the same card as the More menu.
// Fixed to the window at its button (its parent), since the team list scrolls:
// it used to be cut off at the last row, its lower roles out of sight.
const ROLE_CARD_WIDTH = 140;
const RoleCard = ({ align = 'left', children, ...rest }) => {
  const ref = React.useRef(null);
  const [pos, setPos] = React.useState(null);
  React.useLayoutEffect(() => {
    const at = ref.current.parentElement.getBoundingClientRect();
    const right = align === 'left' ? at.left + ROLE_CARD_WIDTH : at.right;
    setPos(menuAtButton({ top: at.top, bottom: at.bottom, right }, { width: ROLE_CARD_WIDTH, height: React.Children.count(children) * menuRowHeight() + 10, viewport: { width: window.innerWidth, height: window.innerHeight } }));
  // Placed once, where it opened.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div ref={ref} data-manage-team-dismiss-surface="true" className="hub-menu" onClick={(e) => e.stopPropagation()} {...rest}
      style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? undefined : 'hidden', width: ROLE_CARD_WIDTH, zIndex: 1400 }}>{children}</div>
  );
};

// #2365: the dialog vanished in one frame on close. MotionPresence keeps the
// last open card for the dialog exit (motion.css: --motion-dialog-exit,
// 120 ms ease in), lifeless, then drops it.
export default function ManageTeamModal(props) {
  return (
    <MotionPresence open={Boolean(props.open)}>
      {props.open ? <ManageTeamModalCard {...props} /> : null}
    </MotionPresence>
  );
}

function ManageTeamModalCard({
  open, onClose, project, members,
  'data-motion-state': motionState, 'data-motion-kind': motionKind, 'aria-hidden': motionHidden, inert: motionInert,
}) {
  const closing = motionState === 'closing';
  const tip = useTooltip();
  // Tolerant of missing provider — direct context read so tests/standalone
  // renders don't throw the way `useAuth` does.
  const auth = React.useContext(AuthContext) || {};
  const currentUser = auth?.user || null;
  const tier = (auth?.tier || auth?.plan || 'free').toLowerCase();
  const walkthruPlan = useWalkthruPlan(currentUser?.id, tier);
  const canInvite = PAID_TIERS.has(tier) || walkthruPlan;

  const projectId = project?.id || null;
  const projectName = project?.name || 'Untitled';
  const inviterName = currentUser?.user_metadata?.full_name || currentUser?.email || 'An owner';

  /* The seed list comes from the host (ProjectsFolderTree) and always carries
     the project creator first. Real collaborator rows are fetched from
     `project_collaborators` and appended; pending invites come from
     `project_invites`. The creator is implicit owner (not a collaborator
     row), so it is never demotable/removable here. */
  const seedMembers = React.useMemo(() => {
    const arr = Array.isArray(members) ? members : [];
    return arr.slice(0, 1).map((m) => ({ ...m, isCreator: true, userId: m.id }));
  }, [members]);

  const [collabRows, setCollabRows] = React.useState([]); // raw project_collaborators rows
  const [invites, setInvites] = React.useState([]);       // raw project_invites rows
  const [loading, setLoading] = React.useState(false);
  const [loadFailed, setLoadFailed] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [status, setStatus] = React.useState("");

  const [search, setSearch] = React.useState("");
  const [editMode, setEditMode] = React.useState(false);
  const [picks, setSelectedIds] = React.useState(() => new Set());
  const [openMenu, setOpenMenu] = React.useState(null);
  // A row's More menu is fixed to the window at its button (the list scrolls
  // and used to clip it).
  const [menuPos, setMenuPos] = React.useState(null);
  const menuAt = (e, rows) => menuAtButton(e.currentTarget.getBoundingClientRect(), { width: menuCardWidth(), height: rows * menuRowHeight() + 8, viewport: { width: window.innerWidth, height: window.innerHeight } });
  const [openInviteMenu, setOpenInviteMenu] = React.useState(null);
  const [openRoleSel, setOpenRoleSel] = React.useState(null);
  const [bulkRoleOpen, setBulkRoleOpen] = React.useState(false);
  const [activityFor, setActivityFor] = React.useState(null);
  const [inviteOpen, setInviteOpen] = React.useState(false);
  const [sortKey, setSortKey] = React.useState("default");
  const [sortDir, setSortDir] = React.useState("asc");
  const searchRootRef = React.useRef(null);
  const searchInputRef = React.useRef(null);
  const [searchFocused, setSearchFocused] = React.useState(false);
  const transientDismissActiveRef = React.useRef(false);
  transientDismissActiveRef.current = searchFocused || openMenu != null || openInviteMenu != null || openRoleSel != null || bulkRoleOpen;

  // Accessibility (KAL-66): the shared modal primitive — Tab stays inside
  // the dialog, Escape closes it, focus moves in on open and returns to the
  // opener on close. The Activity / Invite sub-dialogs use the same hook, and
  // it answers only the topmost open dialog, so while one of those is open
  // Tab and Escape belong to it. (The old hand-rolled effect re-ran whenever a
  // sub-dialog opened and threw focus back to the hub behind this dialog.)
  // An open row menu or the search box get Escape first through the shared
  // dismiss rules; the ref check below is a belt-and-braces guard.
  const mainCardRef = React.useRef(null);
  // avoidTextFields: focusing "Find a teammate…" on open made its typing
  // barrier swallow the first tap and popped the phone keyboard.
  useDialogGrow(mainCardRef, Boolean(open) && !closing);
  useFocusTrap(mainCardRef, Boolean(open) && !closing, {
    avoidTextFields: true,
    onEscape: () => {
      // The first Escape in the search box ends the typing, the next one
      // closes the dialog (#2603): the typing barrier only hears presses.
      if (searchFocused) { searchInputRef.current?.blur(); setSearchFocused(false); return; }
      if (!transientDismissActiveRef.current) onClose?.();
    },
  });

  const refresh = React.useCallback(async () => {
    if (!projectId) { setCollabRows([]); setInvites([]); return; }
    setLoading(true);
    try {
      const [colRes, invRes] = await Promise.all([
        getProjectCollaborators(projectId),
        listProjectInvites(projectId),
      ]);
      // The two lists answer with an error, they never throw: without this a
      // read that failed showed as a team of one.
      const unread = colRes?.error || invRes?.error;
      if (unread) throw unread;
      setLoadFailed('');
      setCollabRows(Array.isArray(colRes?.data) ? colRes.data : []);
      setInvites(Array.isArray(invRes?.data) ? invRes.data : []);
    } catch (err) {
      console.error('[KAL-31] ManageTeamModal load failed:', err);
      setLoadFailed(failureWords('Could not load the team', err));
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  React.useEffect(() => {
    if (!open) return;
    setError(""); setStatus(""); setLoadFailed(""); setSelectedIds(new Set()); setEditMode(false);
    refresh();
  }, [open, refresh]);
  useLoadAgainWhenBack(open && Boolean(loadFailed), refresh);

  /* Real member list: creator first, then fetched collaborator rows mapped
     into the display shape the design expects. */
  const memberList = React.useMemo(() => {
    const creatorIds = new Set(seedMembers.map((m) => m.userId));
    const collabs = collabRows
      .filter((r) => !creatorIds.has(r.user_id))
      .map((r) => ({
        id: r.user_id,
        userId: r.user_id,
        name: r.name || (r.email || '').split('@')[0] || 'Teammate',
        initials: initialsOf(r.name || (r.email || '').split('@')[0] || 'Teammate'),
        email: r.email || '',
        role: roleLabel(r.role),
        color: colorFor(r.user_id),
        added: fmtDate(r.created_at),
        access: r.access_source === 'company' ? 'Company' : 'Invited',
        isCreator: false,
      }));
    return [...seedMembers, ...collabs];
  }, [seedMembers, collabRows]);

  // One person, one row: an email invite for someone already on the team is
  // not listed again as Pending with Resend (accessRows.js).
  const pendingInvites = React.useMemo(() => (
    visibleOpenInvites(invites, memberList)
  ), [invites, memberList]);

  /* Last-owner protection mirrors AccessManagementModal: the creator counts
     as an owner, so ownerCount is creator + collaborator owners. */
  const ownerCount = memberList.filter((m) => String(m.role).toLowerCase() === 'owner').length;
  // Only an owner changes roles or removes people (the database refuses
  // anyone else). A viewer or editor still sees the list, View activity and
  // Copy email (deep test 2026-11-10: they were offered both, saw "Updated",
  // and the change email went out though nothing changed).
  const myId = currentUser?.id ?? null;
  const canManageMembers = myId != null && memberList.some((m) => m.userId === myId
    && (m.isCreator || String(m.role).toLowerCase() === 'owner'));

  const [teamPlusOn] = React.useState(() => isFeatureOn('team-plus'));
  const downloadTeam = () => {
    const rows = [
      ...memberList.map((m) => ({ name: m.name, email: m.email, role: m.isCreator ? 'Owner' : m.role, status: 'Active', access: m.isCreator ? 'Owner' : (m.access || 'Invited'), added: m.added || '' })),
      ...pendingInvites.filter((i) => i.target_email).map((i) => ({ name: '', email: i.target_email, role: roleLabel(i.intended_role || i.role), status: 'Invited', access: 'Invited', added: fmtDate(i.created_at) })),
    ];
    void saveFile(new Blob(['\ufeff', teamCsv(rows)], { type: 'text/csv' }), teamCsvFileName(projectName));
  };

  if (!open) return null;

  const filteredMembers = () => {
    const q = search.trim().toLowerCase();
    if (!q) return memberList;
    return memberList.filter((m) => (m.name || '').toLowerCase().includes(q) || (m.email || '').toLowerCase().includes(q));
  };

  // The search box narrows the Pending rows the same way (#2606).
  const inviteLabel = (inv) => inv.target_email || 'Link invite';
  const shownInvites = pendingInvites.filter((inv) => inviteLabel(inv).toLowerCase().includes(search.trim().toLowerCase()));

  const sortedMembers = () => {
    const arr = filteredMembers().slice();
    if (sortKey === "default") {
      arr.sort((a, b) => {
        const r = (ROLE_ORDER[a.role] ?? 4) - (ROLE_ORDER[b.role] ?? 4);
        if (r !== 0) return r;
        return (Date.parse(a.added) || 0) - (Date.parse(b.added) || 0);
      });
      return arr;
    }
    const sign = sortDir === "asc" ? 1 : -1;
    if (sortKey === "name") arr.sort((a, b) => sign * a.name.localeCompare(b.name));
    else if (sortKey === "role") arr.sort((a, b) => sign * ((ROLE_ORDER[a.role] ?? 4) - (ROLE_ORDER[b.role] ?? 4)) || (Date.parse(a.added) || 0) - (Date.parse(b.added) || 0));
    else if (sortKey === "added") arr.sort((a, b) => sign * ((Date.parse(a.added) || 0) - (Date.parse(b.added) || 0)));
    return arr;
  };
  const onSort = (k) => {
    if (sortKey === k) setSortDir(d => d === "asc" ? "desc" : "asc");
    else { setSortKey(k); setSortDir(k === "added" ? "desc" : "asc"); }
  };
  const arrow = (key) => <SortArrow on={sortKey === key} dir={sortDir} />;

  /* ---- Real mutations (project_collaborators via RLS-gated helpers) ---- */

  const guardMember = (m, nextRole, remainingOwners = ownerCount) => {
    if (!canManageMembers) return 'Only a project owner can change the team.';
    if (m.isCreator) return 'The project creator is always an owner and cannot be changed here.';
    const isOwner = String(m.role).toLowerCase() === 'owner';
    const demoting = nextRole != null && String(nextRole).toLowerCase() !== 'owner';
    if (isOwner && (nextRole == null || demoting) && remainingOwners <= 1) {
      return nextRole == null
        ? 'You cannot remove the last owner. Promote another collaborator first.'
        : 'You cannot demote the last owner. Promote another collaborator first.';
    }
    return '';
  };

  // Stop on the first refusal. A later success must never hide an error,
  // and retry must not send duplicate changes to the people already updated.
  const changeMembers = async (ids, role = null) => {
    if (busy || !ids.size) return;
    setError(""); setStatus(""); setBusy(true);
    let changed = 0;
    let owners = ownerCount;
    try {
      for (const id of ids) {
        const m = memberList.find((x) => x.id === id);
        if (!m) break;
        const blocked = guardMember(m, role, owners);
        if (blocked) { setError(blocked); break; }
        if (m.role !== role) {
          const res = role
            ? await updateProjectCollaboratorRole(projectId, m.userId, role.toLowerCase())
            : await removeProjectCollaborator(projectId, m.userId);
          if (!res?.success) {
            setError(failureWords((role ? 'Could not update role.' : 'Could not remove collaborator.'), res?.error));
            break;
          }
          changed++;
          if (m.role === 'Owner') owners--;
          if (role === 'Owner') owners++;
          if (m.email) {
            const target = { email: m.email, documentName: `the project "${projectName}"` };
            const notice = role
              ? sendPermissionChangedEmail({ ...target, changedByName: inviterName, newRole: role, oldRole: m.role })
              : sendAccessRemovedEmail({ ...target, removedByName: inviterName });
            notice.catch(() => {});
          }
          if (ids.size === 1) setStatus(role ? `Updated ${m.email || m.name} to ${role}.` : `Removed ${m.email || m.name}.`);
        }
        setSelectedIds((prev) => { const next = new Set(prev); next.delete(id); return next; });
      }
    } catch (err) {
      setError(failureWords('Could not update the team. Try again.', err));
    } finally {
      if (ids.size > 1 && changed) {
        const summary = `${role ? 'Updated' : 'Removed'} ${changed} ${changed === 1 ? 'person' : 'people'}.`;
        setStatus(summary);
        setError((reason) => reason ? `${summary} Stopped before finishing. ${reason}` : '');
      }
      if (changed) await refresh();
      setBusy(false);
    }
  };

  const setRole = (id, role) => changeMembers(new Set([id]), role);
  const removeMember = (id) => changeMembers(new Set([id]));
  const removeSelected = () => changeMembers(selectedIds);
  const setRoleBulk = (role) => {
    setBulkRoleOpen(false);
    return changeMembers(selectedIds, role);
  };

  const revokeInvite = async (inv) => {
    setError(""); setStatus("");
    setBusy(true);
    const res = await revokeProjectInvite(inv.id);
    setBusy(false);
    if (!res?.success) { setError(res?.error || 'Could not revoke invite.'); return; }
    setStatus('Invite revoked.');
    refresh();
  };

  const resendInvite = async (inv) => {
    setError(""); setStatus("");
    setBusy(true);
    const res = await resendProjectInvite(inv.id, {
      projectName,
      inviterName,
      forceNewDelivery: true,
    });
    setBusy(false);
    if (!res?.success) { setError(res?.error || 'Could not resend invite.'); return; }
    setStatus(`Invite to ${inv.target_email || 'recipient'} resent.`);
    refresh();
  };

  const toggleEdit = () => { const next = !editMode; setEditMode(next); setOpenMenu(null); if (!next) { setSelectedIds(new Set()); setBulkRoleOpen(false); } };
  const toggleSel = (id) => setSelectedIds(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const sm = sortedMembers();
  const selectable = canManageMembers ? sm.filter((m) => !m.isCreator) : [];
  const selectedIds = useVisibleProjectSelection(selectable, picks, setSelectedIds);
  const allSel = selectable.length > 0 && selectable.every(m => selectedIds.has(m.id));
  const someSel = selectedIds.size > 0;

  const ICON_BTN = (iconName, title, onClick, color, disabled) => (
    <button aria-label={title} {...tip(title)} disabled={Boolean(disabled)} onClick={(e) => { if (disabled) return; e.stopPropagation(); onClick(); }}
      className={`hub-btn hub-btn--icon${color === DANGER ? ' is-danger' : ''}`}>
      <Icon name={iconName} size={13} />
    </button>
  );

  return (
    <>
      {/* R3 (dismiss rules, owner 2026-09-23): typing in the search box — the
          first press elsewhere only ends the typing. */}
      {!closing && (<>
      <DismissBarrier
        active={searchFocused}
        mode="typing"
        insideRefs={[searchRootRef]}
        passthroughSelector={searchBoxPasses()}
        onDismiss={() => {
          searchInputRef.current?.blur();
          setSearchFocused(false);
        }}
      />
      <DismissBarrier
        active={openMenu != null || openInviteMenu != null || openRoleSel != null || bulkRoleOpen}
        insideSelector="[data-manage-team-dismiss-surface='true']"
        onDismiss={() => {
          setOpenMenu(null);
          setOpenInviteMenu(null);
          setOpenRoleSel(null);
          setBulkRoleOpen(false);
        }}
      />
      </>)}
      <div
        data-motion-state={motionState}
        data-motion-kind={motionKind}
        aria-hidden={motionHidden}
        inert={motionInert}
        onClick={closing ? undefined : onClose} style={{ position: "fixed", inset: 0, background: "var(--overlay-scrim)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 110, fontFamily: "var(--font-ui)" }}>
        <div ref={mainCardRef} role="dialog" aria-modal="true" aria-label="Manage team" data-kal31-manage-team="true" onClick={(e) => e.stopPropagation()} style={{ width: 560, maxWidth: "92vw", background: INK_700, border: `1px solid ${INK_500}`, borderRadius: "var(--radius-dialog)", boxShadow: "var(--shadow-dialog)", color: BONE_100, overflow: "hidden", display: "flex", flexDirection: "column", maxHeight: "84vh" }}>
          {/* Header */}
          <div style={{ padding: "16px 18px 14px", borderBottom: `1px solid ${INK_500}`, display: "flex", alignItems: "center", gap: 12 }}>
            <div className="dialog-heading" style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 11, letterSpacing: 0, color: INK_200, fontWeight: 600 }}>Manage team</div>
              <div style={{ fontSize: 17, fontWeight: 700, letterSpacing: -0.015, marginTop: 4, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{project.name}</div>
            </div>
            {teamPlusOn && (
              <button aria-label="Download team list" {...tip('Download team list (CSV)', 'below')} data-team-csv className="hub-btn hub-btn--icon" onClick={downloadTeam}>
                <Icon name="download" size={13} />
              </button>
            )}
            {/* r5b #1 (2026-11-24): only the owner may invite (the server
                refuses anyone else), so a Viewer or Editor is not offered it. */}
            {canManageMembers ? (
              <button onClick={() => setInviteOpen(true)} className="hub-btn hub-btn--primary">
                <Icon name="plus" size={11}/>Invite
              </button>
            ) : (
              <span data-team-owner-invites style={{ fontSize: 12, color: INK_200, whiteSpace: "nowrap" }}>Only the owner can invite</span>
            )}
            <button onClick={onClose} aria-label="Close" {...tip('Close', 'below')} className="hub-icon-btn"><Icon name="close" size={13} /></button>
          </div>

          {/* Toolbar */}
          <div style={{ padding: "10px 18px", borderBottom: `1px solid ${INK_500}`, display: "flex", alignItems: "center", gap: 6, flexWrap: "nowrap" }}>
            <div ref={searchRootRef} style={{ flex: 1, display: "flex", alignItems: "center", gap: 8, background: INK_800, border: `1px solid ${INK_500_FIELD}`, borderRadius: 6, padding: "0 10px", height: 28, fontSize: 12, color: INK_200, minWidth: 0 }}>
              <Icon name="search" size={13} color={INK_200}/>
              <input ref={searchInputRef} value={search} onChange={(e) => setSearch(e.target.value)} onFocus={() => setSearchFocused(true)} onBlur={() => setSearchFocused(false)} placeholder="Find a teammate…" style={{ background: "transparent", border: 0, outline: 0, color: BONE_100, font: "inherit", fontSize: 12, flex: 1, width: "100%", minWidth: 0 }}/>
            </div>
            {editMode && (
              <div style={{ display: "inline-flex", alignItems: "center", gap: 4, flex: "none" }}>
                <button onClick={(e) => { e.stopPropagation(); if (allSel) setSelectedIds(new Set()); else setSelectedIds(new Set(selectable.map(m => m.id))); }}
                  className="hub-btn">{allSel ? "None" : "All"}</button>
                <div style={{ position: "relative", display: "inline-flex" }}>
                  {ICON_BTN(
                    "userRole",
                    "Change role",
                    () => setBulkRoleOpen(o => !o),
                    BONE_100,
                    !someSel || busy
                  )}
                  {bulkRoleOpen && someSel && (
                    <RoleCard align="right">
                      {ROLES_NOW().map(r => (
                        <button key={r} className="hub-menu__item" onClick={() => setRoleBulk(r)}>{r}</button>
                      ))}
                    </RoleCard>
                  )}
                </div>
                {ICON_BTN(
                  "mail",
                  "Copy email" + (someSel ? "s" : ""),
                  async () => {
                    const emails = memberList.filter(m => selectedIds.has(m.id)).map(m => m.email).filter(Boolean).join(", ");
                    const result = await copyTextToClipboard(emails, { surface: 'project_team_bulk_emails' });
                    if (result.ok) { setError(''); setStatus('Emails copied.'); }
                    else { setStatus(''); setError('Survey could not copy the selected emails.'); }
                  },
                  BONE_100,
                  !someSel
                )}
                {ICON_BTN(
                  "trash",
                  "Remove from team",
                  removeSelected,
                  DANGER,
                  !someSel || busy
                )}
              </div>
            )}
            {/* It picks teammates for the bulk actions, so it says Select, as
                Documents and Issues do, and hides while there is no one to pick
                (only the creator, who can't be picked). It said Edit, and did
                nothing in a team of one (polish pass, KAL-652). */}
            {((canManageMembers && selectable.length > 0) || editMode) && (
              <button onClick={toggleEdit} className="hub-btn hub-btn--tertiary">{editMode ? "Done" : "Select"}</button>
            )}
          </div>

          {/* Column headers */}
          <div className="access-grid access-grid--head" style={{ display: "grid", gap: 14, alignItems: "center", padding: "8px 18px 6px", borderBottom: `1px solid ${INK_500}`, fontSize: 11, letterSpacing: 0, color: INK_200, fontWeight: 600 }}>
            <span></span>
            <span onClick={() => onSort("name")} {...keyboardControlProps()} style={{ cursor: "pointer", userSelect: "none", color: sortKey === "name" ? BONE_100 : "inherit" }}>Users{arrow("name")}</span>
            <span onClick={() => onSort("role")} {...keyboardControlProps()} style={{ cursor: "pointer", userSelect: "none", color: sortKey === "role" ? BONE_100 : "inherit" }}>Role{arrow("role")}</span>
            <span onClick={() => onSort("added")} {...keyboardControlProps()} style={{ cursor: "pointer", userSelect: "none", color: sortKey === "added" ? BONE_100 : "inherit" }}>Added{arrow("added")}</span>
            <span></span>
          </div>

          {/* Member rows */}
          <div className="slim-scroll access-list" style={{ flex: 1, overflowY: "auto", overflowX: "hidden", padding: "6px 8px 12px", display: "flex", flexDirection: "column", gap: 2 }}>
            {loadFailed ? (
              <div role="alert" className="list-load-error" style={{ padding: "10px", color: INK_200, fontSize: 12 }}>
                {loadFailed}
                <button type="button" className="hub-btn" disabled={loading} onClick={refresh}>Try again</button>
              </div>
            ) : null}
            {loading && !loadFailed && sm.length === 0 && (
              <div style={{ padding: "18px 10px", color: INK_200, fontSize: 12 }}>Loading team…</div>
            )}
            {!loading && sm.length === 0 && shownInvites.length === 0 && search.trim() && (
              <div role="status" style={{ padding: "12px 10px", color: INK_200, fontSize: 12 }}>
                No teammates match.
                <ClearSearch query={search} onClear={() => { setSearch(''); searchInputRef.current?.focus(); }} />
              </div>
            )}
            {sm.map(m => {
              const checked = selectedIds.has(m.id);
              const lastOwnerLocked = !m.isCreator && String(m.role).toLowerCase() === 'owner' && ownerCount <= 1;
              return (
                <div key={m.id} data-kal31-project-member={m.userId || m.id} style={{ position: "relative" }}>
                  <div className="access-grid" style={{ display: "grid", gap: 14, alignItems: "center", padding: "8px 10px", borderRadius: 6, minHeight: 50, boxSizing: "border-box" }}>
                    <div data-user-avatar="" style={{ width: 30, height: 30, borderRadius: "50%", background: colorFor(m.userId || m.id), color: USER_INITIALS_INK, display: "grid", placeItems: "center", fontSize: 11, fontWeight: 600, flex: "none" }}>{m.initials || initialsOf(m.name)}</div>
                    <div style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
                      <div style={{ fontSize: 13, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{m.name}{m.isCreator ? " · creator" : ""}</div>
                      <div className="nums" style={{ fontSize: 11, color: INK_200, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{m.email}</div>
                    </div>
                    {editMode && !m.isCreator ? (
                      <div style={{ position: "relative", minWidth: 0 }}>
                        {/* UX: the role trigger's caret is the app's shared
                            chevron, rendered as a child rather than painted as a
                            background image. It used to be a bespoke 10x6 SVG
                            data URI stroked at 1.4, which resolves to 3.36 on
                            the house 24 grid — over twice the 1.5 every other
                            caret in the hub paints, so this one control carried
                            the heaviest glyph on the surface. Reference
                            behaviour matched: the archive tree's disclosure
                            caret, the same Icon in the same var(--text-3).
                            The 14px glyph replaces the 14px right padding the
                            background image sat in, so the button's box, its hit
                            area and the text's position are all unchanged.
                            Fixed 2026-09-16 (r5-icons). */}
                        <button data-kal31-role-trigger="true" onClick={(e) => { e.stopPropagation(); setOpenRoleSel(openRoleSel === m.id ? null : m.id); }}
                          className="hub-btn hub-btn--field" style={{ maxWidth: "100%" }}>{m.role}<Icon name="chevronDown" size={14} color="var(--text-3)" style={{ display: "block", flex: "none" }} /></button>
                        {openRoleSel === m.id && (
                          <RoleCard data-kal31-role-menu="true">
                            {ROLES_NOW().map(r => (
                              <button key={r} data-kal31-role-option={r.toLowerCase()} className="hub-menu__item" disabled={busy || (lastOwnerLocked && r !== 'Owner')} onClick={() => { setRole(m.id, r); setOpenRoleSel(null); }} style={r === m.role ? { color: GOLD } : undefined}>{r}</button>
                            ))}
                          </RoleCard>
                        )}
                      </div>
                    ) : (
                      <div style={{ fontSize: 12, color: BONE_200, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", paddingRight: 14 }}>{m.role}</div>
                    )}
                    <div className="nums" style={{ fontSize: 12, color: INK_200, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{m.added}</div>
                    {editMode ? (
                      m.isCreator ? <span /> : (
                        <span {...checkboxProps(checked, () => toggleSel(m.id), `Select ${m.name || m.email || 'member'}`)} onClick={(e) => { e.stopPropagation(); toggleSel(m.id); }}
                          style={{ width: 18, height: 18, border: `1.4px solid ${checked ? GOLD : INK_500_FIELD}`, background: checked ? GOLD : "transparent", borderRadius: 3, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", justifySelf: "center" }}>
                          {checked && <Icon name="check" size={11} color="var(--accent-text)" />}
                        </span>
                      )
                    ) : (
                      <button aria-haspopup="menu" onClick={(e) => { e.stopPropagation(); setMenuPos(menuAt(e, 5)); setOpenInviteMenu(null); setOpenMenu(openMenu === m.id ? null : m.id); }}
                        aria-label="More" {...tip('More')}
                        className="hub-icon-btn"><Icon name="more" size={14} /></button>
                    )}
                  </div>
                  {!editMode && openMenu === m.id && menuPos && (
                    <div data-manage-team-dismiss-surface="true" className="hub-menu" onClick={(e) => e.stopPropagation()} style={{ left: menuPos.left, top: menuPos.top, zIndex: 1400, width: menuCardWidth() }}>
                      {[
                        ...(canManageMembers ? [{ label: "Invite user", onClick: () => { setOpenMenu(null); setInviteOpen(true); } }] : []),
                        ...(m.isCreator || !canManageMembers ? [] : [{ label: "Change role", onClick: () => { setOpenMenu(null); setEditMode(true); setOpenRoleSel(m.id); } }]),
                        { label: "View activity", onClick: () => { setOpenMenu(null); setActivityFor(m); } },
                        { label: "Copy email", disabled: !m.email, onClick: async () => {
                          setOpenMenu(null);
                          const result = await copyTextToClipboard(m.email, { surface: 'project_team_member_email' });
                          if (result.ok) { setError(''); setStatus('Email copied.'); }
                          else { setStatus(''); setError('Survey could not copy this email.'); }
                        } },
                        ...(m.isCreator || !canManageMembers ? [] : [{ label: "Remove from team", danger: true, onClick: () => { setOpenMenu(null); removeMember(m.id); } }]),
                      ].map(it => (
                        <button key={it.label} disabled={it.disabled || busy} onClick={it.onClick} className={`hub-menu__item${it.danger ? " is-danger" : ""}`}><TeamMenuIcon label={it.label} />{it.label}</button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}

            {/* Pending invites — real rows from project_invites. */}
            {shownInvites.map((inv) => {
              const isLink = !inv.target_email;
              const label = inviteLabel(inv);
              return (
                <div key={inv.id} data-kal31-project-invite={inv.id} style={{ position: "relative" }}>
                  <div className="access-grid" style={{ display: "grid", gap: 14, alignItems: "center", padding: "8px 10px", borderRadius: 6, minHeight: 50, boxSizing: "border-box", background: "var(--surface-2)" }}>
                    <div style={{ width: 30, height: 30, borderRadius: "50%", background: isLink ? 'var(--surface-3)' : INK_200, color: isLink ? BONE_100 : "var(--accent-text)", display: "grid", placeItems: "center", fontSize: 11, fontWeight: 800, flex: "none" }}>{isLink ? 'L' : initialsOf(inv.target_email)}</div>
                    <div style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
                      <div style={{ fontSize: 13, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{label}</div>
                      <div className="nums" style={{ fontFamily: MONO_FONT, fontSize: 11, color: INK_200, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{isLink ? buildInviteUrl(inv) : `expires ${fmtDate(inv.expires_at)}`}</div>
                    </div>
                    <div style={{ fontSize: 12, color: BONE_200, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", paddingRight: 14 }}>{roleLabel(inv.intended_role)}</div>
                    <div style={{ fontSize: 12, color: GOLD, fontWeight: 600 }}>Pending</div>
                    <button aria-haspopup="menu" onClick={(e) => { e.stopPropagation(); setMenuPos(menuAt(e, 3)); setOpenMenu(null); setOpenInviteMenu(openInviteMenu === inv.id ? null : inv.id); }}
                      aria-label="More" {...tip('More')}
                      className="hub-icon-btn"><Icon name="more" size={14} /></button>
                  </div>
                  {openInviteMenu === inv.id && menuPos && (
                    <div data-manage-team-dismiss-surface="true" className="hub-menu" onClick={(e) => e.stopPropagation()} style={{ left: menuPos.left, top: menuPos.top, zIndex: 1400, width: menuCardWidth() }}>
                      {[
                        { label: "Copy invite link", onClick: async () => {
                          setOpenInviteMenu(null);
                          const result = await copyTextToClipboard(buildInviteUrl(inv), { surface: 'project_pending_invite_link' });
                          if (result.ok) { setError(''); setStatus('Link copied.'); }
                          else { setStatus(''); setError('Survey could not copy this invite link.'); }
                        } },
                        ...(isLink ? [] : [{ label: "Resend invite", onClick: () => { setOpenInviteMenu(null); resendInvite(inv); } }]),
                        { label: "Revoke invite", danger: true, onClick: () => { setOpenInviteMenu(null); revokeInvite(inv); } },
                      ].map(it => (
                        <button key={it.label} disabled={busy} onClick={it.onClick} className={`hub-menu__item${it.danger ? " is-danger" : ""}`}><TeamMenuIcon label={it.label} />{it.label}</button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Footer. What an action answered stands where the count was, so the
              window never grows for it; two lines fit. */}
          <div data-on-ground="" style={{ padding: "0 16px", minHeight: 54, boxSizing: "border-box", borderTop: `1px solid ${INK_500}`, background: INK_800, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 14 }}>
            <span data-team-note={error ? "error" : status ? "status" : undefined} role={error ? "alert" : "status"}
              style={{ minWidth: 0, overflowWrap: "anywhere", ...(error || status
                ? { fontSize: 12, lineHeight: "16px", color: error ? C.dangerText : GOLD }
                : { fontSize: 11, color: INK_200, letterSpacing: 0, fontWeight: 600 }) }}>
              {error || status || (loadFailed && !collabRows.length ? "" : `${memberList.length} member${memberList.length === 1 ? "" : "s"}${pendingInvites.length ? ` · ${pendingInvites.length} pending` : ""}`)}
            </span>
            <button onClick={onClose} className="hub-btn" style={{ flex: "none" }}>Done</button>
          </div>
        </div>
      </div>
      {activityFor && <ActivityModal member={activityFor} projectId={projectId} onClose={() => setActivityFor(null)}/>}
      {inviteOpen && (
        <InviteModal
          project={project}
          currentUser={currentUser}
          canInvite={canInvite}
          onChanged={refresh}
          onClose={() => { setInviteOpen(false); refresh(); }}
        />
      )}
    </>
  );
}
