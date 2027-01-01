/**
 * authFlow.js — pure helpers for the account-flow UI state machines.
 *
 * No React, no Supabase, no DOM — importable from node tests. Used by
 * AuthModal.jsx (resend-confirmation cooldown) and ResetPasswordPage.jsx
 * (recovery-session phase resolution + new-password validation).
 */

import { isAskingHuman } from '../utils/humanCheck.js';

// How long the resend-confirmation button stays disabled after each send.
export const RESEND_COOLDOWN_MS = 30_000;

// How long ResetPasswordPage keeps waiting for a recovery session after the
// AuthProvider finishes booting. detectSessionInUrl exchanges the emailed
// link's code during client initialization, so the session is normally
// present by the time boot completes — this grace window only covers a
// late-arriving PASSWORD_RECOVERY event before we declare the link invalid.
export const RECOVERY_SESSION_GRACE_MS = 4_000;

// Milliseconds left on the resend cooldown; 0 when nothing was sent yet or
// the cooldown elapsed. `lastSentAt`/`now` are epoch-ms timestamps.
export function resendCooldownRemainingMs(lastSentAt, now, cooldownMs = RESEND_COOLDOWN_MS) {
  if (!lastSentAt) return 0;
  const remaining = cooldownMs - (now - lastSentAt);
  return remaining > 0 ? remaining : 0;
}

// ResetPasswordPage phase machine, session-detection side:
//   'checking' → 'ready'   (a session exists — recovery link worked)
//   'checking' → 'invalid' (boot finished, grace elapsed, still no session)
// Submit-side transitions ('ready' → 'success', 'invalid' → 'link-sent')
// happen directly in the component on the async call results.
// #2381: with no reset link in the address at all (no code, no token), there
// is nothing to wait for: once boot shows no session, the page says the link
// doesn't work at once instead of waiting out the grace time.
export function resolveRecoveryPhase({ hasSession, bootFinished, graceElapsed, linkInUrl = true }) {
  if (hasSession) return 'ready';
  if (bootFinished && (graceElapsed || !linkInUrl)) return 'invalid';
  return 'checking';
}

// True when an address carries a Supabase sign-in link: a PKCE `code`, an
// implicit `access_token` or a `token_hash`. An `#error=` bounce is not a link
// that can still work.
export function recoveryLinkIn(searchAndHash = '') {
  return /(?:^|[?&#])(?:code|access_token|token_hash)=/.test(String(searchAndHash || ''));
}

// The address as the app booted. AuthContext imports this file, so it is read
// before supabase-js swaps the link's code for a session and wipes it from
// the address bar.
const ADDRESS_AT_BOOT = typeof window !== 'undefined' && window.location
  ? `${window.location.search || ''}${window.location.hash || ''}`
  : '';

export function recoveryLinkAtBoot() {
  return recoveryLinkIn(ADDRESS_AT_BOOT);
}

// True when Supabase sent the person back because an emailed link expired or
// was already used. A plain `error=access_denied` is not that: it also comes
// back when somebody presses Cancel at Google or Microsoft.
export function expiredEmailLinkIn(hash = '') {
  const params = new URLSearchParams(String(hash || '').replace(/^#/, ''));
  return params.get('error_code') === 'otp_expired'
    || /link is invalid or has expired/i.test(params.get('error_description') || '');
}

// Where such a landing goes. `from=email-link` tells the page that the link
// may have been one that confirms a new account, not a password reset.
export const EXPIRED_EMAIL_LINK_PATH = '/reset-password?from=email-link';
export function cameFromOtherEmailLink(search = '') {
  return new URLSearchParams(String(search || '')).get('from') === 'email-link';
}

// Password policy — kept in sync with the Supabase auth config (min length +
// required character classes) so the client blocks weak passwords with a
// friendly message before the server ever returns its raw policy error.
export const PASSWORD_MIN_LENGTH = 12;

// Live requirements checklist for a candidate password. Pure + synchronous so
// the tooltip and validators share one source of truth. `opts` lets callers
// pass the email/name so we can reject passwords that embed personal info.
// The reuse-history and breached-password checks are enforced server-side
// (Supabase same-password rejection + leaked-password protection), not here.
export function passwordRequirements(password = '', opts = {}) {
  const pw = String(password || '');
  const lower = pw.toLowerCase();
  const email = String(opts.email || '').toLowerCase().trim();
  const emailLocal = email.split('@')[0] || '';
  const personal = [emailLocal, opts.firstName, opts.lastName]
    .map((s) => String(s || '').toLowerCase().trim())
    .filter((s) => s.length >= 3);
  const containsPersonal = pw.length > 0 && personal.some((p) => lower.includes(p));
  return [
    { id: 'length', label: `Be at least ${PASSWORD_MIN_LENGTH} characters long`, met: pw.length >= PASSWORD_MIN_LENGTH },
    { id: 'upper', label: 'Contain an uppercase letter (A–Z)', met: /[A-Z]/.test(pw) },
    { id: 'lower', label: 'Contain a lowercase letter (a–z)', met: /[a-z]/.test(pw) },
    { id: 'number', label: 'Contain a number (0–9)', met: /[0-9]/.test(pw) },
    { id: 'special', label: 'Contain a special character (e.g. ! @ # $ % ^ & *)', met: /[^A-Za-z0-9\s]/.test(pw) },
    { id: 'nospace', label: 'Not contain any spaces', met: pw.length > 0 && !/\s/.test(pw) },
    { id: 'nopersonal', label: 'Not contain your name or email', met: pw.length > 0 && !containsPersonal },
  ];
}

// True when every checkable requirement is met.
export function passwordMeetsRequirements(password, opts = {}) {
  return passwordRequirements(password, opts).every((r) => r.met);
}

// Returns an error string, or null when the pair is acceptable. Enforces the
// full requirement set (see passwordRequirements) plus the confirm match.
export function validateNewPassword(password, confirmPassword, opts = {}) {
  if (!password) return 'Please enter a new password';
  if (!passwordMeetsRequirements(password, opts)) return 'Password does not meet requirements';
  if (password !== confirmPassword) return 'Passwords do not match';
  return null;
}

// auth-js reports a 502/503/504 from the API gateway, or a dropped connection,
// as AuthRetryableFetchError, and its message is the response body: often just
// "{}", which the sign-in form showed as the whole error. The iPhone app walk
// hit it when the slow CI machine's sign-in server was restarting.
export const AUTH_SERVER_HICCUP_MESSAGE = "Couldn't reach the sign-in server. Check your connection and try again.";

export function isAuthServerHiccup(error) {
  return error?.name === 'AuthRetryableFetchError';
}

// E38: nothing answered at all (no connection, a server that is down, a
// request that hung), so it is not the person's mistake. The words are the
// ones Walkthru and Plot show for the same thing.
export const AUTH_ACTS = {
  login: 'sign in',
  signup: 'create your account',
  reset: 'send a reset link',
  sso: 'start company sign-in',
};

export function isAuthNoAnswer(error) {
  if (isAuthServerHiccup(error)) return true;
  if (['AuthTimeoutError', 'TimeoutError', 'AbortError'].includes(error?.name)) return true;
  return /failed to fetch|fetch failed|load failed|networkerror|network request failed|\btimed? ?out\b/i.test(String(error?.message || ''));
}

export function authNoAnswerMessage(mode = 'login') {
  return `Could not ${AUTH_ACTS[mode] || AUTH_ACTS.login} right now. Check your connection and try again.`;
}

// A press on Sign in is answered within this, even on a Wi-Fi with no internet
// where a request never comes back. The other three send an email or start a
// redirect on the server, which takes longer, so they get Walkthru's 15s.
export const SIGN_IN_ANSWER_MS = 8_000;
export const AUTH_ANSWER_MS = 15_000;
// The question asked on the way (must this email use company sign-in?) gives
// up sooner; no answer reads as no.
export const AUTH_ASIDE_MS = 3_000;

export async function authAnswerWithin(work, ms = AUTH_ANSWER_MS) {
  let timer;
  try {
    return await Promise.race([
      Promise.resolve(work),
      new Promise((_, reject) => {
        const late = () => {
          if (isAskingHuman()) { timer = setTimeout(late, ms); return; }
          reject(Object.assign(new Error('Auth request timed out'), { name: 'AuthTimeoutError' }));
        };
        timer = setTimeout(late, ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

// The sign-in server's own words for the common cases read as plain words
// (round 4 audit, r4d #8: "Invalid login credentials", "User already
// registered" were shown as they came). Anything else keeps its own text.
export const WRONG_PASSWORD_MESSAGE = "That email and password don't match. Try again, or use Forgot password.";
export const ACCOUNT_EXISTS_MESSAGE = 'There is already an account for this email. Sign in instead, or use Forgot password.';
export const EMAIL_NOT_CONFIRMED_MESSAGE = 'Confirm your email first: open the link we sent you, then sign in.';

export const HUMAN_CHECK_MESSAGE = 'The check that you are a person did not finish. Try again.';

export function authErrorMessage(error, fallback = 'An error occurred') {
  if (isAuthServerHiccup(error)) return AUTH_SERVER_HICCUP_MESSAGE;
  const text = String(error?.message || '');
  const code = String(error?.code || '');
  if (code === 'invalid_credentials' || /^invalid login credentials$/i.test(text)) return WRONG_PASSWORD_MESSAGE;
  if (code === 'user_already_exists' || /^user already registered$/i.test(text)) return ACCOUNT_EXISTS_MESSAGE;
  if (code === 'captcha_failed') return HUMAN_CHECK_MESSAGE;
  if (code === 'email_not_confirmed' || /^email not confirmed$/i.test(text)) return EMAIL_NOT_CONFIRMED_MESSAGE;
  return text || fallback;
}

// A password sign-in retries a server hiccup a few times before giving up.
// Not with a captcha token: Turnstile tokens are single-use, and a retry
// could spend one the server already took, which reads as a failed check.
// A connection that failed outright (status 0: nothing answered) gets one
// quick second try, not the long wait of a server that is restarting.
export const SIGN_IN_RETRY_DELAYS_MS = [1_000, 3_000, 6_000];

export async function retryAuthServerHiccups(attempt, { canRetry = true, delaysMs = SIGN_IN_RETRY_DELAYS_MS, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  for (let i = 0; ; i += 1) {
    const result = await attempt();
    if (!canRetry || i >= delaysMs.length || !isAuthServerHiccup(result?.error)) return result;
    if (i >= 1 && result.error.status === 0) return result;
    await sleep(delaysMs[i]);
  }
}

// Two-step sign-in (KAL-1086, SecondStepForm.jsx).
export function secondStepErrorMessage(error) {
  if (isAuthNoAnswer(error)) return AUTH_SERVER_HICCUP_MESSAGE;
  const code = String(error?.code || '');
  if (code === 'mfa_verification_failed') return "That code isn't right. Enter the newest one your app shows.";
  if (code === 'recovery_code_wrong') return "That recovery code isn't right. Check it and try again.";
  if (code === 'recovery_code_wait') return 'Too many wrong codes. Try again in an hour.';
  if (code === 'over_request_rate_limit' || error?.status === 429) return 'Too many tries. Wait a few minutes, then try again.';
  return 'Something went wrong on our side. Please try again.';
}
