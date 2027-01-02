/* Account-flow gap closures (2026-07-01): password-reset completion page,
 * resend-confirmation-email flow, and change-password current-password verify.
 *
 * Pure-logic tests import src/components/authFlow.js directly (no React, no
 * network). The wiring tests follow the source-assertion pattern from
 * supabaseAuthRecovery.test.mjs: read the JSX as text and guard the contract.
 */
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  RESEND_COOLDOWN_MS,
  resendCooldownRemainingMs,
  resolveRecoveryPhase,
  validateNewPassword,
  passwordRequirements,
  passwordMeetsRequirements,
  PASSWORD_MIN_LENGTH,
  EXPIRED_EMAIL_LINK_PATH,
  cameFromOtherEmailLink,
  expiredEmailLinkIn,
} from '../src/components/authFlow.js';
import {
  DEFAULT_TURNSTILE_SITE_KEY,
  isTurnstileEnabled,
  resolveTurnstileSiteKey,
} from '../src/components/turnstileConfig.js';

const MAIN_SOURCE = readFileSync(new URL('../src/main.jsx', import.meta.url), 'utf8');
const VITE_CONFIG_SOURCE = readFileSync(new URL('../vite.config.js', import.meta.url), 'utf8');
const AUTH_CONTEXT_SOURCE = readFileSync(new URL('../src/contexts/AuthContext.jsx', import.meta.url), 'utf8');
const AUTH_MODAL_SOURCE = readFileSync(new URL('../src/components/AuthModal.jsx', import.meta.url), 'utf8');
const PASSWORD_FORM_SOURCE = readFileSync(new URL('../src/components/SettingsPasswordForm.jsx', import.meta.url), 'utf8');
const ACCOUNT_SETTINGS_SOURCE = readFileSync(new URL('../src/components/AccountSettings.jsx', import.meta.url), 'utf8');
const RESET_PAGE_SOURCE = readFileSync(new URL('../src/components/ResetPasswordPage.jsx', import.meta.url), 'utf8');

// --- resend cooldown (pure) -------------------------------------------------

test('resend cooldown is idle before any send and counts down after one', () => {
  assert.equal(resendCooldownRemainingMs(0, 1_000_000), 0);
  assert.equal(resendCooldownRemainingMs(null, 1_000_000), 0);

  const sentAt = 1_000_000;
  assert.equal(resendCooldownRemainingMs(sentAt, sentAt), RESEND_COOLDOWN_MS);
  assert.equal(resendCooldownRemainingMs(sentAt, sentAt + 10_000), RESEND_COOLDOWN_MS - 10_000);
  assert.equal(resendCooldownRemainingMs(sentAt, sentAt + RESEND_COOLDOWN_MS), 0);
  // Never negative, even long after expiry.
  assert.equal(resendCooldownRemainingMs(sentAt, sentAt + RESEND_COOLDOWN_MS * 5), 0);
});

test('resend cooldown honors a custom duration', () => {
  assert.equal(resendCooldownRemainingMs(100, 100, 5_000), 5_000);
  assert.equal(resendCooldownRemainingMs(100, 4_000, 5_000), 1_100);
});

// --- reset-password phase machine (pure) ------------------------------------

test('recovery phase: a session always means ready', () => {
  assert.equal(resolveRecoveryPhase({ hasSession: true, bootFinished: false, graceElapsed: false }), 'ready');
  assert.equal(resolveRecoveryPhase({ hasSession: true, bootFinished: true, graceElapsed: true }), 'ready');
});

test('recovery phase: keeps checking until boot AND grace both finish', () => {
  assert.equal(resolveRecoveryPhase({ hasSession: false, bootFinished: false, graceElapsed: false }), 'checking');
  assert.equal(resolveRecoveryPhase({ hasSession: false, bootFinished: true, graceElapsed: false }), 'checking');
  assert.equal(resolveRecoveryPhase({ hasSession: false, bootFinished: false, graceElapsed: true }), 'checking');
});

test('recovery phase: no session after boot + grace means the link is invalid', () => {
  assert.equal(resolveRecoveryPhase({ hasSession: false, bootFinished: true, graceElapsed: true }), 'invalid');
});

test('new-password validation enforces the full requirement set', () => {
  const strong = 'Str0ng!Passw0rd';
  assert.equal(validateNewPassword('', ''), 'Please enter a new password');
  // Too short / missing classes → "does not meet requirements" (not the raw server message)
  assert.equal(validateNewPassword('12345', '12345'), 'Password does not meet requirements');
  assert.equal(validateNewPassword('short1!A', 'short1!A'), 'Password does not meet requirements');
  // Strong password but mismatched confirm.
  assert.equal(validateNewPassword(strong, 'different'), 'Passwords do not match');
  // Strong + matching passes.
  assert.equal(validateNewPassword(strong, strong), null);
});

test('password requirements checklist reflects each rule', () => {
  assert.equal(PASSWORD_MIN_LENGTH, 12);
  const met = (pw, opts) => Object.fromEntries(passwordRequirements(pw, opts).map((r) => [r.id, r.met]));
  const weak = met('abc');
  assert.equal(weak.length, false);
  assert.equal(weak.upper, false);
  assert.equal(weak.special, false);
  const good = met('Str0ng!Passw0rd');
  assert.equal(good.length, true);
  assert.equal(good.upper, true);
  assert.equal(good.lower, true);
  assert.equal(good.number, true);
  assert.equal(good.special, true);
  assert.equal(good.nospace, true);
  // Spaces and personal info are rejected.
  assert.equal(met('Str0ng! Passw0rd').nospace, false);
  assert.equal(met('Isaiah!2026aaaa', { firstName: 'Isaiah' }).nopersonal, false);
  assert.equal(met('Str0ng!Passw0rd', { firstName: 'Isaiah' }).nopersonal, true);
  assert.equal(passwordMeetsRequirements('Str0ng!Passw0rd'), true);
  assert.equal(passwordMeetsRequirements('weak'), false);
});

test('Turnstile uses the production key by default and the test key on Nightly', () => {
  for (const channel of [undefined, 'stable', 'production', 'preview']) {
    const siteKey = resolveTurnstileSiteKey({ VITE_RELEASE_CHANNEL: channel });
    assert.equal(siteKey, DEFAULT_TURNSTILE_SITE_KEY);
    assert.equal(isTurnstileEnabled(siteKey), true);
  }
  for (const channel of ['nightly', ' Nightly ']) {
    const siteKey = resolveTurnstileSiteKey({ VITE_RELEASE_CHANNEL: channel });
    assert.equal(siteKey, '1x00000000000000000000AA');
    assert.equal(isTurnstileEnabled(siteKey), true);
  }
});

test('an explicit Turnstile key overrides either channel and a blank key disables it', () => {
  for (const channel of [undefined, 'stable', 'nightly']) {
    const env = { VITE_RELEASE_CHANNEL: channel };
    assert.equal(resolveTurnstileSiteKey({ ...env, VITE_TURNSTILE_SITE_KEY: ' custom-key ' }), 'custom-key');
    for (const value of ['', '   ']) {
      const siteKey = resolveTurnstileSiteKey({ ...env, VITE_TURNSTILE_SITE_KEY: value });
      assert.equal(siteKey, '');
      assert.equal(isTurnstileEnabled(siteKey), false);
    }
  }
});

// Dec 22 (KAL-974): the live sign-in on survey.kalvoe.com showed Cloudflare's
// red "Unable to connect to website" box, because the key is not on file there.
test('the Turnstile check shows only on addresses its key covers', () => {
  for (const host of ['surveytool.app', 'www.surveytool.app', 'localhost', '127.0.0.1']) {
    assert.equal(isTurnstileEnabled(DEFAULT_TURNSTILE_SITE_KEY, host), true, host);
  }
  for (const host of ['survey.kalvoe.com', 'notsurveytool.app', 'surveytool.app.example.com', '']) {
    assert.equal(isTurnstileEnabled(DEFAULT_TURNSTILE_SITE_KEY, host), false, host || 'file://');
  }
  assert.equal(isTurnstileEnabled('1x00000000000000000000AA', 'survey-nightly.kalvoe.com'), true);
  assert.equal(isTurnstileEnabled('', 'surveytool.app'), false);
});

test('dev auth bootstrap is machine-persistent, exact-owner-only, and server-side', () => {
  assert.match(VITE_CONFIG_SOURCE, /\.config', 'survey', 'dev-auth\.env'/);
  assert.match(VITE_CONFIG_SOURCE, /email\.toLowerCase\(\) !== relay\.email\.toLowerCase\(\)/);
  assert.match(VITE_CONFIG_SOURCE, /__DEV_AUTH_RELAY_ENABLED__/);
  assert.match(VITE_CONFIG_SOURCE, /__DEV_AUTH_RELAY_EMAIL__/);
  assert.match(VITE_CONFIG_SOURCE, /\/__dev-auth\/session/);
  assert.match(VITE_CONFIG_SOURCE, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.match(VITE_CONFIG_SOURCE, /admin\.auth\.admin\.generateLink\(\{\s*type: 'magiclink'/);
  assert.match(VITE_CONFIG_SOURCE, /data\?\.properties\?\.hashed_token/);
  assert.match(VITE_CONFIG_SOURCE, /sendJson\(res, 200, \{ token_hash: tokenHash, type: 'magiclink' \}\)/);
});

test('dev auto-login falls back to magic-link bootstrap after captcha failure', () => {
  assert.match(AUTH_CONTEXT_SOURCE, /runDevAuthBootstrapIfCaptchaBlocked\(error, devEmail\)/);
  assert.match(AUTH_CONTEXT_SOURCE, /devAuthRelayAllows\(email\)/);
  assert.match(AUTH_CONTEXT_SOURCE, /X-Dev-Auth-Bootstrap/);
  assert.match(AUTH_CONTEXT_SOURCE, /supabase\.auth\.verifyOtp\(\{\s*token_hash: payload\.token_hash,\s*type: payload\.type \|\| 'magiclink'/);
});

test('manual dev sign-out persists and only explicit owner sign-in re-enables auto-login', () => {
  assert.match(AUTH_CONTEXT_SOURCE, /DEV_AUTH_AUTO_LOGIN_SUPPRESSED_KEY = 'survey:dev-auth:auto-login-suppressed'/);
  assert.match(AUTH_CONTEXT_SOURCE, /if \(isDevAuthAutoLoginSuppressed\(\)\) \{[\s\S]*return session;/);

  const signOutBlock = AUTH_CONTEXT_SOURCE.slice(
    AUTH_CONTEXT_SOURCE.indexOf('const signOut = async'),
    AUTH_CONTEXT_SOURCE.indexOf('// Resend the signup confirmation email'),
  );
  assert.match(signOutBlock, /setDevAuthAutoLoginSuppressed\(true\)/);
  assert.ok(
    signOutBlock.indexOf('setDevAuthAutoLoginSuppressed(true)') < signOutBlock.indexOf("supabase.auth.signOut({ scope: 'local' })"),
    'sign-out suppression must persist before the network call and reload',
  );

  // Settings says "Sign out of Survey on this device"; a plain signOut() would
  // end the account's sessions on every device.
  assert.doesNotMatch(signOutBlock, /auth\.signOut\(\)/);

  const signInBlock = AUTH_CONTEXT_SOURCE.slice(
    AUTH_CONTEXT_SOURCE.indexOf('const signIn = async'),
    AUTH_CONTEXT_SOURCE.indexOf('// Sign in with Google OAuth'),
  );
  assert.match(signInBlock, /bootstrapSession[\s\S]*setDevAuthAutoLoginSuppressed\(false\)/);
  assert.match(signInBlock, /if \(devAuthRelayAllows\(email\)\) setDevAuthAutoLoginSuppressed\(false\)/);
});

test('Turnstile widget has a development-only, fully configured relay suppression', () => {
  assert.match(VITE_CONFIG_SOURCE, /mode === 'development'[\s\S]*Boolean\(env\.SUPABASE_SERVICE_ROLE_KEY\)/);
  assert.match(AUTH_MODAL_SOURCE, /TURNSTILE_ENABLED && captchaMode/);
  const widgetSource = readFileSync(new URL('../src/components/TurnstileWidget.jsx', import.meta.url), 'utf8');
  assert.match(widgetSource, /import\.meta\.env\.DEV[\s\S]*__DEV_AUTH_RELAY_ENABLED__/);
  assert.match(widgetSource, /isTurnstileEnabled\(TURNSTILE_SITE_KEY, globalThis\.location\?\.hostname\)[\s\S]*!DEV_AUTH_RELAY_ENABLED/);
});

// --- wiring: /reset-password route + page -----------------------------------

test('main.jsx mounts ResetPasswordPage standalone inside ErrorBoundary+AuthProvider', () => {
  assert.match(MAIN_SOURCE, /\/\^\\\/reset-password/); // pathname regex route guard
  assert.match(MAIN_SOURCE, /import\('\.\/components\/ResetPasswordPage'\)/);
  const mountBlock = MAIN_SOURCE.slice(MAIN_SOURCE.indexOf('isResetPasswordRoute'));
  assert.match(mountBlock, /<ErrorBoundary>\s*<AuthProvider>\s*<ResetPasswordPage \/>/);
});

test('ResetPasswordPage talks to supabase.auth only through AuthContext', () => {
  assert.match(RESET_PAGE_SOURCE, /from '\.\.\/contexts\/AuthContext'/);
  assert.match(RESET_PAGE_SOURCE, /updatePassword\(password\)/);
  // resetPassword now forwards a Turnstile token as its second arg.
  assert.match(RESET_PAGE_SOURCE, /resetPassword\(resendEmail, captchaToken\)/);
  assert.doesNotMatch(RESET_PAGE_SOURCE, /supabaseClient/);
  assert.doesNotMatch(RESET_PAGE_SOURCE, /supabase\.auth\./);
});

test('ResetPasswordPage renders the success and expired-link affordances', () => {
  assert.match(RESET_PAGE_SOURCE, /Back to Survey/);
  assert.match(RESET_PAGE_SOURCE, /Request a new link/);
  assert.match(RESET_PAGE_SOURCE, /resolveRecoveryPhase/);
});

// --- wiring: resend confirmation email ---------------------------------------

test('AuthContext exposes resendConfirmation using supabase.auth.resend', () => {
  assert.match(AUTH_CONTEXT_SOURCE, /supabase\.auth\.resend\(\{\s*type: 'signup',\s*email,/);
  assert.match(AUTH_CONTEXT_SOURCE, /resendConfirmation,/);
});

test('AuthModal signup lands on a persistent confirm panel, not a timed close', () => {
  assert.doesNotMatch(AUTH_MODAL_SOURCE, /Account created! Please check your email/);
  assert.match(AUTH_MODAL_SOURCE, /setMode\('confirm'\)/);
  assert.match(AUTH_MODAL_SOURCE, /resendConfirmation\(email\)/);
  assert.match(AUTH_MODAL_SOURCE, /Resend confirmation email/);
  assert.match(AUTH_MODAL_SOURCE, /Use a different email/);
  // Cooldown gates the resend button via the shared pure helper.
  assert.match(AUTH_MODAL_SOURCE, /resendCooldownRemainingMs/);
  assert.match(AUTH_MODAL_SOURCE, /disabled=\{loading \|\| resendRemaining > 0\}/);
  // Signed-in-immediately signups (email confirmation disabled) still close.
  assert.match(AUTH_MODAL_SOURCE, /if \(data\?\.session\)/);
});

test('signing in with an email that is not confirmed opens the page with Resend', () => {
  const signIn = AUTH_MODAL_SOURCE.slice(AUTH_MODAL_SOURCE.indexOf('catch (signInError)'), AUTH_MODAL_SOURCE.indexOf('throw signInError;\n        }'));
  assert.match(signIn, /EMAIL_NOT_CONFIRMED_MESSAGE\) \{\s*setMode\('confirm'\);\s*setError\(EMAIL_NOT_CONFIRMED_MESSAGE\);\s*return;/);
});

test('AuthModal labels credentials for iPhone and Android password autofill', () => {
  assert.match(AUTH_MODAL_SOURCE, /<form[^>]*autoComplete="on"/);
  assert.match(
    AUTH_MODAL_SOURCE,
    /id="email"[\s\S]{0,420}name="username"[\s\S]{0,220}autoComplete="username"[\s\S]{0,220}inputMode="email"[\s\S]{0,220}autoCapitalize="none"[\s\S]{0,220}spellCheck=\{false\}/,
  );
  assert.match(
    AUTH_MODAL_SOURCE,
    /id="password"[\s\S]{0,420}name="password"[\s\S]{0,220}autoComplete=\{mode === 'login' \? 'current-password' : 'new-password'\}/,
  );
  assert.match(
    AUTH_MODAL_SOURCE,
    /id="confirmPassword"[\s\S]{0,420}name="confirm-password"[\s\S]{0,220}autoComplete="new-password"/,
  );
  assert.match(AUTH_MODAL_SOURCE, /id="firstName"[\s\S]{0,320}autoComplete="given-name"/);
  assert.match(AUTH_MODAL_SOURCE, /id="lastName"[\s\S]{0,320}autoComplete="family-name"/);
});

// --- wiring: change-password verifies the current password -------------------

test('AccountSettings verifies the current password server-side before updating', () => {
  // signIn now forwards a Turnstile token as its third arg (re-auth is captcha-gated).
  assert.match(PASSWORD_FORM_SOURCE, /await signIn\(user\.email, currentPassword, captchaToken\)/);
  assert.match(PASSWORD_FORM_SOURCE, /Current password is incorrect/);
  const verifyIndex = PASSWORD_FORM_SOURCE.indexOf('signIn(user.email, currentPassword');
  const updateIndex = PASSWORD_FORM_SOURCE.indexOf('updatePassword(newPassword, { currentPassword })');
  assert.ok(verifyIndex > -1 && updateIndex > -1 && verifyIndex < updateIndex,
    'current-password verification must run before updatePassword');
});

test('updatePassword asks the database first, so only the person can change it', () => {
  // migration 20261022020200: auth.users refuses a new password without begin_auth_change.
  const body = AUTH_CONTEXT_SOURCE.slice(AUTH_CONTEXT_SOURCE.indexOf('const updatePassword = async'));
  const ask = body.indexOf("rpc('begin_auth_change', { p_action: 'password' })");
  const update = body.indexOf('supabase.auth.updateUser(');
  assert.ok(ask > -1 && update > -1 && ask < update, 'begin_auth_change must run before updateUser');
});

test('a late confirm link gets its own words, and Cancel at Google or Microsoft is no expired link (KAL-974)', () => {
  assert.equal(expiredEmailLinkIn('#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired'), true);
  assert.equal(expiredEmailLinkIn('#error=unauthorized_client&error_description=Email+link+is+invalid+or+has+expired'), true);
  assert.equal(expiredEmailLinkIn('#error=access_denied&error_description=The+user+denied+the+request'), false);
  assert.equal(expiredEmailLinkIn(''), false);
  assert.equal(cameFromOtherEmailLink(new URL(EXPIRED_EMAIL_LINK_PATH, 'https://survey.test').search), true);
  assert.equal(cameFromOtherEmailLink(''), false);
  assert.match(MAIN_SOURCE, /expiredEmailLinkIn\(errHash\)[\s\S]{0,120}EXPIRED_EMAIL_LINK_PATH \+ errHash/);
  assert.match(RESET_PAGE_SOURCE, /otherLink \? 'This link is no longer valid' : 'This reset link is no longer valid'/);
});
