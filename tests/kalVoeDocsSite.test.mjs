import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { buildAgentTools } from '../src/agent/webmcp.js';
import { WORKSPACE_AGENT_TOOLS } from '../supabase/functions/_shared/workspaceAgentSpec.js';
import { onRequest as middleware } from '../functions/_middleware.js';
import { APPS, DOCS_PAGES, HIDDEN_PAGES, INFO_PAGES, PAGES, SITE, SUITE } from '../scripts/build-suite-site.mjs';
import { CHANGELOG } from '../scripts/suite-site/site-pages.mjs';

const publicDir = new URL('../public/', import.meta.url);
const fileFor = (route) => route === '/tools'
  ? new URL('../tools/index.html', publicDir)
  : new URL(
  route === '/privacy.html' || route === '/terms.html' ? route.slice(1) : `kal-voe${route === '/' ? '' : route}/index.html`,
  publicDir,
);
const read = (route) => readFileSync(fileFor(route), 'utf8');

test('docs, comparison, security, changelog and support pages serve at their root URLs and appear in the sitemap', async () => {
  const docs = ['/docs', '/docs/survey', '/docs/walkthru', '/docs/plot', '/docs/account', '/docs/requirements', '/docs/shortcuts', '/docs/troubleshooting', '/docs/glossary', '/docs/agents', '/docs/developers', '/compare'];
  assert.deepEqual(DOCS_PAGES, docs);
  assert.deepEqual(INFO_PAGES, ['/security', '/changelog', '/support']);
  const routes = [...docs, ...INFO_PAGES];
  const sitemap = readFileSync(new URL('kal-voe/sitemap.xml', publicDir), 'utf8');
  const env = {
    ASSETS: { fetch: async (request) => {
      const route = new URL(request.url).pathname.replace(/^\/kal-voe/, '').replace(/\/$/, '');
      return routes.includes(route) ? new Response(read(route), { headers: { 'Content-Type': 'text/html' } }) : new Response(null, { status: 404 });
    } },
  };

  for (const route of routes) {
    const res = await middleware({ request: new Request(SITE + route), env, next: async () => new Response(null, { status: 404 }) });
    assert.equal(res.status, 200, route);
    assert.equal(await res.text(), read(route), route);
    assert.ok(sitemap.includes(`<loc>${SITE}${route}</loc>`), route);
  }
});

test('all internal suite links resolve to files and existing anchors', () => {
  const documents = new Map();
  const makeDocument = (route) => {
    if (!documents.has(route)) documents.set(route, new JSDOM(read(route), { url: SITE + route }).window.document);
    return documents.get(route);
  };
  for (const route of [...PAGES, ...HIDDEN_PAGES]) {
    const doc = makeDocument(route);
    const ids = [...doc.querySelectorAll('[id]')].map((el) => el.id);
    assert.equal(new Set(ids).size, ids.length, `${route} has duplicate IDs`);
    for (const el of doc.querySelectorAll('[href], [src]')) {
      const href = el.getAttribute('href') ?? el.getAttribute('src');
      const target = new URL(href, doc.URL);
      if (target.origin !== SITE) continue;
      const path = target.pathname;
      if (path.startsWith('/kal-voe/')) {
        assert.ok(existsSync(new URL(path.slice(1), publicDir)), `${route} links missing asset ${href}`);
      } else {
        assert.ok(existsSync(fileFor(path)), `${route} links missing page ${href}`);
        if (target.hash) {
          assert.ok(makeDocument(path).getElementById(decodeURIComponent(target.hash.slice(1))), `${route} links missing anchor ${href}`);
        }
      }
    }
  }
});

test('docs include responsive navigation, portable assets and direct app links', () => {
  const css = readFileSync(new URL('kal-voe/static/docs.css', publicDir), 'utf8');
  assert.match(css, /\.docs-rail\s*\{[^}]*position: sticky/);
  assert.match(css, /@media \(max-width: 900px\)[\s\S]*\.docs-rail\[data-ready\]:not\(\[data-open\]\)/);
  assert.match(css, /@media \(max-width: 560px\)[\s\S]*\.docs-cards\s*\{ grid-template-columns: minmax\(0, 1fr\)/);
  assert.match(css, /\.docs-table-scroll\s*\{[^}]*overflow-x: auto/);
  for (const route of DOCS_PAGES) {
    const html = read(route);
    assert.doesNotMatch(html, /plot-taupe-eight\.vercel\.app/);
    assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1"/);
    assert.match(html, /docs\.css\?v=[a-f0-9]+/);
    assert.match(html, /docs\.js\?v=[a-f0-9]+/);
    assert.match(html, /aria-controls="docs-rail-body"/);
    assert.match(html, /data-docs-search/);
  }
  for (const [key, app] of Object.entries(APPS)) {
    const doc = new JSDOM(read(`/docs/${key}`)).window.document;
    assert.equal(doc.querySelector('.docs-head a.btn').getAttribute('href'), app.url);
  }
  assert.ok(read('/compare').includes(`$${SUITE.monthly}/month`));
});

test('Survey tool listings match the shipped browser, workspace and remote registries', () => {
  const document = new JSDOM(read('/docs/agents')).window.document;
  const catalog = document.getElementById('tool-catalog').closest('section');
  const listed = new Set([...catalog.querySelectorAll('code')].map((el) => el.textContent));
  const browser = buildAgentTools({ supabase: {}, includeAnnotationTools: true });
  const remoteSource = readFileSync(new URL('../supabase/functions/survey-mcp/index.ts', import.meta.url), 'utf8');
  const remote = remoteSource.slice(remoteSource.indexOf('const READ_TOOLS'), remoteSource.indexOf('function encodeChange'));
  const remoteNames = [...remote.matchAll(/^    name: '([^']+)',/gm)].map(([, name]) => name);
  assert.ok(remoteNames.length > 10);
  for (const name of [...browser.map((tool) => tool.name), ...WORKSPACE_AGENT_TOOLS.map((tool) => tool.name), ...remoteNames]) {
    assert.ok(listed.has(name), `Missing Survey tool ${name}`);
  }
});

test('client config examples preserve their JSON and expected environment references', () => {
  const doc = new JSDOM(read('/docs/agents')).window.document;
  const config = (label) => {
    const block = [...doc.querySelectorAll('.docs-code')].find((el) => el.querySelector('figcaption span').textContent === label);
    return JSON.parse(block.querySelector('code').textContent);
  };
  const claude = config('Claude Code MCP JSON').mcpServers;
  assert.equal(claude.walkthru.headers.Authorization, 'Bearer ${KALVOE_SAT}');
  assert.equal(config('Cursor MCP JSON').mcpServers.walkthru.headers.Authorization, 'Bearer ${env:KALVOE_SAT}');
  assert.equal(config('Grok Build Agents Window MCP JSON').mcpServers.walkthru.headers.Authorization, 'Bearer ${KALVOE_SAT}');
  assert.equal(claude.plot.args[1], 'mcp');
  assert.equal(config('Plot stdio over a running local Plot server').mcpServers.plot.env.PLOT_URL, 'http://127.0.0.1:5173');
});

test('docs rail groups pages and every site page links the new resources in the footer', () => {
  const doc = new JSDOM(read('/docs/shortcuts')).window.document;
  const groups = [...doc.querySelectorAll('.docs-links .docs-group')].map((el) => el.textContent);
  assert.deepEqual(groups, ['Start', 'Apps', 'Help', 'Build', 'Choose']);
  assert.equal(doc.querySelector('.docs-links a[aria-current="page"]').getAttribute('href'), '/docs/shortcuts');
  for (const route of PAGES) {
    const footer = new JSDOM(read(route)).window.document.querySelector('footer');
    for (const href of ['/docs', '/changelog', '/security', '/support']) {
      assert.ok(footer.querySelector(`a[href="${href}"]`), `${route} footer links ${href}`);
    }
  }
});

test('changelog entries are dated newest first and name a known app', () => {
  const dates = CHANGELOG.map(([iso]) => iso);
  assert.deepEqual([...dates].sort().reverse(), dates);
  for (const [iso, items] of CHANGELOG) {
    assert.match(iso, /^2026-\d{2}-\d{2}$/);
    for (const [app] of items) assert.ok(['suite', ...Object.keys(APPS)].includes(app), `${iso} ${app}`);
  }
  const html = read('/changelog');
  assert.ok(html.includes(`datetime="${dates[0]}"`));
});

test('Plot sign-in is described as live, not coming soon', () => {
  for (const route of PAGES) {
    assert.doesNotMatch(read(route), /Plot accounts (are )?coming/i, route);
  }
});
