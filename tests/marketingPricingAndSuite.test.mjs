import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { TOOLS } from '../scripts/free-tools-catalog.mjs';

const root = path.resolve(process.cwd());
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('Pricing page shows the tier ladder and the approved prices from scripts/pricing.mjs', () => {
  const html = read('public/pricing/index.html');
  // Free with no sign-up, then a free account, then Pro and the suite.
  const order = ['<h3>No sign-up</h3>', '<h3>Free</h3>', '<h3>Survey Pro</h3>', '<h3>Kal Voe Suite</h3>'].map((h) => html.indexOf(h));
  order.forEach((i, n) => assert.ok(i > -1, `Pricing page missing tier ${n + 1}`));
  assert.deepEqual([...order].sort((a, b) => a - b), order, 'Tiers appear in ladder order');
  assert.match(html, /Continue without an account/);
  assert.match(html, /Enterprise is \$25 a month per person, paid yearly \(\$30 paid monthly\), for 3 people or more/);
  // Yearly first, said by the month, with what is paid at once beside it (KAL-1047).
  assert.match(html, /data-m="\$24" data-y="\$20">\$20<\/span>/);
  assert.match(html, /Paid yearly, \$240 a person\. Saves \$48 against \$24 paid monthly/);
  assert.match(html, /aria-pressed="true" data-bill="y"/);

  for (const snippet of ['$0', '$12', '$120', '$20', '$24', '$240', '$25', '$30', '$300', '$36', '7-day free trial']) {
    assert.ok(html.includes(snippet), `Pricing page missing ${snippet}`);
  }
  assert.match(html, /href="https:\/\/kalvoe\.com\/buy\?app=survey"/);
  assert.match(html, /href="https:\/\/kalvoe\.com\/buy\?app=suite"/);
});

test('No old prices remain on the marketing sites', () => {
  const files = ['landing/index.html', 'public/llms.txt'];
  const walk = (dir) => {
    for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const rel = path.join(dir, e.name);
      if (e.isDirectory()) walk(rel);
      else if (/\.(html|txt|json|xml)$/.test(e.name)) files.push(rel);
    }
  };
  for (const dir of ['public/pricing', 'public/faq', 'public/welcome', 'public/compare', 'public/features', 'public/kal-voe']) walk(dir);
  for (const rel of files) {
    const text = read(rel);
    for (const old of [/\$9\.99/, /\$99\b/, /\$35\b/, /1TB/, /\$29\b/, /\$290\b/, /\$45\b/, /\$58\b/, /no yearly/i]) {
      assert.ok(!old.test(text), `${rel} still shows ${old}`);
    }
  }
});

test('Kal Voe Suite page covers Walkthru -> Plot -> Survey workflow, 4 tiers, 58 free PDF tools, SEO & OAuth disclosure (#1677, #1681, #1683, #1684)', () => {
  const html = read('public/kal-voe/index.html');
  assert.match(html, /<h1>Site walks, shop drawings and field verification<\/h1>/);
  assert.match(html, /Walkthru/);
  assert.match(html, /Plot/);
  assert.match(html, /Survey/);
  assert.match(html, /https:\/\/walkthru\.kalvoe\.com/);
  assert.match(html, /Kal Voe Suite/);
  assert.match(html, /\$24/);
  assert.match(html, /free PDF tools/i);
  assert.match(html, /files never leave your device/i);
  assert.match(html, /href="\/tools"/);
  assert.match(html, /\/kal-voe\/static\/kalvoe\.svg/);
  assert.match(html, /href="\/privacy\.html"/);
  assert.match(html, /href="\/terms\.html"/);
  assert.match(html, /Signing in with Google gives us your name/);
  assert.match(html, /<link rel="canonical" href="https:\/\/kalvoe\.com\/"/);
  assert.match(html, /property="og:url" content="https:\/\/kalvoe\.com\/"/);
  assert.match(html, /property="og:title"/);
  assert.match(html, /property="og:description"/);
  assert.match(html, /property="og:image"/);
});

test('Welcome page cross-links the Kal Voe Suite and keeps static SEO tags (#1677, #1683)', () => {
  const html = read('public/welcome/index.html');
  assert.match(html, /href="https:\/\/kalvoe\.com\/"/);
  assert.match(html, /Walkthru.*Plot.*Survey/);
  assert.match(html, /<link rel="canonical" href="https:\/\/survey\.kalvoe\.com\/welcome"/);
  assert.match(html, /property="og:title"/);
});

test('All generated site families share the suite header, footer and theme', () => {
  const suite = 'public/kal-voe/';
  const home = read(suite + 'index.html');
  const sharedHead = /<(?:link|script) [^>]*(?:site-shell\.css|suite\.js|figtree-latin\.woff2)[^>]*>/g;
  const header = /<header class="top">[\s\S]*?<\/header>/;
  const footer = /<footer class="foot">[\s\S]*?<\/footer>/;
  const normalize = (html) => html
    .replaceAll('href="https://kalvoe.com/', 'href="/')
    .replace(/ aria-current="(?:page|location)"/g, '')
    .replace(/\/buy\?app=(?:survey|walkthru)">Buy one app/g, '/buy">Buy one app');
  const publicPages = ['welcome', 'features', 'pricing', 'faq', 'devices', 'whats-new', 'use-with-ai', 'status', 'delete-account', 'use-cases'];
  const nestedPages = ['compare', 'use-cases'].flatMap((dir) =>
    fs.readdirSync(path.join(root, 'public', dir), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => `public/${dir}/${entry.name}/index.html`));
  const pages = [
    ...['buy', 'docs', 'docs/survey', 'survey', 'walkthru', 'plot', 'pricing'].map((route) => `${suite}${route}/index.html`),
    ...publicPages.map((route) => `public/${route}/index.html`),
    ...nestedPages,
    'public/404.html',
    'tools/index.html',
    'tools/open-in-survey/index.html',
    ...TOOLS.map(({ id }) => `tools/${id}/index.html`),
  ];
  const chrome = (html, pattern) => normalize(html.match(pattern)?.[0] ?? '');
  assert.ok(chrome(home, header) && chrome(home, footer));
  assert.equal(home.match(sharedHead)?.length, 3);
  for (const file of pages) {
    const html = read(file);
    assert.deepEqual(html.match(sharedHead), home.match(sharedHead), file);
    assert.equal(chrome(html, header), chrome(home, header), file);
    assert.equal(chrome(html, footer), chrome(home, footer), file);
    assert.doesNotMatch(html, /localStorage\.getItem\('theme'\)|fonts\.googleapis\.com/, file);
  }

  const shell = read(suite + 'static/site-shell.css');
  assert.match(shell, /--nav-h:68px/);
  assert.match(shell, /\.nav\{[^}]*height:calc\(var\(--nav-h\) - 1px\)/);
  assert.match(shell, /\.mnav\{[^}]*100dvh - var\(--nav-h\)/);
  assert.match(read(suite + 'static/suite.css'), /\.subnav\{position:sticky;top:var\(--nav-h\)/);
  assert.match(shell, /@media \(prefers-color-scheme:dark\)/);
  assert.match(read('tools/index.html'), /href="\/tools" aria-current="page">Free Tools/);
  assert.match(read('tools/merge-pdf/index.html'), /href="\/tools" aria-current="location">Free Tools/);
  assert.match(read(suite + 'docs/survey/index.html'), /href="\/docs" aria-current="location">Docs/);
});
