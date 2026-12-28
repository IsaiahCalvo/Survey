export const DEFAULT_TURNSTILE_SITE_KEY = '0x4AAAAAADvT0lMMs6ifYoKO';
const NIGHTLY_TURNSTILE_SITE_KEY = '1x00000000000000000000AA';

export function resolveTurnstileSiteKey(env = {}) {
  const value = env?.VITE_TURNSTILE_SITE_KEY;
  if (value !== undefined) return String(value).trim();
  const channel = String(env?.VITE_RELEASE_CHANNEL || '').trim().toLowerCase();
  return channel === 'nightly' ? NIGHTLY_TURNSTILE_SITE_KEY : DEFAULT_TURNSTILE_SITE_KEY;
}

// The web addresses Cloudflare has on file for the site key above. Anywhere
// else (survey.kalvoe.com, a desktop build's file://) the check can only draw a
// red "Unable to connect to website" box (error 110200) over a form that works.
// The form works because the sign-in server does not ask for the check: its
// security_captcha_enabled was false on 2026-12-28 (run the "Supabase auth
// settings" action in check mode to see it). Before that is ever turned on,
// every place people sign in must be able to pass the check. Desktop (file://),
// Nightly (a test key) and Walkthru's phone app can't, and would be locked out.
const DEFAULT_KEY_HOSTS = ['surveytool.app', 'localhost', '127.0.0.1'];

export function isTurnstileEnabled(siteKey, hostname) {
  if (!siteKey) return false;
  if (siteKey !== DEFAULT_TURNSTILE_SITE_KEY || hostname === undefined) return true;
  return DEFAULT_KEY_HOSTS.some((host) => hostname === host || hostname.endsWith(`.${host}`));
}
