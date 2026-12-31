// What every eval needs: people, documents, pages, marks, and the two
// measuring tools (what moved, what paint is left). LOCAL e2e stack only:
// it reads .env.e2e and stops every request that leaves this machine.
import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FEATURE_FLAGS, FLAG_CACHE_KEY } from '../../src/featureFlags.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(path.join(ROOT, 'package.json'));
const playwright = require('@playwright/test');
const { createClient } = require('@supabase/supabase-js');
const { PNG } = require('pngjs');
const { PDFDocument } = require('pdf-lib');

export { ROOT, PDFDocument, PNG };
export const BASE = process.env.EVAL_BASE || 'http://127.0.0.1:5199';
// The app keeps itself for offline use only on an address that is not 127.0.0.1.
export const WEB = process.env.EVAL_WEB || BASE.replace('127.0.0.1', 'qa.localhost');
const FUNCTIONS = process.env.EVAL_FUNCTIONS ?? await fetch('http://127.0.0.1:8000/').then(() => 'http://127.0.0.1:8000', () => '');
export const OUT = process.env.EVAL_OUT || path.join(ROOT, 'test-results/evals');
const env = Object.fromEntries(fs.readFileSync(path.join(ROOT, '.env.e2e'), 'utf8').split('\n')
  .map((line) => line.match(/^([A-Z0-9_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2]]));
if (!/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(env.VITE_SUPABASE_URL || '')) {
  throw new Error('The evals run on the local database only. Check .env.e2e.');
}
for (const place of [BASE, WEB]) {
  if (!/^http:\/\/(127\.0\.0\.1|localhost|[a-z0-9-]+\.localhost)(:\d+)?\/?$/.test(place)) throw new Error('The evals open the app on this machine only. Check EVAL_BASE.');
}
const PASSWORD = 'E2e-local-only-123!';
export const admin = createClient(env.VITE_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
export const FIX = path.join(ROOT, 'debug/fixtures');
export const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

const must = async (label, query) => {
  const { data, error } = await query;
  if (error) throw new Error(`${label}: ${error.message}`);
  return data;
};

/** One row back or a clear error. */
export const rows = (label, query) => must(label, query);

let accept = null;
/** A person with a plan. The same key gives the same person. */
export async function makeUser(key, { tier = 'pro', first = 'Eval', last = key } = {}) {
  const email = `eval-${key}@example.com`;
  accept ||= (await import(path.join(ROOT, 'src/legal/termsAcceptance.js')).catch(() => ({}))).termsAcceptance || (() => ({}));
  const meta = { first_name: first, last_name: last, full_name: `${first} ${last}`, terms_accepted: accept(), ai_assistant_consent: { version: 1, at: new Date().toISOString() } };
  const made = await admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true, user_metadata: meta });
  let user = made.data?.user;
  for (let page = 1; !user && page < 30; page += 1) {
    const list = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (!list.data?.users?.length) break;
    user = list.data.users.find((u) => u.email === email);
  }
  if (!user) throw new Error(`no user ${key}: ${made.error?.message}`);
  await must('plan', admin.from('user_subscriptions').upsert({ user_id: user.id, tier, status: 'active' }, { onConflict: 'user_id' }));
  return { id: user.id, email, password: PASSWORD, key };
}

export async function makeProject(user, name) {
  const id = crypto.randomUUID();
  await must('project', admin.from('projects').insert({ id, user_id: user.id, name }));
  return id;
}

/** A plain drawing-like PDF: `pages` landscape sheets with a title and a grid. */
export async function plainPdf(pages = 4, words = 'Sheet') {
  const doc = await PDFDocument.create();
  for (let i = 1; i <= pages; i += 1) {
    const page = doc.addPage([792, 612]);
    for (let x = 72; x < 760; x += 72) page.drawLine({ start: { x, y: 60 }, end: { x, y: 540 }, thickness: 0.5 });
    page.drawText(`${words} ${i} of ${pages}`, { x: 72, y: 570, size: 18 });
  }
  return Buffer.from(await doc.save());
}

/** Puts a file straight in storage. Use the app's own Import when that is what you test. */
export async function makeDoc(user, { name, pdf = null, projectId = null } = {}) {
  const id = crypto.randomUUID();
  const source = pdf ? (Buffer.isBuffer(pdf) ? pdf : fs.readFileSync(pdf)) : await plainPdf();
  const bytes = Buffer.concat([source, Buffer.from(`\n%eval ${id}\n`)]);
  const filePath = `${user.id}/${id}.pdf`;
  const pages = await PDFDocument.load(bytes, { ignoreEncryption: true }).then((d) => d.getPageCount()).catch(() => 1);
  await must('upload', admin.storage.from('documents').upload(filePath, new Blob([bytes], { type: 'application/pdf' }), { contentType: 'application/pdf', upsert: true }));
  await must('document', admin.from('documents').insert({
    id, user_id: user.id, project_id: projectId, name, file_path: filePath, file_size: bytes.length, page_count: pages,
    content_sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
  }));
  return { id, name };
}

export const ENGINE = process.env.EVAL_ENGINE || 'chromium';
let browser = null;
export async function launch() {
  // Safari's and Firefox's engines run in Playwright's own container (README).
  if (ENGINE !== 'chromium') browser ||= await playwright[ENGINE].connect(process.env.EVAL_WS || 'ws://127.0.0.1:7801/', { headers: { 'x-playwright-browser': ENGINE } });
  browser ||= await playwright.chromium.launch({ args: ['--no-sandbox', '--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests'], ...(fs.existsSync('/opt/pw-browsers/chromium') ? { executablePath: '/opt/pw-browsers/chromium' } : {}) });
  return browser;
}
/** Which layout a device gets. Chromium's own numbers: pointers 2 a finger, 4 a mouse or pen, 6 both; hover 1 no, 2 yes. */
export async function layoutOf({ main, any, hover, width, height }) {
  const b = await playwright.chromium.launch({ args: ['--no-sandbox', `--blink-settings=primaryPointerType=${main},availablePointerTypes=${any},primaryHoverType=${hover},availableHoverTypes=${hover}`], ...(fs.existsSync('/opt/pw-browsers/chromium') ? { executablePath: '/opt/pw-browsers/chromium' } : {}) });
  try {
    const page = await (await b.newContext({ viewport: { width, height }, screen: { width, height }, baseURL: BASE })).newPage();
    await page.goto('/'); await page.locator('.survey-hub').first().waitFor();
    return await page.evaluate(() => ([...document.querySelectorAll('.documents-desktop-card')].some((e) => e.checkVisibility()) ? 'computer' : 'phone'));
  } finally { await b.close(); }
}
/** A Chromium window with "Don't allow sites to save data" set, as some companies do. Close its context when done. */
export async function keepsNothing({ width = 1280, height = 800 } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eval-keeps-nothing-'));
  fs.mkdirSync(path.join(dir, 'Default'));
  fs.writeFileSync(path.join(dir, 'Default/Preferences'), JSON.stringify({ profile: { default_content_setting_values: { cookies: 2 } } }));
  const context = await playwright.chromium.launchPersistentContext(dir, { args: ['--no-sandbox', '--headless=new'], ...(fs.existsSync('/opt/pw-browsers/chromium') ? { executablePath: '/opt/pw-browsers/chromium' } : {}), baseURL: BASE, viewport: { width, height } });
  await context.route((url) => !['data:', 'blob:'].includes(url.protocol) && !['127.0.0.1', 'localhost'].includes(url.hostname), (route) => route.abort('blockedbyclient'));
  const page = context.pages()[0]; page.setDefaultTimeout(8000); page.faults = [];
  page.on('pageerror', (error) => page.faults.push(`page error: ${error.message.slice(0, 160)}`));
  return page;
}
export async function done() { await browser?.close(); browser = null; }

const states = new Map();
// EVAL_EXTENSIONS=1: every page with what a writing checker, a password keeper
// and a dark-page extension leave in it: a strange element beside each field,
// marks on every element, style sheets in the head.
const EXTENSIONS = () => {
  const mark = (root) => {
    if (root.nodeType !== 1 || root.closest('checker-extension')) return;
    for (const el of [root, ...root.querySelectorAll('*')]) {
      if (el.style?.color || el.style?.backgroundColor) { el.setAttribute('data-darkreader-inline-color', ''); el.style.setProperty('--darkreader-inline-color', el.style.color || 'inherit'); }
      if (!el.matches('textarea,input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]),[contenteditable=true]') || el.dataset.gramm) continue;
      el.dataset.gramm = 'false'; el.setAttribute('data-lt-tmp-id', 'lt-1'); el.setAttribute('spellcheck', 'false');
      const beside = document.createElement('checker-extension'); beside.style.cssText = 'position:absolute;top:0;left:0;pointer-events:none'; beside.attachShadow({ mode: 'open' }).innerHTML = '<div style="position:absolute;width:20px;height:20px;border-radius:50%"></div>'; el.after(beside);
    }
  };
  document.addEventListener('DOMContentLoaded', () => {
    const sheet = document.createElement('style'); sheet.className = 'darkreader'; sheet.textContent = '[data-darkreader-inline-color]{outline-color:currentcolor}'; document.head.append(sheet);
    const button = document.createElement('com-keeper-button'); document.documentElement.append(button); mark(document.body);
    new MutationObserver((changes) => { for (const c of changes) for (const n of c.addedNodes) mark(n); }).observe(document.body, { childList: true, subtree: true });
  });
};
// EVAL_TRANSLATED=1: every page as Chrome's "Translate this page" leaves it.
// Each text is taken out and put back inside two <font> tags, also what comes
// later. The words stay the same here, so every eval runs on it as it is.
const TRANSLATE = () => {
  const SKIP = 'script,style,font,textarea,svg,[translate=no],.notranslate';
  const wrap = (root) => {
    if (root.nodeType === 1 && root.closest(SKIP)) return;
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); const found = [];
    while (walk.nextNode()) { const n = walk.currentNode; if (n.data.trim() && !n.parentElement?.closest(SKIP) && !n.parentElement?.isContentEditable) found.push(n); }
    for (const n of found) { const out = document.createElement('font'); const inner = document.createElement('font'); inner.textContent = n.data; out.append(inner); n.replaceWith(out); }
  };
  document.addEventListener('DOMContentLoaded', () => {
    wrap(document.body);
    new MutationObserver((changes) => { for (const c of changes) for (const n of c.addedNodes) { if (n.nodeType === 3 && n.parentElement) wrap(n.parentElement); else if (n.nodeType === 1 && n.tagName !== 'FONT') wrap(n); } }).observe(document.body, { childList: true, subtree: true });
  });
};
/** A window, signed in as `user` when given. page.faults holds page errors and server answers of 500 and up (not the edge functions, which the local stack may leave out). */
const FIRST_FLAGS = JSON.stringify(Object.fromEntries(Object.entries(FEATURE_FLAGS).filter(([, f]) => f.stage === 'rollout').map(([k, f]) => [k, f.defaultOn === true])));
export async function openWindow({ user = null, width = 1440, height = 900, theme = 'dark', cache = false, context: extra = {} } = {}) {
  const b = await launch();
  const place = cache ? WEB : BASE;
  const saved = user && states.get(user.id + place);
  const context = await b.newContext({ viewport: { width, height }, baseURL: place, acceptDownloads: true, ...(ENGINE === 'chromium' ? { permissions: ['clipboard-read', 'clipboard-write'] } : {}), ...(saved ? { storageState: saved } : {}), ...extra });
  // Routing turns the browser's file cache off, so an offline eval asks for `cache`.
  if (!cache) {
    // The server functions run beside the local database (EVAL_FUNCTIONS), not behind it.
    if (FUNCTIONS) await context.route('**/functions/v1/**', (route) => route.continue({ url: route.request().url().replace(/^.*\/functions\/v1\//, `${FUNCTIONS}/functions/v1/`) }));
    await context.route((url) => !['data:', 'blob:'].includes(url.protocol) && !['127.0.0.1', 'localhost'].includes(url.hostname) && !url.hostname.endsWith('.localhost'), (route) => route.abort('blockedbyclient'));
  }
  // A test build counts a flag as off until the server has answered, and what
  // reads its flag once at the start (Home's Library) would be missing. The
  // live app shows these from the first paint.
  await context.addInitScript(([k, v]) => { try { if (localStorage.getItem(k) === null) localStorage.setItem(k, v); } catch { /* a page with no storage */ } }, [FLAG_CACHE_KEY, FIRST_FLAGS]);
  await context.addInitScript((t) => { try { localStorage.setItem('kalvoe.appearance', t); } catch { /* a page with no storage */ } }, theme);
  if (process.env.EVAL_TRANSLATED) await context.addInitScript(TRANSLATE);
  if (process.env.EVAL_EXTENSIONS) await context.addInitScript(EXTENSIONS);
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  // Right after the first sign-in the app may still be loading itself anew.
  for (const way of ['goto', 'reload']) {
    const own = page[way].bind(page);
    page[way] = (...args) => own(...args).catch(async (error) => { if (!/ERR_ABORTED|NS_BINDING_ABORTED/.test(error.message)) throw error; await wait(1500); return own(...args); });
  }
  page.faults = [];
  // Safari's engine reports a request cut off by a reload as an access error.
  page.on('pageerror', (error) => (ENGINE !== 'chromium' && /due to access control checks|ResizeObserver loop/.test(error.message)) || page.faults.push(`page error: ${error.message.slice(0, 160)}`));
  page.on('response', (response) => { if (response.status() >= 500 && !response.url().includes('/functions/v1/')) page.faults.push(`${response.status()} ${response.url().slice(0, 120)}`); });
  if (user) {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    if (!saved) {
      await signIn(page, user);
      states.set(user.id + place, await context.storageState());
    }
    await homeReady(page);
  }
  return page;
}
/** No internet, with the app's own files at hand, as in the desktop and phone apps. (A browser tab can't reload offline: Survey has no service worker.) */
export async function goOffline(page) {
  const dist = path.resolve(process.env.EVAL_DIST || 'dist-qa');
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png', '.woff2': 'font/woff2' };
  await page.context().route((url) => url.origin === new URL(BASE).origin || url.origin === new URL(WEB).origin, async (route) => {
    const at = decodeURIComponent(new URL(route.request().url()).pathname);
    const file = [at, 'index.html'].map((name) => path.join(dist, name)).find((name) => name.startsWith(dist) && fs.existsSync(name) && fs.statSync(name).isFile());
    if (path.extname(at) && !file.endsWith(at)) return route.abort('internetdisconnected');
    return route.fulfill({ body: fs.readFileSync(file), contentType: types[path.extname(file)] || 'application/octet-stream' });
  });
  if (ENGINE === 'firefox') await firefoxOffline(page.context());
  await page.context().setOffline(true);
}
/** Playwright's offline in Firefox also stops a reload the routes above would answer: cut the server off by hand. */
async function firefoxOffline(context) {
  if (context.evalOffline) return;
  context.evalOffline = true; let off = false;
  const app = [new URL(BASE).origin, new URL(WEB).origin];
  await context.route((url) => /^http/.test(url.protocol) && !app.includes(url.origin), (route) => (off ? route.abort('internetdisconnected') : route.fallback()));
  const say = (now) => { sessionStorage.setItem('evalOffline', now ? '1' : ''); Object.defineProperty(navigator, 'onLine', { get: () => !sessionStorage.getItem('evalOffline'), configurable: true }); };
  await context.addInitScript(() => { try { if (sessionStorage.getItem('evalOffline')) Object.defineProperty(navigator, 'onLine', { get: () => !sessionStorage.getItem('evalOffline'), configurable: true }); } catch { /* a page with no storage */ } });
  context.setOffline = async (now) => { off = now; for (const page of context.pages()) { await page.evaluate(say, now); await page.evaluate((name) => window.dispatchEvent(new Event(name)), now ? 'offline' : 'online'); } };
}
export function forgetSignIn(user) { states.delete(user.id + BASE); states.delete(user.id + WEB); }

export async function signIn(page, user) {
  const dialog = page.getByRole('dialog', { name: 'Welcome back' });
  await dialog.waitFor({ timeout: 60000 });
  await dialog.getByLabel('Email').fill(user.email);
  await dialog.getByLabel('Password').fill(user.password);
  await dialog.getByRole('button', { name: 'Sign in', exact: true }).click();
  await dialog.waitFor({ state: 'hidden', timeout: 30000 });
}
export async function homeReady(page) {
  await page.getByRole('button', { name: 'New / Import' }).filter({ visible: true }).first().waitFor({ timeout: 30000 });
  await page.locator('.hub-loading-region').first().waitFor({ state: 'detached', timeout: 30000 }).catch(() => {});
}
export async function openDoc(page, doc) {
  const go = () => page.goto(`/?docId=${doc.id}`, { waitUntil: 'domcontentloaded' });
  await go();
  await drawn(page);
}
export async function drawn(page, ms = 900) {
  await page.locator('.survey-pdfjs-page-div canvas').filter({ visible: true }).first().waitFor({ timeout: 30000 });
  await page.locator('svg[data-svg-annotation-layer]').first().waitFor({ state: 'attached', timeout: 30000 });
  await wait(ms);
}
export const button = (page, name, exact = typeof name === 'string') => page.getByRole('button', { name, exact }).filter({ visible: true }).first();
export async function key(page, k, ms = 180) { await page.keyboard.press(k); await wait(ms); }
/** Nothing picked, no tool, the mouse out of the way. */
export async function idle(page) { await key(page, 'Escape', 90); await key(page, 'Escape', 90); await key(page, 'v', 120); await key(page, 'Escape', 60); await page.mouse.move(720, 60); await wait(220); }
/** A place on a page: 0 to 1 across and down. */
export const at = (page, x, y, n = 1) => page.evaluate(([fx, fy, num]) => {
  const el = [...document.querySelectorAll(`.survey-pdfjs-page-div[data-page-number="${num}"]`)].find((e) => e.offsetParent && e.checkVisibility({ visibilityProperty: true }));
  const r = el.getBoundingClientRect(); return { x: r.x + fx * r.width, y: r.y + fy * r.height };
}, [x, y, n]);
export async function drag(page, a, b, { steps = 6, after = 320 } = {}) {
  await page.mouse.move(a.x, a.y); await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps });
  await page.mouse.move(b.x, b.y, { steps }); await page.mouse.up(); await wait(after);
}
export async function draw(page, tool, [x0, y0, x1, y1], n = 1) { await key(page, tool); await drag(page, await at(page, x0, y0, n), await at(page, x1, y1, n)); }

/** The marks drawn on page n: id, box and a print of the paint, in stack order. */
export const marks = (page, n = 1) => page.evaluate((num) => {
  const el = [...document.querySelectorAll(`.survey-pdfjs-page-div[data-page-number="${num}"]`)].find((e) => e.offsetParent && e.checkVisibility({ visibilityProperty: true }));
  const svg = el?.querySelector('svg[data-svg-annotation-layer]');
  if (!svg) return null;
  return [...svg.querySelectorAll('[data-annotation-id][data-annotation-index],[data-callout-id]')]
    .filter((g) => !g.parentElement.closest('[data-callout-id],[data-annotation-index]') && !g.closest('[data-callout-draft]'))
    .map((g) => {
      const c = g.cloneNode(true);
      c.querySelectorAll('[data-hover-halo],[data-handle],[pointer-events="all"],[data-hit]').forEach((e) => e.remove());
      const r = g.getBBox();
      const paint = [...c.querySelectorAll('path,line,rect,ellipse,polygon,polyline,circle,text,image')]
        .filter((e) => !(e.getAttribute('fill') === 'none' && /^(|none|transparent)$/.test(e.style.stroke || e.closest('[stroke]')?.getAttribute('stroke') || '')) && !(e.getAttribute('stroke') === 'transparent') && e.getAttribute('fill') !== 'transparent' && !/,\s*0(\.0\d*)?\)$/.test(e.getAttribute('stroke') || ''))
        .map((e) => e.tagName + ['d', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'rx', 'ry', 'width', 'height', 'points', 'stroke', 'stroke-width', 'fill', 'opacity', 'font-size', 'transform']
          .map((a) => { const v = e.getAttribute(a); return v == null || /url\(/.test(v) ? '' : a + v.replace(/-?\d+\.\d+/g, (d) => (+d).toFixed(1)); }).join(';') + (e.tagName === 'text' ? e.textContent : '')).join('|');
      return { id: g.getAttribute('data-annotation-id') || `C${g.getAttribute('data-callout-id')}`, box: [r.x, r.y, r.width, r.height].map(Math.round).join(','), paint };
    });
}, n);
/** The same marks, painted alike. The box takes in the parts a press lands on, which keep their size on the screen: a few px apart at another zoom. */
export const sameMarks = (a, b) => JSON.stringify(a) === JSON.stringify(b) || (a?.length === b?.length && !!a && a.every((m, i) => m.id === b[i].id && m.paint === b[i].paint
  && m.box.split(',').every((v, k) => Math.abs(v - b[i].box.split(',')[k]) <= 3)));
/** Waits until `ask` answers true; gives the ms it took, or null. */
export async function until(ask, ms = 8000, every = 60) {
  const start = Date.now();
  while (Date.now() - start < ms) { if (await Promise.resolve().then(ask).catch(() => false)) return Date.now() - start; await wait(every); }
  return null;
}
/** How many saves the server holds for this document's marks. */
export async function saves(doc) {
  const { count } = await admin.from('annotation_updates').select('seq', { count: 'exact', head: true }).eq('document_id', doc.id);
  return count;
}
/** Waits until the server has this document's marks and no more come in. */
export async function settled(doc, ms = 15000) {
  let last = -1; let quiet = 0;
  return (await until(async () => { const n = await saves(doc); quiet = n > 0 && n === last ? quiet + 1 : 0; last = n; return quiet >= 4; }, ms, 400)) != null;
}
/** Words a person can read in messages, windows and chips now. */
export const said = (page) => page.evaluate(() => [...document.querySelectorAll('[role=alert],[role=status],[role=dialog],[class*=toast],[data-page-foot-chip]')]
  .filter((e) => e.getBoundingClientRect().width > 2).map((e) => e.innerText.replace(/\s+/g, ' ').trim()).filter(Boolean).join(' ## '));

/** Runs `act` and samples every control and page on screen each frame. */
export async function motion(page, act, { ms = 520 } = {}) {
  await page.evaluate(() => {
    const top = (e) => {
      const r = e.getBoundingClientRect();
      if (r.width < 2 || r.height < 2 || r.bottom <= 0 || r.right <= 0 || r.top >= innerHeight || r.left >= innerWidth) return false;
      const t = document.elementFromPoint(Math.min(innerWidth - 2, Math.max(1, r.x + r.width / 2)), Math.min(innerHeight - 2, Math.max(1, r.y + r.height / 2)));
      return !!t && (e.contains(t) || e.classList.contains('survey-pdfjs-page-div'));
    };
    const els = [...document.querySelectorAll('button,[role=tab],[role=button],a[href],input,h1,h2,.survey-pdfjs-page-div,[role=menuitem]')].filter((e) => !e.closest('[role=dialog],[role=menu]')).filter(top); // a window or menu is meant to move as it goes
    const M = { els, on: true, f: [], t: [], n: els.map((e) => (e.classList.contains('survey-pdfjs-page-div') ? `PAGE${e.dataset.pageNumber}` : (e.getAttribute('aria-label') || e.innerText || e.placeholder || e.tagName)).trim().replace(/\s+/g, ' ').slice(0, 40)) };
    window.__evalMotion = M;
    const box = (e) => { if (!e.isConnected) return null; const r = e.getBoundingClientRect(); if (!r.width) return null; const s = e.querySelector?.('svg')?.getBoundingClientRect(); return [r.x, r.y, r.width, r.height, s ? s.x : r.x, s ? s.y : r.y]; };
    // A new ResizeObserver answers after every frame callback has run: what it sees is what gets painted.
    const look = (then) => { const o = new ResizeObserver(() => { o.disconnect(); then(); }); o.observe(document.documentElement); };
    const tick = () => { if (!M.on) return; look(() => { M.f.push(els.map(box)); M.t.push(performance.now()); }); requestAnimationFrame(tick); };
    tick();
  });
  await wait(40); await act(); await wait(ms);
  return page.evaluate(() => {
    const M = window.__evalMotion; M.on = false; delete window.__evalMotion;
    const moved = []; const gaps = M.t.slice(1).map((t, i) => t - M.t[i]);
    M.n.forEach((n, k) => {
      const s = M.f.map((f) => f[k]).filter(Boolean); if (!s.length) return;
      const a = s[0]; const z = s[s.length - 1]; let past = 0; let jump = 0;
      for (const d of [0, 1, 4, 5]) {
        const lo = Math.min(a[d], z[d]); const hi = Math.max(a[d], z[d]);
        for (let i = 1; i < s.length; i += 1) { past = Math.max(past, lo - s[i][d], s[i][d] - hi); jump = Math.max(jump, Math.abs(s[i][d] - s[i - 1][d])); }
      }
      const total = Math.max(...[0, 1, 4, 5].map((d) => Math.abs(z[d] - a[d]))); const size = Math.max(Math.abs(z[2] - a[2]), Math.abs(z[3] - a[3]));
      if (total > 0.6 || past > 0.6 || size > 0.6) moved.push({ n, total: +total.toFixed(1), size: +size.toFixed(1), past: +past.toFixed(1), jump: +jump.toFixed(1), step: total > 0.6 ? Math.round((100 * jump) / total) : 0 });
    });
    return { moved, worstFrame: Math.round(Math.max(0, ...gaps)), frames: M.f.length };
  });
}

/** How many dots of the two pictures differ, and where. */
export function differ(a, b, threshold = 24) {
  const A = PNG.sync.read(a); const B = PNG.sync.read(b);
  if (A.width !== B.width || A.height !== B.height) return { count: -1, box: 'size differs' };
  let count = 0; let x0 = 1e9; let y0 = 1e9; let x1 = -1; let y1 = -1;
  for (let i = 0; i < A.data.length; i += 4) {
    if (Math.abs(A.data[i] - B.data[i]) + Math.abs(A.data[i + 1] - B.data[i + 1]) + Math.abs(A.data[i + 2] - B.data[i + 2]) <= threshold) continue;
    const x = (i / 4) % A.width; const y = Math.floor(i / 4 / A.width);
    count += 1; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  return { count, box: count ? [x0, y0, x1 - x0 + 1, y1 - y0 + 1].join(',') : '' };
}
export async function picture(page, name, options = {}) {
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, `${name.replace(/[^\w.-]+/g, '_')}.png`);
  await page.screenshot({ path: file, ...options }).catch(() => {});
  return file;
}

// --- scores ---------------------------------------------------------------
export const right = (ok, note = '') => ({ score: ok ? 1 : 0, note });
/** Some of several checks right: the share that is. checks = { name: true|false } */
export function share(checks) {
  const names = Object.keys(checks); const bad = names.filter((n) => !checks[n]);
  return { score: (names.length - bad.length) / names.length, note: bad.length ? `wrong: ${bad.join(', ')}` : `${names.length} right` };
}
/** Full marks up to `good` ms, none from `bad` ms, a straight line between. */
export function fast(ms, good, bad) {
  if (ms == null || !Number.isFinite(ms)) return { score: 0, note: 'never finished' };
  return { score: Math.max(0, Math.min(1, (bad - ms) / (bad - good))), note: `${Math.round(ms)} ms (full marks to ${good}, none from ${bad})`, value: Math.round(ms) };
}
export const middle = (list) => { const s = [...list].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
