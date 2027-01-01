/**
 * AccountSettings.jsx — modal for profile, connected services, and subscription management.
 *
 * Named export `AccountSettings` ({ isOpen, onClose }); a tabbed modal driven
 * by useAuth + useMSGraph. General tab edits name/password and deletes account;
 * Connected Services links Microsoft/Google; Subscription shows Free/Pro/
 * Enterprise plans, reads `user_subscriptions` from Supabase, and launches
 * StripeCheckout / the billing portal. Embeds <UsageIndicator/> on the Usage tab.
 */
import { useState, useEffect, useRef } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { lastInputWasKeyboard } from '../utils/keyboardModality.js';
import { useMSGraph } from '../contexts/MSGraphContext';
import { getSupabaseSession, supabase } from '../supabaseClient';
import StripeCheckout from './StripeCheckout';
import PhonePlans from '../phonePlans/PhonePlans.jsx';
import { hasPhoneStore, surveyPlansApi, phoneStore } from '../mobile/phoneStore.js';
import BrowserSignInWait from './BrowserSignInWait.jsx';
import { driveCall } from '../services/driveFilesClient.js';
import { useProLock } from '../hooks/useProLock.js';
import UsageIndicator from './UsageIndicator';
import './AccountSettings.css';
import PasswordRequirements from './PasswordRequirements';
import { provenFactors } from '../utils/secondStep.js';
import { AUTH_SERVER_HICCUP_MESSAGE, authErrorMessage, passwordMeetsRequirements } from './authFlow';
import TurnstileWidget, { TURNSTILE_ENABLED } from './TurnstileWidget';
import Icon from '../Icons';
import { useConfirmDialog, usePromptDialog } from './dialogPrompts';
import {
  ACCOUNT_DELETION_CONFIRMATION,
  deleteAccountButtonState,
  isAccountDeletionConfirmed,
} from './accountDeletionConfirm';
import ConnectedAgentsPanel from './ConnectedAgentsPanel.jsx';
import CrashReportsPanel from './CrashReportsPanel';
import CompanyPanel from './company/CompanyPanel.jsx';
import { isFeatureOn } from '../featureFlags.js';
import { makeSurveyAgentCaller } from '../agent/surveyAgentClient.js';
import { scrollTabIntoStrip } from './settingsTabStrip.js';
import usePhoneLayout from '../hooks/usePhoneLayout.js';
import { COMPANY_FLAG, getMyCompany } from '../services/companyService.js';
import { downloadMyData } from '../services/accountExport';
import {
  readAnnotationSnapping,
  writeAnnotationSnapping,
  readSnapContent,
  writeSnapContent,
  readSnapAngle,
  writeSnapAngle,
  SNAP_ANGLE_CHOICES,
  readUnits,
  writeUnits,
  readTextboxAutoFit,
  writeTextboxAutoFit,
  subscribeAnnotationPreferences,
} from '../utils/annotationPreferences';
import {
  buildBillingReturnUrl,
  isGoogleSignInHidden,
  isPurchaseUiHidden,
  openDeferredExternalDestination,
  resolveSubscriptionQuery,
  SUBSCRIPTION_LOAD_FAILED_TEXT,
} from '../utils/accountPlatform';
import { readUsageStatsOff, writeUsageStatsOff } from '../utils/surveyAnalytics';
import { readAppearance, writeAppearance } from '../appearance.js';
import { IMPROVE_SURVEY_POLICY_VERSION } from '../legal/legalVersions';
import { useTooltip } from './Tooltip';
import ButtonGroup from './ButtonGroup.jsx';
import Expander from './Expander.jsx';
import { SURVEY_SUPPORT_EMAIL } from '../services/supportContact.js';
import { profileNameParts } from './profileNameParts.js';
import { GUEST_LINK_DURATIONS, guestLinkDefaultDuration } from '../services/guestLinks.js';
import { linkedAccountRows, unlinkConfirmWords } from './linkedAccountsModel.js';
import { failureWords } from '../utils/failureWords.js';
import useLoadAgainWhenBack from '../hooks/useLoadAgainWhenBack.js';
import { accountsUrl, usesAccountsPage } from '../utils/kalvoeAccounts.js';
import BusyLabel from './BusyLabel';
import { isElectronApp } from '../utils/layoutMode.js';

// "1 week" reads "1w" on the button; its full words are its name.
const SHORT_DURATION = { '4 hours': '4h', '1 day': '1d', '1 week': '1w', '1 month': '1mo', '2 months': '2mo', '6 months': '6mo' };
const SUBSCRIPTION_TIMEOUT_MS = 10_000;

// What each plan has, said once for the cards and the phone app's own card.
const PLAN_FEATURES = {
  free: [
    '1 project',
    '5 documents',
    '100 MB storage',
    'Basic annotations',
    'PDF viewer',
  ],
  pro: [
    'Unlimited projects',
    'Unlimited documents',
    '10 GB storage',
    'Survey tools',
    'Templates & Spaces',
    'Export data',
    'Share and edit together live',
    'OneDrive integration',
  ],
  enterprise: [
    'Everything in Pro for every person',
    '100 GB of storage a person, shared',
    'Priority support',
    'Company single sign-on (SSO)',
    'Admin console: coming soon',
    'Custom integrations',
  ],
};

// The iPhone app's plans page has less room, and names what sets each apart.
const PHONE_PLAN_FEATURES = {
  pro: ['Unlimited projects and documents', '10 GB storage', 'Survey tools, templates and Spaces', 'Excel and CSV export', 'Share and edit together live'],
  suite: ['Survey Pro, Walkthru Pro and Plot', 'One plan for all three apps'],
};

/** A developer account has no list. The stores turn down words like "coming
 * soon", so the phone apps leave that line out. */
function PlanFeatures({ tier, phoneApp = false }) {
  const features = (PLAN_FEATURES[tier] || []).filter((feature) => !phoneApp || !/coming soon/i.test(feature));
  if (!features.length) return null;
  return (
    <div className="account-subscription-features">
      <ul>
        {features.map((feature) => <li key={feature}>{feature}</li>)}
      </ul>
    </div>
  );
}

// A session refresh can replace the user object. Keep the current draft for
// the same person, but never carry names, passwords or providers across users.
export const AccountSettings = (props) => {
  const { user } = useAuth();
  return props.isOpen ? <AccountSettingsForm {...props} key={user?.id || 'guest'} /> : null;
};

const AccountSettingsForm = ({ isOpen, onClose, onSignIn = null, initialTab = null }) => {
  const tip = useTooltip();
  const {
    user,
    session,
    updateProfile,
    updatePassword,
    signIn,
    signOut,
    getLinkedIdentities,
    linkGoogleAccount,
    unlinkIdentityAccount,
    deleteAccount,
    resetPassword,
    refreshSubscriptionTier,
  } = useAuth();
  const { isAuthenticated: isMSAuthenticated, login: msLogin, logout: msLogout, account: msAccount, needsReconnect: msNeedsReconnect, linkUnknown: msLinkUnknown, isLoading: msLoading, recheckLink: recheckMsLink } = useMSGraph();
  const proLocked = useProLock();
  const [loading, setLoading] = useState(false);
  const [exportProgress, setExportProgress] = useState(null); // null, or { done, total }
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  // What the error / saved notes last said, so a note folding shut keeps its words.
  const lastNoteRef = useRef({ error: '', message: '' });
  if (error) lastNoteRef.current.error = error;
  if (message) lastNoteRef.current.message = message;
  const [isEditing, setIsEditing] = useState(false);
  // Edit profile and its form take each other's place, which left a keyboard
  // user's focus nowhere: it goes on to the first field, and back to the button.
  const editProfileRef = useRef(null);
  const firstNameRef = useRef(null);
  const wasEditingRef = useRef(false);
  useEffect(() => {
    const swapped = wasEditingRef.current !== isEditing;
    wasEditingRef.current = isEditing;
    if (!swapped || !isOpen || !lastInputWasKeyboard()) return;
    (isEditing ? firstNameRef : editProfileRef).current?.focus({ preventScroll: true });
  }, [isEditing, isOpen]);
  const [activeTab, setActiveTab] = useState('general');
  const [identities, setIdentities] = useState([]);
  const [identitiesLoaded, setIdentitiesLoaded] = useState(false);
  const [identityBusy, setIdentityBusy] = useState(false);
  const [identityError, setIdentityError] = useState('');
  const [identityRetry, setIdentityRetry] = useState(0);
  // The OneDrive and Google Drive the server keeps for this account.
  const [drives, setDrives] = useState({ checking: true });
  const [driveRetry, setDriveRetry] = useState(0);
  const contentRef = useRef(null);
  useEffect(() => {
    if (contentRef.current) contentRef.current.scrollTop = 0;
    setError('');
    setMessage('');
  }, [activeTab]);
  useEffect(() => {
    if ((error || message || identityError) && contentRef.current) contentRef.current.scrollTop = 0;
  }, [error, message, identityError]);
  useEffect(() => {
    if (activeTab !== 'connected-services' || !user?.id) {
      setIdentitiesLoaded(false);
      return undefined;
    }
    let current = true;
    setIdentityError('');
    setIdentitiesLoaded(false);
    getLinkedIdentities().then((rows) => {
      if (current) {
        setIdentities(rows);
        setIdentitiesLoaded(true);
      }
    }).catch((error) => {
      if (current) setIdentityError(failureWords('Could not load sign-in methods.', error));
    });
    return () => { current = false; };
  }, [activeTab, user?.id, getLinkedIdentities, identityRetry]);
  useLoadAgainWhenBack(Boolean(identityError) && !identitiesLoaded, () => setIdentityRetry((n) => n + 1));
  useEffect(() => {
    if (activeTab !== 'connected-services' || !user?.id) return undefined;
    let current = true;
    setDrives({ checking: true });
    driveCall('status').then((status) => { if (current) setDrives(status?.error ? { failed: true } : status); });
    return () => { current = false; };
  }, [activeTab, user?.id, driveRetry]);
  useLoadAgainWhenBack(Boolean(drives.failed), () => setDriveRetry((n) => n + 1));
  // Read once per open, like every flag: a /flags change shows on reload.
  const [companyOn] = useState(() => isFeatureOn(COMPANY_FLAG));
  const [subscriptionViewTab, setSubscriptionViewTab] = useState('manage'); // 'manage' or 'usage'
  const dialogRef = useRef(null);
  // #1943: on a phone the tab strip scrolls sideways, so the chosen tab
  // (Subscription or Company when Settings opens on it, or Privacy once picked) may sit past
  // the edge. Bring it into view; on desktop nothing scrolls, so this is a no-op.
  const tabStripRef = useRef(null);
  const tabStripShownRef = useRef(null);
  useEffect(() => {
    const strip = tabStripRef.current;
    const glide = tabStripShownRef.current !== null && tabStripShownRef.current !== activeTab;
    tabStripShownRef.current = activeTab;
    const chosen = strip?.querySelector('[aria-selected="true"]');
    if (!chosen || strip.scrollWidth <= strip.clientWidth) return;
    scrollTabIntoStrip(strip, chosen, undefined, { glide });
  }, [activeTab]);
  const [deletionDialogOpen, setDeletionDialogOpen] = useState(false);
  // KAL-397 — Annotations tab. This device's setting (localStorage), read on
  // open and kept in step with other windows; an open document reads it at
  // the next text edit, so a change applies without a reload.
  const [annotationSnapping, setAnnotationSnapping] = useState(() => readAnnotationSnapping());
  // Nightly 'snap-content': snap to the PDF's own lines. With 'view-strip'
  // the View drawer has no magnet (owner 2026-11-26), so both switches live
  // here, beside Shift+S.
  const [snapContentOn] = useState(() => isFeatureOn('snap-content'));
  const [viewStripOn] = useState(() => isFeatureOn('view-strip'));
  const [snapContent, setSnapContent] = useState(() => readSnapContent());
  const [textboxAutoFit, setTextboxAutoFit] = useState(() => readTextboxAutoFit());
  const [snapAngle, setSnapAngle] = useState(() => readSnapAngle());
  const phone = usePhoneLayout();
  const [defaultUnitsOn] = useState(() => isFeatureOn('default-units'));
  const [units, setUnits] = useState(() => readUnits());
  // Privacy tab. Usage statistics are per device; the learning opt-in lives on
  // the account so the server can check it before using anything.
  const [usageStatsOn, setUsageStatsOn] = useState(() => !readUsageStatsOff());
  // Settings -> General -> Appearance (KAL-907 follow-up): Light, Dark or
  // Match system, saved on this device (src/appearance.js). The same three
  // choices, in the same place, as Walkthru and Plot.
  const [appearance, setAppearance] = useState(() => readAppearance());
  const improveSurveyOptIn = user?.user_metadata?.improve_survey_opt_in?.on === true;
  // KAL-532: what is left of this month's Survey agent allowance, from the
  // agent's own status (it holds the caps). null while unknown.
  const [agentLeft, setAgentLeft] = useState(null);
  useEffect(() => {
    if (!isOpen || activeTab !== 'privacy' || !user || !isFeatureOn('survey-agent')) return undefined;
    let live = true;
    makeSurveyAgentCaller(supabase)({ action: 'status' })
      .then((s) => { if (live) setAgentLeft(s?.usage_left || null); })
      .catch(() => { if (live) setAgentLeft(null); });
    return () => { live = false; };
  }, [isOpen, activeTab, user]);
  // Sharing defaults: shown at once, saved on the account, put back if that fails.
  const [guestLinksOn] = useState(() => isFeatureOn('guest-links'));
  const [linkExpiry, setLinkExpiry] = useState(() => guestLinkDefaultDuration(user));
  const saveLinkExpiry = async (next) => {
    const before = linkExpiry;
    setError('');
    setLinkExpiry(next);
    try {
      await updateProfile({ guest_link_expiry: next });
    } catch (err) {
      setLinkExpiry(before);
      setError(failureWords('Could not save that setting. Try again.', err));
    }
  };
  const handleImproveSurveyToggle = async () => {
    setError('');
    setLoading(true);
    try {
      await updateProfile({
        improve_survey_opt_in: { on: !improveSurveyOptIn, at: new Date().toISOString(), policy: IMPROVE_SURVEY_POLICY_VERSION },
      });
    } catch (err) {
      setError(failureWords('Could not save that setting. Try again.', err));
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    if (!isOpen) return undefined;
    const refresh = () => { setTextboxAutoFit(readTextboxAutoFit()); setAnnotationSnapping(readAnnotationSnapping()); setSnapContent(readSnapContent()); setSnapAngle(readSnapAngle()); setUnits(readUnits()); };
    refresh();
    return subscribeAnnotationPreferences(refresh);
  }, [isOpen]);

  // Accessibility: the shared focus trap keeps Tab inside the dialog, closes
  // it on Escape, and returns focus to whatever opened it.
  useFocusTrap(dialogRef, isOpen && !deletionDialogOpen, { onEscape: onClose });

  // Form state
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  // Cloudflare Turnstile — shared by the password-change re-auth and the
  // "email me a reset link" button (both hit captcha-protected endpoints).
  const [captchaToken, setCaptchaToken] = useState('');
  const [captchaNonce, setCaptchaNonce] = useState(0);
  const [captchaBroken, setCaptchaBroken] = useState(false);
  const [onAccountsPage] = useState(() => usesAccountsPage());
  const twoStep = provenFactors(session?.user).length > 0;
  const resetCaptcha = () => { setCaptchaToken(''); setCaptchaNonce((n) => n + 1); };

  // Subscription state
  const [subscription, setSubscription] = useState(null);
  const [trialUsed, setTrialUsed] = useState(false);
  const [holdsSuite, setHoldsSuite] = useState(false);
  // A paid company seat lifts the plan to Enterprise without touching the
  // person's own subscription row: { name, paid } or null.
  const [companySeat, setCompanySeat] = useState(null);
  const viaCompany = Boolean(companySeat?.paid)
    && subscription?.tier !== 'enterprise' && subscription?.tier !== 'developer';
  // Apple bills this plan, so our billing page knows nothing of it (KAL-1087).
  const billedByApple = String(subscription?.stripe_subscription_id ?? '').startsWith('apple:');
  // The iPhone app's own plans page, for whoever may buy or change a plan there.
  const [phonePlansApi] = useState(() => (hasPhoneStore() ? surveyPlansApi(supabase) : null));
  const phonePlans = Boolean(phonePlansApi && user && !viaCompany && !['enterprise', 'developer'].includes(subscription?.tier));
  const [loadingSubscription, setLoadingSubscription] = useState(true);
  const [subscriptionError, setSubscriptionError] = useState('');
  const [billingPeriod, setBillingPeriod] = useState('monthly');
  // In-flight guard for the billing portal button: opening a portal session
  // takes a few seconds (function cold start + Stripe round trip). Without
  // this, users click repeatedly and the racing duplicate requests surface a
  // spurious failure banner (owner-reported 2026-08-20).
  const [portalOpening, setPortalOpening] = useState(false);
  const subscriptionRequestRef = useRef(0);

  // Reset state when modal opens
  useEffect(() => {
    if (isOpen) {
      // UX (KAL-68): Account Settings ALWAYS opens on General — deliberate, do
      // not "fix" this by persisting the last-active tab. This modal is opened
      // rarely and most visits address a different concern, so restoring a
      // remembered tab produces a "why am I on this weird screen?" moment days
      // later. Landing on General every time is predictable.
      // The one exception: a link that names a page (a company invite email
      // opens Company, a plan-limit toast opens Subscription).
      // The plan-limit toast's See plans opens Subscription.
      setActiveTab(initialTab === 'company' && isFeatureOn(COMPANY_FLAG)
        ? 'company'
        : initialTab === 'subscription' ? 'subscription' : 'general');
      setSubscriptionViewTab('manage');
      setIsEditing(false);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setError('');
      setMessage('');
    }
  }, [isOpen, initialTab]);

  // Update form fields when user data changes
  useEffect(() => {
    if (user && !isEditing) {
      const name = profileNameParts(user?.user_metadata);
      setFirstName(name.first);
      setLastName(name.last);
      setEmail(user?.email || '');
    }
  }, [user, isEditing]);

  // The plan by name, for the phone apps.
  const nativePlanStatus = (
    <div className="account-subscription-card" data-testid="native-plan-status" style={{ borderColor: 'var(--border-strong)' }}>
      <div className="account-subscription-header">
        <div className="account-plan-name">
          {viaCompany
            ? 'Enterprise plan'
            : subscription?.tier
              ? `${subscription.tier.charAt(0).toUpperCase()}${subscription.tier.slice(1)} plan`
              : 'Free plan'}
        </div>
        <div style={{ color: 'var(--text-3)', fontSize: '13px' }}>{viaCompany ? `Through ${companySeat.name}` : 'Current plan'}</div>
      </div>
      <PlanFeatures tier={viaCompany ? 'enterprise' : subscription?.tier || 'free'} phoneApp />
    </div>
  );

  // Fetch subscription data. `quiet` keeps the page as it is meanwhile.
  const fetchSubscription = async ({ quiet = false } = {}) => {
    if (!user) {
      setLoadingSubscription(false);
      return;
    }

    const requestId = ++subscriptionRequestRef.current;
    if (!quiet) setLoadingSubscription(true);
    setSubscriptionError('');
    try {
      const request = supabase
          .from('user_subscriptions')
          .select('*')
          .eq('user_id', user.id)
          .maybeSingle();
      // Best effort: no company (or an older database) just means no line.
      const companyRequest = getMyCompany().catch(() => null);
      // One trial per person: with a plan now or before, checkout gives none,
      // so the button must not offer one.
      const pastPlanRequest = Promise.resolve(supabase.rpc('had_suite_plan'))
        .then(({ data: had }) => had === true, () => false);
      // Whoever bought the whole Suite reads that name over the plans, not
      // "Pro" alone, which looks like one app's plan.
      const suiteRequest = Promise.resolve(supabase.rpc('holds_suite_plan'))
        .then(({ data: held }) => held === true, () => false);
      const data = await resolveSubscriptionQuery(
        request,
        SUBSCRIPTION_TIMEOUT_MS,
      );
      const [company, hadPlan, suite] = await Promise.all([companyRequest, pastPlanRequest, suiteRequest]);
      if (requestId !== subscriptionRequestRef.current) return;
      setSubscription(data);
      setHoldsSuite(suite);
      setTrialUsed(hadPlan || data?.status === 'canceled');
      setCompanySeat(company ? { name: company.name, paid: company.my_seat_paid === true } : null);
    } catch (err) {
      if (requestId !== subscriptionRequestRef.current) return;
      console.error('Could not load subscription:', err);
      setSubscriptionError(SUBSCRIPTION_LOAD_FAILED_TEXT);
    } finally {
      if (requestId === subscriptionRequestRef.current) setLoadingSubscription(false);
    }
  };

  // Fetch subscription when modal opens
  useEffect(() => {
    if (isOpen && user) {
      fetchSubscription();
    }
    return () => { subscriptionRequestRef.current += 1; };
  }, [isOpen, user]);

  // Joining or leaving a company happens on the Company page of this same
  // window, so look again at the company seat whenever Subscription opens
  // (quietly: the plan cards stay put while it loads).
  useEffect(() => {
    if (!isOpen || !user || activeTab !== 'subscription') return undefined;
    let cancelled = false;
    getMyCompany().then((company) => {
      if (!cancelled) setCompanySeat(company ? { name: company.name, paid: company.my_seat_paid === true } : null);
    }, () => {});
    return () => { cancelled = true; };
  }, [isOpen, user, activeTab]);

  // Refetch subscription when window regains focus (user returns from Stripe checkout)
  useEffect(() => {
    const handleFocus = () => {
      if (isOpen && user) {
        // The phone's plans page looks again by itself and must stay on screen.
        fetchSubscription({ quiet: hasPhoneStore() });
      }
    };

    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, [isOpen, user]);

  // Sync Microsoft account data if user profile is incomplete
  // Note: Microsoft connection persistence is now handled by MSGraphContext using the connected_services table
  useEffect(() => {
    if (!isEditing && isMSAuthenticated && msAccount && user) {
      const hasName = user.user_metadata?.first_name || user.user_metadata?.last_name;

      if (!hasName) {
        const msName = msAccount.name || msAccount.username;

        if (msName) {
          const parts = msName.split(' ');
          if (parts.length > 0) {
            const newFirstName = parts[0];
            const newLastName = parts.length > 1 ? parts[parts.length - 1] : '';

            updateProfile({
              first_name: newFirstName,
              last_name: newLastName,
              full_name: msName
            }).catch(err => {
              console.error('Failed to sync Microsoft profile:', err);
            });
          }
        }
      }
    }
  }, [isMSAuthenticated, msAccount, user, updateProfile, isEditing]);

  const [askConfirm, accountConfirmDialog] = useConfirmDialog();
  const [askPrompt, accountDeletePrompt] = usePromptDialog();
  if (!isOpen) return null;
  // KAL-1001: no account, so only what this device keeps, and Sign in.
  const guest = !user;
  const signInFromHere = () => { onClose(); onSignIn?.(); };

  /* Owner 2026-10-02: only a real change asks to be saved. A missing name in
     the profile and an empty field are the same thing, and stray spaces are
     not a change, so Save stays off until something actually differs. */
  const savedName = profileNameParts(user?.user_metadata);
  const nameDiffers = (firstName || '').trim() !== savedName.first
    || (lastName || '').trim() !== savedName.last;
  const hasProfileChanges = nameDiffers || !!(newPassword || confirmPassword || currentPassword);

  const handleSaveChanges = async (e) => {
    e.preventDefault();
    if (loading || !hasProfileChanges) return;
    // Validation can produce the same error twice. React batches equal
    // messages, so bring the note back into view on each attempt.
    if (error && contentRef.current) contentRef.current.scrollTop = 0;
    setError('');
    setMessage('');
    setLoading(true);

    const changedFields = [];

    try {
      // Check if name changed
      const nameChanged = nameDiffers;
      const first = firstName.trim();
      const last = lastName.trim();
      if (nameChanged && (!first || !last)) {
        setError('Enter a first and last name.');
        return;
      }

      // Check if password fields are filled
      const passwordChanging = newPassword || confirmPassword || currentPassword;

      // Validate password change if attempting
      if (passwordChanging) {
        if (!currentPassword) {
          setError('Please enter your current password to change your password');
          setLoading(false);
          return;
        }

        if (!newPassword) {
          setError('Please enter a new password');
          setLoading(false);
          return;
        }

        if (newPassword !== confirmPassword) {
          setError('New passwords do not match');
          setLoading(false);
          return;
        }

        if (!passwordMeetsRequirements(newPassword, { email, firstName, lastName })) {
          setError('Password does not meet requirements');
          setLoading(false);
          return;
        }

        if (newPassword === currentPassword) {
          setError('Your new password must be different from your current password');
          setLoading(false);
          return;
        }

        // Bot check gates the re-auth (a captcha-protected endpoint).
        if (TURNSTILE_ENABLED && !captchaToken && !captchaBroken) {
          setError('Please complete the "I\'m human" check below, then save again.');
          setLoading(false);
          return;
        }

        // Verify the current password server-side before changing anything —
        // a live session alone must not authorize a password change (e.g. an
        // unattended machine). A correct password just refreshes the session.
        try {
          await signIn(user.email, currentPassword, captchaToken);
          resetCaptcha(); // reauthentication spent the token, even if the update fails
        } catch (reauthErr) {
          resetCaptcha(); // single-use token is now spent
          const rmsg = (reauthErr?.message || '').toLowerCase();
          setError(/captcha|verification|human/.test(rmsg)
            ? 'Verification failed — please redo the "I\'m human" check and save again.'
            : reauthErr?.code === 'invalid_credentials' || /invalid login credentials|incorrect password/.test(rmsg)
              ? 'Current password is incorrect'
              : /failed to fetch|network|offline/.test(rmsg)
                ? AUTH_SERVER_HICCUP_MESSAGE
                : authErrorMessage(reauthErr, 'Could not verify your current password. Try again.'));
          setLoading(false);
          return;
        }
      }

      // Update name if changed
      if (nameChanged) {
        await updateProfile({
          first_name: first,
          last_name: last,
          full_name: `${first} ${last}`
        });
        changedFields.push('name');
      }

      // Update password if changing
      if (passwordChanging) {
        await updatePassword(newPassword, { currentPassword });
        changedFields.push('password');
      }

      if (changedFields.length === 0) {
        setError('No changes detected');
        setLoading(false);
        return;
      }

      // Send email notification about changed fields. The success copy below
      // only claims delivery when the function actually accepted the request.
      let notificationSent = false;
      try {
        const session = await getSupabaseSession('AccountSettings.profileNotification');

        if (session) {
          const response = await fetch(
            `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/send-profile-change-notification`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${session.access_token}`,
              },
              body: JSON.stringify({ changedFields }),
            }
          );

          if (!response.ok) {
            console.error('Failed to send notification email');
          } else {
            notificationSent = true;
          }
        }
      } catch (emailError) {
        console.error('Error sending notification email:', emailError);
        // Don't fail the whole operation if email fails
      }

      const changedText = `${changedFields.join(' and ')} ${changedFields.length > 1 ? 'have' : 'has'} been updated`;
      setMessage(notificationSent
        ? `Your ${changedText}. A confirmation email has been sent.`
        : `Your ${changedText}.`);

      // Reset form
      setIsEditing(false);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      resetCaptcha();
    } catch (err) {
      const problem = authErrorMessage(err, 'Failed to update profile');
      setError(changedFields.includes('name') ? `Your name was saved. Your password was not changed. ${problem}` : problem);
    } finally {
      setLoading(false);
    }
  };

  const handleCancelEdit = () => {
    // Reset to original values
    const name = profileNameParts(user?.user_metadata);
    setFirstName(name.first);
    setLastName(name.last);
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setIsEditing(false);
    setError('');
    setMessage('');
    resetCaptcha();
  };

  const handleDeleteAccount = async () => {
    setDeletionDialogOpen(true);
    try {
      const typed = await askPrompt({
        title: 'Delete account',
        message: 'This permanently removes your account, your documents, projects, issues, survey photos and audio, and the Walkthru walks you own, also for everyone you shared them with. Documents other people own stay with them, and walks in a shared Walkthru organization go to its next member. It is one account for Survey, Walkthru and Plot, so it is removed from all three.',
        label: `Type ${ACCOUNT_DELETION_CONFIRMATION} to continue`,
        confirmLabel: 'Continue',
        danger: true,
        canSubmit: isAccountDeletionConfirmed,
      });
      if (typed === null) return;
      if (!isAccountDeletionConfirmed(typed)) {
        setError(`Type ${ACCOUNT_DELETION_CONFIRMATION} to confirm account deletion.`);
        return;
      }
      if (!(await askConfirm({
        title: 'Delete account?',
        message: `This can't be undone. Your account and its data will be removed and you will be signed out.${billedByApple ? ' Apple keeps charging for your plan until you cancel it on your iPhone, in Settings, your name, Subscriptions.' : ''}`,
        confirmLabel: 'Delete account',
        danger: true,
      }))) return;
    } finally { setDeletionDialogOpen(false); }
    setError('');
    setLoading(true);

    try {
      await deleteAccount();
      onClose();
    } catch (err) {
      setError(failureWords('Failed to delete account', err));
    } finally {
      setLoading(false);
    }
  };
  const handleDownloadMyData = async () => {
    setError('');
    setMessage('');
    setExportProgress({ done: 0, total: 0 });
    try {
      const result = await downloadMyData({
        functionsClient: supabase.functions,
        storageBase: import.meta.env.VITE_SUPABASE_URL,
        onProgress: (progress) => setExportProgress(progress),
      });
      if (result.canceled) return;
      const saved = result.parts > 1 ? `Your data was saved as ${result.parts} ZIP files.` : 'Your data was saved as a ZIP file.';
      setMessage(result.failures.length
        ? `${saved} ${result.failures.length} file(s) could not be downloaded; the list is in errors.txt.`
        : saved);
    } catch (err) {
      setError(failureWords("Your data couldn't be downloaded.", err));
    } finally {
      setExportProgress(null);
    }
  };

  const handleSignOut = async () => {
    try {
      await signOut();
      onClose();
    } catch (err) {
      setError(failureWords('Failed to sign out', err));
    }
  };

  const handleSendResetLink = async () => {
    setError('');
    setMessage('');
    if (!email) { setError('No email on file to send a reset link to.'); return; }
    if (TURNSTILE_ENABLED && !captchaToken && !captchaBroken) {
      setError('Please complete the "I\'m human" check below, then request the link.');
      return;
    }
    setLoading(true);
    try {
      await resetPassword(email, captchaToken);
      setMessage(`A password reset link has been sent to ${email}. Check your inbox and follow the link to set a new password.`);
      resetCaptcha();
    } catch (err) {
      resetCaptcha(); // single-use token is now spent
      const rmsg = (err?.message || '').toLowerCase();
      setError(/captcha|verification|human/.test(rmsg)
        ? 'Verification failed — please redo the "I\'m human" check and try again.'
        : (err?.message || 'Could not send a reset link. Please try again.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="account-settings-overlay" onClick={onClose}>
      <span style={{ display: 'contents' }} onClick={(event) => event.stopPropagation()}>{accountDeletePrompt}{accountConfirmDialog}</span>
      <div
        className="account-settings-modal"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        onClick={(e) => e.stopPropagation()}
      >

        {/* Header */}
        <div className="account-settings-header">
          <h2>Settings</h2>
          <button className="account-settings-close" onClick={onClose} aria-label="Close" {...tip('Close', 'below')}>
            <Icon name="close" size={13} />
          </button>
        </div>

        <div className="account-settings-body">
          {/* Sidebar */}
          <div className="account-settings-sidebar" ref={tabStripRef} role="tablist" aria-label="Settings sections">
            <button
              onClick={() => setActiveTab('general')}
              className={`account-sidebar-btn ${activeTab === 'general' ? 'active' : ''}`}
              role="tab"
              aria-selected={activeTab === 'general'}
            >
              General
            </button>
            <button
              onClick={() => setActiveTab('annotations')}
              className={`account-sidebar-btn ${activeTab === 'annotations' ? 'active' : ''}`}
              role="tab"
              aria-selected={activeTab === 'annotations'}
            >
              Annotations
            </button>
            <button
              onClick={() => setActiveTab('connected-services')}
              className={`account-sidebar-btn ${activeTab === 'connected-services' ? 'active' : ''}`}
              role="tab"
              aria-selected={activeTab === 'connected-services'}
            >
              Connected services
            </button>
            {!guest && <button
              onClick={() => setActiveTab('subscription')}
              className={`account-sidebar-btn ${activeTab === 'subscription' ? 'active' : ''}`}
              role="tab"
              aria-selected={activeTab === 'subscription'}
            >
              {/* UX (KAL-68): "Subscription", not "Manage subscription". The longer
                  label ran to ~175px inside the 200px sidebar, so at a 1.25x OS
                  scale or a narrow window it wrapped or overflowed. One word — the
                  tab still opens the same Manage subscription content, which keeps
                  its own longer label on the sub-tab inside. */}
              Subscription
            </button>}
            {/* Enterprise company workspace (beta, Nightly only). */}
            {companyOn && !guest && (
              <button
                onClick={() => setActiveTab('company')}
                className={`account-sidebar-btn ${activeTab === 'company' ? 'active' : ''}`}
                role="tab"
                aria-selected={activeTab === 'company'}
              >
                Company
              </button>
            )}
            {/* Crash hunt 2026-10-07: this device's crash notes, to copy to us. */}
            <button
              onClick={() => setActiveTab('crash-reports')}
              className={`account-sidebar-btn ${activeTab === 'crash-reports' ? 'active' : ''}`}
              role="tab"
              aria-selected={activeTab === 'crash-reports'}
            >
              Crash reports
            </button>
            {/* Learning opt-in and usage statistics. */}
            <button
              onClick={() => setActiveTab('privacy')}
              className={`account-sidebar-btn ${activeTab === 'privacy' ? 'active' : ''}`}
              role="tab"
              aria-selected={activeTab === 'privacy'}
            >
              Privacy
            </button>
          </div>

          {/* Content */}
          <div className="account-settings-content" ref={contentRef}>
            {/* The notes fold open and shut (Expander, --motion-collapse)
                rather than pushing the section down in one frame; the last
                words stay while one folds shut. */}
            <Expander open={Boolean(error)}>
              <div className="account-error" role="alert">{error || lastNoteRef.current.error}</div>
            </Expander>
            <Expander open={Boolean(message)}>
              <div className="account-message" role="status">{message || lastNoteRef.current.message}</div>
            </Expander>

            {activeTab === 'general' && (
              <>
                {/* Profile Section */}
                {guest ? (
                <section className="account-section" aria-labelledby="account-guest-heading">
                  <h3 id="account-guest-heading">Profile</h3>
                  <div className="account-pref-row account-action-row">
                    <div className="account-pref-copy">
                      <div className="account-pref-title">Not signed in</div>
                      <p className="account-pref-description">Sign in with your Kal Voe account to keep your work online and share it.</p>
                    </div>
                    <button className="account-btn-secondary account-btn-sm" type="button" onClick={signInFromHere}>Sign in</button>
                  </div>
                </section>
                ) : (
                <section className="account-section">
                  {!isEditing ? (
                    /* View Mode. Plain rows, not boxes: the old grey boxes looked
                       like fields you could type in, with an Edit button under
                       them (polish pass, KAL-652). */
                    <>
                      <div className="account-section-head">
                        <h3>Profile</h3>
                        <button
                          ref={editProfileRef}
                          type="button"
                          onClick={() => { setError(''); setMessage(''); setIsEditing(true); }}
                          className="account-btn-secondary account-btn-sm"
                        >
                          Edit profile
                        </button>
                      </div>
                      <dl className="account-profile-list">
                        <div className="account-profile-row">
                          <dt>First name</dt>
                          <dd className={!firstName ? 'is-empty' : undefined}>{firstName || 'Not set'}</dd>
                        </div>
                        <div className="account-profile-row">
                          <dt>Last name</dt>
                          <dd className={!lastName ? 'is-empty' : undefined}>{lastName || 'Not set'}</dd>
                        </div>
                        <div className="account-profile-row">
                          <dt>Email</dt>
                          <dd>
                            <span className="account-profile-value">{email}</span>
                            <span className="account-field-hint">You can't change your email.</span>
                          </dd>
                        </div>
                      </dl>
                    </>
                  ) : (
                    /* Edit Mode */
                    <form onSubmit={handleSaveChanges}>
                      <h3>Profile</h3>
                      <div className="account-form-row">
                        <div className="account-form-group">
                          <label htmlFor="firstName">First name</label>
                          <input
                            ref={firstNameRef}
                            id="firstName"
                            type="text"
                            value={firstName}
                            onChange={(e) => setFirstName(e.target.value)}
                            required={nameDiffers}
                            disabled={loading}
                            autoComplete="given-name"
                          />
                        </div>

                        <div className="account-form-group">
                          <label htmlFor="lastName">Last name</label>
                          <input
                            id="lastName"
                            type="text"
                            value={lastName}
                            onChange={(e) => setLastName(e.target.value)}
                            required={nameDiffers}
                            disabled={loading}
                            autoComplete="family-name"
                          />
                        </div>
                      </div>

                      <div className="account-form-group">
                        <label htmlFor="email">Email</label>
                        <input
                          id="email"
                          type="email"
                          value={email}
                          disabled
                          {...tip('Email cannot be changed', 'below')}
                          autoComplete="email"
                        />
                        <div className="account-field-hint">
                          You can't change your email.
                        </div>
                      </div>

                      <hr className="account-divider" />

                      {/* With two-step sign-in on, that page also asks for the code. */}
                      {onAccountsPage || twoStep ? (
                      <div className="account-subsection">
                        <div className="account-subsection-header">
                          <div className="account-subsection-title">Password</div>
                          <p className="account-subsection-description">
                            One password for Survey, Walkthru and Plot.
                          </p>
                        </div>
                        <a className="account-text-link" style={{ fontSize: '12px', fontWeight: 600, textDecoration: 'underline' }} href={accountsUrl('password')} {...(onAccountsPage ? {} : { target: '_blank', rel: 'noreferrer' })}>
                          Change password
                        </a>
                      </div>
                      ) : (
                      <div className="account-subsection">
                        <div className="account-subsection-header">
                          <div className="account-subsection-title">Change password (optional)</div>
                          <p className="account-subsection-description">
                            Leave blank if you don't want to change your password
                          </p>
                        </div>

                        <div className="account-form-group">
                          <label htmlFor="currentPassword">Current password</label>
                          <input
                            id="currentPassword"
                            type="password"
                            value={currentPassword}
                            onChange={(e) => setCurrentPassword(e.target.value)}
                            placeholder="Required to change password"
                            disabled={loading}
                            autoComplete="current-password"
                          />
                        </div>

                        <div className="account-form-group">
                          <label htmlFor="newPassword">New password</label>
                          <input
                            id="newPassword"
                            type="password"
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            disabled={loading}
                            autoComplete="new-password"
                          />
                          <div style={{ marginTop: 6 }}>
                            <PasswordRequirements password={newPassword} email={email} firstName={firstName} lastName={lastName} />
                          </div>
                        </div>

                        <div className="account-form-group">
                          <label htmlFor="confirmPassword">Confirm new password</label>
                          <input
                            id="confirmPassword"
                            type="password"
                            value={confirmPassword}
                            onChange={(e) => setConfirmPassword(e.target.value)}
                            disabled={loading}
                            autoComplete="new-password"
                          />
                        </div>

                        <button
                          type="button"
                          onClick={handleSendResetLink}
                          disabled={loading}
                          className="account-text-link"
                          style={{ display: 'inline-block', background: 'none', border: 'none', fontSize: '12px', fontWeight: 600, cursor: 'pointer', padding: '2px 0', textDecoration: 'underline' }}
                        >
                          Forgot your current password? Email me a reset link
                        </button>

                        {TURNSTILE_ENABLED && (
                          <TurnstileWidget
                            key={captchaNonce}
                            onToken={setCaptchaToken}
                            onError={() => setCaptchaBroken(true)}
                            action="account"
                          />
                        )}
                      </div>
                      )}

                      <div className="account-btn-group">
                        {/* UX (KAL-73): saving the profile is a network round-trip
                            over 500ms, so it takes the shared button loading
                            treatment — 14px ring left of a present-participle
                            label, disabled until the save resolves. */}
                        <button type="submit" className="account-btn-primary" disabled={loading || !hasProfileChanges}>
                          <BusyLabel busy={loading} doing="Saving…">Save changes</BusyLabel>
                        </button>
                        <button
                          type="button"
                          onClick={handleCancelEdit}
                          className="account-btn-secondary"
                          disabled={loading}
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}
                </section>
                )}

                {!isEditing && (
                  <>
                <section className="account-section" aria-labelledby="account-display-heading">
                  <h3 id="account-display-heading">Display</h3>
                  <div className="account-pref-row" data-pref-row="appearance">
                    <div className="account-pref-copy">
                      <div className="account-pref-title" id="account-pref-appearance">Appearance</div>
                      <p className="account-pref-description">Light, dark, or the same as this device. Saved on this device.</p>
                    </div>
                    <ButtonGroup
                      size="sm"
                      labelledBy="account-pref-appearance"
                      className="account-pref-appearance"
                      value={appearance}
                      options={[
                        { value: 'light', label: 'Light' },
                        { value: 'dark', label: 'Dark' },
                        { value: 'system', label: 'Match system' },
                      ]}
                      onChange={(choice) => setAppearance(writeAppearance(choice))}
                    />
                  </div>
                </section>
                {!guest && guestLinksOn && (
                <section className="account-section" aria-labelledby="account-sharing-heading">
                  <h3 id="account-sharing-heading">Sharing defaults</h3>
                  <div className="account-pref-row" data-pref-row="guest-link-expiry">
                    <div className="account-pref-copy">
                      <div className="account-pref-title" id="account-pref-guest-link-expiry">Default expiry</div>
                      <p className="account-pref-description">How long a new guest link works, unless you change it.</p>
                    </div>
                    <ButtonGroup
                      size="sm"
                      labelledBy="account-pref-guest-link-expiry"
                      className="account-pref-guest-link-expiry"
                      value={linkExpiry}
                      options={GUEST_LINK_DURATIONS.map((d) => ({ value: d, label: SHORT_DURATION[d], ariaLabel: d }))}
                      onChange={saveLinkExpiry}
                    />
                  </div>
                </section>
                )}
                {!guest && <ConnectedAgentsPanel key={user.id} />}
                {/* Account actions: one row each, words on the left and the
                    button on the right, as the Annotations tab lays out its
                    settings. Delete sits last, away from the everyday ones. */}
                {!guest && <section className="account-section" aria-labelledby="account-actions-heading">
                  <h3 id="account-actions-heading">Account</h3>
                  <div className="account-pref-row account-action-row" data-pref-row="sign-in-security">
                    <div className="account-pref-copy">
                      <div className="account-pref-title">Passkeys and two-step sign-in</div>
                      <p className="account-pref-description">Sign in with your face or finger, and ask for a code after your password.</p>
                    </div>
                    <a
                      className="account-btn-secondary account-btn-sm"
                      href={accountsUrl('security')}
                      {...(onAccountsPage ? {} : { target: '_blank', rel: 'noreferrer' })}
                    >
                      Manage
                    </a>
                  </div>
                  <div className="account-pref-row account-action-row account-data-export">
                    <div className="account-pref-copy">
                      <div className="account-pref-title">Your data</div>
                      {/* The progress takes the place of the words, at their
                          size, so the row and its button hold still. */}
                      <div className="account-export-words">
                        <p className="account-pref-description" style={exportProgress !== null ? { visibility: 'hidden' } : undefined}>
                          One ZIP file with your Survey documents, Plot jobs and Walkthru walks, with their marks, photos and audio, and your account details.{' '}
                          <a href="https://kalvoe.com/privacy" target="_blank" rel="noreferrer">Privacy policy</a>
                        </p>
                        {exportProgress !== null && <p className="account-pref-description" role="status">{exportProgress.total ? `Downloading files: ${exportProgress.done} of ${exportProgress.total}` : 'Gathering your data…'}</p>}
                      </div>
                    </div>
                    <button
                      className="account-btn-secondary account-btn-sm"
                      type="button"
                      disabled={loading || exportProgress !== null}
                      onClick={handleDownloadMyData}
                    >
                      <BusyLabel busy={exportProgress !== null} doing="Downloading…">Download my data</BusyLabel>
                    </button>
                  </div>
                  <div className="account-pref-row account-action-row">
                    <div className="account-pref-copy">
                      <div className="account-pref-title">Sign out</div>
                      <p className="account-pref-description">Sign out of Survey on this device.</p>
                    </div>
                    <button
                      className="account-btn-secondary account-btn-sm"
                      type="button"
                      onClick={handleSignOut}
                    >
                      Sign out
                    </button>
                  </div>
                  <div className="account-pref-row account-action-row account-danger-zone">
                    <div className="account-pref-copy">
                      <div className="account-pref-title">Delete account</div>
                      <p className="account-pref-description">Permanently remove your account and its data.</p>
                    </div>
                    <button
                      className="account-btn-danger account-btn-sm"
                      type="button"
                      disabled={deleteAccountButtonState({ loading }).disabled}
                      onClick={handleDeleteAccount}
                    >
                      {deleteAccountButtonState({ loading }).label}
                    </button>
                  </div>
                </section>}
                  </>
                )}
              </>
            )}

            {activeTab === 'subscription' && (
              <>
                {/* Subscription View Tabs - Always visible when subscription tab is active */}
                <div className="account-subscription-tabs" style={{ marginBottom: '16px' }}>
                  <button
                    aria-pressed={subscriptionViewTab === 'manage'}
                    onClick={() => setSubscriptionViewTab('manage')}
                    className={`account-subscription-tab ${subscriptionViewTab === 'manage' ? 'active' : ''}`}
                  >
                    Manage subscription
                  </button>
                  <button
                    aria-pressed={subscriptionViewTab === 'usage'}
                    onClick={() => setSubscriptionViewTab('usage')}
                    className={`account-subscription-tab ${subscriptionViewTab === 'usage' ? 'active' : ''}`}
                  >
                    Usage
                  </button>
                </div>

                {/* Manage and Usage take turns, so neither draws the rule between
                    sections: hidden Usage left one under the plan cards. */}
                <section className="account-section" style={{ display: subscriptionViewTab === 'manage' ? 'block' : 'none', borderBottom: 'none', paddingBottom: 0, marginBottom: 0 }}>
                    {loadingSubscription ? (
                  <div style={{ textAlign: 'center', padding: '20px', color: 'var(--text-3)', fontSize: '13px' }}>
                    Loading subscription...
                  </div>
                ) : subscriptionError ? (
                  <div role="alert" style={{ textAlign: 'center', padding: '20px', color: 'var(--text-3)', fontSize: '13px' }}>
                    <div>{subscriptionError}</div>
                    <button type="button" className="account-btn-secondary" onClick={() => fetchSubscription()} style={{ marginTop: 10 }}>
                      Try again
                    </button>
                  </div>
                ) : (
                  <>
                    {/* Subscription status line.
                        UX (owner request 2026-08-20): NO banners on this tab — no
                        colored boxes, no emoji. The plan cards and buttons carry
                        the state; this single muted line carries only the facts a
                        card cannot: when a trial converts to a charge, that a
                        payment failed, or (for 7 days after it lands) that a
                        cancellation completed. */}
                    {viaCompany && (
                      <div data-testid="company-plan-line" style={{ color: 'var(--text-3)', fontSize: '12px', marginBottom: '14px' }}>
                        {`Enterprise through ${companySeat.name}. Your company pays for your seat.`}
                        {subscription?.tier === 'pro' && ['active', 'trialing'].includes(subscription?.status)
                          ? (isPurchaseUiHidden()
                            ? ' Your own Pro plan still bills you separately.'
                            : ' Your own Pro plan still bills you separately; you can cancel it in Manage Billing & Payments.')
                          : ''}
                      </div>
                    )}
                    {(() => {
                      if (!subscription || viaCompany || phonePlans) return null;
                      const fmt = (d) => new Date(d).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
                      const proName = holdsSuite ? 'Kal Voe Suite' : 'Pro';
                      let text = null;
                      if (subscription.tier === 'free' && subscription.status === 'canceled') {
                        const endedAt = Date.parse(subscription.current_period_end || subscription.updated_at || '');
                        if (Number.isFinite(endedAt) && (Date.now() - endedAt) < 7 * 24 * 60 * 60 * 1000) {
                          text = "Your subscription was canceled and you're on the Free plan.";
                        }
                      } else if (subscription.tier === 'developer') {
                        text = 'Developer account — unlimited access for testing.';
                      } else if (subscription.status === 'trialing' && subscription.metadata?.cancel_at) {
                        text = `Your ${proName} trial is canceled. You keep ${holdsSuite ? 'it' : 'Pro'} until ${fmt(subscription.metadata.cancel_at)} and won't be charged.`;
                      } else if (subscription.status === 'trialing' && subscription.trial_ends_at) {
                        text = `${proName} trial. You won't be charged if you cancel before ${fmt(subscription.trial_ends_at)}.`;
                      } else if (subscription.status === 'past_due') {
                        text = isPurchaseUiHidden() || billedByApple
                          ? 'Your last payment failed.'
                          : 'Your last payment failed. Update your card in Manage Billing & Payments.';
                      } else if (subscription.status === 'active' && subscription.metadata?.cancel_at) {
                        // Cancellation scheduled: saying "renews" here would be
                        // false — the user cancelled (owner-hit 2026-08-30).
                        const tierName = holdsSuite && subscription.tier === 'pro' ? proName : subscription.tier.charAt(0).toUpperCase() + subscription.tier.slice(1);
                        text = `${tierName} plan. Ends ${fmt(subscription.metadata.cancel_at)} and won't renew.`;
                      } else if (subscription.status === 'active' && subscription.current_period_end) {
                        const tierName = holdsSuite && subscription.tier === 'pro' ? proName : subscription.tier.charAt(0).toUpperCase() + subscription.tier.slice(1);
                        text = `${tierName} plan. Renews ${fmt(subscription.current_period_end)}.`;
                      }
                      if (!text) return null;
                      return (
                        <div style={{ color: 'var(--text-3)', fontSize: '12px', marginBottom: '14px' }}>
                          {text}
                          {billedByApple && ' Billed by Apple: change or cancel it on your iPhone, in Settings, your name, Subscriptions.'}
                        </div>
                      );
                    })()}

                    {/* Manage Billing Button (for users with active subscriptions) */}
                    {!isPurchaseUiHidden() && subscription && subscription.tier !== 'free' && subscription.stripe_customer_id && !billedByApple && (
                      <div style={{ textAlign: 'center', marginBottom: '16px' }}>
                        <button
                          onClick={async () => {
                            if (portalOpening) return; // ignore repeat clicks while working
                            setPortalOpening(true);
                            setError('');
                            // Claim the tab NOW, inside the click gesture — see
                            // openDeferredExternalDestination for why.
                            const tab = openDeferredExternalDestination();
                            try {
                              const { data, error } = await supabase.functions.invoke('create-portal-session', {
                                body: { returnUrl: buildBillingReturnUrl() },
                              });
                              if (error) throw error;
                              if (!data?.url) throw new Error('No billing portal URL returned');
                              await tab.navigate(data.url);
                            } catch (err) {
                              tab.cancel();
                              console.error('Error opening billing portal:', err);
                              setError('Failed to open billing portal. Please try again.');
                            } finally {
                              setPortalOpening(false);
                            }
                          }}
                          className="account-billing-portal"
                          disabled={portalOpening}
                          style={{
                            padding: '10px 20px',
                            background: 'transparent',
                            border: '1px solid var(--accent)',
                            borderRadius: '6px',
                            color: 'var(--accent)',
                            cursor: 'pointer',
                            fontSize: '13px',
                            fontWeight: '500',
                            transition: 'var(--state-all, all 0.2s)'
                          }}
                          onMouseEnter={(e) => {
                            e.target.style.background = 'var(--accent-soft)';
                          }}
                          onMouseLeave={(e) => {
                            e.target.style.background = 'transparent';
                          }}
                        >
                          <BusyLabel busy={portalOpening} doing="Opening billing…">Manage Billing &amp; Payments</BusyLabel>
                        </button>
                      </div>
                    )}

                    {/* Billing Period Toggle (only show for paid users selecting new plan) */}
                    {!isPurchaseUiHidden() && subscription?.tier === 'free' && (
                      <div className="account-period">
                        <ButtonGroup
                          label="Billing period"
                          value={billingPeriod}
                          onChange={setBillingPeriod}
                          options={[
                            { value: 'monthly', label: 'Monthly' },
                            { value: 'annual', label: <>Annual<em className="account-period__save">Save 17%</em></> },
                          ]}
                        />
                      </div>
                    )}

                    {/* The phone apps never show the web's plan picker, prices or
                        checkout (store review). The iPhone app has its own plans
                        page (KAL-1087); elsewhere the plan stands by name. */}
                    {isPurchaseUiHidden() ? (
                      phonePlans ? (
                        <PhonePlans
                          app="survey"
                          store={phoneStore}
                          api={phonePlansApi}
                          covered={subscription?.tier === 'pro'}
                          features={PHONE_PLAN_FEATURES}
                          current={nativePlanStatus}
                          onChanged={() => { void fetchSubscription({ quiet: true }); void refreshSubscriptionTier(); }}
                        />
                      ) : nativePlanStatus
                    ) : (
                    <div className="account-subscription-grid">
                      {/* Free Plan */}
                      <div className="account-subscription-card" style={{
                        ...((subscription?.tier === 'free' && !viaCompany) ? { borderColor: 'var(--border-strong)', boxShadow: '0 0 0 1px var(--border-strong)' } : null),
                      }}>
                        <div className="account-subscription-header">
                          <div className="account-plan-name">Free</div>
                          <div className="account-subscription-price">
                            <span className="price-amount">$0</span>
                            <span className="price-period">/month</span>
                          </div>
                        </div>
                        <PlanFeatures tier="free" />
                        <div className="account-subscription-actions">
                          {subscription?.tier === 'free' && viaCompany ? (
                            <button className="account-btn-secondary" disabled>
                              Your own plan
                            </button>
                          ) : subscription?.tier === 'free' ? (
                            <div className="account-btn-outline-green account-plan-mark">
                              <Icon name="check" size={14} />
                              Current plan
                            </div>
                          ) : subscription?.tier === 'developer' ? (
                            <button className="account-btn-secondary" disabled>
                              Developer account
                            </button>
                          ) : (
                            <button className="account-btn-secondary" disabled>
                              Included in your plan
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Pro Plan */}
                      <div className="account-subscription-card" style={{
                        // UX 2026-09-17: the current plan is marked with a gold edge, the
                        // same mark the Free and Enterprise cards use. Pro alone wore a
                        // #4A90E2 blue, so "this is your plan" looked like two different
                        // things depending on which plan you were on.
                        ...(((subscription?.tier === 'pro' || subscription?.status === 'trialing')) ? { borderColor: 'var(--border-strong)', boxShadow: '0 0 0 1px var(--border-strong)' } : null),
                      }}>
                        <div className="account-subscription-header">
                          <div className="account-plan-info-row">
                            <span className="account-plan-name">Pro</span>
                            {subscription?.tier !== 'pro' && subscription?.tier !== 'enterprise' && subscription?.tier !== 'developer' && (
                              <span className="account-plan-badge-text">Recommended</span>
                            )}
                          </div>
                          <div className="account-subscription-price">
                            {billingPeriod === 'annual' && subscription?.tier === 'free' ? (
                              <>
                                <span className="price-amount">$120</span>
                                <span className="price-period">/year</span>
                                <div style={{ fontSize: '12px', color: 'var(--text-3)', marginTop: '4px', whiteSpace: 'nowrap' }}>
                                  <span style={{ textDecoration: 'line-through' }}>$144</span> Save $24
                                </div>
                              </>
                            ) : (
                              <>
                                <span className="price-amount">$12</span>
                                <span className="price-period">/month</span>
                              </>
                            )}
                          </div>
                        </div>
                        <PlanFeatures tier="pro" />
                        <div className="account-subscription-actions">
                          {subscription?.tier === 'pro' ? (
                            <div className="account-btn-outline-blue account-plan-mark">
                              <Icon name="check" size={14} />
                              Current plan
                            </div>
                          ) : subscription?.tier === 'developer' ? (
                            <button className="account-btn-secondary" disabled>
                              Developer account
                            </button>
                          ) : subscription?.tier === 'enterprise' ? (
                            <button className="account-btn-secondary" disabled>
                              On higher plan
                            </button>
                          ) : viaCompany ? (
                            <button className="account-btn-secondary" disabled>
                              Included with your company
                            </button>
                          ) : (
                            <StripeCheckout
                              tier="pro"
                              billingPeriod={billingPeriod}
                              className="account-btn-purple"
                            >
                              {trialUsed ? 'Upgrade to Pro' : billingPeriod === 'annual' ? 'Start annual trial' : 'Start 7-day trial'}
                            </StripeCheckout>
                          )}
                        </div>
                      </div>

                      {/* Enterprise Plan */}
                      <div className="account-subscription-card" style={{
                        ...((subscription?.tier === 'enterprise' || viaCompany) ? { borderColor: 'var(--border-strong)', boxShadow: '0 0 0 1px var(--border-strong)' } : null),
                      }}>
                        <div className="account-subscription-header">
                          <div className="account-plan-name">Enterprise</div>
                          <div className="account-subscription-price">
                            <span className="price-amount">$30</span>
                            <span className="price-period">/person/mo</span>
                            <div style={{ fontSize: '12px', color: 'var(--text-3)', marginTop: '4px' }}>
                              Or $25 a month, paid yearly. At least 3 people.
                            </div>
                          </div>
                        </div>
                        <PlanFeatures tier="enterprise" />
                        <div className="account-subscription-actions">
                          {subscription?.tier === 'enterprise' ? (
                            <div className="account-btn-outline-gold account-plan-mark">
                              <Icon name="check" size={14} />
                              Current plan
                            </div>
                          ) : viaCompany ? (
                            <div className="account-btn-outline-gold account-plan-mark">
                              {`Through ${companySeat.name}`}
                            </div>
                          ) : subscription?.tier === 'developer' ? (
                            <button className="account-btn-secondary" disabled>
                              Developer account
                            </button>
                          ) : (
                            <button
                              className="account-btn-secondary"
                              onClick={() => window.open(`mailto:${SURVEY_SUPPORT_EMAIL}?subject=Enterprise Plan Inquiry`, '_blank')}
                            >
                              Contact sales
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                    )}
                    </>
                  )}
                </section>

                <section className="account-section" style={{ display: subscriptionViewTab === 'usage' ? 'block' : 'none' }}>
                  <UsageIndicator />
                </section>
              </>
            )}

            {activeTab === 'crash-reports' && <CrashReportsPanel />}
            {companyOn && activeTab === 'company' && <CompanyPanel />}

            {/* Off by default: none of a person's work is used to improve
                Survey until they turn this on. Stored on the account with the
                date and policy version, so it follows them and the server can
                check it. Whatever later reads it must also skip projects the
                person doesn't own and anything synced from Google or Microsoft
                (privacy policy, "Helping improve Survey"). */}
            {activeTab === 'privacy' && (
              <section className="account-section" aria-labelledby="account-privacy-heading">
                {!guest && <>
                <h3 id="account-privacy-heading">Helping improve Survey</h3>
                <div className="account-pref-row">
                  <div className="account-pref-copy">
                    <div className="account-pref-title" id="account-pref-improve-survey">Let Survey learn from my survey work</div>
                    <p className="account-pref-description">
                      When on, we may use the marks you make and your Smart fill fixes, in projects you own, to make tools like Smart fill better for everyone. We also count, with no names, how often the Survey agent's changes are taken back. We never show your plans or marks to other customers, never sell them, and never use files synced from Google or Microsoft. Only turn it on for work you have the right to share. Off unless you turn it on.{' '}
                      <a href="https://kalvoe.com/privacy" target="_blank" rel="noreferrer">Privacy policy</a>
                    </p>
                  </div>
                  <button
                    type="button"
                    className="account-switch"
                    role="switch"
                    aria-checked={improveSurveyOptIn}
                    aria-labelledby="account-pref-improve-survey"
                    data-pref="improve-survey-opt-in"
                    disabled={loading || !user}
                    onClick={handleImproveSurveyToggle}
                  >
                    <span className="account-switch-track" aria-hidden="true" />
                  </button>
                </div>
                {agentLeft ? (
                  <>
                    <h3>Survey agent</h3>
                    <div className="account-pref-row" data-agent-allowance>
                      <div className="account-pref-copy">
                        <div className="account-pref-title">Left this month</div>
                        <p className="account-pref-description">
                          {agentLeft.requests} requests and {Math.round(Number(agentLeft.cost_share || 0) * 100)}% of your monthly allowance. It starts again on the 1st.
                        </p>
                      </div>
                    </div>
                  </>
                ) : null}
                </>}
                <h3 id={guest ? 'account-privacy-heading' : undefined}>Usage statistics</h3>
                <div className="account-pref-row">
                  <div className="account-pref-copy">
                    <div className="account-pref-title" id="account-pref-usage-stats">Send usage statistics</div>
                    <p className="account-pref-description">
                      Short notes on which tools get used and what failed, with no names, emails, file names or drawings, help us find bugs. Applies to this device.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="account-switch"
                    role="switch"
                    aria-checked={usageStatsOn}
                    aria-labelledby="account-pref-usage-stats"
                    data-pref="usage-stats"
                    onClick={() => { writeUsageStatsOff(usageStatsOn); setUsageStatsOn(!usageStatsOn); }}
                  >
                    <span className="account-switch-track" aria-hidden="true" />
                  </button>
                </div>
              </section>
            )}

            {/* KAL-397 — Settings -> Annotations (Acrobat's name for it). */}
            {activeTab === 'annotations' && (
              <section className="account-section" aria-labelledby="account-annotations-text-boxes">
                <h3>Drawing</h3>
                <div className="account-pref-row">
                  <div className="account-pref-copy">
                    <div className="account-pref-title" id="account-pref-annotation-snapping">Snapping</div>
                    <p className="account-pref-description">
                      {'Lines up marks with nearby annotations, pulls line ends onto other ends, and stops turns at right angles.'}
                      {/* A phone has no Shift or Alt. */}
                      {phone ? null : viewStripOn
                        ? ' Shift+S also turns it on and off. Hold Alt while dragging to skip it once.'
                        : ' The magnet button beside the page controls, or Shift+S, also turns it on and off. Hold Alt while dragging to skip it once.'}
                    </p>
                  </div>
                  <button type="button" className="account-switch" role="switch" aria-checked={annotationSnapping} aria-labelledby="account-pref-annotation-snapping" data-pref="annotation-snapping" onClick={() => setAnnotationSnapping(writeAnnotationSnapping(!annotationSnapping))}>
                    <span className="account-switch-track" aria-hidden="true" />
                  </button>
                </div>
                {snapContentOn && (
                  <div className="account-pref-row">
                    <div className="account-pref-copy">
                      <div className="account-pref-title" id="account-pref-snap-content">Snap to the drawing</div>
                      <p className="account-pref-description">Pulls marks onto the lines and corners in the PDF itself.</p>
                    </div>
                    <button type="button" className="account-switch" role="switch" aria-checked={snapContent} aria-labelledby="account-pref-snap-content" data-pref="snap-content" onClick={() => setSnapContent(writeSnapContent(!snapContent))}>
                      <span className="account-switch-track" aria-hidden="true" />
                    </button>
                  </div>
                )}
                {phone ? null : (
                  <div className="account-pref-row" data-pref-row="snap-angle">
                    <div className="account-pref-copy">
                      <div className="account-pref-title" id="account-pref-snap-angle">Shift snap angle</div>
                      <p className="account-pref-description">Hold Shift to keep lines, polygon sides and turns on these steps.</p>
                    </div>
                    <ButtonGroup
                      size="sm"
                      labelledBy="account-pref-snap-angle"
                      className="account-pref-snap-angle"
                      value={snapAngle}
                      options={SNAP_ANGLE_CHOICES.map((deg) => ({ value: deg, label: `${deg}°`, ariaLabel: `${deg} degrees` }))}
                      onChange={(deg) => setSnapAngle(writeSnapAngle(deg))}
                    />
                  </div>
                )}
                {defaultUnitsOn && (
                  <div className="account-pref-row" data-pref-row="units">
                    <div className="account-pref-copy">
                      <div className="account-pref-title" id="account-pref-units">Units</div>
                      <p className="account-pref-description">Where Set page scale and new blank documents start: feet and Letter, or metres and A4. Scales you have set stay as they are.</p>
                    </div>
                    <ButtonGroup
                      size="sm"
                      labelledBy="account-pref-units"
                      className="account-pref-units"
                      value={units}
                      options={[{ value: 'imperial', label: 'Imperial' }, { value: 'metric', label: 'Metric' }]}
                      onChange={(next) => setUnits(writeUnits(next))}
                    />
                  </div>
                )}
                <h3 id="account-annotations-text-boxes">Text boxes</h3>
                <div className="account-pref-row">
                  <div className="account-pref-copy">
                    <div className="account-pref-title" id="account-pref-textbox-autofit">Fit text boxes to their text</div>
                    <p className="account-pref-description">
                      {textboxAutoFit
                        ? 'A new box shrinks to fit what you type. Once you resize a box yourself, it keeps your size.'
                        : 'Boxes keep the size you draw them. They only grow when the text needs more room.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="account-switch"
                    role="switch"
                    aria-checked={textboxAutoFit}
                    aria-labelledby="account-pref-textbox-autofit"
                    data-pref="textbox-auto-fit"
                    onClick={() => setTextboxAutoFit(writeTextboxAutoFit(!textboxAutoFit))}
                  >
                    <span className="account-switch-track" aria-hidden="true" />
                  </button>
                </div>
              </section>
            )}

            {activeTab === 'connected-services' && (
              <section className="account-section">
                <h3>Connected services</h3>
                <p className="account-section-description">
                  The accounts linked to your Kal Voe account.
                </p>
                <BrowserSignInWait />
                {identityError && <p role="alert" className="account-connected-error">{identityError}</p>}
                {guest && (
                  <div className="account-connected-account" data-linked-account="kalvoe" data-state="none">
                    <div className="account-connected-account-info">
                      <div className="account-connected-account-icon"><span className="account-connected-account-mark" aria-hidden="true" /></div>
                      <div className="account-connected-account-details">
                        <div className="account-connected-account-name">Kal Voe account</div>
                        <div className="account-connected-account-status">Not signed in</div>
                      </div>
                    </div>
                    <div className="account-connected-account-actions">
                      <button type="button" className="account-btn-secondary account-btn-sm" onClick={signInFromHere}>Sign in</button>
                    </div>
                  </div>
                )}
                {!guest && !identitiesLoaded && (identityError
                  ? <button type="button" className="account-btn-secondary" onClick={() => setIdentityRetry(n => n + 1)}>Try again</button>
                  : <p role="status" className="account-panel-note">Loading sign-in methods…</p>)}
                {identitiesLoaded && linkedAccountRows({
                  user,
                  identities,
                  ms: { isAuthenticated: isMSAuthenticated, needsReconnect: msNeedsReconnect, linkUnknown: msLinkUnknown, checking: msLoading, account: msAccount },
                  drives,
                  showGoogle: (!isGoogleSignInHidden() || user?.app_metadata?.provider === 'google'),
                }).map((row) => {
                  const busy = loading || identityBusy;
                  const run = async () => {
                    if (row.action === 'retry') { if (msLinkUnknown) recheckMsLink(); if (drives.failed) setDriveRetry((n) => n + 1); return; }
                    if (row.action === 'unlink') {
                      setDeletionDialogOpen(true); // the confirm owns the keyboard, as Delete account's does
                      try {
                        if (!(await askConfirm(unlinkConfirmWords(row)))) return;
                      } finally { setDeletionDialogOpen(false); }
                    }
                    // Microsoft's sign-in has its own tab, and may be left there: the rows stay live.
                    setIdentityBusy(row.key !== 'microsoft' || row.action === 'unlink' || isElectronApp());
                    setIdentityError('');
                    try {
                      if (row.action === 'reconnect' || (row.key === 'microsoft' && row.action === 'link')) {
                        if (proLocked('onedrive')) return;
                        if (await msLogin() === false) setIdentityError('Microsoft sign-in did not finish. Try again.');
                      } else if (row.action === 'link') {
                        // A web page leaves for Google; the desktop and phone apps stay here.
                        if (!(await linkGoogleAccount())) setIdentities(await getLinkedIdentities());
                      } else if (row.action === 'unlink') {
                        const kept = drives[row.key];
                        if (kept?.connected) {
                          const off = await driveCall('disconnect', { provider: row.key === 'google' ? 'google' : 'msgraph' });
                          if (off?.error) throw new Error(off.error);
                          setDrives((now) => ({ ...now, [row.key]: { connected: false } }));
                        }
                        if (row.key === 'microsoft' && isMSAuthenticated) await msLogout();
                        let rows = identities;
                        for (const identity of row.identities || []) {
                          if (rows.length <= 1) break;
                          rows = await unlinkIdentityAccount(identity);
                          setIdentities(rows);
                        }
                      }
                    } catch (err) {
                      setIdentityError(failureWords(`Could not update ${row.label}.`, err));
                    } finally {
                      setIdentityBusy(false);
                    }
                  };
                  return (
                    <div className="account-connected-account" key={row.key} data-linked-account={row.key} data-state={row.state}>
                      <div className="account-connected-account-info">
                        <div className="account-connected-account-icon">
                          {row.key === 'kalvoe'
                            ? <span className="account-connected-account-mark" aria-hidden="true" />
                            : <Icon name={row.key} size={row.key === 'google' ? 20 : 24} />}
                        </div>
                        <div className="account-connected-account-details">
                          <div className="account-connected-account-name">{row.label}</div>
                          <div
                            className="account-connected-account-status"
                            style={row.state === 'reconnect' ? { color: 'var(--warning)' } : undefined}
                          >
                            {row.state === 'reconnect' ? <><Icon name="warningTriangle" size={12} color="var(--warning)" /> </> : null}
                            {row.status}
                            {row.unlinkBlocked && <div>Link another sign-in method before unlinking this one.</div>}
                          </div>
                        </div>
                      </div>
                      {row.action && (
                        <div className="account-connected-account-actions">
                          <button
                            type="button"
                            className={`${row.action === 'reconnect' ? 'account-btn-primary' : 'account-btn-secondary'} account-btn-sm`}
                            disabled={busy || row.unlinkBlocked}
                            {...(row.unlinkBlocked ? tip('This is how you sign in. Link another account first.', 'below') : {})}
                            onClick={run}
                          >
                            {row.action === 'reconnect' ? 'Reconnect' : row.action === 'unlink' ? 'Unlink' : row.action === 'retry' ? 'Try again' : `Link ${row.label}`}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </section>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
