import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { getNativeAppPlatform, isGoogleSignInHidden, isPurchaseUiHidden } from '../src/utils/accountPlatform.js';
import { signInRows } from '../src/home/settingsSecurity.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const cap = (native, platform) => ({ Capacitor: { isNativePlatform: () => native, getPlatform: () => platform } });

test('purchase UI is hidden only inside the phone apps', () => {
  assert.equal(getNativeAppPlatform(cap(true, 'ios')), 'ios');
  assert.equal(getNativeAppPlatform(cap(true, 'android')), 'android');
  assert.equal(isPurchaseUiHidden(cap(true, 'ios')), true);
  assert.equal(isPurchaseUiHidden(cap(true, 'android')), true);
  assert.equal(isPurchaseUiHidden(cap(false, 'web')), false);
  assert.equal(isPurchaseUiHidden({}), false);
  assert.equal(isPurchaseUiHidden({ electronAPI: {} }), false);
  assert.equal(isPurchaseUiHidden(null), false);
  assert.equal(isPurchaseUiHidden({ location: { search: '?mobileNav=tabs&nativeShell=expo' } }), true);
  assert.equal(isPurchaseUiHidden({ location: { search: '?mobileNav=tabs' } }), false);
});

test('every checkout / billing-portal / upgrade entry point of the web is gated', () => {
  assert.match(read('src/components/StripeCheckout.jsx'), /if \(isPurchaseUiHidden\(\)\) return null;/);
  const settings = read('src/components/SettingsPlan.jsx');
  assert.match(settings, /!isPurchaseUiHidden\(\) && subscription && subscription\.tier !== 'free' && subscription\.stripe_customer_id && !billedByApple/);
  assert.match(settings, /\{!isPurchaseUiHidden\(\) && \(\s*<div className="kvset-heading">[^]*?subscription\?\.tier === 'free'/);
  // A phone app shows the iPhone's own plans page (KAL-1087) or the plan by name.
  assert.match(settings, /isPurchaseUiHidden\(\) \? \(\s*phonePlans \? \(\s*<PhonePlans[\s\S]*?\/>\s*\) : <div className="kvset-card"><PlanFeatures tier=\{tier\} phoneApp \/><\/div>\s*\) : \(/);
  assert.match(settings, /useState\(\(\) => \(hasPhoneStore\(\) \? surveyPlansApi\(supabase\) : null\)\)/);
  assert.match(read('src/hooks/useProLock.js'), /if \(isPurchaseUiHidden\(\)\) \{ seePlansAction\(\)\?\.onClick\(\); return; \}/);
  assert.match(read('src/components/UsageIndicator.jsx'), /!isPlansPageHidden\(\) && tier === 'free'/);
  const invokers = ['create-checkout-session', 'create-portal-session'];
  for (const name of invokers) {
    const hits = [read('src/components/StripeCheckout.jsx'), settings].join('\n').split(name).length - 1;
    assert.ok(hits >= 1, `${name} entry point moved — re-check native gating`);
  }
});

test('Google sign-in is hidden in both store apps (App Store 4.8; no OAuth return path on Android yet)', () => {
  assert.equal(isGoogleSignInHidden(cap(true, 'ios')), true);
  assert.equal(isGoogleSignInHidden(cap(true, 'android')), true);
  assert.equal(isGoogleSignInHidden(cap(false, 'web')), false);
  assert.equal(isGoogleSignInHidden({}), false);
  assert.match(read('src/components/AuthModal.jsx'), /\{!isGoogleSignInHidden\(\) && \(\s*<button\s+type="button"\s+className="auth-google-btn"/);
  assert.match(read('src/components/SettingsSecurity.jsx'), /signInRows\(\{ identities: [^}]*hidden: isGoogleSignInHidden\(\) \? \['google'\] : \[\] \}\)/);
  // A login that is there still shows, so it can be taken away; it is never offered.
  const google = (identities) => signInRows({ identities, hidden: ['google'] }).find((row) => row.key === 'sign-in-google');
  assert.equal(google([{ provider: 'email' }]), undefined);
  assert.equal(google(null), undefined);
  assert.equal(google([{ provider: 'email' }, { provider: 'google' }]).action, 'remove');
});
