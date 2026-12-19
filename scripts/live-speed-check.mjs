#!/usr/bin/env node
// scripts/live-speed-check.mjs — how fast the live suite feels, measured the
// same way every time, so a cost cut can be checked for a slowdown (KAL-944).
// Run by .github/workflows/live-speed-check.yml; it never runs on its own
// schedule. Each item runs 3 times (multi-user 5 times); the report gives the
// median and the max in milliseconds.
//
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
//     node scripts/live-speed-check.mjs [--label before] [--out live-speed]
//
// Optional: SPEED_EMAIL (Survey items; default the live journey account),
// SPEED_SUITE_EMAIL (Walkthru and Plot; default the agents' test account),
// SPEED_SURVEY_BASE, SPEED_WALKTHRU_BASE, SPEED_PLOT_BASE, SPEED_BUDGET_MS.
//
// What it measures:
//   Survey Home    navigation start to the document list drawn, signed in:
//                  cold (new browser context, nothing cached) and warm (reload).
//   Survey upload  the Upload press to the document row in the database and
//                  its PDF in Storage; bytes sent and the upload request's time.
//   Survey open    double-click on Home to the first page canvas drawn, cold,
//                  for the journey's small PDF and a 6 MB drawing; the PDF's
//                  download time, bytes, and the host that served them
//                  (Supabase Storage or Cloudflare R2), plus the pdf-file-url
//                  answer when the app asked for an R2 link.
//   Multi-user     two browser contexts on one document; a rectangle drawn in
//                  A until it shows in B (5 times).
//   Walkthru       Home to the walks list drawn (cold and warm), and a cold
//                  open of the first walk to its first floor image drawn, with
//                  the image requests' count, bytes and hosts.
//   Plot           navigation start to the app drawn past its boot frame.
//
// Sign-in follows docs/suite/SUITE-RULES.md "Signing in as an agent": a
// one-time link made with the service key (the live forms have a CAPTCHA),
// opened at Walkthru's /auth/callback, which writes the shared .kalvoe.com
// sign-in that Survey and Plot read. It never creates an account. Every
// document it uploads is deleted again; documents the account already had are
// never touched. Exit 0 = every item measured, 1 = something failed (the
// report still lists every number it got).

import { chooseFileFromHome, homeNewButton } from '../tests/e2e-signed-in/homeNewImport.mjs';
import { dragPage, tool } from '../debug/scenarios/test-plan/tp-actions.mjs';
import { randomUUID } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { chromium } from '@playwright/test';

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const trimBase = (value) => value.replace(/\/$/, '');
const SURVEY = trimBase(process.env.SPEED_SURVEY_BASE || 'https://survey.kalvoe.com');
const WALKTHRU = trimBase(process.env.SPEED_WALKTHRU_BASE || 'https://walkthru.kalvoe.com');
const PLOT = trimBase(process.env.SPEED_PLOT_BASE || 'https://plot.kalvoe.com');
const LABEL = flag('--label') || process.env.SPEED_LABEL || 'manual';
const OUT_DIR = flag('--out') || 'live-speed';
const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
const SURVEY_EMAIL = process.env.SPEED_EMAIL || process.env.JOURNEY_EMAIL || 'live-check@surveytool.app';
const SUITE_EMAIL = process.env.SPEED_SUITE_EMAIL || 'kalvoe-claude@agentmail.to';
// Leaves the job's 20 minutes room for install and upload.
const BUDGET_MS = Number(process.env.SPEED_BUDGET_MS) || 13 * 60_000;
const RUNS = 3;
const SYNC_RUNS = 5;
const STEP_TIMEOUT_MS = 60_000;
const SMALL_FIXTURE = 'debug/fixtures/clickable-link-test.pdf'; // the live journey's PDF
const LARGE_FIXTURE = 'debug/fixtures/package2-rev4.pdf'; // a real 6 MB drawing sheet
const VIEWPORT = { width: 1440, height: 900 };

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
  process.exit(1);
}

const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const started = Date.now();
const runId = randomUUID().slice(0, 8);
mkdirSync(OUT_DIR, { recursive: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const log = (line) => console.log(line);

// ---------- numbers ----------

const results = [];
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
};

const overBudget = () => Date.now() - started > BUDGET_MS;

function newItem(id, app, name) {
  const item = { id, app, name, runs: [], errors: [], skipped: null, median: null, max: null };
  results.push(item);
  if (overBudget()) {
    item.skipped = 'time budget used up';
    log(`- ${name}: skipped (time budget)`);
  }
  return item;
}

// One run: `fn` answers { ms, ...details }. A failed run is recorded with its
// reason and a screenshot; answers false when the item should stop.
async function runInto(item, i, fn) {
  try {
    const run = await fn();
    item.runs.push(run);
    log(`- ${item.name} #${i + 1}: ${run.ms} ms${run.note ? ` (${run.note})` : ''}`);
    return true;
  } catch (error) {
    // Nothing to time (e.g. the account's walk has no floor plan): a skip, not a failure.
    if (error?.skip) {
      item.skipped = error.skip;
      log(`- ${item.name}: skipped (${error.skip})`);
      return false;
    }
    const reason = String(error?.message || error).split('\n')[0].slice(0, 300);
    item.errors.push(`run ${i + 1}: ${reason}`);
    log(`- ${item.name} #${i + 1}: FAILED ${reason}`);
    if (error?.page) await error.page.screenshot({ path: join(OUT_DIR, `fail-${item.id}-${i + 1}.png`) }).catch(() => {});
    return !error?.fatal;
  }
}

function finish(item) {
  const ms = item.runs.map((run) => run.ms);
  item.median = median(ms);
  item.max = ms.length ? Math.max(...ms) : null;
  return item;
}

// Runs `fn(i)` `runs` times, unless the time budget is used up.
async function measure(id, app, name, runs, fn) {
  const item = newItem(id, app, name);
  for (let i = 0; i < runs && !item.skipped; i += 1) {
    if (!(await runInto(item, i, () => fn(i)))) break;
  }
  return finish(item);
}

// A page loaded cold (a new context: no HTTP cache, no service worker, no
// stored PDFs) and then reloaded warm, 3 times each. `predicate` answers
// { t, kind, ... } once the page is drawn; t0 is taken just before the
// navigation starts.
async function coldAndWarm({ id, app, name, state, url, predicate, arg = null, what, check, prepare }) {
  const cold = newItem(`${id}-cold`, app, `${name} (cold)`);
  const warm = newItem(`${id}-warm`, app, `${name} (warm reload)`);
  for (let i = 0; i < RUNS && !cold.skipped; i += 1) {
    const context = await browser.newContext({ storageState: state, viewport: VIEWPORT });
    await prepare?.(context);
    const page = await context.newPage();
    const load = async (go) => {
      const t0 = Date.now();
      await go();
      const { t, ...drawn } = await waitInPage(page, predicate, arg, STEP_TIMEOUT_MS, what);
      check?.(drawn, page);
      return { ms: t - t0, ...drawn, note: drawn.kind };
    };
    try {
      await runInto(cold, i, () => load(() => page.goto(url, { waitUntil: 'commit', timeout: STEP_TIMEOUT_MS })));
      await runInto(warm, i, () => load(() => page.reload({ waitUntil: 'commit', timeout: STEP_TIMEOUT_MS })));
    } finally {
      await context.close();
    }
  }
  finish(cold);
  finish(warm);
}

function failWith(page, message, fatal = false) {
  const error = new Error(message);
  error.page = page;
  error.fatal = fatal;
  return error;
}

// A whole part of the run that failed (sign-in, opening two windows): it is
// reported, and the other parts still run.
const sectionFailures = [];
async function section(name, fn) {
  try {
    await fn();
  } catch (error) {
    const reason = String(error?.message || error).split('\n')[0].slice(0, 300);
    sectionFailures.push(`${name}: ${reason}`);
    log(`! ${name} failed: ${reason}`);
    if (error?.page) await error.page.screenshot({ path: join(OUT_DIR, `fail-${name.replace(/\W+/g, '-')}.png`) }).catch(() => {});
  }
}

// ---------- network ----------

function hostLabel(url) {
  try {
    const host = new URL(url).hostname;
    if (host.endsWith('.supabase.co')) return 'supabase.co';
    if (host.endsWith('.r2.cloudflarestorage.com')) return 'r2.cloudflarestorage.com';
    return host;
  } catch {
    return 'unknown';
  }
}

// Every finished request of a context, with its time and bytes.
function trackNetwork(context) {
  const entries = [];
  const pending = new Set();
  const record = async (request, failed) => {
    try {
      const timing = request.timing();
      const sizes = failed ? null : await request.sizes().catch(() => null);
      const response = failed ? null : await request.response().catch(() => null);
      // A File or FormData body (Storage uploads) is not visible to the
      // browser's network log, so sizes() says 0; the sent Content-Length
      // header still says how many bytes went out.
      let requestBytes = sizes?.requestBodySize ?? 0;
      if (!requestBytes && !['GET', 'HEAD', 'OPTIONS'].includes(request.method())) {
        const length = Number(await request.headerValue('content-length').catch(() => null));
        requestBytes = length > 0 ? length : (request.postDataBuffer()?.length ?? 0);
      }
      const start = timing.startTime;
      const end = timing.responseEnd >= 0 ? start + timing.responseEnd : Date.now();
      entries.push({
        url: request.url(),
        host: hostLabel(request.url()),
        method: request.method(),
        type: request.resourceType(),
        status: response?.status() ?? (failed ? 'failed' : null),
        contentType: (await response?.headerValue('content-type').catch(() => null)) || '',
        start,
        end,
        requestBytes,
        responseBytes: sizes?.responseBodySize ?? 0,
      });
    } catch {
      // A request of a closed page has nothing left to read.
    }
  };
  const track = (request, failed) => {
    const job = record(request, failed);
    pending.add(job);
    job.finally(() => pending.delete(job));
  };
  context.on('requestfinished', (request) => track(request, false));
  context.on('requestfailed', (request) => track(request, true));
  return {
    entries,
    since: (t) => entries.filter((entry) => entry.start >= t - 5),
    settle: () => Promise.all([...pending]),
  };
}

const byHost = (entries, bytesOf) => entries.reduce((hosts, entry) => {
  hosts[entry.host] = (hosts[entry.host] || 0) + bytesOf(entry);
  return hosts;
}, {});
const span = (entries) => (entries.length
  ? Math.round(Math.max(...entries.map((e) => e.end)) - Math.min(...entries.map((e) => e.start)))
  : null);

const isPdfBytes = (entry) => entry.method === 'GET' && (
  /application\/pdf/i.test(entry.contentType)
  || /\/storage\/v1\/object\/(sign\/|authenticated\/|public\/)?documents\//.test(entry.url)
  || entry.host === 'r2.cloudflarestorage.com'
);
// Survey stores a PDF with supabase-js storage.upload (useStorage().uploadDocument
// in src/hooks/useDatabase.js): one POST of the whole file to
// /storage/v1/object/documents/<user>/<document id>.pdf. A signed upload URL,
// a resumable (TUS) upload or an R2 PUT is counted too, should it change.
const isPdfUpload = (entry) => ['POST', 'PUT', 'PATCH'].includes(entry.method) && (
  /\/storage\/v1\/object\/(upload\/sign\/)?documents\//.test(entry.url)
  || /\/storage\/v1\/upload\/resumable/.test(entry.url)
  || entry.host === 'r2.cloudflarestorage.com'
);
const isFloorImage = (entry) => entry.method === 'GET' && (
  entry.type === 'image'
  || /^image\//i.test(entry.contentType)
  || /application\/pdf/i.test(entry.contentType)
);

// ---------- waiting inside the page ----------

// Waits for `predicate` (it answers a value with `t: Date.now()` or false),
// across a redirect too, and answers the predicate's value.
async function waitInPage(page, predicate, arg, timeoutMs = STEP_TIMEOUT_MS, what = 'the page') {
  const until = Date.now() + timeoutMs;
  for (;;) {
    try {
      const handle = await page.waitForFunction(predicate, arg, {
        polling: 'raf',
        timeout: Math.max(1000, until - Date.now()),
      });
      return await handle.jsonValue();
    } catch (error) {
      if (Date.now() < until && /context was destroyed|navigat/i.test(error.message)) {
        await page.waitForLoadState('domcontentloaded').catch(() => {});
        continue;
      }
      throw failWith(page, `${what} never drew (waited ${Math.round(timeoutMs / 1000)}s)`);
    }
  }
}

// Survey Home: a document row (list or tiles), or the empty list's line.
// `expectRows`: the account lists documents, so the empty line is only a
// frame before the list (src/home/DocumentsLedger.jsx paints "No documents
// yet" while `documents` is []) and the wait goes on to the rows.
const surveyListDrawn = ({ expectRows = 0 } = {}) => {
  const shown = (el) => {
    const box = el.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && !el.closest('[inert], [aria-hidden="true"], .survey-pdfjs-page-div');
  };
  const rows = [...document.querySelectorAll('[data-document-id]')].filter(shown);
  if (rows.length) return { t: Date.now(), kind: 'rows', rows: rows.length };
  const empty = document.evaluate("//*[normalize-space(text())='No documents yet']", document, null, 9, null).singleNodeValue;
  if (empty && shown(empty) && !expectRows) return { t: Date.now(), kind: 'empty', rows: 0 };
  return false;
};

// Survey viewer: page 1's pdf.js canvas has drawn.
const surveyPageDrawn = () => {
  const canvas = document.querySelector('.survey-pdfjs-page-div[data-page-number="1"] .survey-pdfjs-page-canvas');
  if (!canvas || canvas.hidden || !canvas.width) return false;
  const box = canvas.getBoundingClientRect();
  return box.width > 0 && box.height > 0 ? { t: Date.now() } : false;
};

const annotationCount = () => document.querySelectorAll('[data-svg-annotation-layer="1"] [data-annotation-index]').length;

// Walkthru Home: a walk card, or the first-walk card of an empty list.
const walkListDrawn = () => {
  const cards = [...document.querySelectorAll('[data-walkthrough-card]')].filter((el) => el.getBoundingClientRect().width > 0);
  if (cards.length) return { t: Date.now(), kind: 'walks', walks: cards.length, first: cards[0].getAttribute('data-walkthrough-card') };
  const empty = document.querySelector('[data-testid="home-first-walkthrough"]');
  if (empty && empty.getBoundingClientRect().width > 0) return { t: Date.now(), kind: 'empty', walks: 0, first: null };
  if (document.querySelector('main a[href="/auth"]')) return { t: Date.now(), kind: 'signed-out' };
  return false;
};

// Walkthru walk: the first floor drawn. Walkthru's /walkthroughs/<id> route
// (apps/web/src/app/walkthroughs/[id]/page.tsx) mounts WalkthroughMount, which
// shows the first-page preview picture (tab-shell/walkthrough-loading.tsx,
// data-testid="pdf-first-page-preview") and hands the payload to TabShell; the
// viewer layer then draws page 1 on a canvas under [data-page-index="0"]
// (viewer/pdf-base-scale-page.tsx, inside data-testid="pdf-renderer") or a
// picture floor in data-testid="asset-canvas". The same two marks are the
// app's own "first page is on screen" check (deferred-walkthrough-viewer.tsx).
// Every match is looked at (a hidden copy can come first), only on the layer
// on screen. States after which nothing will draw end the wait with a reason.
const floorDrawn = () => {
  const onScreen = (el) => {
    if (el.closest('[inert], [hidden], [data-tab-layer][aria-hidden="true"]')) return false;
    const box = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return box.width > 0 && box.height > 0 && style.display !== 'none' && style.visibility !== 'hidden';
  };
  const picture = (img) => img.complete && img.naturalWidth > 0 && onScreen(img);
  const any = (selector, ok) => [...document.querySelectorAll(selector)].some(ok);
  const t = Date.now();
  if (any('[data-testid="pdf-first-page-preview"], [data-pdf-first-page-preview="true"]', picture)) return { t, kind: 'pdf preview picture' };
  if (any('[data-page-index="0"] canvas, [data-testid="pdf-renderer"] [data-pdf-base-raster] canvas',
    (canvas) => canvas.width > 0 && canvas.height > 0 && onScreen(canvas))) return { t, kind: 'pdf canvas' };
  if (any('[data-testid="asset-canvas"] img, [data-page-index="0"] [data-pdf-page-preview]', picture)) return { t, kind: 'picture' };
  // Nothing will draw after these.
  const shown = (selector) => any(selector, onScreen);
  if (shown('[data-testid="viewer-empty-state"]')) return { t, kind: 'empty', end: 'the walk has no floor plan (empty state)' };
  if (shown('[data-testid="asset-canvas"][data-state="missing-url"]')) return { t, kind: 'missing', end: 'the first floor has no file link' };
  if (shown('[data-wrong-account]')) return { t, kind: 'wrong-account', end: 'the walk belongs to another account' };
  const failure = [...document.querySelectorAll('[role="alert"]')].find((el) => onScreen(el)
    && !el.closest('[data-load-failure="compact"]')
    && /Couldn.t load|not found|isn.t available/i.test(el.textContent || ''));
  if (failure) return { t, kind: 'error', end: `the page shows: ${failure.textContent.replace(/\s+/g, ' ').trim().slice(0, 120)}` };
  if (/^\/auth(\/|$)/.test(location.pathname)) return { t, kind: 'signed-out', end: 'Walkthru sent the walk to its sign-in page' };
  return false;
};

// What a walk page shows, for a miss: the path and the marks on screen.
const walkScreen = () => {
  const marks = [...new Set([...document.querySelectorAll('[data-testid]')]
    .filter((el) => el.getBoundingClientRect().width > 0)
    .map((el) => el.getAttribute('data-testid')))].slice(0, 12);
  const alerts = [...document.querySelectorAll('[role="alert"]')].map((el) => el.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 2);
  return `${location.pathname}; on screen: ${marks.join(', ') || 'nothing marked'}${alerts.length ? `; alerts: ${alerts.join(' | ')}` : ''}`;
};

// Plot: past the boot frame, with the app's own frame or Home on screen.
const plotReady = () => {
  const app = document.getElementById('app');
  if (!app || app.querySelector(':scope > .boot-frame')) return false;
  const frame = app.querySelector('[data-app-frame], [data-home-page], [data-desk]');
  if (frame && frame.getBoundingClientRect().width > 0) {
    return { t: Date.now(), kind: app.querySelector('[data-home-page]') ? 'home' : 'app frame' };
  }
  return false;
};

// ---------- accounts ----------

async function findUserId(email) {
  for (let page = 1; ; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(`list users: ${error.message}`);
    const user = data.users.find((u) => u.email?.toLowerCase() === email.toLowerCase());
    if (user) return user.id;
    if (data.users.length < 1000) return null;
  }
}

async function oneTimeLink(email, redirectTo) {
  const { data, error } = await admin.auth.admin.generateLink({ type: 'magiclink', email, options: { redirectTo } });
  if (error) throw new Error(`sign-in link: ${error.message}`);
  return data.properties;
}

async function surveySignedIn(page, timeout) {
  return page.locator('[data-home-new]').filter({ visible: true }).first()
    .waitFor({ timeout }).then(() => true, () => false);
}

// Signs one account in and answers its saved browser state (the shared
// .kalvoe.com cookie and Survey's local storage), for fresh contexts to reuse.
async function signIn(browser, email, check) {
  const context = await browser.newContext({ viewport: VIEWPORT });
  const page = await context.newPage();
  try {
    const link = await oneTimeLink(email, `${SURVEY}/`);
    const callback = new URL('/auth/callback', WALKTHRU);
    callback.searchParams.set('token_hash', link.hashed_token);
    callback.searchParams.set('type', 'magiclink');
    callback.searchParams.set('next', '/');
    await page.goto(callback.toString(), { waitUntil: 'domcontentloaded', timeout: STEP_TIMEOUT_MS });
    await page.waitForURL((url) => !url.pathname.startsWith('/auth/callback'), { timeout: 30_000 }).catch(() => {});
    if (check === 'walkthru') {
      await page.goto(`${WALKTHRU}/`, { waitUntil: 'domcontentloaded', timeout: STEP_TIMEOUT_MS });
      const home = await waitInPage(page, walkListDrawn, null, STEP_TIMEOUT_MS, 'Walkthru Home');
      if (home.kind === 'signed-out') throw failWith(page, 'Walkthru did not sign in through its /auth/callback');
    } else {
      await page.goto(`${SURVEY}/`, { waitUntil: 'domcontentloaded', timeout: STEP_TIMEOUT_MS });
      if (!(await surveySignedIn(page, 30_000))) {
        // The live journey's own way in: Survey's link, straight to Survey.
        log('  Survey did not pick up the shared sign-in; using a Survey link');
        const direct = await oneTimeLink(email, `${SURVEY}/`);
        await page.goto(direct.action_link, { waitUntil: 'domcontentloaded', timeout: STEP_TIMEOUT_MS });
        if (!(await surveySignedIn(page, STEP_TIMEOUT_MS))) throw failWith(page, 'Survey never showed Home signed in');
      }
    }
    return withoutSurveyDeviceState(await context.storageState());
  } finally {
    await context.close();
  }
}

// Survey keeps two things on the device that would change what a later page
// shows: the Home list it painted last (src/hooks/libraryListCache.js) and the
// open drawing tabs it reopens on start (src/tabs/tabStrip.js). The saved
// sign-in drops both, so "cold" starts with nothing cached (the list saved at
// sign-in was the account before this run's uploads, and painted "No
// documents yet" first).
const SURVEY_DEVICE_KEYS = ['survey.libraryList.v1:', 'survey.openTabs.v1:'];
function withoutSurveyDeviceState(state) {
  return {
    ...state,
    origins: (state.origins || []).map((origin) => ({
      ...origin,
      localStorage: (origin.localStorage || []).filter(({ name }) => !SURVEY_DEVICE_KEYS.some((prefix) => name.startsWith(prefix))),
    })),
  };
}

// A Survey window that never reopens drawing tabs from an earlier page of the
// same window: an upload opens its document, and a reload would bring it back
// over Home (Home goes inert and its New button stops counting).
async function surveyContext(state) {
  const context = await browser.newContext({ storageState: state, viewport: VIEWPORT });
  await forgetSurveyTabs(context);
  return context;
}
async function forgetSurveyTabs(context) {
  await context.addInitScript(() => {
    try {
      for (const key of Object.keys(localStorage)) if (key.startsWith('survey.openTabs.v1:')) localStorage.removeItem(key);
    } catch {
      // No storage: nothing to reopen either.
    }
  });
}

// ---------- Survey documents ----------

async function documentIds(userId) {
  const { data, error } = await admin.from('documents').select('id, file_path').eq('user_id', userId);
  if (error) throw new Error(`list documents: ${error.message}`);
  return data;
}

// Documents Home lists for the account (the same filters as useDocuments in
// src/hooks/useDatabase.js), so the Home check knows rows must show.
async function listedDocumentCount(userId) {
  const { count, error } = await admin.from('documents').select('id', { count: 'exact', head: true })
    .eq('user_id', userId).eq('archived', false).is('user_archived_at', null).is('superseded_by', null);
  return error ? 0 : count || 0;
}

// Deletes only documents this run made: the row (its markups cascade), then
// stored bytes no remaining row of the account still points at.
async function deleteDocuments(userId, ids) {
  if (!ids.length) return;
  const { data: docs, error } = await admin.from('documents').select('id, file_path').in('id', ids).eq('user_id', userId);
  if (error) throw new Error(`list documents: ${error.message}`);
  if (!docs.length) return;
  const { error: deleteError } = await admin.from('documents').delete().in('id', docs.map((doc) => doc.id));
  if (deleteError) throw new Error(`delete documents: ${deleteError.message}`);
  const stillUsed = new Set((await documentIds(userId)).map((doc) => doc.file_path));
  const paths = [...new Set(docs.map((doc) => doc.file_path).filter((path) => path && !stillUsed.has(path)))];
  if (paths.length) {
    const { error: storageError } = await admin.storage.from('documents').remove(paths);
    if (storageError) console.warn(`stored PDFs not removed: ${storageError.message}`);
  }
}

// The stored object's size in bytes once it is in Storage, else null.
async function storedObjectSize(path) {
  const cut = path.lastIndexOf('/');
  const { data } = await admin.storage.from('documents').list(path.slice(0, cut), { search: path.slice(cut + 1), limit: 5 });
  const object = (data || []).find((entry) => entry.name === path.slice(cut + 1));
  return object ? Number(object.metadata?.size) || 0 : null;
}

// A copy of a fixture with a few unique bytes after %%EOF (a PDF comment), so
// Survey's content-addressed upload path is new every run.
function uniqueCopy(fixture, name) {
  const path = join(tmpdir(), name);
  writeFileSync(path, Buffer.concat([readFileSync(fixture), Buffer.from(`\n% live-speed-check ${runId} ${name}\n`)]));
  return { path, bytes: statSync(path).size };
}

async function openSurveyHome(page) {
  // The app can start its own navigation (a reload after a tab closes) while
  // this one runs, which aborts it; going again once is the same page load.
  await page.goto(`${SURVEY}/`, { waitUntil: 'domcontentloaded', timeout: STEP_TIMEOUT_MS }).catch(async (error) => {
    if (!/ERR_ABORTED|interrupted by another navigation/.test(String(error?.message))) throw error;
    await page.goto(`${SURVEY}/`, { waitUntil: 'domcontentloaded', timeout: STEP_TIMEOUT_MS });
  });
  if (!(await surveySignedIn(page, STEP_TIMEOUT_MS))) throw failWith(page, 'Survey Home is not signed in', true);
}

// Home on screen with exactly one New / Import button that can be pressed:
// the one tests/e2e-signed-in/homeNewImport.mjs presses. It is disabled while
// an upload is still storing bytes and inert while a drawing is open; a
// drawing still open after the wait is closed by reloading without its tab.
async function waitForHomeNew(page, timeoutMs = STEP_TIMEOUT_MS) {
  const trigger = homeNewButton(page);
  let reloaded = false;
  for (const started = Date.now(); ;) {
    if ((await trigger.count()) === 1) return;
    const state = await page.evaluate(() => ({
      buttons: [...document.querySelectorAll('[data-home-new]')].map((button) => [
        button.getAttribute('data-home-new') || 'new',
        button.disabled ? 'disabled' : 'enabled',
        button.closest('[inert]') ? 'inert' : null,
        button.getBoundingClientRect().width > 0 ? 'shown' : 'hidden',
      ].filter(Boolean).join(' ')),
      drawingOpen: Boolean(document.querySelector('.survey-pdfjs-page-div')),
    })).catch(() => ({ buttons: [], drawingOpen: false }));
    const waited = Date.now() - started;
    if (state.drawingOpen && !reloaded && waited > 10_000) {
      reloaded = true;
      await page.evaluate(() => {
        for (const key of Object.keys(localStorage)) if (key.startsWith('survey.openTabs.v1:')) localStorage.removeItem(key);
      }).catch(() => {});
      await openSurveyHome(page);
      continue;
    }
    if (waited > timeoutMs) {
      throw failWith(page, `Home's New / Import button is not ready: ${state.buttons.join('; ') || 'none on the page'}${state.drawingOpen ? '; a drawing is open' : ''}`);
    }
    await sleep(200);
  }
}

// What the page says when an upload stalls (a plan limit, an error toast).
const pageMessages = (page) => page.evaluate(() => [...document.querySelectorAll('[role="alert"], [role="status"]')]
  .filter((el) => el.getBoundingClientRect().width > 0)
  .map((el) => el.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 2).join(' | ')).catch(() => '');

// Upload press to the row in the database and its bytes in Storage.
async function uploadOnce(page, net, userId, known, fixture, name) {
  const file = uniqueCopy(fixture, name);
  await openSurveyHome(page);
  await waitForHomeNew(page);
  await chooseFileFromHome(page, file.path, { timeout: STEP_TIMEOUT_MS });
  const upload = page.locator('[data-upload-check]').getByRole('button', { name: 'Upload', exact: true });
  await upload.waitFor({ timeout: 120_000 });
  for (let until = Date.now() + 120_000; await upload.isDisabled();) {
    if (Date.now() > until) throw failWith(page, 'the Upload button never enabled');
    await sleep(100);
  }
  const t0 = Date.now();
  await upload.click();
  let doc = null;
  let storedBytes = null;
  for (let until = t0 + 180_000; !(doc && storedBytes !== null);) {
    if (Date.now() > until) {
      const said = await pageMessages(page);
      throw failWith(page, `${doc ? 'the PDF never reached Storage' : 'the upload never reached the database'}${said ? ` (page says: ${said})` : ''}`);
    }
    if (!doc) {
      doc = (await documentIds(userId)).find((row) => !known.has(row.id)) || null;
      if (doc) {
        known.add(doc.id);
        created.push(doc.id);
      }
    }
    if (doc && doc.file_path) storedBytes = await storedObjectSize(doc.file_path);
    if (!(doc && storedBytes !== null)) await sleep(250);
  }
  const ms = Date.now() - t0;
  // The app finishes the upload after the bytes land (page count, list
  // refresh); the New button is disabled until then. Not part of the time.
  await page.locator('[data-home-new]:disabled').first().waitFor({ state: 'detached', timeout: 30_000 }).catch(() => {});
  await net.settle();
  const sends = net.since(t0).filter(isPdfUpload);
  return {
    ms,
    docId: doc.id,
    fileBytes: file.bytes,
    storedBytes,
    uploadRequests: sends.length,
    uploadBytes: sends.reduce((sum, entry) => sum + entry.requestBytes, 0),
    uploadRequestMs: span(sends),
    hosts: Object.keys(byHost(sends, () => 0)),
  };
}

// Double-click on Home to page 1 drawn, in a new (cold) context.
async function openOnce(browser, state, docId) {
  const context = await surveyContext(state);
  const net = trackNetwork(context);
  const page = await context.newPage();
  try {
    await openSurveyHome(page);
    const ledgerRow = page.locator(`.documents-ledger-row[data-document-id="${docId}"]`).filter({ visible: true }).first();
    const anyRow = page.locator(`[data-document-id="${docId}"]`).filter({ visible: true }).first();
    const row = (await ledgerRow.waitFor({ timeout: 20_000 }).then(() => true, () => false)) ? ledgerRow : anyRow;
    await row.waitFor({ timeout: STEP_TIMEOUT_MS });
    const t0 = Date.now();
    await row.dblclick();
    const drawn = await waitInPage(page, surveyPageDrawn, null, 90_000, 'page 1 of the PDF');
    // Let the rest of the file arrive (a streamed open keeps reading).
    await sleep(2000);
    await net.settle();
    const after = net.since(t0);
    // Home's preview of the row can read the file before the double-click;
    // the open then reuses those bytes. They are this open's bytes too.
    const early = after.some(isPdfBytes) ? [] : net.entries.filter((entry) => entry.start < t0 - 5 && isPdfBytes(entry) && entry.url.includes(docId));
    const pdf = [...early, ...after.filter(isPdfBytes)];
    const link = after.find((entry) => entry.url.includes('/functions/v1/pdf-file-url'));
    const hosts = byHost(pdf, (entry) => entry.responseBytes);
    return {
      ms: drawn.t - t0,
      pdfBytes: pdf.reduce((sum, entry) => sum + entry.responseBytes, 0),
      pdfRequests: pdf.length,
      pdfDownloadMs: span(pdf),
      pdfHosts: hosts,
      r2Link: link ? { status: link.status, ms: Math.round(link.end - link.start) } : null,
      note: `${Object.keys(hosts).join(' + ') || 'no PDF request seen'}${early.length ? ' (read by Home before the open)' : ''}`,
    };
  } finally {
    await context.close();
  }
}

// ---------- the run ----------

let failure = null;
const created = [];
let surveyUserId = null;
let initial = null;
let browser = null;
try {
  browser = await chromium.launch(process.env.SMOKE_CHROMIUM ? { executablePath: process.env.SMOKE_CHROMIUM } : {});
  surveyUserId = await findUserId(SURVEY_EMAIL);
  if (!surveyUserId) throw new Error('No Survey account for the check exists; it never creates one.');
  const suiteUserId = await findUserId(SUITE_EMAIL);
  if (!suiteUserId) throw new Error('No suite account for the check exists; it never creates one.');

  log('sign in');
  let surveyState = null;
  let suiteState = null;
  await section('Survey sign-in', async () => { surveyState = await signIn(browser, SURVEY_EMAIL, 'survey'); });
  await section('Walkthru sign-in', async () => { suiteState = await signIn(browser, SUITE_EMAIL, 'walkthru'); });
  // Copies an earlier run left behind (it stopped before its cleanup) only
  // by their own file names, so a Free plan's document limit is not reached.
  const { data: stale } = await admin.from('documents').select('id, name').eq('user_id', surveyUserId);
  const leftovers = (stale || []).filter((doc) => /^speed-(small-[0-9a-f]{8}-\d+|large-[0-9a-f]{8})(\.pdf)?$/.test(String(doc.name || ''))).map((doc) => doc.id);
  if (leftovers.length) {
    log(`removing ${leftovers.length} copy(ies) an earlier run left behind`);
    await deleteDocuments(surveyUserId, leftovers);
  }
  initial = new Set((await documentIds(surveyUserId)).map((doc) => doc.id));
  const known = new Set(initial);

  // Survey upload: the journey's small PDF 3 times (the 2nd and 3rd copies are
  // deleted at once, so a free plan's 5 documents are never reached), then
  // the 6 MB drawing once, which the opens below reuse.
  let smallDocId = null;
  let largeDocId = null;
  if (surveyState) await section('Survey upload', async () => {
    const context = await surveyContext(surveyState);
    try {
      const net = trackNetwork(context);
      const page = await context.newPage();
      page.on('dialog', (dialog) => dialog.dismiss().catch(() => {}));
      // Each extra copy is deleted right after it is measured, and the next
      // upload starts from Home again (uploadOnce reloads it and waits for
      // its New / Import button).
      await measure('survey-upload-small', 'Survey', `Upload ${basename(SMALL_FIXTURE)}`, RUNS, async (i) => {
        const run = await uploadOnce(page, net, surveyUserId, known, SMALL_FIXTURE, `speed-small-${runId}-${i + 1}.pdf`);
        if (smallDocId) await deleteDocuments(surveyUserId, [run.docId]);
        else smallDocId = run.docId;
        return run;
      });
      await measure('survey-upload-large', 'Survey', `Upload ${basename(LARGE_FIXTURE)} (6 MB, once)`, 1, async () => {
        const run = await uploadOnce(page, net, surveyUserId, known, LARGE_FIXTURE, `speed-large-${runId}.pdf`);
        largeDocId = run.docId;
        return run;
      });
    } finally {
      await context.close();
    }
  });

  // Survey Home, cold then warm, signed in (the account now holds the PDFs
  // uploaded above, so the list has rows).
  if (surveyState) await section('Survey Home', async () => coldAndWarm({
    id: 'survey-home', app: 'Survey', name: 'Home to document list', state: surveyState,
    url: `${SURVEY}/`, predicate: surveyListDrawn, arg: { expectRows: await listedDocumentCount(surveyUserId) },
    what: 'the Survey document list', prepare: forgetSurveyTabs,
  }));

  if (smallDocId) {
    await section('Survey open', () => measure('survey-open-small', 'Survey', `Open ${basename(SMALL_FIXTURE)} to page 1 drawn (cold)`, RUNS,
      () => openOnce(browser, surveyState, smallDocId)));
  }
  if (largeDocId) {
    await section('Survey open', () => measure('survey-open-large', 'Survey', `Open ${basename(LARGE_FIXTURE)} to page 1 drawn (cold)`, RUNS,
      () => openOnce(browser, surveyState, largeDocId)));
  }

  // Multi-user: A draws a rectangle; time until B shows it.
  if (smallDocId) await section('Multi-user', async () => {
    const contexts = [];
    try {
      const pages = [];
      for (let i = 0; i < 2; i += 1) {
        const context = await surveyContext(surveyState);
        contexts.push(context);
        const page = await context.newPage();
        await openSurveyHome(page);
        await page.locator(`[data-document-id="${smallDocId}"]`).filter({ visible: true }).first().dblclick({ timeout: STEP_TIMEOUT_MS });
        await waitInPage(page, surveyPageDrawn, null, 90_000, `page 1 of the PDF in window ${i ? 'B' : 'A'}`);
        await page.locator('[data-svg-annotation-layer="1"]').first().waitFor({ state: 'attached', timeout: STEP_TIMEOUT_MS });
        pages.push(page);
      }
      const [a, b] = pages;
      // Both windows settle into the live session before the first edit.
      await sleep(3000);
      await measure('sync', 'Survey', 'Multi-user: edit in A shows in B', SYNC_RUNS, async (i) => {
        await tool(a, 'Shapes', 'Rectangle');
        const before = await b.evaluate(annotationCount);
        // Armed before the drag, so the first frame that shows it counts.
        const seen = b.waitForFunction(
          ({ count }) => (document.querySelectorAll('[data-svg-annotation-layer="1"] [data-annotation-index]').length > count ? Date.now() : false),
          { count: before },
          { polling: 'raf', timeout: 30_000 },
        ).then((handle) => handle.jsonValue(), () => null);
        const y = 80 + i * 70;
        await dragPage(a, 1, [[60, y], [120, y + 20], [180, y + 40]]);
        const t0 = Date.now();
        await a.keyboard.press('Escape');
        const shown = await seen;
        if (!shown) {
          const drawnInA = (await a.evaluate(annotationCount)) > before;
          throw failWith(b, drawnInA ? 'B never showed the rectangle (30s)' : 'A never drew the rectangle');
        }
        return { ms: Math.max(0, shown - t0) };
      });
    } finally {
      for (const context of contexts) await context.close();
    }
  });

  // Walkthru: Home cold and warm, then the first walk opened cold.
  let firstWalk = null;
  if (suiteState) await section('Walkthru Home', () => coldAndWarm({
    id: 'walkthru-home', app: 'Walkthru', name: 'Home to walks list', state: suiteState,
    url: `${WALKTHRU}/`, predicate: walkListDrawn, what: 'the Walkthru walks list',
    check: (drawn, page) => {
      if (drawn.kind === 'signed-out') throw failWith(page, 'Walkthru shows signed out', true);
      firstWalk ||= drawn.first;
    },
  }));
  if (firstWalk) {
    await section('Walkthru open', () => measure('walkthru-open', 'Walkthru', 'Open the first walk to its first floor drawn (cold)', RUNS, async () => {
      const context = await browser.newContext({ storageState: suiteState, viewport: VIEWPORT });
      const net = trackNetwork(context);
      const page = await context.newPage();
      try {
        const t0 = Date.now();
        await page.goto(`${WALKTHRU}/walkthroughs/${encodeURIComponent(firstWalk)}`, { waitUntil: 'commit', timeout: STEP_TIMEOUT_MS });
        let drawn;
        try {
          drawn = await waitInPage(page, floorDrawn, null, 90_000, 'the first floor');
        } catch (error) {
          const screen = await page.evaluate(walkScreen).catch(() => '');
          throw failWith(page, `${error.message}${screen ? ` — ${screen}` : ''}`);
        }
        if (drawn.kind === 'empty') throw Object.assign(new Error(drawn.end), { skip: `${drawn.end}; add a floor plan to the account's first walk to time this` });
        if (drawn.end) throw failWith(page, `${drawn.end} — ${await page.evaluate(walkScreen).catch(() => '')}`);
        await sleep(2000);
        await net.settle();
        const images = net.since(t0).filter(isFloorImage).filter((entry) => entry.start <= drawn.t + 2000);
        const hosts = byHost(images, (entry) => entry.responseBytes);
        return {
          ms: drawn.t - t0,
          drawn: drawn.kind,
          imageRequests: images.length,
          imageBytes: images.reduce((sum, entry) => sum + entry.responseBytes, 0),
          imageHosts: hosts,
          note: `${drawn.kind}; ${Object.keys(hosts).join(' + ') || 'no image request'}`,
        };
      } finally {
        await context.close();
      }
    }));
  } else if (suiteState) {
    newItem('walkthru-open', 'Walkthru', 'Open the first walk to its first floor drawn (cold)').skipped ||= 'the suite account has no walks';
  }

  // Plot: navigation start to the app past its boot frame (signed in with
  // the shared .kalvoe.com sign-in).
  if (suiteState) await section('Plot', () => coldAndWarm({
    id: 'plot-ready', app: 'Plot', name: 'App ready', state: suiteState,
    url: `${PLOT}/`, predicate: plotReady, what: 'Plot',
  }));
} catch (error) {
  failure = String(error.message || error).split("\n")[0];
  if (error.page) await error.page.screenshot({ path: join(OUT_DIR, 'fail-run.png') }).catch(() => {});
} finally {
  await browser?.close();
  try {
    if (surveyUserId) {
      // What this run uploaded, plus any row of its own named file that
      // appeared after a step gave up waiting for it.
      const late = initial
        ? (await admin.from('documents').select('id, name').eq('user_id', surveyUserId)).data
          ?.filter((doc) => !initial.has(doc.id) && String(doc.name || '').includes(runId)).map((doc) => doc.id) || []
        : [];
      await deleteDocuments(surveyUserId, [...new Set([...created, ...late])]);
    }
  } catch (error) {
    failure ||= `cleanup: ${error.message}`;
  }
}

// ---------- report ----------

const kb = (bytes) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(2)} MB` : `${Math.round(bytes / 1024)} KB`);
const hostsText = (hosts) => Object.entries(hosts || {}).map(([host, bytes]) => `${host} ${kb(bytes)}`).join(', ');
const medianOf = (runs, key) => median(runs.map((run) => run[key]).filter((value) => typeof value === 'number'));

function details(item) {
  const runs = item.runs;
  if (!runs.length) return '';
  switch (item.id) {
    case 'survey-upload-small':
    case 'survey-upload-large':
      return `${kb(runs[0].fileBytes)} file; upload request ${medianOf(runs, 'uploadRequestMs') ?? '?'} ms, ${kb(medianOf(runs, 'uploadBytes') || 0)} sent to ${runs[0].hosts.join(', ') || '?'} in ${medianOf(runs, 'uploadRequests') ?? 0} request(s); ${kb(medianOf(runs, 'storedBytes') || 0)} stored`;
    case 'survey-open-small':
    case 'survey-open-large': {
      const perRun = runs.map((run) => hostsText(run.pdfHosts) || 'none').join(' / ');
      const links = runs.map((run) => (run.r2Link ? `${run.r2Link.status} in ${run.r2Link.ms} ms` : 'not asked')).join(' / ');
      return `PDF download ${medianOf(runs, 'pdfDownloadMs') ?? '?'} ms (median), ${medianOf(runs, 'pdfRequests') ?? 0} request(s); bytes by host per run: ${perRun}; R2 link: ${links}`;
    }
    case 'survey-home-cold':
    case 'survey-home-warm':
      return `${runs[0].note}${runs[0].rows ? `, ${runs[0].rows} rows` : ''}`;
    case 'walkthru-home-cold':
    case 'walkthru-home-warm':
      return `${runs[0].note}${runs[0].walks ? `, ${runs[0].walks} walks` : ''}`;
    case 'walkthru-open':
      return `${runs[0].drawn}; ${medianOf(runs, 'imageRequests')} image/PDF request(s), ${kb(medianOf(runs, 'imageBytes') || 0)}; by host per run: ${runs.map((run) => hostsText(run.imageHosts) || 'none').join(' / ')}`;
    default:
      return runs[0].note || '';
  }
}

const sha = process.env.GITHUB_SHA || '';
const report = {
  label: LABEL,
  commit: sha,
  measuredAt: new Date(started).toISOString(),
  durationMs: Date.now() - started,
  bases: { survey: SURVEY, walkthru: WALKTHRU, plot: PLOT },
  failure,
  sectionFailures,
  items: results.map((item) => ({
    id: item.id,
    app: item.app,
    name: item.name,
    n: item.runs.length,
    medianMs: item.median ?? null,
    maxMs: item.max ?? null,
    skipped: item.skipped,
    errors: item.errors,
    runs: item.runs.map(({ docId, ...run }) => run),
  })),
};

const rows = results.map((item) => {
  const problems = [item.skipped && `skipped: ${item.skipped}`, ...item.errors].filter(Boolean).join('; ');
  return `| ${item.app} | ${item.name} | ${item.runs.length} | ${item.median ?? '-'} | ${item.max ?? '-'} | ${[details(item), problems && `**${problems}**`].filter(Boolean).join(' — ').replace(/\|/g, '/')} |`;
});
const markdown = [
  `## Live speed — ${LABEL}${sha ? ` (${sha.slice(0, 7)})` : ''}`,
  '',
  `Measured ${report.measuredAt} against ${SURVEY}, ${WALKTHRU} and ${PLOT}, from ${process.env.GITHUB_ACTIONS ? "a GitHub runner" : "this machine"}, in ${Math.round(report.durationMs / 1000)} s. Times in ms; cold = a new browser context with nothing cached.`,
  failure ? `\n**The run stopped early: ${failure}**\n` : '',
  sectionFailures.length ? `\n**Not measured:** ${sectionFailures.join('; ')}\n` : '',
  '| App | What | Runs | Median ms | Max ms | Details |',
  '| --- | --- | ---: | ---: | ---: | --- |',
  ...rows,
  '',
].join('\n');

writeFileSync(join(OUT_DIR, 'live-speed.json'), `${JSON.stringify(report, null, 2)}\n`);
writeFileSync(join(OUT_DIR, 'live-speed.md'), markdown);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown);
console.log(`\n${markdown}`);

const anyError = failure || sectionFailures.length || results.some((item) => item.errors.length);
process.exit(anyError ? 1 : 0);
