export const DEFAULT_TURNSTILE_SITE_KEY = '0x4AAAAAADvT0lMMs6ifYoKO';
const NIGHTLY_TURNSTILE_SITE_KEY = '1x00000000000000000000AA';

export function resolveTurnstileSiteKey(env = {}) {
  const value = env?.VITE_TURNSTILE_SITE_KEY;
  if (value !== undefined) return String(value).trim();
  const channel = String(env?.VITE_RELEASE_CHANNEL || '').trim().toLowerCase();
  return channel === 'nightly' ? NIGHTLY_TURNSTILE_SITE_KEY : DEFAULT_TURNSTILE_SITE_KEY;
}

export function isTurnstileEnabled(siteKey) {
  return Boolean(siteKey);
}
