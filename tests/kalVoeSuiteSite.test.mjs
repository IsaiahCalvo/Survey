import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MARKETING_CSP } from '../functions/_lib/securityHeaders.js';
import { onRequest as middleware } from '../functions/_middleware.js';
import { buildAll, PAGES, HIDDEN_PAGES, BUY_PRODUCTS, APPS, SUITE, ENTERPRISE } from '../scripts/build-suite-site.mjs';
import { TOOL_PATHS } from '../scripts/free-tools-catalog.mjs';
import { CHECKOUT_ENDPOINT, TRIAL_DAYS } from '../scripts/pricing.mjs';

const root = path.resolve(process.cwd());
const site = path.join(root, 'public', 'kal-voe');
const read = (rel) => fs.readFileSync(path.join(site, rel), 'utf8');
const pageFile = (p) => (p === '/' ? 'index.html' : `${p.slice(1)}/index.html`);

test('Kal Voe suite site files are up to date with scripts/build-suite-site.mjs', () => {
  for (const [rel, body] of Object.entries(buildAll())) {
    assert.equal(read(rel), body, `public/kal-voe/${rel} is stale: run node scripts/build-suite-site.mjs`);
  }
});

test('Every suite page has its own canonical URL, the Kal Voe icons and no inline script code', () => {
  for (const p of PAGES) {
    const html = read(pageFile(p));
    const canonical = p === '/' ? 'https://kalvoe.com/' : `https://kalvoe.com${p}`;
    assert.ok(html.includes(`<link rel="canonical" href="${canonical}" />`), `${p} canonical`);
    assert.match(html, /<link rel="icon" href="\/kal-voe\/static\/kalvoe\.svg"/, `${p} tab icon`);
    assert.match(html, /\/kal-voe\/static\/apple-touch-icon\.png/, `${p} touch icon`);
    assert.match(html, /property="og:image" content="https:\/\/kalvoe\.com\/kal-voe\/static\/og\.png"/, `${p} og:image`);
    assert.ok(!/href="\/favicon\.svg"/.test(html), `${p} must not use the Survey favicon`);
    // Marketing CSP allows only 'self' scripts, so every executable script is external.
    for (const tag of html.match(/<script\b[^>]*>/g) || []) {
      assert.ok(/\bsrc="/.test(tag) || /type="application\/(?:ld\+)?json"/.test(tag), `${p} has inline script ${tag}`);
    }
  }
  for (const f of ['static/site-shell.css', 'static/suite.css', 'static/suite.js', 'static/kalvoe.svg', 'static/og.png', 'static/favicon.ico', 'favicon.ico', 'apple-touch-icon.png']) {
    assert.ok(fs.existsSync(path.join(site, f)), `missing public/kal-voe/${f}`);
  }
});

test('Suite pages only link to pages that exist', () => {
  const known = new Set([...PAGES, ...HIDDEN_PAGES, ...TOOL_PATHS, '/privacy.html', '/terms.html']);
  for (const p of [...PAGES, ...HIDDEN_PAGES]) {
    const html = read(pageFile(p));
    for (const [, href] of html.matchAll(/href="(\/[^"#]*)"/g)) {
      const clean = href.split('?')[0];
      if (clean.startsWith('/kal-voe/')) {
        assert.ok(fs.existsSync(path.join(root, 'public', clean)), `${p} links missing file ${clean}`);
        continue;
      }
      assert.ok(known.has(clean), `${p} links unknown page ${href}`);
    }
  }
});

test('Each app page shows the free tiers, then sells that app alone and in the suite', () => {
  for (const key of Object.keys(APPS)) {
    const html = read(pageFile(`/${key}`));
    assert.ok(html.includes(APPS[key].name), `${key} name`);
    if (APPS[key].checkout) assert.ok(html.includes(`/buy?app=${key}`), `${key} buy link`);
    else assert.ok(!html.includes(`/buy?app=${key}`), `${key} has no checkout, so no buy link`);
    assert.ok(html.includes('/buy?app=suite'), `${key} suite link`);
    assert.ok(html.includes(APPS[key].url), `${key} open link`);
    assert.match(html, /class="win demo/, `${key} has an animated demo`);
    assert.equal((html.match(/class="plan rung"/g) || []).length, 3, `${key} shows a three-step ladder`);
  }
  assert.match(read('plot/index.html'), /Free while in early access/);
  const pricing = read('pricing/index.html');
  assert.ok(pricing.includes(`$${SUITE.monthly}`));
  assert.ok(pricing.includes(`$${ENTERPRISE.monthly}`));
  assert.ok(pricing.includes('data-monthly="$24" data-yearly="$20">$20</strong>'), 'the suite leads with $20 a month');
  assert.ok(pricing.includes('Paid yearly, $240 a person.'), 'and says what is paid at once');
  assert.ok(pricing.includes('data-monthly="$30" data-yearly="$25">$25</strong>'), 'Enterprise leads with $25');
  assert.ok(pricing.includes(`${TRIAL_DAYS}-day free trial`));
  assert.ok(!/no yearly/i.test(pricing), 'every paid plan has a yearly price now');
  const buy = read('buy/index.html');
  const config = JSON.parse(buy.match(/<script type="application\/json" id="kv-config">([\s\S]*?)<\/script>/)[1]);
  assert.deepEqual(Object.keys(config.products).sort(), Object.keys(BUY_PRODUCTS).sort());
  assert.equal(config.endpoint, CHECKOUT_ENDPOINT);
  for (const id of ['suite', 'walkthru', 'survey']) {
    const product = config.products[id];
    assert.equal(product.checkout, true, `${id} has real checkout`);
    assert.ok(!product.soon, `${id} can continue to checkout`);
    assert.ok(product.monthly > 0 && product.yearly > 0, `${id} has monthly and yearly prices`);
  }
  assert.ok(config.products.plot.free && config.products.plot.fallback, 'plot opens the app for free');
  assert.ok(buy.includes('Use the email you sign in to the apps with, so your plan turns on there.'));
  assert.ok(buy.includes('id="buy-error"') && /mailto:/.test(buy), 'checkout errors keep an Email us link');
});

test('Buy page posts to the checkout function and returns to /buy/thanks', () => {
  const js = read('static/suite.js');
  assert.match(js, /fetch\(cfg\.endpoint/);
  assert.match(js, /returnUrl: location\.origin \+ '\/buy\/thanks'/);
  assert.match(js, /startsWith\('https:\/\/checkout\.stripe\.com\/'\)/);
  const thanks = read('buy/thanks/index.html');
  assert.ok(thanks.includes('Open an app in your plan and sign in with the email you paid with. Your plan is on.'));
  // Someone who left checkout lands here too, and must not read "You're all set".
  assert.ok(thanks.includes('id="thanks-title"') && thanks.includes('id="thanks-words"'));
  assert.match(js, /get\('billing'\) === 'cancelled'/);
  assert.match(thanks, /<meta name="robots" content="noindex" \/>/);
  assert.ok(!read('sitemap.xml').includes('/buy/thanks'), 'thanks page stays out of the sitemap');
  const csp = fs.readFileSync(path.join(root, 'functions/_lib/securityHeaders.js'), 'utf8');
  assert.ok(csp.includes(new URL(CHECKOUT_ENDPOINT).origin), 'marketing CSP lets the buy page reach the checkout function');
});

function assetsFor(files) {
  const seen = [];
  return {
    seen,
    env: {
      ASSETS: {
        fetch: async (request) => {
          const p = new URL(request.url).pathname;
          seen.push(p);
          if (files[p]) return new Response(files[p], { headers: { 'Content-Type': 'text/html' } });
          return new Response('nope', { status: 404 });
        },
      },
    },
  };
}

test('kalvoe.com serves each suite page from public/kal-voe at the root', async () => {
  const { env, seen } = assetsFor({ '/kal-voe/': 'home', '/kal-voe/pricing/': 'pricing', '/kal-voe/plot/': 'plot', '/kal-voe/robots.txt': 'robots', '/kal-voe/404.html': 'not found' });
  const next = async () => new Response('survey');
  const get = (u) => middleware({ request: new Request(u), env, next });

  for (const [url, body] of [['https://kalvoe.com/', 'home'], ['https://kalvoe.com/pricing', 'pricing'], ['https://kalvoe.com/plot?x=1', 'plot'], ['https://kalvoe.com/robots.txt', 'robots']]) {
    const res = await get(url);
    assert.equal(res.status, 200, url);
    assert.equal(await res.text(), body, url);
    assert.equal(res.headers.get('Content-Security-Policy'), MARKETING_CSP, url);
  }

  const missing = await get('https://kalvoe.com/does-not-exist');
  assert.equal(missing.status, 404);
  assert.equal(await missing.text(), 'not found');
  assert.ok(seen.includes('/kal-voe/does-not-exist/'));
});

test('the suite serves the existing PDF tool bundles from the apex', async () => {
  const { env, seen } = assetsFor({
    '/tools/': 'tools hub',
    '/tools/merge-pdf/': 'merge tool',
    '/kal-voe/404.html': 'not found',
  });
  const get = (url, method = 'GET') => middleware({
    request: new Request(url, { method }), env, next: async () => new Response('Survey fallback'),
  });

  for (const [route, body] of [['/tools', 'tools hub'], ['/tools/merge-pdf', 'merge tool']]) {
    const res = await get(`https://kalvoe.com${route}?q=merge`);
    assert.equal(res.status, 200);
    assert.equal(await res.text(), body);
    assert.equal(res.headers.get('Content-Security-Policy'), MARKETING_CSP);
    assert.equal((await get(`https://kalvoe.com${route}`, 'HEAD')).status, 200);

    const slug = route.slice('/tools'.length);
    const toolHtml = fs.readFileSync(path.join(root, 'tools', slug, 'index.html'), 'utf8');
    assert.ok(toolHtml.includes(`<link rel="canonical" href="https://kalvoe.com${route}" />`));
    assert.ok(read('sitemap.xml').includes(`<loc>https://kalvoe.com${route}</loc>`));
  }

  assert.ok(seen.includes('/tools/'));
  assert.ok(seen.includes('/tools/merge-pdf/'));
  assert.equal((await get('https://kalvoe.com/tools/no-such-tool')).status, 404);
  assert.equal((await get('https://kalvoe.com/tools/open-in-survey')).status, 404);

  const previous = await get('https://survey.kalvoe.com/tools/merge-pdf');
  assert.equal(await previous.text(), 'Survey fallback');
});

test('kalvoe.com keeps one URL per page and moves old /kal-voe paths to the root', async () => {
  const next = async () => new Response('passthrough');
  const get = (u) => middleware({ request: new Request(u), env: {}, next });

  const slash = await get('https://kalvoe.com/pricing/?cycle=yearly');
  assert.equal(slash.status, 308);
  assert.equal(slash.headers.get('location'), 'https://kalvoe.com/pricing?cycle=yearly');

  const old = await get('https://kalvoe.com/kal-voe/survey/');
  assert.equal(old.status, 308);
  assert.equal(old.headers.get('location'), 'https://kalvoe.com/survey');

  for (const u of ['https://kalvoe.com/kal-voe/static/suite.css', 'https://kalvoe.com/kal-voe/logo-512.png', 'https://kalvoe.com/privacy.html', 'https://kalvoe.com/terms.html', 'https://kalvoe.com/api/analytics/track']) {
    const res = await get(u);
    assert.equal(await res.text(), 'passthrough', u);
  }
});

test('Suite pages on other hosts send visitors to kalvoe.com, matching vercel.json', async () => {
  const next = async () => new Response('survey');
  const res = await middleware({ request: new Request('https://surveytool.app/kal-voe/plot?ref=1'), env: {}, next });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), 'https://kalvoe.com/plot?ref=1');
  const bare = await middleware({ request: new Request('https://surveytool.app/kal-voe'), env: {}, next });
  assert.equal(bare.headers.get('location'), 'https://kalvoe.com/');
  const file = await middleware({ request: new Request('https://surveytool.app/kal-voe/static/suite.css'), env: {}, next });
  assert.equal(await file.text(), 'survey');

  const vercel = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
  const redirects = Object.fromEntries(vercel.redirects.map((r) => [r.source, r]));
  assert.equal(redirects['/kal-voe'].destination, 'https://kalvoe.com/');
  assert.equal(redirects['/kal-voe/:path((?!static/)[^.]*)'].destination, 'https://kalvoe.com/:path');
  assert.ok(!vercel.rewrites.some((r) => r.source === '/kal-voe'), 'old /kal-voe rewrite removed');
});

test('Suite links use the app domains directly and middleware leaves app requests alone', async () => {
  assert.equal(APPS.walkthru.url, 'https://walkthru.kalvoe.com');
  assert.equal(APPS.plot.url, 'https://plot.kalvoe.com');
  assert.equal(APPS.survey.url, 'https://survey.kalvoe.com');

  for (const origin of ['https://survey.kalvoe.com', APPS.walkthru.url, APPS.plot.url]) {
    const request = new Request(`${origin}/projects?id=7`);
    const res = await middleware({ request, env: {}, next: async () => new Response(request.url) });
    assert.equal(res.status, 200, origin);
    assert.equal(await res.text(), request.url);
  }
});

test('#1836: unknown kalvoe.com paths serve branded HTML 404 even when Pages Pretty URLs 308s /kal-voe/404.html', async () => {
  const brandedHtml = read('404.html');
  const env = {
    ASSETS: {
      fetch: async (req) => {
        const p = new URL(req.url).pathname;
        if (p === '/kal-voe/404.html') return new Response(null, { status: 308, headers: { Location: '/kal-voe/404' } });
        if (p === '/kal-voe/404') return new Response(brandedHtml, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
        return new Response('missing', { status: 404 });
      },
    },
  };
  for (const bad of ['https://kalvoe.com/does-not-exist-pass251', 'https://kalvoe.com/pricing.html']) {
    const res = await middleware({ request: new Request(bad), env, next: async () => new Response('x') });
    assert.equal(res.status, 404, bad);
    assert.match(res.headers.get('content-type') || '', /text\/html/i, bad);
    const body = await res.text();
    assert.ok(body.includes('<title>Page not found | Kal Voe</title>'), bad);
    assert.equal(res.headers.get('Content-Security-Policy'), MARKETING_CSP, bad);
  }
});

test('#1837: footer "Buy one app" matches the current app page and never hardcodes Survey on Walkthru or Plot', () => {
  const footerOf = (rel) => read(rel).match(/<footer[\s\S]*?<\/footer>/)[0];
  assert.match(footerOf('walkthru/index.html'), /href="\/buy\?app=walkthru">Buy one app<\/a>/);
  assert.match(footerOf('survey/index.html'), /href="\/buy\?app=survey">Buy one app<\/a>/);
  assert.match(footerOf('plot/index.html'), /href="\/buy">Buy one app<\/a>/);
  assert.ok(!footerOf('plot/index.html').includes('/buy?app=survey'), 'Plot footer must not link Buy one app to Survey');
  assert.ok(!footerOf('walkthru/index.html').includes('/buy?app=survey'), 'Walkthru footer must not link Buy one app to Survey');
  assert.match(footerOf('index.html'), /href="\/buy">Buy one app<\/a>/);
  assert.match(footerOf('pricing/index.html'), /href="\/buy">Buy one app<\/a>/);
});

test('#1846: vercel.json redirects /pricing.html and legacy .html marketing URLs cleanly', () => {
  const vercel = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
  const bySource = Object.fromEntries(vercel.redirects.map((r) => [r.source, r]));
  for (const [from, to] of [['/pricing.html', '/pricing'], ['/welcome.html', '/welcome'], ['/features.html', '/features'], ['/devices.html', '/devices'], ['/faq.html', '/faq']]) {
    assert.equal(bySource[from]?.destination, to, from);
    assert.equal(bySource[from]?.permanent, true, from);
  }
});

test('Muse audit: no leaked ${...} templates, honest Suite math & 100GB storage, honest Plot sign-in & Enterprise SSO', () => {
  const filesToCheck = [
    ...PAGES.map((p) => path.join('public', 'kal-voe', pageFile(p))),
    'public/kal-voe/buy/thanks/index.html',
    'public/kal-voe/404.html',
    'public/kal-voe/sitemap.xml',
    'public/pricing/index.html',
    'public/welcome/index.html',
    'public/faq/index.html',
    'public/llms.txt',
  ];
  for (const rel of filesToCheck) {
    const text = fs.readFileSync(path.join(root, rel), 'utf8');
    // MCP config examples intentionally contain a client-side environment reference.
    const checked = rel === 'public/kal-voe/docs/agents/index.html'
      ? text.replaceAll('Bearer ${KALVOE_SAT}', 'Bearer ENV_TOKEN')
      : text;
    assert.ok(!/\$\{[A-Za-z0-9_]+\}/.test(checked), `${rel} contains uninterpolated template literal`);
    assert.ok(!/1TB|50 hours/i.test(text), `${rel} still promises an old limit`);
    assert.ok(!/so all three would be \$36\. The suite is \$24, so you/i.test(text), `${rel} still makes false immediate $12 savings claim`);
  }

  const kvPricing = read('pricing/index.html');
  assert.ok(kvPricing.includes('7-day free trial'), 'pricing FAQ renders real trial days');
  assert.ok(kvPricing.includes('100GB across all three apps'), 'Suite storage');
  // One suite subscription covers one person: checkout sends quantity 1 and
  // the plan follows the email that paid (KAL-1045).
  assert.ok(kvPricing.includes('<span>per person / month</span>'), 'suite card says per person');
  for (const rel of [...filesToCheck, 'public/features/index.html']) {
    const text = fs.readFileSync(path.join(root, rel), 'utf8');
    assert.ok(!/flat price|not per user|\/(?:mo|yr)\)?,? flat|a (?:month|year),? flat|<\/b> flat/i.test(text), `${rel} calls the suite price flat`);
  }
  assert.match(kvPricing, /One Kal Voe account across all three apps/i);
  assert.match(kvPricing, /Single sign-on \(SSO, coming soon\)/i);

  const svPricing = fs.readFileSync(path.join(root, 'public/pricing/index.html'), 'utf8');
  assert.ok(svPricing.includes('100GB / person'), 'Survey pricing table matches 100GB a person Suite storage');
  assert.match(svPricing, /Company single sign-on \(SSO\)<\/th>[\s\S]*?Coming soon/);
});

test('Muse audit: yearly toggle updates pricing compare table and /buy radio labels', () => {
  const kvPricing = read('pricing/index.html');
  const table = kvPricing.match(/<table class="compare">[\s\S]*?<\/table>/)[0];
  assert.ok(table.includes('data-monthly="Price per month" data-yearly="Price per year"'));
  assert.ok(table.includes('data-monthly="$12" data-yearly="$120"'));
  assert.ok(table.includes('data-monthly="$24" data-yearly="$240"'));

  const buyHtml = read('buy/index.html');
  assert.ok(buyHtml.includes('data-monthly="$24 / person / mo" data-yearly="$240 / person / yr"'));
  assert.ok(buyHtml.includes('data-monthly="$12 / mo" data-yearly="$120 / yr"'));
});

test('Muse audit: accessible focus-visible ring, opaque mobile header/subnav, unique H2s, non-H2 footer headings, and sitemap', () => {
  const css = read('static/suite.css');
  const shell = read('static/site-shell.css');
  assert.match(shell, /--focus:#0062e6/);
  assert.match(shell, /:focus-visible[^{]*\{[^}]*outline:2px solid var\(--focus\);outline-offset:2px/);
  assert.match(css, /\.choice label:has\(input:focus-visible\)\{[^}]*outline:2px solid var\(--focus\)/);
  assert.match(shell, /@media \(max-width:900px\)\{[^}]*\.top\{background:var\(--panel\);backdrop-filter:none/);
  assert.match(css, /@media \(max-width:900px\)\{[^}]*\.subnav\{background:var\(--panel\);backdrop-filter:none/);

  for (const p of PAGES) {
    const html = read(pageFile(p));
    const footer = html.match(/<footer[\s\S]*?<\/footer>/)[0];
    assert.ok(!/<h2\b/i.test(footer), `${p} footer must not use <h2> for column headings`);
    const h2s = [...html.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi)].map((m) => m[1].replace(/<[^>]+>/g, '').trim());
    assert.equal(new Set(h2s).size, h2s.length, `${p} has duplicate <h2> headings: ${JSON.stringify(h2s)}`);
  }

  const sitemap = read('sitemap.xml');
  assert.ok(!sitemap.includes('/buy<'), 'sitemap excludes /buy');
  assert.ok(!sitemap.includes('/buy/thanks'), 'sitemap excludes /buy/thanks');
  assert.ok(sitemap.includes('<loc>https://kalvoe.com/privacy</loc>'), 'sitemap includes /privacy');
  assert.ok(sitemap.includes('<loc>https://kalvoe.com/terms</loc>'), 'sitemap includes /terms');
  const urlBlocks = sitemap.match(/<url>[\s\S]*?<\/url>/g) || [];
  assert.ok(urlBlocks.length >= 7);
  for (const block of urlBlocks) {
    assert.match(block, /<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/, `missing <lastmod> in ${block}`);
  }
});

test('kalvoe.com pages load their font from kalvoe.com, not a second host', () => {
  const kv = path.join(root, 'public', 'kal-voe');
  const pricing = fs.readFileSync(path.join(kv, 'pricing', 'index.html'), 'utf8');
  // A render-blocking stylesheet on fonts.googleapis.com held the first paint
  // until two extra connections opened, so the page showed blank for a moment.
  assert.ok(!pricing.includes('fonts.googleapis.com'), 'no Google Fonts stylesheet');
  assert.ok(pricing.includes('<link rel="preload" href="/kal-voe/static/figtree-latin.woff2" as="font" type="font/woff2" crossorigin />'));
  const css = fs.readFileSync(path.join(kv, 'static', 'site-shell.css'), 'utf8');
  assert.match(css, /@font-face\{font-family:"Figtree"[^}]*url\(\/kal-voe\/static\/figtree-latin\.woff2\)/);
  const font = fs.readFileSync(path.join(kv, 'static', 'figtree-latin.woff2'));
  assert.equal(font.subarray(0, 4).toString('latin1'), 'wOF2');
});

test('Plot pages list cable runs, risers and a bill of materials as available, and Plot stays free', () => {
  for (const rel of ['index.html', 'plot/index.html', 'pricing/index.html']) {
    const text = fs.readFileSync(path.join(root, 'public', 'kal-voe', rel), 'utf8').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    assert.match(text, /cable run/i, `${rel} lists cable runs`);
    assert.match(text, /riser/i, `${rel} lists riser diagrams`);
    for (const m of text.matchAll(/riser|cable run|bill of materials|cabling/gi)) {
      const around = text.slice(Math.max(0, m.index - 80), m.index + 80);
      assert.doesNotMatch(around, /coming soon|planned/i, `${rel}: "${around.trim()}" marks a built Plot feature as not ready`);
    }
  }
  const plot = fs.readFileSync(path.join(root, 'public', 'kal-voe', 'plot', 'index.html'), 'utf8');
  assert.match(plot, /bill of materials/i);
  assert.match(plot, /slack, ceiling drop and floor height/);
  assert.match(fs.readFileSync(path.join(root, 'public', 'kal-voe', 'pricing', 'index.html'), 'utf8'), /free while in early access/);
});


test('Suite navigation keeps Pricing and Free Tools together with one product menu', () => {
  for (const route of PAGES) {
    const html = read(pageFile(route));
    const header = html.match(/<header class="top">[\s\S]*?<\/header>/)?.[0];
    const products = header.match(/<div class="menu-pop"[^>]*>(.*?)<\/div>/)?.[1];
    assert.equal((header.match(/aria-controls="products-menu"/g) || []).length, 1, route);
    assert.deepEqual([...products.matchAll(/href="([^"]+)"/g)].map((match) => match[1]), ['/walkthru', '/plot', '/survey'], route);
    assert.equal((header.match(/href="\/pricing"[^>]*>Pricing<\/a><a href="\/tools"[^>]*>Free Tools<\/a>/g) || []).length, 2, route);
    assert.doesNotMatch(header, /launcher|Open an app|href="\/compare"/, route);
    assert.match(header, /href="\/docs"/, route);
    assert.match(html.match(/<footer[\s\S]*?<\/footer>/)?.[0], /href="\/compare"/, route);
  }
  assert.match(read('static/site-shell.css'), /html,body\{[^}]*overscroll-behavior:none\}/);
  assert.match(read('static/docs.css'), /html, body\s*\{\s*overscroll-behavior: none/);
  assert.match(read('static/site-shell.css'), /\.top\{position:sticky;top:0;z-index:100/);
  for (const app of Object.keys(APPS)) {
    assert.match(read(pageFile(`/${app}`)), new RegExp(`href="/docs/${app}"`));
  }
  assert.match(read('pricing/index.html'), /href="\/compare">Compare Kal Voe with/);
});

test('KAL-924: the app icons at the top of the home page link to each app page', () => {
  const html = read('index.html');
  const bar = html.match(/<nav class="suite-icons" aria-label="Apps">([\s\S]*?)<\/nav>/);
  assert.ok(bar, 'home page has the suite icon links');
  for (const k of ['walkthru', 'plot', 'survey']) {
    assert.match(bar[1], new RegExp(`<a href="/${k}" aria-label="${APPS[k].name}"><img src="/kal-voe/static/${k}\\.svg"[^>]*alt="" /></a>`), `${k} icon links to /${k}`);
  }
  const order = [...bar[1].matchAll(/href="\/(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(order, ['walkthru', 'plot', 'survey']);
});
