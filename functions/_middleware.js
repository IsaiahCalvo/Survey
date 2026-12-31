import { proxyMcp } from './mcp/[[path]].js';
import { answerAccountsAuth } from './_lib/accountsAuth.js';
import { answerAccountsDrive } from './_lib/accountsDrive.js';
import { applySecurityHeaders, HUMAN_CHECK_CSP } from './_lib/securityHeaders.js';

const KAL_VOE_HOST = 'kalvoe.com';
const KAL_VOE_PAGE = '/kal-voe/';
const KAL_VOE_ROOT = '/kal-voe';

// The suite's one sign-in page (KAL-1057, src/accounts). Every page of it is
// the one built file, accounts/index.html.
const ACCOUNTS_HOST = 'accounts.kalvoe.com';
const ACCOUNTS_FILE = '/accounts/';
const ACCOUNTS_PATHS = new Set([
  '/', '/sign-in', '/create-account', '/forgot-password', '/reset-password', '/password',
  '/link', '/security', '/passkey', '/auth/callback',
]);

// Paths on kalvoe.com that keep their normal Survey handling.
function isKalVoePassthrough(pathname) {
  return (
    pathname.startsWith('/api/') ||
    pathname.startsWith('/.well-known/') ||
    pathname.startsWith('/assets/') ||
    pathname.startsWith('/ocr/') ||
    pathname === '/welcome/site.js' ||
    pathname === '/mcp' ||
    pathname.startsWith('/mcp/') ||
    pathname === '/privacy' ||
    pathname === '/terms' ||
    pathname === '/privacy.html' ||
    pathname === '/terms.html'
  );
}

function hasExtension(pathname) {
  return (pathname.split('/').pop() || '').includes('.');
}

// Cloudflare Pages Pretty URLs redirects `.html` requests (e.g. /privacy.html -> 308 /privacy,
// /kal-voe/404.html -> 308 /kal-voe/404) and serves the file at the extensionless path.
// Ask for the extensionless path first using a clean unconditional GET/HEAD request (so
// browser If-None-Match / If-Modified-Since headers never turn an asset hit into 304 and
// leak back into Pages' 308 redirect), then fall back to `.html` (following one same-origin
// asset redirect if needed) so both live Pages and unit-test asset mocks work cleanly.
async function fetchHtmlAsset(env, origin, prettyPath, htmlPath, request) {
  const method = request?.method === 'HEAD' ? 'HEAD' : 'GET';
  const reqFor = (p) => new Request(new URL(p, origin).toString(), { method });
  const prettyRes = await env.ASSETS.fetch(reqFor(prettyPath));
  if (prettyRes.ok) return prettyRes;

  const htmlRes = await env.ASSETS.fetch(reqFor(htmlPath));
  if (htmlRes.ok) return htmlRes;
  if (htmlRes.status >= 300 && htmlRes.status < 400) {
    const loc = htmlRes.headers.get('location');
    if (loc) {
      const nextUrl = new URL(loc, origin);
      if (nextUrl.origin === origin && nextUrl.pathname !== htmlPath && nextUrl.pathname !== prettyPath) {
        const followed = await env.ASSETS.fetch(reqFor(nextUrl.pathname));
        if (followed.ok) return followed;
      }
    }
  }
  return prettyRes;
}

function isHtmlResponse(res) {
  return (res?.headers?.get('content-type') || '').toLowerCase().includes('text/html');
}

// The suite site lives in public/kal-voe/ and is served at the root of kalvoe.com:
// kalvoe.com/pricing -> /kal-voe/pricing/index.html. Returns null to fall through.
async function serveKalVoe(url, request, env) {
  const { pathname } = url;
  if (isKalVoePassthrough(pathname)) return null;

  if (pathname === '/' && (url.searchParams.has('signin') || url.searchParams.has('signup'))) {
    const surveyUrl = new URL('/', 'https://survey.kalvoe.com');
    surveyUrl.search = url.search;
    return applySecurityHeaders(Response.redirect(surveyUrl.toString(), 302), KAL_VOE_PAGE);
  }

  // Old /kal-voe/... page URLs move to the root. Files under /kal-voe/ (logo, static) still load.
  if (pathname === KAL_VOE_ROOT || (pathname.startsWith(`${KAL_VOE_ROOT}/`) && !hasExtension(pathname))) {
    const target = new URL(url);
    target.pathname = pathname.slice(KAL_VOE_ROOT.length).replace(/\/+$/, '') || '/';
    return applySecurityHeaders(Response.redirect(target.toString(), 308), KAL_VOE_PAGE);
  }
  if (pathname.startsWith(`${KAL_VOE_ROOT}/`)) return null;

  // One URL per page: /pricing/ -> /pricing.
  if (pathname.length > 1 && pathname.endsWith('/')) {
    const target = new URL(url);
    target.pathname = pathname.replace(/\/+$/, '');
    return applySecurityHeaders(Response.redirect(target.toString(), 308), KAL_VOE_PAGE);
  }

  if (!env?.ASSETS?.fetch) return null;
  // The tool pages are Vite entry points, so they live next to the Survey app.
  const toolPage = /^\/tools(?:\/[a-z0-9-]+)?$/.test(pathname) && pathname !== '/tools/open-in-survey';
  const assetPath = toolPage ? `${pathname}/` : hasExtension(pathname)
    ? `${KAL_VOE_ROOT}${pathname}`
    : `${KAL_VOE_ROOT}${pathname === '/' ? '/' : `${pathname}/`}`;
  const res = await env.ASSETS.fetch(new Request(new URL(assetPath, url.origin).toString(), request));
  if (res.ok) return applySecurityHeaders(res, assetPath);

  // Pages redirects /kal-voe/404.html -> 308 /kal-voe/404 (not ok()), which used to drop
  // visitors onto a plain-text "Not found" (#1836). Fetch /kal-voe/404 first, and also
  // accept the branded HTML body if Pages already resolved /kal-voe/404.html with 404.
  const notFound = await fetchHtmlAsset(env, url.origin, `${KAL_VOE_ROOT}/404`, `${KAL_VOE_ROOT}/404.html`, request);
  const branded = notFound.ok
    ? notFound
    : (notFound.status === 404 && isHtmlResponse(notFound))
      ? notFound
      : (res.status === 404 && isHtmlResponse(res))
        ? res
        : null;
  const body = branded ? branded.body : 'Not found';
  const headers = new Headers(branded ? branded.headers : { 'Content-Type': 'text/plain; charset=utf-8' });
  return applySecurityHeaders(new Response(body, { status: 404, statusText: 'Not Found', headers }), `${KAL_VOE_ROOT}/404.html`);
}

// accounts.kalvoe.com: its own few pages, and the files they load. Anything
// else there goes to the account page, never to the Survey app.
async function serveAccounts(url, request, env) {
  const { pathname } = url;
  if (LEGAL_PAGES.has(pathname) || pathname.startsWith('/.well-known/')) return null;
  if (pathname.startsWith('/assets/') || pathname.startsWith(`${KAL_VOE_ROOT}/`) || hasExtension(pathname)) return null;
  const page = pathname.replace(/\/+$/, '') || '/';
  if (page === '/check') {
    const check = await fetchHtmlAsset(env, url.origin, '/human-check', '/human-check.html', request);
    if (!check.ok) return null;
    const answer = applySecurityHeaders(new Response(check.body, { status: 200, headers: check.headers }), ACCOUNTS_FILE);
    answer.headers.set('Content-Security-Policy', HUMAN_CHECK_CSP);
    answer.headers.delete('X-Frame-Options');
    answer.headers.set('X-Robots-Tag', 'noindex');
    return answer;
  }
  if (!ACCOUNTS_PATHS.has(page)) {
    return applySecurityHeaders(Response.redirect(new URL('/', url.origin).toString(), 302), ACCOUNTS_FILE);
  }
  const file = await fetchHtmlAsset(env, url.origin, ACCOUNTS_FILE, `${ACCOUNTS_FILE}index.html`, request);
  if (!file.ok) return null;
  const response = applySecurityHeaders(
    new Response(file.body, { status: 200, statusText: 'OK', headers: file.headers }),
    ACCOUNTS_FILE,
  );
  response.headers.set('X-Robots-Tag', 'noindex');
  // Its address can carry the page to go back to: only its origin leaves here.
  response.headers.set('Referrer-Policy', 'origin');
  return response;
}

// Legal pages live at public/privacy.html and public/terms.html. On Cloudflare Pages,
// redirecting /privacy -> /privacy.html fights Pages Pretty URLs (/privacy.html -> 308 /privacy)
// and causes ERR_TOO_MANY_REDIRECTS (#1835). kalvoe.com serves both forms directly with
// HTTP 200. Every other host sends them there (KAL-1001, E99): one legal text for the
// suite, as Walkthru and Plot do. The two files stay in public/, since kalvoe.com is
// this same deployment.
const LEGAL_PAGES = new Map([
  ['/privacy', ['/privacy', '/privacy.html']],
  ['/privacy.html', ['/privacy', '/privacy.html']],
  ['/terms', ['/terms', '/terms.html']],
  ['/terms.html', ['/terms', '/terms.html']],
]);

// Legacy .html URLs for folder-based marketing pages redirect cleanly instead of
// falling through to the SPA sign-in shell (#1846).
const PERMANENT_REDIRECTS = new Map([
  ['/pricing.html', '/pricing'],
  ['/welcome.html', '/welcome'],
  ['/features.html', '/features'],
  ['/devices.html', '/devices'],
  ['/faq.html', '/faq'],
]);

const NESTED_ASSET_RE = /^\/.+\/assets\/(.+)$/;

function isSpaFallbackCandidate(pathname, method) {
  if (method !== 'GET' && method !== 'HEAD') return false;
  if (pathname.startsWith('/api/') || pathname.startsWith('/assets/') || pathname === '/mcp' || pathname.startsWith('/mcp/')) {
    return false;
  }
  if (pathname.startsWith('/.well-known/')) return false;
  // Direct requests for explicit static files (e.g. /404.html, /foo.png) keep their status.
  const lastSegment = pathname.split('/').pop() || '';
  if (lastSegment.includes('.')) return false;
  return true;
}

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const { pathname } = url;

  if (pathname === '/.well-known/oauth-protected-resource/mcp') {
    return proxyMcp(request, '/.well-known/oauth-protected-resource');
  }

  if (url.hostname === `www.${KAL_VOE_HOST}`) {
    url.protocol = 'https:';
    url.hostname = KAL_VOE_HOST;
    url.port = '';
    return applySecurityHeaders(Response.redirect(url.toString(), 308), pathname);
  }

  if (url.hostname === ACCOUNTS_HOST) {
    const signIn = await answerAccountsAuth(request) || await answerAccountsDrive(request);
    if (signIn) return applySecurityHeaders(signIn, ACCOUNTS_FILE);
  }

  if (url.hostname === ACCOUNTS_HOST && (request.method === 'GET' || request.method === 'HEAD') && env?.ASSETS?.fetch) {
    const accounts = await serveAccounts(url, request, env);
    if (accounts) return accounts;
  } else if (/^\/accounts(?:\/|$)/.test(pathname) && url.hostname.endsWith(`.${KAL_VOE_HOST}`)) {
    // One address for the sign-in page, so a password is saved for one site.
    return applySecurityHeaders(Response.redirect(`https://${ACCOUNTS_HOST}/${url.search}`, 302), ACCOUNTS_FILE);
  }

  if (url.hostname === KAL_VOE_HOST && (request.method === 'GET' || request.method === 'HEAD')) {
    const suite = await serveKalVoe(url, request, env);
    if (suite) return suite;
  } else if (pathname === KAL_VOE_ROOT || (pathname.startsWith(`${KAL_VOE_ROOT}/`) && !hasExtension(pathname))) {
    // Parity with vercel.json: suite pages on other hosts send visitors to kalvoe.com.
    const target = new URL(pathname.slice(KAL_VOE_ROOT.length) || '/', `https://${KAL_VOE_HOST}`);
    target.search = url.search;
    return applySecurityHeaders(Response.redirect(target.toString(), 302), KAL_VOE_PAGE);
  }

  const legalPage = (request.method === 'GET' || request.method === 'HEAD') ? LEGAL_PAGES.get(pathname) : null;
  if (legalPage && url.hostname !== KAL_VOE_HOST) {
    return applySecurityHeaders(Response.redirect(`https://${KAL_VOE_HOST}${legalPage[0]}`, 301), legalPage[1]);
  }
  if (legalPage && env?.ASSETS?.fetch) {
    const [prettyPath, htmlPath] = legalPage;
    let legalRes = null;
    const suiteLegal = await fetchHtmlAsset(
      env,
      url.origin,
      `${KAL_VOE_ROOT}${prettyPath}/`,
      `${KAL_VOE_ROOT}${prettyPath}`,
      request,
    );
    if (suiteLegal.ok) legalRes = suiteLegal;
    if (!legalRes) {
      const fallbackLegal = await fetchHtmlAsset(env, url.origin, prettyPath, htmlPath, request);
      if (fallbackLegal.ok) legalRes = fallbackLegal;
    }
    if (legalRes) {
      return applySecurityHeaders(
        new Response(legalRes.body, { status: 200, statusText: 'OK', headers: legalRes.headers }),
        htmlPath,
      );
    }
  }

  const redirectTarget = PERMANENT_REDIRECTS.get(pathname);
  if (redirectTarget) {
    return applySecurityHeaders(
      Response.redirect(new URL(redirectTarget, url.origin).toString(), 301),
      pathname,
    );
  }

  // Parity with vercel.json: /(.*)/assets/(.*) -> /assets/$2
  const nestedAsset = NESTED_ASSET_RE.exec(pathname);
  if (nestedAsset && env?.ASSETS?.fetch) {
    const assetUrl = new URL(`/assets/${nestedAsset[1]}`, url.origin);
    const assetRes = await env.ASSETS.fetch(new Request(assetUrl.toString(), request));
    return applySecurityHeaders(assetRes, `/assets/${nestedAsset[1]}`);
  }

  let response = await context.next();

  // Cloudflare Pages disables automatic SPA fallback when dist/404.html exists.
  // Serve /index.html for app routes (e.g. /teams, /agent-link, /share/...) while
  // letting real static marketing pages (/welcome, /pricing, /tools/*) serve normally.
  if (response.status === 404 && isSpaFallbackCandidate(pathname, request.method) && env?.ASSETS?.fetch) {
    // Ask for "/" rather than "/index.html": Pages answers /index.html with a
    // 308 redirect to "/", which is not ok() and left app routes as 404s.
    const indexRes = await env.ASSETS.fetch(new Request(new URL('/', url.origin).toString(), request));
    if (indexRes.ok) {
      response = new Response(indexRes.body, {
        status: 200,
        statusText: 'OK',
        headers: indexRes.headers,
      });
    }
  }

  return applySecurityHeaders(response, pathname);
}
