import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_PRICES } from '../pricing.mjs';

export const SITE = 'https://kalvoe.com';
export const S = '/kal-voe/static/';
export const MAIL_TO = 'isaiahcalvo123@gmail.com';
export const MAIL = 'mailto:' + MAIL_TO;
const YEAR = 2026;
// suite.css and suite.js keep one name, so each page asks for them with a
// short hash of the file: a new deploy is picked up at once, not from a cache.
const STATIC_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'public', 'kal-voe', 'static');
export const ver = (f) => createHash('sha256').update(readFileSync(join(STATIC_DIR, f))).digest('hex').slice(0, 10);
export const APPS = {
  walkthru: {
    id: 'walkthru', name: 'Walkthru', role: 'Walk', color: 'walkthru',
    url: 'https://walkthru.kalvoe.com', open: 'Open Walkthru',
    short: 'Record site photos, notes and measurements.',
    tagline: 'Walk the site. Capture every detail.',
    ...APP_PRICES.walkthru,
  },
  plot: {
    id: 'plot', name: 'Plot', role: 'Design', color: 'plot',
    url: 'https://plot.kalvoe.com', open: 'Open Plot',
    short: 'Turn the walk into shop drawings, schedules and issued PDFs.',
    tagline: 'Draw the plan your installers build from.',
    ...APP_PRICES.plot,
  },
  survey: {
    id: 'survey', name: 'Survey', role: 'Verify', color: 'survey',
    url: 'https://survey.kalvoe.com', open: 'Open Survey',
    short: 'Mark up drawings, run surveys and track installs.',
    tagline: 'Verify the build, device by device.',
    ...APP_PRICES.survey,
  },
};
export const ORDER = ['walkthru', 'plot', 'survey'];
const CHEV = '<svg class="chev" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5l3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const BURGER = '<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
export const appIcon = (id, size = 40, alt = '') => `<img src="${S}${id}.svg" width="${size}" height="${size}" alt="${alt}" />`;

export function nav(current, origin = SITE) {
  const hrefFor = (path) => origin === SITE ? path : SITE + path;
  const prod = ORDER.map((k) => `<a href="${hrefFor('/' + k)}">${appIcon(k, 40)}<b>${APPS[k].name}</b><small>${APPS[k].short}</small></a>`).join('');
  const link = (href, label) => `<a href="${hrefFor(href)}"${current === href ? ' aria-current="page"' : current.startsWith(href + '/') ? ' aria-current="location"' : ''}>${label}</a>`;
  const links = link('/pricing', 'Pricing') + link('/tools', 'Free Tools');
  return `<header class="top"><div class="wrap">
  <nav class="nav" aria-label="Main">
    <a class="brand" href="${hrefFor('/')}">${appIcon('kalvoe', 30)}<span>Kal Voe</span></a>
    <div class="nav-links">
      <div class="menu" data-menu><button type="button" aria-expanded="false" aria-controls="products-menu">Products ${CHEV}</button>
        <div class="menu-pop" id="products-menu">${prod}</div>
      </div>
      ${links}${link('/docs', 'Docs')}
    </div>
    <div class="mobile-links">${links}</div>
    <div class="nav-end">
      <a class="btn ghost sm hide-sm" href="${APPS.survey.url}/?signin=1">Sign in</a>
      <a class="btn primary sm hide-sm" href="${hrefFor('/buy')}">Buy</a>
      <button class="burger" type="button" aria-expanded="false" aria-label="Menu" aria-controls="mobile-nav">${BURGER}</button>
    </div>
  </nav>
  <nav class="mnav" id="mobile-nav" aria-label="Mobile">${ORDER.map((k) => `<a href="${hrefFor('/' + k)}">${appIcon(k, 28)}${APPS[k].name}</a>`).join('')}${link('/docs', 'Docs')}<a href="${APPS.survey.url}/?signin=1">Sign in</a><a class="btn primary" href="${hrefFor('/buy')}">Buy</a></nav>
</div></header>`;
}

export function footer(current, origin = SITE) {
  const hrefFor = (path) => origin === SITE ? path : SITE + path;
  // Match the current app page for "Buy one app" so Walkthru/Plot never link to Survey (#1837).
  const oneAppHref = current === '/walkthru'
    ? '/buy?app=walkthru'
    : current === '/survey'
      ? '/buy?app=survey'
      : '/buy';
  return `<footer class="foot"><div class="wrap">
  <div class="foot-grid">
    <div><a class="brand" href="${hrefFor('/')}">${appIcon('kalvoe', 28)}<span>Kal Voe</span></a><p>Three apps for building systems teams, from the first site walk to closeout. One Kal Voe account across all three apps.</p></div>
    <div><p class="foot-h">Apps</p>${ORDER.map((k) => `<a href="${hrefFor('/' + k)}">${appIcon(k, 20)}${APPS[k].name}</a>`).join('')}</div>
    <div><p class="foot-h">Resources</p><a href="${hrefFor('/docs')}">Docs</a><a href="${hrefFor('/changelog')}">Changelog</a><a href="${hrefFor('/compare')}">Compare</a><a href="${hrefFor('/security')}">Security</a><a href="${hrefFor('/support')}">Support</a><a href="${hrefFor('/tools')}">Free Tools</a></div>
    <div><p class="foot-h">Buy</p><a href="${hrefFor('/pricing')}">Pricing</a><a href="${hrefFor('/buy?app=suite')}">Get the suite</a><a href="${hrefFor(oneAppHref)}">Buy one app</a><a href="${MAIL}?subject=Kal%20Voe%20Enterprise">Enterprise</a></div>
    <div><p class="foot-h">Open</p>${ORDER.map((k) => `<a href="${APPS[k].url}">${APPS[k].name} app</a>`).join('')}</div>
  </div>
  <div class="legal"><span>&copy; ${YEAR} Kal Voe LLC, New Jersey, United States.</span><span><a href="${hrefFor('/privacy.html')}">Privacy</a><a href="${hrefFor('/terms.html')}">Terms</a><a href="${MAIL}">Contact</a><a href="${APPS.survey.url}/status">Status</a><a href="${APPS.survey.url}/delete-account">Delete account</a></span></div>
</div></footer>`;
}

export const shellHead = `<meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)" />
<meta name="theme-color" content="#131315" media="(prefers-color-scheme: dark)" />
<link rel="preload" href="${S}figtree-latin.woff2" as="font" type="font/woff2" crossorigin />
<link rel="stylesheet" href="${S}site-shell.css?v=${ver('site-shell.css')}" />
<script src="${S}suite.js?v=${ver('suite.js')}" defer></script>`;
