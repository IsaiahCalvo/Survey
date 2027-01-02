/**
 * Settings > Plan and billing (KAL-1088): the plan in words with its one
 * button, cards and invoices, what is used of it, and the plans to pick from.
 * Reads `user_subscriptions`; checkout is StripeCheckout, changes and invoices
 * are the billing portal, and the iPhone app has its own page (PhonePlans).
 */
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../supabaseClient';
import { isFeatureOn } from '../featureFlags.js';
import { makeSurveyAgentCaller } from '../agent/surveyAgentClient.js';
import { hasPhoneStore, phoneStore, surveyPlansApi } from '../mobile/phoneStore.js';
import PhonePlans from '../phonePlans/PhonePlans.jsx';
import { getMyCompany } from '../services/companyService.js';
import { SURVEY_SUPPORT_EMAIL } from '../services/supportContact.js';
import {
  buildBillingReturnUrl, isPurchaseUiHidden, openDeferredExternalDestination, resolveSubscriptionQuery, SUBSCRIPTION_LOAD_FAILED_TEXT,
} from '../utils/accountPlatform';
import Icon from '../Icons';
import StripeCheckout from './StripeCheckout';
import UsageIndicator from './UsageIndicator';
import { Button, Failed, Part, Row, Segments, Waiting, useSettings } from './settingsRows.jsx';

const SUBSCRIPTION_TIMEOUT_MS = 10_000;
const day = (value) => new Date(value).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
const titled = (word) => word.charAt(0).toUpperCase() + word.slice(1);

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
  return features.length ? <ul className="kvset-plan__list">{features.map((feature) => <li key={feature}>{feature}</li>)}</ul> : null;
}

/** One plan. Its foot is the button, a plain word, or the mark that it is theirs. */
function Plan({ name, price, per = '', note = '', current, recommended = false, features, children }) {
  return (
    <div className="kvset-plan" data-plan-card={name.toLowerCase()} data-current={current || undefined}>
      <div className="kvset-plan__name">{name}{recommended && <span className="kvset-plan__tag">Recommended</span>}</div>
      <div className="kvset-plan__price">{price}{per && <span>{per}</span>}</div>
      <div className="kvset-plan__note">{note}</div>
      <ul className="kvset-plan__list">{features.map((feature) => <li key={feature}>{feature}</li>)}</ul>
      <div className="kvset-plan__foot">
        {current ? <span className="kvset-plan__mine"><Icon name="check" size={14} />Your plan</span> : typeof children === 'string' ? <span className="kvset-plan__mine">{children}</span> : children}
      </div>
    </div>
  );
}

/** What is left of this month's AI assistant, from its own status, which holds
 * the caps (KAL-532). Nothing while that is unknown. */
function AgentLeft() {
  const [left, setLeft] = useState(null);
  useEffect(() => {
    if (!isFeatureOn('survey-agent')) return undefined;
    let live = true;
    makeSurveyAgentCaller(supabase)({ action: 'status' }).then((s) => { if (live) setLeft(s?.usage_left || null); }).catch(() => {});
    return () => { live = false; };
  }, []);
  return left && <Row name="AI assistant" line="It starts again on the 1st." state={`${left.requests} requests, ${Math.round(Number(left.cost_share || 0) * 100)}% left`} data-agent-allowance />;
}

/** The plan in one line: what it is, and when it renews, ends or needs a card. */
function planLine({ subscription, holdsSuite, viaCompany, companyName, billedByApple }) {
  const own = subscription?.tier === 'pro' && ['active', 'trialing'].includes(subscription?.status);
  if (viaCompany) return `Through ${companyName}, which pays for your seat.${own ? ' Your own Pro plan still bills you: you can cancel it.' : ''}`;
  if (!subscription) return '';
  const { tier, status, metadata } = subscription;
  const apple = billedByApple ? ' Apple bills it: change or cancel it on your iPhone, in Settings, your name, Subscriptions.' : '';
  if (tier === 'free') {
    const ended = status === 'canceled' ? Date.parse(subscription.current_period_end || subscription.updated_at || '') : NaN;
    return Number.isFinite(ended) && Date.now() - ended < 7 * 24 * 60 * 60 * 1000 ? 'Your plan was canceled, so you are on Free.' : '';
  }
  if (tier === 'developer') return 'Everything, for testing.';
  if (status === 'trialing' && metadata?.cancel_at) return `Your trial is canceled. You keep ${holdsSuite ? 'it' : 'Pro'} until ${day(metadata.cancel_at)} and won't be charged.${apple}`;
  if (status === 'trialing' && subscription.trial_ends_at) return `Trial. You won't be charged if you cancel before ${day(subscription.trial_ends_at)}.${apple}`;
  if (status === 'past_due') return `Your last payment failed.${isPurchaseUiHidden() || billedByApple ? '' : ' Update your card in Cards and invoices.'}${apple}`;
  // Cancellation scheduled: "renews" would be false (owner-hit 2026-08-30).
  if (status === 'active' && metadata?.cancel_at) return `Ends ${day(metadata.cancel_at)} and won't renew.${apple}`;
  if (status === 'active' && subscription.current_period_end) return `Renews ${day(subscription.current_period_end)}.${apple}`;
  return apple.trim();
}

export default function SettingsPlan() {
  const { user, refreshSubscriptionTier } = useAuth();
  const { fail: setError, showValue } = useSettings();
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

  useEffect(() => {
    if (user) fetchSubscription();
    return () => { subscriptionRequestRef.current += 1; };
  }, [user]);

  // Back from checkout or the billing page in another tab: look again. The
  // phone's plans page looks by itself and must stay on screen.
  useEffect(() => {
    const look = () => { if (user) fetchSubscription({ quiet: true }); };
    window.addEventListener('focus', look);
    return () => window.removeEventListener('focus', look);
  }, [user]);

  const tier = viaCompany ? 'enterprise' : subscription?.tier || 'free';
  const planName = holdsSuite && tier === 'pro' ? 'Kal Voe Suite' : titled(tier);
  useEffect(() => { if (!loadingSubscription && !subscriptionError) showValue('plan-current', planName); });
  const yearly = billingPeriod === 'annual' && tier === 'free';
  const hasPortal = !isPurchaseUiHidden() && subscription && subscription.tier !== 'free' && subscription.stripe_customer_id && !billedByApple;
  const openPortal = async () => {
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
  };

  // The iPhone app's two ways to pay must come into sight together, so there
  // the plans stand over the usage (KAL-1087, Apple's rule).
  const used = <Part title="Usage" data-setting="plan-usage"><UsageIndicator /><AgentLeft /></Part>;
  if (loadingSubscription) return <Part><Waiting rows={2} label="Loading your plan…" /></Part>;
  if (subscriptionError) return <Part><Failed onRetry={() => fetchSubscription()}>{subscriptionError}</Failed></Part>;
  return (
    <>
      <Part>
        <Row id="plan-current" line={planLine({ subscription, holdsSuite, viaCompany, companyName: companySeat?.name, billedByApple }) || null} state={planName}>
          {hasPortal && <Button busy={portalOpening} disabled={portalOpening} doing="Opening…" onClick={openPortal}>Change or cancel</Button>}
        </Row>
        {hasPortal && <Row id="plan-billing" line="On our payment page, at Stripe."><Button disabled={portalOpening} aria-label="Open cards and invoices" onClick={openPortal}>Open</Button></Row>}
      </Part>
      {!phonePlans && used}
      <section className="kvset-part" aria-label="Plans">
        {!isPurchaseUiHidden() && (
          <div className="kvset-heading">
            <h3 style={{ font: 'inherit' }}>Plans</h3>
            {subscription?.tier === 'free' && (
              <Segments
                aria-label="Billing period"
                value={billingPeriod}
                onChange={setBillingPeriod}
                options={[{ value: 'monthly', label: 'Monthly' }, { value: 'annual', label: 'Annual, save 17%' }]}
              />
            )}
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
              current={null}
              onChanged={() => { void fetchSubscription({ quiet: true }); void refreshSubscriptionTier(); }}
            />
          ) : <div className="kvset-card"><PlanFeatures tier={tier} phoneApp /></div>
        ) : (
          <div className="kvset-plans">
            <Plan name="Free" price="$0" current={tier === 'free'} features={PLAN_FEATURES.free}>
              {tier === 'free' ? null : 'Included in your plan'}
            </Plan>
            <Plan
              name="Pro" recommended={tier === 'free'} current={tier === 'pro'} features={PLAN_FEATURES.pro}
              price={yearly ? '$120' : '$12'} per={yearly ? 'a year' : 'a month'} note={yearly ? 'Instead of $144' : ''}
            >
              {tier !== 'free' ? 'Included in your plan' : (
                <StripeCheckout tier="pro" billingPeriod={billingPeriod} className="kvset-btn is-accent">
                  {trialUsed ? 'Upgrade to Pro' : yearly ? 'Start annual trial' : 'Start 7-day trial'}
                </StripeCheckout>
              )}
            </Plan>
            <Plan name="Enterprise" price="$30" per="a person, a month" note="Or $25, paid yearly. At least 3 people." current={tier === 'enterprise'} features={PLAN_FEATURES.enterprise}>
              {tier === 'developer' ? 'Included in your plan'
                : <a className="kvset-btn" href={`mailto:${SURVEY_SUPPORT_EMAIL}?subject=Enterprise Plan Inquiry`} target="_blank" rel="noreferrer">Contact sales</a>}
            </Plan>
          </div>
        )}
      </section>
      {phonePlans && used}
    </>
  );
}
