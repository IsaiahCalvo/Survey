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

// KAL-947: only Kal Voe's own sign-in address (KAL-1059), or the sign-in server
// behind it, may open in the phone's sign-in sheet, and only when it returns to
// this shell's own address. A local
// Supabase stack (http on 127.0.0.1 or localhost) is allowed for development.
export function isAllowedOAuthStartUrl(rawUrl, redirectTo) {
  if (typeof redirectTo !== 'string' || !redirectTo) return false;
  try {
    const url = new URL(rawUrl);
    const localStack = url.protocol === 'http:' && (url.hostname === '127.0.0.1' || url.hostname === 'localhost');
    if (url.protocol !== 'https:' && !localStack) return false;
    if (!localStack && url.host !== 'accounts.kalvoe.com' && !url.hostname.endsWith('.supabase.co')) return false;
    // A passkey (KAL-1086): the app's own question stands after the #
    // (src/utils/passkeyHandOver.js in the web app).
    if (url.origin === 'https://accounts.kalvoe.com' && url.pathname === '/passkey') {
      return new URLSearchParams(url.hash.slice(1)).get('back') === redirectTo;
    }
    if (url.pathname !== '/auth/v1/authorize') return false;
    return url.searchParams.get('redirect_to') === redirectTo;
  } catch {
    return false;
  }
}

// Google's and Microsoft's own sign-in pages: they refuse to run inside a web
// view, so the phone's sign-in sheet opens them.
const CONSENT_PROVIDERS = { 'accounts.google.com': 'google', 'login.microsoftonline.com': 'msgraph' };

/** 'google' or 'msgraph' for one of those pages, else null. */
export function consentProviderOf(rawUrl) {
  try {
    const url = new URL(rawUrl);
    return url.protocol === 'https:' ? CONSENT_PROVIDERS[url.hostname] || null : null;
  } catch {
    return null;
  }
}

/**
 * What the web view does with a load it is asked for:
 *   'app'     it loads it itself;
 *   'outside' the phone opens it over the app (browser sheet, mail, phone);
 *   'drop'    nothing: a blob: page would replace the app with a bare file.
 * Only a tapped link goes outside. The app's own steps to another site
 * (Stripe's pay page) stay in place, with the × to come back.
 */
export function placeForShellLoad({ url, navigationType, isTopFrame } = {}, currentUrl, configuredOrigin) {
  if (isTopFrame === false) return 'app';
  let target;
  try { target = new URL(url); } catch { return 'app'; }
  if (target.protocol === 'about:' || target.protocol === 'data:') return 'app';
  if (target.protocol === 'blob:') return 'drop';
  if (!/^https?:$/.test(target.protocol)) return 'outside';
  if (isSurveyOrigin(target.origin, configuredOrigin) || navigationType !== 'click') return 'app';
  try {
    return isSurveyOrigin(new URL(currentUrl).origin, configuredOrigin) ? 'outside' : 'app';
  } catch {
    return 'outside';
  }
}

export function safeShellFileName(name) {
  // eslint-disable-next-line no-control-regex
  const clean = String(name || '').replace(/[\u0000-\u001f\u007f/\\:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
  const extension = /\.[a-z0-9]{1,8}$/i.exec(clean)?.[0] ?? '';
  const base = clean.slice(0, clean.length - extension.length).replace(/^[. ]+/, '').slice(0, 120).trim();
  return `${base || 'Survey file'}${extension}`;
}

/** Reads one 'survey:file-chunk' message; null when it is not a sound one. */
export function readFileChunk(message) {
  if (message?.type !== 'survey:file-chunk') return null;
  const { id, index, last, name, mime, data } = message;
  if (typeof id !== 'string' || !id || !Number.isSafeInteger(index) || index < 0) return null;
  if (typeof name !== 'string' || typeof data !== 'string') return null;
  return { id, index, last: last === true, name, mime: typeof mime === 'string' ? mime : '', data };
}

/**
 * Takes the page's pieces in order, whatever file they belong to, and answers
 * once per file. A piece out of order means the page reloaded in the middle:
 * that file is dropped.
 */
export function createShellFileSaver(answer, store) {
  const open = new Map();
  let queue = Promise.resolve();

  async function take(chunk) {
    const name = safeShellFileName(chunk.name);
    let file = open.get(chunk.id);
    if (!file) {
      if (chunk.index !== 0) return; // later pieces of a file that failed
      file = { uri: await store.create(name), next: 0 };
      open.set(chunk.id, file);
    }
    try {
      if (chunk.index !== file.next) throw new Error('A piece of the file is missing.');
      if (chunk.data) await store.append(file.uri, chunk.data);
      file.next += 1;
      if (!chunk.last) return;
      await store.present(file.uri, name, chunk.mime);
    } catch (error) {
      open.delete(chunk.id);
      await store.remove(file.uri).catch(() => undefined);
      throw error;
    }
    open.delete(chunk.id);
    await store.remove(file.uri).catch(() => undefined);
    answer(chunk.id, true);
  }

  return {
    take(chunk) {
      queue = queue.then(() => take(chunk)).catch(() => answer(chunk.id, false));
      return queue;
    },
  };
}
