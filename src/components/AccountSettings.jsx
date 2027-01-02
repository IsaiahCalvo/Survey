/**
 * AccountSettings.jsx — Settings, over Home or an open document (KAL-1088).
 *
 * Named export `AccountSettings` ({ isOpen, onClose, onSignIn, initialTab }).
 * The window itself (the sections, the search, the phone's list) is the
 * suite's own, home/settingsWindow.js, the same in Walkthru and Plot. This
 * file mounts it, draws the Account page, and hands the other pages their
 * place: SettingsSecurity, SettingsPlan, SettingsConnected, SettingsSync,
 * CompanyPanel, and the small ones in SettingsPages.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useMSGraph } from '../contexts/MSGraphContext';
import { useFocusTrap } from '../hooks/useFocusTrap';
import usePhoneLayout from '../hooks/usePhoneLayout.js';
import Icon from '../Icons';
import { isFeatureOn } from '../featureFlags.js';
import { sendProfileChangeNote } from '../services/profileChangeNote.js';
import { accountDisplayName } from '../home/accountName.js';
import { Avatar } from '../home/HubShell.jsx';
import { OPEN_SETTINGS_EVENT } from '../home/openSettings.js';
import { settingsEntries, settingsSectionAsked, settingsSections } from '../home/settingsSections.js';
import { mountSettings, settingsIcon } from '../home/settingsWindow.js';
import '../home/settingsWindow.css';
import './AccountSettings.css';
import { failureWords } from '../utils/failureWords.js';
import {
  iconAccount, iconAnnotations, iconBell, iconCamera, iconChevronLeft, iconChevronRight, iconClose, iconCompany, iconCreditCard, iconHelp, iconLock, iconPlug,
  iconSearch, iconSettings, iconShieldCheck, iconSync,
} from '../utils/suiteIcons.js';
import { syncWords } from '../home/settingsSync.js';
import {
  ACCOUNT_DELETION_CONFIRMATION, deleteAccountButtonState, isAccountDeletionConfirmed,
} from './accountDeletionConfirm';
import { authErrorMessage } from './authFlow';
import CompanyPanel from './company/CompanyPanel.jsx';
import { useConfirmDialog, usePromptDialog } from './dialogPrompts';
import { profileNameParts } from './profileNameParts.js';
import SettingsConnected from './SettingsConnected.jsx';
import {
  AnnotationsPage, GeneralPage, HelpPage, MediaPage, NotificationsPage, PrivacyPage, deviceValue, emailValue,
} from './SettingsPages.jsx';
import SettingsPlan from './SettingsPlan.jsx';
import { Button, IntoPage, Note, Part, Row, SettingsContext, useSettings } from './settingsRows.jsx';
import SettingsSecurity from './SettingsSecurity.jsx';
import SettingsSync, { waitingHere } from './SettingsSync.jsx';

// A session refresh can replace the user object. Keep the current draft for
// the same person, but never carry names or providers across users.
export const AccountSettings = (props) => {
  const { user } = useAuth();
  return props.isOpen ? <SettingsDialog {...props} key={user?.id || 'guest'} /> : null;
};

const ICONS = {
  account: iconAccount, shieldCheck: iconShieldCheck, bell: iconBell, creditCard: iconCreditCard, settings: iconSettings, annotations: iconAnnotations, camera: iconCamera,
  plug: iconPlug, sync: iconSync, company: iconCompany, lock: iconLock, help: iconHelp,
  search: iconSearch, close: iconClose, chevronLeft: iconChevronLeft, chevronRight: iconChevronRight,
};
const icon = (name, size) => settingsIcon(ICONS[name], size);

function AccountPage() {
  const { user, updateProfile, signOut, deleteAccount } = useAuth();
  const { isAuthenticated: withMicrosoft, account: msAccount } = useMSGraph();
  const { ask, askTyped, fail, say, go, close, signIn } = useSettings();
  const [editing, setEditing] = useState(false);
  const [first, setFirst] = useState('');
  const [last, setLast] = useState('');
  const [busy, setBusy] = useState('');
  const saved = profileNameParts(user?.user_metadata);

  // A new account that came in through Microsoft has no name yet: take that one.
  useEffect(() => {
    const words = (withMicrosoft && msAccount && user && !user.user_metadata?.first_name && !user.user_metadata?.last_name ? msAccount.name || msAccount.username || '' : '').split(' ').filter(Boolean);
    if (!words.length) return;
    updateProfile({ first_name: words[0], last_name: words.length > 1 ? words.at(-1) : '', full_name: words.join(' ') })
      .catch((error) => console.error('Failed to sync Microsoft profile:', error));
  }, [withMicrosoft, msAccount, user, updateProfile]);

  if (!user) {
    return (
      <Part>
        <Row name="Not signed in" line="Sign in with your Kal Voe account to keep your work online and share it."><Button kind="accent" onClick={signIn}>Sign in</Button></Row>
      </Part>
    );
  }
  const name = [saved.first, saved.last].filter(Boolean).join(' ') || accountDisplayName(user);
  // Owner 2026-10-02: only a real change asks to be saved.
  const differs = first.trim() !== saved.first || last.trim() !== saved.last;
  const save = async (event) => {
    event.preventDefault();
    if (busy || !differs) return;
    fail('');
    if (!first.trim() || !last.trim()) { fail('Enter a first and last name.'); return; }
    setBusy('name');
    try {
      await updateProfile({ first_name: first.trim(), last_name: last.trim(), full_name: `${first.trim()} ${last.trim()}` });
      // The words claim a mail only when the server took the request.
      const told = await sendProfileChangeNote(['name']);
      say(`Your name has been updated.${told ? ' A confirmation email has been sent.' : ''}`);
      setEditing(false);
    } catch (error) {
      fail(authErrorMessage(error, 'Failed to update profile'));
    } finally { setBusy(''); }
  };
  const leave = async () => {
    try { await signOut(); close(); } catch (error) { fail(failureWords('Failed to sign out', error)); }
  };
  const remove = async () => {
    const typed = await askTyped({
      title: 'Delete account',
      message: 'This permanently removes your account, your documents, projects, issues, survey photos and audio, and the Walkthru walks you own, also for everyone you shared them with. Documents other people own stay with them, and walks in a shared Walkthru organization go to its next member. It is one account for Survey, Walkthru and Plot, so it is removed from all three.',
      label: `Type ${ACCOUNT_DELETION_CONFIRMATION} to continue`,
      confirmLabel: 'Continue',
      danger: true,
      canSubmit: isAccountDeletionConfirmed,
    });
    if (typed === null) return;
    if (!isAccountDeletionConfirmed(typed)) { fail(`Type ${ACCOUNT_DELETION_CONFIRMATION} to confirm account deletion.`); return; }
    if (!(await ask({
      title: 'Delete account?',
      message: 'This can\'t be undone. Your account and its data will be removed and you will be signed out. If Apple bills your plan, cancel it on your iPhone too, in Settings, your name, Subscriptions.',
      confirmLabel: 'Delete account',
      danger: true,
    }))) return;
    fail('');
    setBusy('delete');
    try { await deleteAccount(); close(); } catch (error) { fail(failureWords('Failed to delete account', error)); } finally { setBusy(''); }
  };
  const deleting = deleteAccountButtonState({ loading: busy === 'delete' });
  return (
    <>
      <Part>
        <div className="kvset-person">
          <span className="kvset-person__face"><Avatar initials={name.split(/\s+/).map((word) => word[0]).slice(0, 2).join('').toUpperCase()} id={user.id} size={40} /></span>
          <div className="kvset-words">
            <div className="kvset-person__name">{name}</div>
            <div className="kvset-person__mail">One Kal Voe account for Survey, Walkthru and Plot</div>
          </div>
          <span className="kvset-person__logo"><Icon name="kalvoe" size={22} /></span>
        </div>
        {editing ? (
          <form className="kvset-form" data-setting="name" onSubmit={save} aria-label="Your name">
            <div className="kvset-fields">
              <label className="kvset-field">First name<input className="kvset-input" value={first} onChange={(event) => setFirst(event.target.value)} autoComplete="given-name" disabled={Boolean(busy)} autoFocus /></label>
              <label className="kvset-field">Last name<input className="kvset-input" value={last} onChange={(event) => setLast(event.target.value)} autoComplete="family-name" disabled={Boolean(busy)} /></label>
            </div>
            <div className="kvset-buttons">
              <Button type="submit" kind="accent" disabled={Boolean(busy) || !differs} busy={busy === 'name'} doing="Saving…">Save</Button>
              <Button disabled={Boolean(busy)} onClick={() => { fail(''); setEditing(false); }}>Cancel</Button>
            </div>
          </form>
        ) : (
          <Row id="name" state={[saved.first, saved.last].filter(Boolean).join(' ') || 'Not set'}>
            <Button aria-label="Change your name" onClick={() => { setFirst(saved.first); setLast(saved.last); setEditing(true); }}>Change</Button>
          </Row>
        )}
        <Row id="email" line="You sign in with it, so it can’t be changed." state={user.email} />
      </Part>
      <Part><Row id="sign-out" line="Of Survey, on this device."><Button aria-label="Sign out of Survey" onClick={leave}>Sign out</Button></Row></Part>
      <Part danger>
        <Row id="delete-account" line={<>Removes everything in all three apps. <button type="button" className="kvset-link" onClick={() => go('privacy', 'download-data')}>Download your data first</button></>}>
          <Button kind="danger" aria-label="Delete account" disabled={deleting.disabled} busy={busy === 'delete'} doing="Deleting…" onClick={remove}>Delete</Button>
        </Row>
      </Part>
    </>
  );
}

const PAGES = {
  account: AccountPage, security: SettingsSecurity, notifications: NotificationsPage, plan: SettingsPlan, general: GeneralPage, annotations: AnnotationsPage,
  media: MediaPage, 'connected-services': SettingsConnected, company: CompanyPanel, privacy: PrivacyPage, help: HelpPage,
};

function SettingsDialog({ onClose, onSignIn = null, initialTab = null }) {
  const { user } = useAuth();
  const phone = usePhoneLayout();
  const signedIn = Boolean(user);
  const sections = useMemo(() => settingsSections('survey', { signedIn }), [signedIn]);
  const entries = useMemo(() => {
    const missing = new Set([
      ...(isFeatureOn('default-units') ? [] : ['units']), ...(isFeatureOn('guest-links') ? [] : ['guest-links']), ...(isFeatureOn('snap-content') ? [] : ['snap-drawing']),
      ...(isFeatureOn('survey-agent') ? [] : ['ai-assistant']), ...(isFeatureOn('drive-sync-back') ? [] : ['save-back']), ...(isFeatureOn('offline-docs') ? [] : ['kept-here']), ...(signedIn ? [] : ['start']),
    ]);
    return settingsEntries('survey', { signedIn, phone }).filter((one) => one.kind !== 'setting' || !missing.has(one.id));
  }, [signedIn, phone]);
  const [section, setSection] = useState(() => settingsSectionAsked(initialTab, sections));
  const [page, setPage] = useState(null); // the place the suite's window gives a section
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [asking, setAsking] = useState(false);
  const [askConfirm, confirmDialog] = useConfirmDialog();
  const [askPrompt, promptDialog] = usePromptDialog();
  const dialogRef = useRef(null);
  const frameRef = useRef(null);
  const windowRef = useRef(null);
  const values = useRef(new Map()); // what the server said a setting is set to
  const userRef = useRef(user);
  userRef.current = user;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const signIn = useCallback(() => { closeRef.current(); onSignIn?.(); }, [onSignIn]);

  useLayoutEffect(() => {
    const shown = settingsSectionAsked(initialTab, sections);
    const state = (id) => {
      if (id === 'general') return deviceValue('appearance');
      if (id === 'plan') return values.current.get('plan-current') || '';
      if (id === 'sync') {
        const words = syncWords({ online: navigator.onLine !== false, waiting: waitingHere(userRef.current?.id) });
        return { text: words.label, bad: words.state !== 'ok' };
      }
      return '';
    };
    const made = mountSettings(frameRef.current, {
      app: 'survey', sections, entries, icon, shown, asked: Boolean(initialTab),
      onSection: (id) => { setError(''); setMessage(''); setSection(id); },
      onClose: () => closeRef.current(),
      value: (id) => (id === 'name' ? [profileNameParts(userRef.current?.user_metadata)].map(({ first, last }) => `${first} ${last}`.trim())[0]
        : id === 'email' ? userRef.current?.email || ''
          : id.startsWith('email-') ? emailValue(userRef.current, id) : values.current.get(id) || deviceValue(id)),
      state,
      signIn,
    });
    windowRef.current = made;
    setPage(made.page);
    return () => { made.destroy(); windowRef.current = null; setPage(null); };
  // The window is made once; sections and entries reach it through update().
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { windowRef.current?.update({ sections, entries }); }, [sections, entries]);
  // See plans, pressed from a page of this very window (OneDrive is part of Pro).
  useEffect(() => {
    const onAsked = (event) => { if (event.detail?.tab) windowRef.current?.show(settingsSectionAsked(event.detail.tab, sections)); };
    window.addEventListener(OPEN_SETTINGS_EVENT, onAsked);
    return () => window.removeEventListener(OPEN_SETTINGS_EVENT, onAsked);
  }, [sections]);

  // Escape, and Back on a phone: out of a page, out of the search, then closed.
  const stepBack = () => { if (windowRef.current?.back() || windowRef.current?.escape()) return; onClose(); };
  useFocusTrap(dialogRef, !asking, { onEscape: stepBack, autoFocus: false });
  useEffect(() => { windowRef.current?.focus(); }, []);

  const withQuestion = useCallback(async (put, words) => {
    setAsking(true); // the question owns the keyboard while it is up
    try { return await put(words); } finally { setAsking(false); }
  }, []);
  const notesRef = useRef(null);
  useEffect(() => { if (error || message) notesRef.current?.scrollIntoView({ block: 'nearest' }); }, [error, message]);
  const shared = useMemo(() => ({
    fail: (words) => { setMessage(''); setError(words); },
    say: (words) => { setError(''); setMessage(words); },
    ask: (words) => withQuestion(askConfirm, words),
    askTyped: (words) => withQuestion(askPrompt, words),
    go: (id, setting) => windowRef.current?.show(id, setting),
    close: () => closeRef.current(),
    signIn,
    showValue: (id, value) => { if (values.current.get(id) !== value) { values.current.set(id, value); windowRef.current?.refresh(); } },
  }), [askConfirm, askPrompt, signIn, withQuestion]);

  const Page = PAGES[section];
  return (
    <div className="account-settings-overlay kvset-scrim" onClick={onClose}>
      <span style={{ display: 'contents' }} onClick={(event) => event.stopPropagation()}>{promptDialog}{confirmDialog}</span>
      <div className="account-settings-modal kvset-dialog" ref={dialogRef} role="dialog" aria-modal="true" aria-label="Settings" tabIndex={-1} onClick={(event) => event.stopPropagation()}>
        <div ref={frameRef} style={{ display: 'flex', flex: '1 1 auto', minWidth: 0, minHeight: 0 }} />
        <IntoPage page={page}>
          <SettingsContext.Provider value={shared}>
            {(error || message) && <div ref={notesRef}><Note bad={Boolean(error)}>{error || message}</Note></div>}
            {section === 'sync' ? <SettingsSync userId={user.id} /> : <Page />}
          </SettingsContext.Provider>
        </IntoPage>
      </div>
    </div>
  );
}
