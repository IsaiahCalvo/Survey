/**
 * CompanyPanel.jsx — Settings > Company.
 *
 * The company workspace: one list of a company's people with roles (owner,
 * admin, member), invites by email, seats, the shared storage pool and the
 * activity log the database writes for every project, document, share and
 * people change. Pro is for a person; this is the part a company pays
 * Enterprise for (/mnt/project-files/security/pro-vs-enterprise.md).
 *
 * The database checks every action's role itself (companyService.js); the
 * buttons here are hidden for people who could not use them anyway.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { settingLabel } from '../../home/settingsSections.js';
import { deliverGeneratedFile } from '../../utils/xfdfExport/deliverFile.js';
import {
  SEAT_PRICE_USD,
  ACTIVITY_KINDS, ACTIVITY_PAGE_SIZE, acceptCompanyInvite, activitySentence, activityToCsv,
  cancelCompanyInvite, createCompany, declineCompanyInvite, deleteCompany, formatBytesShort,
  getMyCompany, inviteToCompany, leaveCompany, listCompanyActivity, listCompanyInvites,
  listCompanyMembers, myCompanyInvites, removeFromCompany, renameCompany, roleLabel, setCompanyRole,
  companyBillingUrl, companyCheckoutUrl, minSeatsFor, seatsCost, emailCompanyInvite, inviteEmailSummary, companyFileSlug,
} from '../../services/companyService.js';
import { buildBillingReturnUrl, isPurchaseUiHidden, openDeferredExternalDestination } from '../../utils/accountPlatform';
import CompanySignOn from './CompanySignOn.jsx';
import './CompanyPanel.css';
import { failureWords } from '../../utils/failureWords.js';
import { Button, Empty, Failed, Note, Part, Pick, Row, Waiting, useSettings } from '../settingsRows.jsx';
import useLoadAgainWhenBack from '../../hooks/useLoadAgainWhenBack.js';
import { shortDate } from '../../utils/dateWords.js';
import { localDay } from '../../utils/localDay.js';

const ROLE_OPTIONS = [
  { value: 'member', label: 'Member' },
  { value: 'admin', label: 'Admin' },
  { value: 'owner', label: 'Owner' },
];
const INVITE_ROLE_OPTIONS = ROLE_OPTIONS.slice(0, 2);
const CSV_MAX_ROWS = 10000;

const when = (iso) => {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return shortDate(date, { time: true });
};
const day = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '');

function parseEmails(raw) {
  return [...new Set((raw || '').split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean))];
}

function Meter({ used, limit, label }) {
  const pct = limit > 0 ? Math.min(100, (used / limit) * 100) : 0;
  return (
    <div className="kvset-meter" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={limit} aria-valuenow={used}>
      <span style={{ width: `${Math.max(pct, used > 0 ? 1 : 0)}%` }} />
    </div>
  );
}

const Face = ({ children }) => <span className="company-avatar">{children}</span>;

/* ---------- No company yet: invites waiting + create ---------- */
function NoCompany({ onChanged, setError, setMessage }) {
  const [invites, setInvites] = useState(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    myCompanyInvites().then((rows) => { if (live) setInvites(rows); }).catch((err) => { if (live) { setInvites([]); setError(failureWords('Could not check for company invites', err)); } });
    return () => { live = false; };
  }, [setError]);

  const run = async (fn, done) => {
    setBusy(true); setError(''); setMessage('');
    try { await fn(); if (done) setMessage(done); await onChanged(); } catch (err) { setError(failureWords('That change was not saved', err)); } finally { setBusy(false); }
  };

  return (
    <div className="kvset-page" data-setting="company-start">
      {invites && invites.length > 0 && (
        <Part title="You are invited">
          {invites.map((inv) => (
            <Row wide key={inv.id} name={inv.organization_name} line={`${inv.invited_by_email ? `${inv.invited_by_email} invited you` : 'You are invited'} as ${roleLabel(inv.role).toLowerCase()}.`}>
              <Button disabled={busy} aria-label={`Decline ${inv.organization_name}`} onClick={() => run(async () => {
                await declineCompanyInvite(inv.id);
                // The list is only read on open, so the row goes here (#2610).
                setInvites((rows) => rows.filter((row) => row.id !== inv.id));
              }, 'Invite declined.')}>Decline</Button>
              <Button kind="accent" disabled={busy} aria-label={`Join ${inv.organization_name}`} onClick={() => run(() => acceptCompanyInvite(inv.id), `You joined ${inv.organization_name}.`)}>Join</Button>
            </Row>
          ))}
        </Part>
      )}
      <Part title="Start a company">
        <form className="kvset-form" onSubmit={(e) => { e.preventDefault(); if (name.trim()) run(() => createCompany(name.trim()), 'Your company is ready. Invite your people below.'); }}>
          <p className="kvset-line" style={{ margin: 0 }}>One list of your people for Survey, Walkthru and Plot, with roles, shared storage and a log of who did what. To join a company instead, ask its admin to invite you by email.</p>
          <label className="kvset-field">Company name
            <input className="kvset-input" value={name} maxLength={120} placeholder="Acme Builders" onChange={(e) => setName(e.target.value)} disabled={busy} />
          </label>
          <div className="kvset-buttons"><Button type="submit" kind="accent" disabled={busy || !name.trim()}>Create</Button></div>
        </form>
      </Part>
    </div>
  );
}

/* ---------- People ---------- */
function People({ company, members, invites, isAdmin, isOwner, me, user, reload, setError, setMessage }) {
  const { ask: askConfirm } = useSettings();
  const [emails, setEmails] = useState('');
  const [inviteRole, setInviteRole] = useState('member');
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(null); // user_id of the row asking how to remove
  const [handoff, setHandoff] = useState(me);

  const admins = members.filter((m) => m.role === 'owner' || m.role === 'admin');
  const seatsLeft = Math.max(0, company.seat_limit - company.seats_used);

  const act = async (fn, done) => {
    setBusy(true); setError(''); setMessage('');
    try { await fn(); if (done) setMessage(done); await reload(); } catch (err) { setError(failureWords('That change was not saved', err)); } finally { setBusy(false); }
  };

  const sendInvites = async (e) => {
    e.preventDefault();
    const list = parseEmails(emails);
    if (list.length === 0) return;
    setBusy(true); setError(''); setMessage('');
    const sent = [];
    const failed = [];
    const inviterName = user?.user_metadata?.full_name || user?.user_metadata?.name || user?.email || '';
    const appOrigin = typeof window !== 'undefined' ? window.location.origin : '';
    for (const email of list) {
      try {
        const inviteId = await inviteToCompany(company.id, email, inviteRole);
        sent.push({ address: email, email: inviteId ? await emailCompanyInvite(inviteId, { inviterName, appOrigin }) : 'failed' });
      } catch (err) { failed.push({ email, why: err.message }); }
    }
    setBusy(false);
    if (sent.length) setMessage(inviteEmailSummary(sent));
    // What did not go stays typed, and says which one it was.
    setEmails(failed.map((f) => f.email).join(', '));
    if (failed.length) setError(failed.map((f) => (list.length > 1 ? `${f.email}: ${f.why}` : f.why)).join(' '));
    await reload();
  };

  // Owners change any role; admins move people between admin and member.
  const canEditRole = (m) => isAdmin && m.user_id !== me && (isOwner || m.role !== 'owner');
  const canRemove = (m) => m.user_id !== me && (isOwner || (isAdmin && m.role !== 'owner'));

  const emailAgain = async (inv) => {
    setBusy(true); setError(''); setMessage('');
    const how = await emailCompanyInvite(inv.id, {
      inviterName: user?.user_metadata?.full_name || user?.user_metadata?.name || user?.email || '',
      appOrigin: window.location.origin,
    });
    setBusy(false);
    if (how === 'sent') setMessage(`Emailed ${inv.email} again.`);
    else if (how === 'needs-plan') setError('Invite emails need Pro or a paid company plan.');
    else if (how === 'recent') setError(`We emailed ${inv.email} a few minutes ago. You can email them again 10 minutes after the last one.`);
    else setError(`Could not email ${inv.email} right now. Try again in a minute.`);
  };
  const changeRole = (m) => (role) => act(async () => {
    if (role === 'owner' && !(await askConfirm({
      title: 'Make an owner?',
      message: `${m.email} will be able to change anyone's role, remove anyone and delete the company.`,
      confirmLabel: 'Make owner',
    }))) return;
    await setCompanyRole(company.id, m.user_id, role);
  });
  return (
    <Part title={settingLabel('company-people')} data-setting="company-people" action={<span className="kvset-state">{`${company.member_count} of ${company.seat_limit} seats`}{invites.length > 0 ? `, ${invites.length} invited` : ''}</span>}>
      {isAdmin && (
        <form className="kvset-form" onSubmit={sendInvites}>
          <label className="kvset-field">Invite by email
            <input id="company-invite-emails" className="kvset-input" value={emails} placeholder="name@company.com, another@company.com"
              onChange={(e) => setEmails(e.target.value)} disabled={busy || seatsLeft === 0} />
          </label>
          <div className="kvset-buttons">
            <Pick label="Role for new people" value={inviteRole} options={INVITE_ROLE_OPTIONS} onChange={setInviteRole} disabled={busy} width={110} />
            <Button type="submit" kind="accent" disabled={busy || seatsLeft === 0 || parseEmails(emails).length === 0}>Invite</Button>
          </div>
          {seatsLeft === 0 && <p className="kvset-line" style={{ margin: 0 }}>All seats are taken. Remove someone, or an owner adds seats above.</p>}
        </form>
      )}
      {members.map((m) => [
        <Row wide
          key={m.user_id} service logo={<Face>{(m.full_name || m.email || '?').slice(0, 1).toUpperCase()}</Face>}
          name={`${m.full_name || m.email}${m.user_id === me ? ' (you)' : ''}`}
          line={`${m.full_name ? `${m.email} · ` : ''}${m.last_sign_in_at ? `Last signed in ${day(m.last_sign_in_at)}` : 'Never signed in'} · ${formatBytesShort(m.storage_bytes)}`}
        >
          {canEditRole(m) ? <Pick label={`Role for ${m.email}`} value={m.role} options={isOwner ? ROLE_OPTIONS : INVITE_ROLE_OPTIONS} onChange={changeRole(m)} disabled={busy} width={100} />
            : <span className="kvset-state">{roleLabel(m.role)}</span>}
          {canRemove(m) && removing !== m.user_id && <Button disabled={busy} aria-label={`Remove ${m.email}`} onClick={() => { setHandoff(me); setRemoving(m.user_id); }}>Remove</Button>}
        </Row>,
        removing === m.user_id && (
          <div key="remove" className="kvset-form">
            <p className="kvset-line" style={{ margin: 0 }}>Take {m.full_name || m.email} out of {company.name}? They keep their own account and projects.</p>
            <label className="company-check">
              <input type="checkbox" checked={Boolean(handoff)} onChange={(e) => setHandoff(e.target.checked ? me : null)} />
              Give an admin edit access to the projects they made while in the company
            </label>
            {handoff && admins.length > 1 && (
              <Pick label="Who gets their projects" value={handoff}
                options={admins.filter((a) => a.user_id !== m.user_id).map((a) => ({ value: a.user_id, label: a.full_name || a.email }))}
                onChange={setHandoff} disabled={busy} width={220} />
            )}
            <div className="kvset-buttons">
              <Button kind="danger" disabled={busy}
                onClick={() => act(async () => {
                  const handed = await removeFromCompany(company.id, m.user_id, handoff || null);
                  setRemoving(null);
                  setMessage(`Removed ${m.email}.${handed ? ` ${handed} project${handed === 1 ? '' : 's'} handed over.` : ''}`);
                })}>Remove</Button>
              <Button disabled={busy} onClick={() => setRemoving(null)}>Cancel</Button>
            </div>
          </div>
        ),
      ])}
      {invites.map((inv) => (
        <Row wide key={inv.id} service logo={<Face>@</Face>} name={inv.email} line={`Invited as ${roleLabel(inv.role).toLowerCase()} · sent ${day(inv.created_at)} · ends ${day(inv.expires_at)}`}>
          {isAdmin && (
            <>
              <Button disabled={busy} aria-label={`Email ${inv.email} again`} onClick={() => emailAgain(inv)}>Email again</Button>
              <Button disabled={busy} aria-label={`Cancel the invite for ${inv.email}`} onClick={() => act(() => cancelCompanyInvite(inv.id), `Invite for ${inv.email} canceled.`)}>Cancel</Button>
            </>
          )}
        </Row>
      ))}
    </Part>
  );
}

/* ---------- Activity log ---------- */
function Activity({ company, members, version, setError }) {
  const [rows, setRows] = useState([]);
  const [kind, setKind] = useState('all');
  const [actor, setActor] = useState('');
  const [loading, setLoading] = useState(false);
  const [more, setMore] = useState(false);
  const [note, setNote] = useState('');
  const [failed, setFailed] = useState(false);
  const chipsRef = useRef(null);
  // The latest read. A slow answer to an earlier pick must not land over it.
  const readRef = useRef(0);

  const load = useCallback(async (beforeId = null) => {
    const read = ++readRef.current;
    setLoading(true);
    setFailed(false);
    try {
      const page = await listCompanyActivity(company.id, { beforeId, actorId: actor || null, kind });
      if (read !== readRef.current) return;
      setRows((prev) => (beforeId ? [...prev, ...page] : page));
      setMore(page.length === ACTIVITY_PAGE_SIZE);
    } catch (err) {
      if (read !== readRef.current) return;
      if (!beforeId) setRows([]);
      setFailed(true);
      setError(failureWords('Could not load the activity log', err));
    } finally { if (read === readRef.current) setLoading(false); }
  }, [company.id, actor, kind, setError]);

  // version moves on every change made on this page, so the log shows it.
  useEffect(() => { load(null); }, [load, version]);
  useLoadAgainWhenBack(failed && !loading && rows.length === 0, () => { setError(''); load(null); });

  const download = async () => {
    setNote('Getting the whole log…');
    try {
      const all = [];
      let before = null;
      while (all.length < CSV_MAX_ROWS) {
        const page = await listCompanyActivity(company.id, { beforeId: before, actorId: actor || null, kind, limit: 1000 });
        all.push(...page);
        if (page.length < 1000) break;
        before = page[page.length - 1].id;
      }
      const slug = companyFileSlug(company.name);
      await deliverGeneratedFile({
        data: `\ufeff${activityToCsv(all)}`,
        fileName: `${slug}-activity-${localDay()}.csv`,
        mimeType: 'text/csv',
        title: 'Save activity log',
        filterName: 'CSV',
        extensions: ['csv'],
      });
      setNote(`Downloaded ${all.length} ${all.length === 1 ? 'row' : 'rows'}.`);
    } catch (err) { setNote(''); setError(failureWords('Could not download the log.', err)); }
  };

  const actorOptions = useMemo(() => [{ value: '', label: 'Everyone' },
    ...members.map((m) => ({ value: m.user_id, label: m.full_name || m.email }))], [members]);

  return (
    <Part title={settingLabel('company-activity')} data-setting="company-activity">
      <div className="kvset-form">
        <p className="kvset-line" style={{ margin: 0 }}>Who made, shared, moved, marked up or deleted what. Only owners and admins see it, and nobody can edit it.</p>
        <div className="company-chips" role="group" aria-label="What to show" ref={chipsRef}>
          {ACTIVITY_KINDS.map((k) => (
            <button key={k.id} type="button" className={`company-chip${kind === k.id ? ' is-on' : ''}`} aria-pressed={kind === k.id} onClick={() => setKind(k.id)}>{k.label}</button>
          ))}
        </div>
        <div className="kvset-buttons">
          <Pick label="Person" value={actor} options={actorOptions} onChange={setActor} width={180} />
          <Button onClick={download} disabled={rows.length === 0}>Download CSV</Button>
          <span className="kvset-state" role="status" aria-live="polite">{note}</span>
        </div>
      </div>
      {rows.length === 0 ? (
        loading ? <Waiting rows={3} />
          : failed ? <Failed onRetry={() => { setError(''); load(null); chipsRef.current?.querySelector('[aria-pressed="true"]')?.focus(); }}>The activity log didn't load.</Failed>
            : kind !== 'all' || actor ? (
              <Row name="Nothing matches what you picked."><Button onClick={() => { setKind('all'); setActor(''); chipsRef.current?.querySelector('button')?.focus(); }}>Show all</Button></Row>
            ) : <Empty>Nothing here yet.</Empty>
      ) : (
        <ul className="company-log" aria-label="Activity">
          {rows.map((r) => (
            <li key={r.id} className="company-log-row">
              <span className="company-log-text">{activitySentence(r)}</span>
              <time className="company-log-when" dateTime={r.created_at}>{when(r.created_at)}</time>
            </li>
          ))}
        </ul>
      )}
      {more && <div className="kvset-form"><div className="kvset-buttons"><Button busy={loading} doing="Loading…" disabled={loading} onClick={() => load(rows[rows.length - 1]?.id)}>Show older</Button></div></div>}
    </Part>
  );
}

/* ---------- The panel ---------- */
// The owner pays for the whole company on one bill: pick a seat count, go
// to checkout; once paid, the first seats' people get Enterprise (the
// payments listener sets billing_status and seat_limit).
function Billing({ company, paid, isOwner, setError }) {
  const least = minSeatsFor(company);
  const [seats, setSeats] = useState(String(Math.max(least, company.seat_limit || 0)));
  const [opening, setOpening] = useState(false);
  if (isPurchaseUiHidden()) return null;
  const count = Math.floor(Number(seats));
  const valid = Number.isFinite(count) && count >= least && count <= 1000;

  const open = async (getUrl) => {
    if (opening) return;
    setOpening(true); setError('');
    // Claim the tab inside the click; one opened after the await is blocked.
    const tab = openDeferredExternalDestination();
    try { await tab.navigate(await getUrl()); } catch (err) { tab.cancel(); setError(failureWords('Could not open billing', err)); } finally { setOpening(false); }
  };

  if (paid || company.billing_status === 'past_due') {
    return isOwner ? (
      <Row name="Seats and card" line="Only the owner who paid can open it.">
        <Button disabled={opening} aria-label="Manage the company's billing" onClick={() => open(() => companyBillingUrl(buildBillingReturnUrl()))}>Manage</Button>
      </Row>
    ) : null;
  }
  if (!isOwner) return <Row name="Plan" line="Until an owner pays for the company plan, everyone keeps their own plan." />;
  return (
    <form className="kvset-form" onSubmit={(e) => {
      e.preventDefault();
      if (valid) open(() => companyCheckoutUrl(company.id, count, buildBillingReturnUrl()));
    }}>
      <label className="kvset-field">Seats
        <input id="company-seats" type="number" inputMode="numeric" min={least} max={1000} step={1} value={seats}
          className="kvset-input company-seats-input" onChange={(e) => setSeats(e.target.value)} disabled={opening} />
      </label>
      <p className="kvset-line" style={{ margin: 0 }}>
        {valid ? `${seatsCost(count)}, $${SEAT_PRICE_USD} per person. ` : `At least ${least} seats. `}
        Everyone in a seat gets Survey Enterprise. Until then, people keep their own plan.
      </p>
      <div className="kvset-buttons"><Button type="submit" kind="accent" disabled={opening || !valid}>{valid ? `Pay for ${count} seats` : 'Pay for seats'}</Button></div>
    </form>
  );
}

export default function CompanyPanel() {
  const { user } = useAuth();
  const me = user?.id || null;
  const [company, setCompany] = useState(undefined); // undefined = loading, null = none
  const [members, setMembers] = useState([]);
  const [invites, setInvites] = useState([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const { ask: askConfirm } = useSettings();
  const [version, setVersion] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);

  const reload = useCallback(async () => {
    setVersion((v) => v + 1);
    try {
      const next = await getMyCompany();
      setLoadFailed(false);
      setCompany(next || null);
      if (next) {
        const admin = next.my_role === 'owner' || next.my_role === 'admin';
        const [people, open] = await Promise.all([
          listCompanyMembers(next.id),
          admin ? listCompanyInvites(next.id) : Promise.resolve([]),
        ]);
        setMembers(people);
        setInvites(open);
      }
    } catch (err) {
      setLoadFailed(true);
      setError(failureWords('Could not load your company', err));
    }
  }, []);

  useEffect(() => { reload(); }, [reload]);
  const loadAgain = () => { setLoadFailed(false); setError(''); reload(); };
  useLoadAgainWhenBack(company === undefined && loadFailed, loadAgain);

  // The banner sits at the top of a long, scrolled panel: an error from the
  // domain or invite rows further down landed out of sight, so the button
  // seemed to do nothing. Bring a new error or message into view.
  const bannerRef = useRef(null);
  useEffect(() => {
    if (error || message) bannerRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [error, message]);

  const banner = (error || message) && <div ref={bannerRef}><Note bad={Boolean(error)}>{error || message}</Note></div>;

  // A failed read is not "no company": never offer to start one over it.
  if (company === undefined) {
    return loadFailed ? <Part><Failed onRetry={loadAgain}>{error || 'Could not load your company.'}</Failed></Part> : <Part><Waiting rows={3} label="Loading your company…" /></Part>;
  }
  if (!company) return <>{banner}<NoCompany onChanged={reload} setError={setError} setMessage={setMessage} /></>;

  const isOwner = company.my_role === 'owner';
  const isAdmin = isOwner || company.my_role === 'admin';
  const ownerCount = members.filter((m) => m.role === 'owner').length;
  const paid = company.billing_status === 'active' || company.billing_status === 'trialing';

  const act = async (fn, done) => {
    setBusy(true); setError(''); setMessage('');
    try { await fn(); if (done) setMessage(done); await reload(); } catch (err) { setError(failureWords('That change was not saved', err)); } finally { setBusy(false); }
  };

  const leave = async () => {
    if (!(await askConfirm({ title: `Leave ${company.name}?`, message: 'You go back to the plan on your own account. An admin can invite you again.', confirmLabel: 'Leave company', danger: true }))) return;
    act(() => leaveCompany(company.id), `You left ${company.name}.`);
  };
  const remove = async () => {
    if (!(await askConfirm({ title: `Delete ${company.name}?`, message: 'The people list, invites and activity log are deleted. Everyone keeps their own account and projects.', confirmLabel: 'Delete company', danger: true }))) return;
    act(() => deleteCompany(company.id), 'Company deleted.');
  };
  return (
    <>
      {banner}
      <Part>
        {renaming ? (
          <form className="kvset-form" onSubmit={(e) => { e.preventDefault(); act(async () => { await renameCompany(company.id, name); setRenaming(false); }, 'Company renamed.'); }}>
            <label className="kvset-field">Company name
              <input id="company-rename" className="kvset-input" value={name} maxLength={120} autoFocus onChange={(e) => setName(e.target.value)} disabled={busy} />
            </label>
            <div className="kvset-buttons">
              <Button type="submit" kind="accent" disabled={busy || !name.trim()}>Save</Button>
              <Button onClick={() => setRenaming(false)} disabled={busy}>Cancel</Button>
            </div>
          </form>
        ) : (
          <Row name={company.name} line={`You are ${{ owner: 'an owner', admin: 'an admin' }[company.my_role] || 'a member'}.`}>
            {isAdmin && <Button onClick={() => { setName(company.name); setRenaming(true); }}>Rename</Button>}
          </Row>
        )}
        <div className="kvset-row">
          <div className="kvset-words"><div className="kvset-name">Shared storage</div><Meter label="Shared storage" used={company.storage_used_bytes} limit={company.storage_limit_bytes} /></div>
          <div className="kvset-control"><span className="kvset-state">{formatBytesShort(company.storage_used_bytes)} of {formatBytesShort(company.storage_limit_bytes)}</span></div>
        </div>
        <Row name="Company plan" state={paid ? 'Enterprise' : company.billing_status === 'past_due' ? 'Payment due' : 'Not paid yet'} stateTone={company.billing_status === 'past_due' ? 'bad' : ''} />
        <Billing key={`${company.id}:${company.seat_limit}:${company.seats_used}`} company={company} paid={paid} isOwner={isOwner} setError={setError} />
      </Part>

      <People company={company} members={members} invites={invites} isAdmin={isAdmin} isOwner={isOwner} me={me} user={user}
        reload={reload} setError={setError} setMessage={setMessage} />

      {isAdmin && <CompanySignOn company={company} reload={reload} setError={setError} setMessage={setMessage} />}

      {isAdmin && <Activity company={company} members={members} version={version} setError={setError} />}

      <Part danger data-setting="company-leave">
        {!(isOwner && ownerCount <= 1) && (
          <Row name="Leave this company" line="Your projects and documents stay yours."><Button kind="danger" disabled={busy} aria-label="Leave company" onClick={leave}>Leave</Button></Row>
        )}
        {isOwner && (
          <Row name="Delete this company" line={paid ? 'Cancel the company plan first.' : 'Everyone keeps their own account, projects and documents.'}>
            <Button kind="danger" disabled={busy || paid} aria-label="Delete company" onClick={remove}>Delete</Button>
          </Row>
        )}
      </Part>
    </>
  );
}
