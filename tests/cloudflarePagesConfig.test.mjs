import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  APP_CSP,
  MARKETING_CSP,
  TEAMS_CSP,
  headersForPath,
} from '../functions/_lib/securityHeaders.js';
import { onRequest as middleware } from '../functions/_middleware.js';
import { onRequest as onedriveOpen } from '../functions/api/onedrive-open.js';
import { onRequest as analyticsTrack } from '../functions/api/analytics/track.js';

const root = path.resolve(process.cwd());
const vercel = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));

function vercelCspMatching(predicate) {
  for (const rule of vercel.headers) {
    if (!predicate(rule.source)) continue;
    const csp = rule.headers.find((h) => h.key === 'Content-Security-Policy');
    if (csp) return csp.value;
  }
  return null;
}

test('Cloudflare Pages CSP policies match vercel.json byte-for-byte (#1685)', () => {
  const vercelAppCsp = vercelCspMatching((s) => s.includes('(?!') && s.includes('welcome|features'));
  const vercelMarketingCsp = vercelCspMatching((s) => !s.includes('(?!') && s.includes('welcome|features'));
  const vercelTeamsCsp = vercelCspMatching((s) => s === '/teams(/.*)?');

  assert.equal(APP_CSP, vercelAppCsp);
  assert.equal(MARKETING_CSP, vercelMarketingCsp);
  assert.equal(TEAMS_CSP, vercelTeamsCsp);
});

test('Cloudflare Pages header routing separates app, marketing, teams, assets, and well-known', () => {
  const app = headersForPath('/');
  assert.equal(app['X-Frame-Options'], 'DENY');
  assert.equal(app['Content-Security-Policy'], APP_CSP);

  const pricing = headersForPath('/pricing');
  assert.equal(pricing['X-Frame-Options'], 'DENY');
  assert.equal(pricing['Content-Security-Policy'], MARKETING_CSP);

  const lookalike = headersForPath('/toolsx');
  assert.equal(lookalike['Content-Security-Policy'], APP_CSP);

  const teams = headersForPath('/teams/tab');
  assert.equal(teams['X-Frame-Options'], undefined);
  assert.equal(teams['Content-Security-Policy'], TEAMS_CSP);

  const asset = headersForPath('/assets/app-123.js');
  assert.equal(asset['Cache-Control'], 'public, max-age=31536000, immutable');

  const aasa = headersForPath('/.well-known/apple-app-site-association');
  assert.equal(aasa['Content-Type'], 'application/json');
});

test('Cloudflare Pages middleware serves /privacy and /terms cleanly (no Pretty-URL loop #1835), redirects /pricing.html (#1846), and serves SPA fallback for app routes', async () => {
  // Simulate Cloudflare Pages Pretty URLs: *.html returns 308 to the extensionless path,
  // while the extensionless path returns 200 OK with the HTML file.
  const prettyAssets = {
    ASSETS: {
      fetch: async (req) => {
        const p = new URL(req.url).pathname;
        if (p === '/privacy.html') return new Response(null, { status: 308, headers: { Location: '/privacy' } });
        if (p === '/terms.html') return new Response(null, { status: 308, headers: { Location: '/terms' } });
        if (p === '/privacy') return new Response('<h1>Privacy Policy</h1>', { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
        if (p === '/terms') return new Response('<h1>Terms of Service</h1>', { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
        return new Response('missing', { status: 404 });
      },
    },
  };
  for (const host of ['https://kalvoe.com']) {
    for (const [p, snippet] of [['/privacy', 'Privacy Policy'], ['/privacy.html', 'Privacy Policy'], ['/terms', 'Terms of Service'], ['/terms.html', 'Terms of Service']]) {
      const res = await middleware({
        request: new Request(`${host}${p}`),
        env: prettyAssets,
        next: async () => new Response('not called', { status: 500 }),
      });
      assert.equal(res.status, 200, `${host}${p} must return 200 without redirect loop`);
      assert.ok((await res.text()).includes(snippet), `${host}${p} body`);
      assert.equal(res.headers.get('Content-Security-Policy'), MARKETING_CSP, `${host}${p} CSP`);
    }
  }

  // KAL-1001 (E99): one legal text for the suite. Survey's own addresses send
  // people to kalvoe.com, as Walkthru and Plot do, in one step and never back.
  for (const host of ['https://survey.kalvoe.com', 'https://surveytool.app']) {
    for (const p of ['/privacy', '/privacy.html', '/terms', '/terms.html']) {
      const res = await middleware({ request: new Request(`${host}${p}`), env: prettyAssets, next: async () => new Response('not called', { status: 500 }) });
      assert.equal(res.status, 301, `${host}${p}`);
      assert.equal(res.headers.get('location'), `https://kalvoe.com${p.replace('.html', '')}`, `${host}${p}`);
    }
  }
  // Google Play's form links to the account deletion page: it stays here.
  const deletion = await middleware({ request: new Request('https://survey.kalvoe.com/delete-account'), env: prettyAssets, next: async () => new Response('deletion page', { status: 200 }) });
  assert.equal(await deletion.text(), 'deletion page');

  // #1846: legacy .html marketing URLs redirect cleanly instead of falling through to SPA.
  for (const [from, to] of [['/pricing.html', '/pricing'], ['/welcome.html', '/welcome'], ['/features.html', '/features'], ['/devices.html', '/devices'], ['/faq.html', '/faq']]) {
    const res = await middleware({
      request: new Request(`https://surveytool.app${from}`),
      env: {},
      next: async () => new Response('not called', { status: 500 }),
    });
    assert.equal(res.status, 301, from);
    assert.equal(res.headers.get('location'), `https://surveytool.app${to}`, from);
  }

  const spaRes = await middleware({
    request: new Request('https://surveytool.app/agent-link'),
    env: {
      ASSETS: {
        fetch: async (req) => {
          assert.equal(new URL(req.url).pathname, '/');
          return new Response('<html>app</html>', {
            status: 200,
            headers: { 'Content-Type': 'text/html' },
          });
        },
      },
    },
    next: async () => new Response('missing', { status: 404 }),
  });
  assert.equal(spaRes.status, 200);
  assert.equal(spaRes.headers.get('Content-Security-Policy'), APP_CSP);
});

test('Kal Voe serves the suite at the apex root and leaves the Survey root alone', async () => {
  const next = async () => new Response('Survey app');
  const env = {
    ASSETS: {
      fetch: async (request) => {
        assert.equal(new URL(request.url).pathname, '/kal-voe/');
        return new Response('Kal Voe Suite');
      },
    },
  };
  const apex = await middleware({ request: new Request('https://kalvoe.com/?utm_source=test'), env, next });
  assert.equal(await apex.text(), 'Kal Voe Suite');
  assert.equal(apex.headers.get('Content-Security-Policy'), MARKETING_CSP);

  const survey = await middleware({ request: new Request('https://surveytool.app/'), env, next });
  assert.equal(await survey.text(), 'Survey app');
  assert.equal(survey.headers.get('Content-Security-Policy'), APP_CSP);
});

test('Kal Voe redirects www and the old suite path, and sends sign-up to Survey', async () => {
  const fetchRoute = (url) => middleware({ request: new Request(url), env: {} });

  const www = await fetchRoute('https://www.kalvoe.com/pricing?utm_source=test');
  assert.equal(www.status, 308);
  assert.equal(www.headers.get('location'), 'https://kalvoe.com/pricing?utm_source=test');

  const oldSuitePath = await fetchRoute('https://kalvoe.com/kal-voe/?utm_source=test');
  assert.equal(oldSuitePath.status, 308);
  assert.equal(oldSuitePath.headers.get('location'), 'https://kalvoe.com/?utm_source=test');

  const signUp = await fetchRoute('https://kalvoe.com/?signup=1');
  assert.equal(signUp.status, 302);
  assert.equal(signUp.headers.get('location'), 'https://survey.kalvoe.com/?signup=1');
});

test('Cloudflare Pages /api/onedrive-open redirects valid Microsoft Graph items with 303', async () => {
  const form = new URLSearchParams({
    items: JSON.stringify([
      'https://graph.microsoft.com/v1.0/drives/drive-123/items/item-456',
    ]),
  });
  const res = await onedriveOpen({
    request: new Request('https://surveytool.app/api/onedrive-open', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    }),
  });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/?open-onedrive=drive-123&item=item-456');
  assert.equal(res.headers.get('cache-control'), 'no-store');
});

test('Cloudflare Pages /api/analytics/track enforces origin allowlist and returns 503 when unconfigured', async () => {
  const denied = await analyticsTrack({
    request: new Request('https://surveytool.app/api/analytics/track', {
      method: 'POST',
      headers: { Origin: 'https://evil.example' },
      body: JSON.stringify({ event: 'app_open' }),
    }),
    env: {},
  });
  assert.equal(denied.status, 403);

  const unconfigured = await analyticsTrack({
    request: new Request('https://surveytool.app/api/analytics/track', {
      method: 'POST',
      headers: { Origin: 'https://survey-preview.pages.dev' },
      body: JSON.stringify({ event: 'app_open' }),
    }),
    env: {},
  });
  assert.equal(unconfigured.status, 503);
  assert.equal(unconfigured.headers.get('access-control-allow-origin'), 'https://survey-preview.pages.dev');
});

// KAL-1075: Cloudflare answers /google-connected.html with a redirect to
// /google-connected. That address got the app's policy, so the browser blocked
// the script that hands a new drive connection back to Survey.
test('a page keeps its own scripts at the address Cloudflare serves it from, with and without .html', () => {
  const pages = fs.readdirSync(path.join(root, 'public')).filter((f) => f.endsWith('.html') && f !== 'index.html');
  let checked = 0;
  for (const page of pages) {
    const html = fs.readFileSync(path.join(root, 'public', page), 'utf8');
    for (const [, attrs, body] of html.matchAll(/<script(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/g)) {
      if (/application\/(?:ld\+)?json/.test(attrs)) continue;
      const hash = `'sha256-${crypto.createHash('sha256').update(body).digest('base64')}'`;
      for (const address of [`/${page}`, `/${page.replace(/\.html$/, '')}`]) {
        assert.ok(headersForPath(address)['Content-Security-Policy'].includes(hash), `${address}: its script is blocked`);
        checked += 1;
      }
    }
  }
  assert.ok(checked >= 2, 'google-connected.html has an inline script');
  assert.equal(headersForPath('/google-connected-x')['Content-Security-Policy'], APP_CSP);
});
