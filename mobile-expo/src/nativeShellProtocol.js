const DEFAULT_SURVEY_URL = 'https://survey.kalvoe.com/mobile';

export function isSurveyOrigin(origin, configuredOrigin = new URL(DEFAULT_SURVEY_URL).origin) {
  return origin === configuredOrigin || origin === 'https://surveytool.app'
    || origin === 'https://survey.kalvoe.com';
}

const normalizeSurveyUrl = (rawUrl) => {
  const url = new URL(rawUrl || DEFAULT_SURVEY_URL);
  url.searchParams.set('mobileNav', 'tabs');
  url.searchParams.set('nativeShell', 'expo');
  return url.toString();
};

export function resolveSurveyDeepLink(rawUrl) {
  if (!rawUrl) return null;
  try {
    const incoming = new URL(rawUrl);
    if (['http:', 'https:'].includes(incoming.protocol)) {
      if (!isSurveyOrigin(incoming.origin)) return null;
      return normalizeSurveyUrl(incoming.toString());
    }
    if (incoming.protocol !== 'com.kalvoe.survey.expo:') return null;

    const embeddedUrl = incoming.searchParams.get('url');
    if (embeddedUrl) {
      const parsedEmbedded = new URL(embeddedUrl);
      if (!isSurveyOrigin(parsedEmbedded.origin)) return null;
      return normalizeSurveyUrl(parsedEmbedded.toString());
    }
    const path = incoming.searchParams.get('path');
    if (!path?.startsWith('/') || path.startsWith('//')) return null;
    return normalizeSurveyUrl(new URL(path, DEFAULT_SURVEY_URL).toString());
  } catch {
    return null;
  }
}

export function parseNativeShellMessage(rawData) {
  try {
    const parsed = typeof rawData === 'string' ? JSON.parse(rawData) : rawData;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

// KAL-947: only Supabase's own sign-in page may open in the phone's sign-in
// sheet, and only when it returns to this shell's own address. A local
// Supabase stack (http on 127.0.0.1 or localhost) is allowed for development.
export function isAllowedOAuthStartUrl(rawUrl, redirectTo) {
  if (typeof redirectTo !== 'string' || !redirectTo) return false;
  try {
    const url = new URL(rawUrl);
    const localStack = url.protocol === 'http:' && (url.hostname === '127.0.0.1' || url.hostname === 'localhost');
    if (url.protocol !== 'https:' && !localStack) return false;
    if (!localStack && !url.hostname.endsWith('.supabase.co')) return false;
    if (url.pathname !== '/auth/v1/authorize') return false;
    return url.searchParams.get('redirect_to') === redirectTo;
  } catch {
    return false;
  }
}
