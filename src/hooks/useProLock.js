// useProLock — the plan-aware form of blockIfProLocked (utils/proLock.js).
// Returns proLocked(feature): true when the feature is locked for this user's
// plan (the prompt is already shown, so the caller just stops).
import { useCallback } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../supabaseClient';
import { buildBillingReturnUrl, isPurchaseUiHidden, openDeferredExternalDestination } from '../utils/accountPlatform';
import { blockForVisitor, blockIfProLocked, PRO_LOCK_FLAG } from '../utils/proLock.js';
import { isFeatureOn } from '../featureFlags.js';
import { seePlansAction } from '../utils/surveyNeedsPro.js';
import { showToast } from '../utils/toast.js';

// Same checkout as the Pro card's button in Settings (StripeCheckout).
export function startProCheckout() {
  // The iPhone app has its own plans page, never this checkout (KAL-1087).
  if (isPurchaseUiHidden()) { seePlansAction()?.onClick(); return; }
  // Claim the tab inside the click; one opened after the await is blocked.
  const tab = openDeferredExternalDestination();
  supabase.functions.invoke('create-checkout-session', {
    body: { tier: 'pro', billingPeriod: 'monthly', returnUrl: buildBillingReturnUrl() },
  }).then(({ data, error }) => {
    if (error) throw error;
    if (data?.error) throw new Error(data.error);
    if (!data?.url) throw new Error('No checkout URL returned');
    return tab.navigate(data.url);
  }).catch((err) => {
    tab.cancel();
    console.error('Payment Error:', err);
    showToast('Could not open checkout. Try again from Settings.', 'error');
  });
}

export function useProLock() {
  const { user, tier, loading, loadingTier, tierUserId } = useAuth();
  return useCallback((feature) => {
    // Nobody signed in (a visitor marking up a PDF kept on this device):
    // these features need an account, so say that and offer Sign in.
    if (!loading && !user) return blockForVisitor(feature);
    // While the plan is still loading (at start-up, or just after a sign-in
    // when `tier` is still the default) every account reads as Free: stop the
    // action without a prompt, so a paying user never sees an upgrade ask and
    // a Free user can't slip through (e.g. start OneDrive sign-in) meanwhile.
    if (loadingTier || (user?.id && tierUserId !== user.id)) return isFeatureOn(PRO_LOCK_FLAG);
    return blockIfProLocked(feature, tier, { onUpgrade: startProCheckout });
  }, [user, loading, tier, loadingTier, tierUserId]);
}
