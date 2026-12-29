/**
 * crashLog.js — a short, local record of every crash, for the owner to copy.
 *
 * Owner 2026-10-07: "the app keeps crashing ... I don't know if you're
 * detecting any of that". Nothing was kept. This keeps the last
 * CRASH_LOG_MAX crashes in this browser's localStorage, and Settings → Crash
 * reports shows them with a Copy button. crashReporter.js sends a scrubbed
 * copy (no breadcrumbs, no user id) to the client_errors table.
 *
 * What counts as a crash:
 *   react          the "Something went wrong" screen (ErrorBoundary)
 *   error          an uncaught error
 *   rejection      an unhandled promise rejection (network noise left out)
 *   freeze         the page did not respond for FREEZE_MS or more while on screen
 *   closed         the page vanished while on screen without closing (iOS
 *                  kills a page that uses too much memory; seen at next start)
 *   shell-reload   the phone app (Expo shell) saw the page's process die and
 *                  reloaded it (the shell's own note, merged into "closed")
 *   request        Survey's own server answered 5xx or not at all while
 *                  online (requestErrorLog.js)
 *
 * Each record: when, what (message + top of the stack), where (route without
 * query secrets), the last few things the person pressed (button names and
 * shortcut keys only, never typed text), memory figures and the build.
 */

import { readUpdateLoopTrace } from './updateLoopTrace.js';

export const CRASH_LOG_KEY = 'survey.crashReports.v1';
export const CRASH_LIVE_KEY = 'survey.crashReports.live.v1';
export const CRASH_LOG_MAX = 20;
export const BREADCRUMB_MAX = 12;
export const FREEZE_MS = 8000;
const LIVE_BEAT_MS = 4000;
// A live-session note older than this with no clean exit is a page that died.
const LIVE_DEAD_AFTER_MS = 12000;
// ...but not one from long ago (a laptop asleep for a week).
const LIVE_FORGET_AFTER_MS = 6 * 60 * 60 * 1000;
export const DEDUPE_MS = 30000;
const ROUTE_KEYS = ['mobileNav', 'nativeShell', 'tab', 'view'];

const listeners = new Set();
const state = {
  installed: false,
  sessionId: null,
  breadcrumbs: [],
  build: 'unknown',
  storage: null,
  lastBeatWrite: 0,
};

function defaultStorage() {
  try { return typeof window !== 'undefined' ? window.localStorage : null; } catch { return null; }
}
function store() { return state.storage || defaultStorage(); }

function readJson(storage, key, fallback) {
  try {
    const raw = storage?.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}
function writeJson(storage, key, value) {
  try { storage?.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}

const clip = (value, max) => {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
};

/** The top lines of a stack, without the long URLs' query strings. */
export function stackTop(stack, lines = 6) {
  if (!stack) return '';
  return String(stack)
    .split('\n')
    .slice(0, lines)
    .map((line) => line.replace(/\?[^):\s]*/g, '').trim())
    .filter(Boolean)
    .join('\n');
}

/** Pathname plus a few harmless query keys (never tokens, ids or names). */
export function safeRoute(loc = (typeof window !== 'undefined' ? window.location : null)) {
  if (!loc) return '';
  try {
    const url = new URL(loc.href);
    const kept = ROUTE_KEYS.filter((key) => url.searchParams.has(key))
      .map((key) => `${key}=${clip(url.searchParams.get(key), 20)}`);
    if (url.searchParams.has('testPdf')) kept.push('testPdf');
    return `${url.pathname}${kept.length ? `?${kept.join('&')}` : ''}`;
  } catch {
    return '';
  }
}

/** Memory figures the browser will tell us (Chromium: JS heap; all: canvases). */
export function memoryFigures(win = (typeof window !== 'undefined' ? window : null)) {
  const out = {};
  try {
    const mem = win?.performance?.memory;
    if (mem && mem.usedJSHeapSize) {
      out.jsHeapMB = Math.round(mem.usedJSHeapSize / 1048576);
      out.jsHeapLimitMB = Math.round(mem.jsHeapSizeLimit / 1048576);
    }
    if (win?.navigator?.deviceMemory) out.deviceMemoryGB = win.navigator.deviceMemory;
    const canvases = win?.document ? win.document.getElementsByTagName('canvas') : [];
    let pixels = 0;
    for (const canvas of canvases) pixels += (canvas.width || 0) * (canvas.height || 0);
    out.canvases = canvases.length;
    out.canvasMB = Math.round((pixels * 4) / 1048576);
    if (win?.document) out.domNodes = win.document.getElementsByTagName('*').length;
  } catch { /* figures are best effort */ }
  return out;
}

export function readCrashReports(storage = store()) {
  const list = readJson(storage, CRASH_LOG_KEY, []);
  return Array.isArray(list) ? list.filter((r) => r && typeof r === 'object') : [];
}

export function clearCrashReports(storage = store()) {
  try { storage?.removeItem(CRASH_LOG_KEY); } catch { /* private mode */ }
  listeners.forEach((fn) => { try { fn(null); } catch { /* listener */ } });
}

/** The account left this device: its file names are in the last button presses. */
export function forgetCrashLog(storage = store()) {
  state.breadcrumbs = [];
  clearCrashReports(storage);
  try { storage?.removeItem(CRASH_LIVE_KEY); } catch { /* storage off */ }
}

/** Subscribe to new records (the hook a later "send to us" step would use). */
export function onCrashRecorded(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Stamp records as sent (crashReporter.js) so a reload doesn't send them again. */
export function markCrashReportsSent(ids, { storage = store(), now = Date.now() } = {}) {
  const wanted = new Set(ids);
  const list = readCrashReports(storage);
  let changed = false;
  for (const record of list) {
    if (wanted.has(record.id) && !record.sentAt) {
      record.sentAt = new Date(now).toISOString();
      changed = true;
    }
  }
  if (changed) writeJson(storage, CRASH_LOG_KEY, list);
}

export function noteAction(label) {
  const text = clip(label, 48);
  if (!text) return;
  const crumbs = state.breadcrumbs;
  const t = new Date().toISOString().slice(11, 19);
  if (crumbs.length && crumbs[crumbs.length - 1].a === text) crumbs[crumbs.length - 1].n = (crumbs[crumbs.length - 1].n || 1) + 1;
  else crumbs.push({ t, a: text });
  if (crumbs.length > BREADCRUMB_MAX) crumbs.splice(0, crumbs.length - BREADCRUMB_MAX);
  // Keep the "alive" note's actions current: a page killed right after a
  // pinch should still say so.
  if (state.installed && Date.now() - state.lastBeatWrite > 800) {
    state.lastBeatWrite = Date.now();
    writeLive(store());
  }
}

/** Name the build once the release marker has loaded. */
export function setCrashLogBuild(build) {
  if (build) state.build = clip(build, 80);
}

export function recentActions() {
  return state.breadcrumbs.map((c) => `${c.t} ${c.a}${c.n > 1 ? ` x${c.n}` : ''}`);
}

/**
 * Add one crash record. Returns the record (or the earlier one it was folded
 * into: the same crash again within DEDUPE_MS only bumps its count).
 */
export function recordCrash(input = {}, { storage = store(), now = Date.now() } = {}) {
  const error = input.error;
  const message = clip(input.message || error?.message || (typeof error === 'string' ? error : '') || 'Unknown error', 300);
  const kind = input.kind || 'error';
  const list = readCrashReports(storage);
  const last = list[list.length - 1];
  if (last && last.kind === kind && last.message === message && now - Date.parse(last.at) < DEDUPE_MS) {
    last.count = (last.count || 1) + 1;
    writeJson(storage, CRASH_LOG_KEY, list);
    return last;
  }
  const record = {
    v: 1,
    id: `${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    at: new Date(now).toISOString(),
    kind,
    message,
    stack: stackTop(input.stack || error?.stack || ''),
    ...(input.componentStack ? { componentStack: stackTop(input.componentStack, 5) } : {}),
    ...(input.updateTrace ? { updateTrace: clip(input.updateTrace, 600) } : {}),
    route: input.route ?? safeRoute(),
    actions: input.actions || recentActions(),
    memory: input.memory || memoryFigures(),
    build: input.build || state.build,
    agent: clip(input.agent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : ''), 160),
    ...(input.viewport ? { viewport: input.viewport } : (typeof window !== 'undefined' ? { viewport: `${window.innerWidth}x${window.innerHeight}` } : {})),
    ...(input.detail ? { detail: input.detail } : {}),
    count: 1,
    sentAt: null,
  };
  list.push(record);
  while (list.length > CRASH_LOG_MAX) list.shift();
  if (!writeJson(storage, CRASH_LOG_KEY, list)) {
    // Storage full: keep the newest half.
    writeJson(storage, CRASH_LOG_KEY, list.slice(-Math.ceil(CRASH_LOG_MAX / 2)));
  }
  listeners.forEach((fn) => { try { fn(record); } catch { /* listener */ } });
  return record;
}

const KIND_LABEL = {
  react: 'Error screen',
  error: 'Error',
  rejection: 'Error (async)',
  freeze: 'Froze',
  closed: 'Page closed by itself',
  'shell-reload': 'Phone app reloaded the page',
  request: 'Server request failed',
};
export const crashKindLabel = (kind) => KIND_LABEL[kind] || kind;

/** Plain text for the Copy button. */
export function formatCrashReports(records) {
  if (!records?.length) return 'No crash reports.';
  return records.slice().reverse().map((r, i) => {
    const mem = r.memory || {};
    const memLine = [
      mem.jsHeapMB != null ? `JS heap ${mem.jsHeapMB}/${mem.jsHeapLimitMB} MB` : null,
      mem.canvasMB != null ? `canvases ${mem.canvases} (${mem.canvasMB} MB)` : null,
      mem.domNodes != null ? `${mem.domNodes} DOM nodes` : null,
      mem.deviceMemoryGB ? `device ${mem.deviceMemoryGB} GB` : null,
    ].filter(Boolean).join(', ');
    return [
      `#${i + 1} ${r.at} ${crashKindLabel(r.kind)}${r.count > 1 ? ` (x${r.count})` : ''}`,
      `What: ${r.message}`,
      r.stack ? `Stack:\n  ${r.stack.split('\n').join('\n  ')}` : null,
      r.componentStack ? `Component:\n  ${r.componentStack.split('\n').join('\n  ')}` : null,
      r.updateTrace ? `Updating: ${r.updateTrace}` : null,
      `Where: ${r.route || '-'}  Build: ${r.build || '-'}  Screen: ${r.viewport || '-'}`,
      memLine ? `Memory: ${memLine}` : null,
      r.actions?.length ? `Last actions: ${r.actions.join(' | ')}` : null,
      r.detail ? `Detail: ${JSON.stringify(r.detail).slice(0, 400)}` : null,
      `Browser: ${r.agent || '-'}`,
    ].filter(Boolean).join('\n');
  }).join('\n\n');
}

// ---------------------------------------------------------------- live notes
// Each open page keeps a small "I am alive" note. A page that closes
// normally removes it; one that iOS killed leaves it behind, and the next
// start records it as a crash with the actions it had noted.

function writeLive(storage, extra = {}) {
  if (!state.sessionId) return;
  const live = readJson(storage, CRASH_LIVE_KEY, {});
  const map = live && typeof live === 'object' && !Array.isArray(live) ? live : {};
  map[state.sessionId] = {
    beat: Date.now(),
    visible: typeof document === 'undefined' ? true : document.visibilityState !== 'hidden',
    route: safeRoute(),
    actions: recentActions(),
    memory: memoryFigures(),
    build: state.build,
    viewport: typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : undefined,
    ...extra,
  };
  writeJson(storage, CRASH_LIVE_KEY, map);
}

function removeLive(storage) {
  const map = readJson(storage, CRASH_LIVE_KEY, {});
  if (map && typeof map === 'object' && state.sessionId in map) {
    delete map[state.sessionId];
    writeJson(storage, CRASH_LIVE_KEY, map);
  }
}

/** Turn notes left by pages that died into crash records. Returns how many. */
export function collectDeadSessions({ storage = store(), now = Date.now(), selfId = state.sessionId } = {}) {
  const map = readJson(storage, CRASH_LIVE_KEY, {});
  if (!map || typeof map !== 'object' || Array.isArray(map)) return 0;
  let found = 0;
  let changed = false;
  for (const [id, note] of Object.entries(map)) {
    if (id === selfId) continue;
    const age = now - Number(note?.beat || 0);
    if (age < LIVE_DEAD_AFTER_MS) continue; // another tab, still alive
    delete map[id];
    changed = true;
    // Hidden when it died: the system tidying up a page in the background,
    // not a crash in front of the person.
    if (age > LIVE_FORGET_AFTER_MS || note?.visible === false) continue;
    recordCrash({
      kind: 'closed',
      message: 'The page closed by itself while in use (most likely it ran out of memory).',
      route: note.route,
      actions: Array.isArray(note.actions) ? note.actions : [],
      memory: note.memory || {},
      build: note.build,
      viewport: note.viewport || '-',
      detail: { lastSeen: new Date(Number(note.beat)).toISOString() },
    }, { storage, now });
    found += 1;
  }
  if (changed) writeJson(storage, CRASH_LIVE_KEY, map);
  return found;
}

/** The phone app's own note that it reloaded a page whose process died. */
export function recordShellNote(detail, { storage = store(), now = Date.now() } = {}) {
  if (!detail || typeof detail !== 'object') return null;
  const list = readCrashReports(storage);
  // The same death was already found from the page's own note: add to it.
  for (let i = list.length - 1; i >= 0 && i >= list.length - 3; i -= 1) {
    const r = list[i];
    if (r.kind === 'closed' && now - Date.parse(r.at) < 120000 && !r.shell) {
      r.shell = { source: clip(detail.source, 40), at: detail.at || null, recoveries: detail.recoveriesInLastMinute ?? null };
      writeJson(storage, CRASH_LOG_KEY, list);
      return r;
    }
  }
  return recordCrash({
    kind: 'shell-reload',
    message: 'The phone app saw the page stop and reloaded it (most likely out of memory).',
    route: typeof detail.url === 'string' ? safeRoute({ href: detail.url }) : undefined,
    actions: [],
    memory: {},
    detail: { source: clip(detail.source, 40), at: detail.at || null, recoveries: detail.recoveriesInLastMinute ?? null },
  }, { storage, now });
}

// Browser notices that arrive as window 'error' events but are not crashes.
// "ResizeObserver loop completed with undelivered notifications" means one
// resize callback changed layout and the browser finished the rest next
// frame; nothing broke. It was most of the daily crash summary (issue #1053).
const BROWSER_NOTICE = /^ResizeObserver loop (completed with undelivered notifications|limit exceeded)/i;
export const isBrowserNotice = (message) => BROWSER_NOTICE.test(String(message || ''));

const NETWORK_NOISE = /Failed to fetch|NetworkError|Load failed|AbortError|aborted|ERR_|timeout|timed out|offline|Network request failed|ResizeObserver loop|cancelled|canceled|RenderingCancelled/i;

function labelForTarget(target) {
  const el = target?.closest?.('button, [role="button"], [role="tab"], [role="menuitem"], [role="option"], a, input[type="checkbox"], select');
  if (!el) return null;
  const label = el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || el.tagName;
  return clip(label, 40);
}

// A freeze is the page's own thread stuck. A page the device PAUSED (laptop
// asleep with the page open, the iPhone app behind a native sheet or the lock
// screen) misses its timers just the same, and the freeze watch reported
// those as freezes (issue #1053: iPhone "freezes" of 9.0-9.5 s again and
// again, a desktop one of 117.5 s). A second timer on its own thread tells
// them apart: it keeps ticking while the page's thread is stuck, and stops
// with it when the whole page is paused.
const HEARTBEAT_MS = 1000;
const HEARTBEAT_KEEP = 400;
const HEARTBEAT_WORKER = `setInterval(function () { postMessage(Date.now()); }, ${HEARTBEAT_MS});`;

/**
 * 'frozen' (the background timer kept ticking across [from, to]: the page's
 * own thread was stuck), 'paused' (it missed a stretch too: the device paused
 * the page) or 'unknown' (no background timer).
 */
export function classifyPageGap(ticks, from, to, { freezeMs = FREEZE_MS } = {}) {
  if (!Array.isArray(ticks) || !ticks.length || !(ticks[0] < to)) return 'unknown';
  let prev = Math.max(from, ticks.filter((t) => t <= from).pop() ?? from);
  let longest = 0;
  for (const t of ticks) {
    if (t <= from || t >= to) continue;
    longest = Math.max(longest, t - prev);
    prev = t;
  }
  longest = Math.max(longest, to - prev);
  return longest >= freezeMs / 2 ? 'paused' : 'frozen';
}

/**
 * What ran during a freeze, from the browser's long animation frame timings
 * (Chromium only): the longest frame overlapping [from, to] (epoch ms) and its
 * longest scripts, as "file:line fn" without the address or query.
 */
export function describeLongFrames(entries, from, to, origin = 0) {
  let worst = null;
  for (const e of entries || []) {
    const start = origin + e.startTime;
    if (start + e.duration < from - 1000 || start > to + 1000) continue;
    if (!worst || e.duration > worst.duration) worst = e;
  }
  if (!worst) return '';
  const scripts = [...(worst.scripts || [])].sort((a, b) => b.duration - a.duration).slice(0, 3).map((sc) => {
    const file = String(sc.sourceURL || '').split(/[?#]/)[0].split('/').pop() || '?';
    const fn = sc.sourceFunctionName || sc.invoker || sc.invokerType || '?';
    const at = sc.sourceCharPosition >= 0 ? `@${sc.sourceCharPosition}` : '';
    return `${Math.round(sc.duration)} ms ${clip(fn, 60)} (${clip(file, 60)}${at})`;
  });
  const rest = Math.round(worst.duration - (worst.scripts || []).reduce((sum, sc) => sum + (sc.duration || 0), 0));
  return [`long frame ${Math.round(worst.duration)} ms`, ...scripts, rest > 0 ? `${rest} ms outside scripts (style, layout, paint)` : null].filter(Boolean).join('\n');
}

function startHeartbeat() {
  const ticks = [];
  try {
    if (typeof Worker !== 'function' || typeof Blob !== 'function' || typeof URL?.createObjectURL !== 'function') return ticks;
    const url = URL.createObjectURL(new Blob([HEARTBEAT_WORKER], { type: 'text/javascript' }));
    const worker = new Worker(url);
    worker.onmessage = (event) => {
      ticks.push(Number(event.data));
      if (ticks.length > HEARTBEAT_KEEP) ticks.splice(0, ticks.length - HEARTBEAT_KEEP);
    };
    worker.onerror = () => { ticks.length = 0; };
  } catch { /* no workers here: every gap counts as a freeze, as before */ }
  return ticks;
}

function watchLongFrames() {
  const frames = [];
  try {
    if (!PerformanceObserver.supportedEntryTypes?.includes('long-animation-frame')) return frames;
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        if (e.duration < 1000) continue;
        frames.push({ startTime: e.startTime, duration: e.duration, scripts: (e.scripts || []).map((sc) => ({ duration: sc.duration, sourceURL: sc.sourceURL, sourceFunctionName: sc.sourceFunctionName, sourceCharPosition: sc.sourceCharPosition, invoker: sc.invoker, invokerType: sc.invokerType })) });
        if (frames.length > 10) frames.shift();
      }
    }).observe({ type: 'long-animation-frame', buffered: true });
  } catch { /* not this browser */ }
  return frames;
}

/**
 * Install once, as early as possible (main.jsx). `build` names the build.
 */
export function installCrashLog({ build = 'unknown', storage = null } = {}) {
  if (state.installed || typeof window === 'undefined') return;
  state.installed = true;
  state.build = build;
  state.storage = storage;
  state.sessionId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const s = () => store();

  try { collectDeadSessions({ storage: s() }); } catch { /* best effort */ }
  writeLive(s());

  window.addEventListener('error', (event) => {
    if (!(event instanceof ErrorEvent)) return; // a failed image / script load
    if (!event.error && /^Script error\.?$/.test(event.message || '')) return;
    if (isBrowserNotice(event.message)) return;
    // An update loop thrown outside React's own phases (a frame or timer
    // callback asking for the 51st update) lands here, not on the error
    // screen: it gets the same note (KAL-954).
    const trace = loopTraceFor(event.error || event.message);
    recordCrash({ kind: 'error', error: event.error, message: event.message, ...(trace ? { updateTrace: trace } : {}) });
  });
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    const message = reason?.message || (typeof reason === 'string' ? reason : '');
    if (!message || NETWORK_NOISE.test(message) || NETWORK_NOISE.test(reason?.name || '')) return;
    recordCrash({ kind: 'rejection', error: reason instanceof Error ? reason : null, message, stack: reason?.stack });
  });

  // What the person pressed (labels only; never what they typed).
  document.addEventListener('pointerdown', (event) => {
    const label = labelForTarget(event.target);
    if (label) noteAction(label);
    else if (event.target?.closest?.('.survey-pdfjs-page-div')) noteAction(event.pointerType === 'touch' ? 'touch on page' : 'press on page');
  }, { capture: true, passive: true });
  document.addEventListener('keydown', (event) => {
    if (!(event.ctrlKey || event.metaKey || event.altKey) && !['Escape', 'Delete', 'Backspace', 'Enter'].includes(event.key)) return;
    if (['Backspace', 'Enter'].includes(event.key) && event.target?.closest?.('input, textarea, [contenteditable="true"]')) return;
    const combo = `${event.ctrlKey ? 'Ctrl+' : ''}${event.metaKey ? 'Cmd+' : ''}${event.altKey ? 'Alt+' : ''}${event.shiftKey ? 'Shift+' : ''}${event.key.length === 1 ? event.key.toUpperCase() : event.key}`;
    noteAction(`key ${combo}`);
  }, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => {
    noteAction(document.visibilityState === 'hidden' ? 'app hidden' : 'app shown');
    writeLive(s());
  });
  window.addEventListener('pagehide', () => removeLive(s()));
  window.addEventListener('pageshow', (event) => { if (event.persisted) writeLive(s()); });

  // Freeze watch + "alive" note.
  const heartbeat = startHeartbeat();
  const longFrames = watchLongFrames();
  let last = Date.now();
  let lastVisible = document.visibilityState !== 'hidden';
  let lastHref = '';
  window.setInterval(() => {
    const now = Date.now();
    const visible = document.visibilityState !== 'hidden';
    const gap = now - last;
    if (gap >= FREEZE_MS && visible && lastVisible) {
      const from = last;
      const seconds = (gap / 1000).toFixed(1);
      // The background timer's ticks from the stuck stretch arrive once the
      // page runs again: decide a moment later.
      window.setTimeout(() => {
        if (classifyPageGap(heartbeat, from, now) === 'paused') { noteAction(`page paused ${seconds} s`); return; }
        const stack = describeLongFrames(longFrames, from, now, performance.timeOrigin || 0);
        recordCrash({ kind: 'freeze', message: `The page did not respond for ${seconds} s.`, ...(stack ? { stack } : {}) });
      }, 2 * HEARTBEAT_MS + 500);
    }
    last = now;
    lastVisible = visible;
    // Tell the phone app where the page is, so a reload after a crash comes
    // back to the same place (mobile-expo/App.tsx).
    if (window.location.href !== lastHref) {
      lastHref = window.location.href;
      try {
        window.ReactNativeWebView?.postMessage?.(JSON.stringify({ type: 'survey:location', url: lastHref }));
      } catch { /* not in the phone app */ }
    }
    if (now - state.lastBeatWrite >= LIVE_BEAT_MS) {
      state.lastBeatWrite = now;
      writeLive(s());
    }
  }, 1000);

  // The phone app's note (mobile-expo/App.tsx), queued or live.
  const takeShellNotes = () => {
    const queued = Array.isArray(window.__surveyNativeCrashNotes) ? window.__surveyNativeCrashNotes.splice(0) : [];
    queued.forEach((note) => recordShellNote(note, { storage: s() }));
  };
  // The shell queues its notes on window.__surveyNativeCrashNotes and then
  // fires this event (an event with a detail is taken too).
  window.addEventListener('survey-native-crash-note', (event) => {
    if (event.detail && typeof event.detail === 'object') recordShellNote(event.detail, { storage: s() });
    takeShellNotes();
  });
  takeShellNotes();
}

const UPDATE_LOOP = /Maximum update depth|error #185\b/;

/**
 * For the ErrorBoundary. A render loop (#185) also notes which components
 * still had updates waiting at the loop's height (updateLoopTrace.js): the
 * crash's own stacks name whichever update was the last straw (KAL-954).
 */
export function loopTraceFor(error, updateTrace = readUpdateLoopTrace) {
  try {
    return UPDATE_LOOP.test(String(error?.message || error || '')) ? updateTrace() : null;
  } catch {
    return null;
  }
}

export function recordReactCrash(error, componentStack, { updateTrace = readUpdateLoopTrace } = {}) {
  const trace = loopTraceFor(error, updateTrace);
  return recordCrash({ kind: 'react', error, componentStack, ...(trace ? { updateTrace: trace } : {}) });
}

// Test seam.
export function __resetCrashLogForTests() {
  state.installed = false;
  state.sessionId = null;
  state.breadcrumbs = [];
  state.storage = null;
  listeners.clear();
}
