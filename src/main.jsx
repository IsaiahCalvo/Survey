// src/main.jsx
// First, before anything loads react-dom (KAL-954: Nightly's update-loop trace).
import './utils/updateLoopTraceBoot';
import './leaveOutRefusedStores.js';
import './keepTranslatedPageWhole.js';
import './agreeOnKeys.js';
import './utils/randomUUIDPolyfill';
import './utils/blobArrayBuffer';
import './utils/readableStreamAsyncIterator';
import { sanitizeConsoleLogText, shouldCaptureConsoleLine } from './utils/consoleLogFilter';
import { installSurveyAnalytics, readUsageStatsOff } from './utils/surveyAnalytics';
import { installCrashLog, setCrashLogBuild } from './utils/crashLog';
import { agentLinkResumeUrl } from './home/agentLinkPending';
import { installNativeDownloadShim } from './mobile/nativeDownloadShim';
import { installNativeDeepLinks } from './mobile/nativeDeepLinks';
import { isTeamsTab, startTeamsTab } from './teams/teamsHost';
import { readTeamsMicrosoftPopup, runTeamsMicrosoftPopup } from './teams/teamsMicrosoftAuth';
import { installDialogDragGuard } from './utils/dialogDragGuard';
import { installSuiteLook } from './suiteLook';
import { installPhoneAppearance } from './mobile/phoneAppearance.js';
import { moveToNewAddressIfSafe } from './utils/addressMove';
import { EXPIRED_EMAIL_LINK_PATH, expiredEmailLinkIn } from './components/authFlow';
import { isFetchingAhead } from './utils/fetchAhead.js';
import { newerBuildIsOut } from './utils/newerBuild.js';
import { isKnownAppPath } from './utils/knownAppPath.js';
import { cleanEveryPaste } from './utils/pastedText.js';
import { endLostDrags } from './utils/lostRelease.js';

// KAL-899: a web visit to surveytool.app moves to survey.kalvoe.com when
// nothing would be stranded here. Settles at once on every other address.
const addressMove = moveToNewAddressIfSafe().catch(() => false);

// The suite look (dark grey and gold; Nightly flag 'one-look'):
// set before anything renders, so no screen shows the old colours first.
installSuiteLook();
installPhoneAppearance();

// The number font comes from Google. It is asked for here, not by a stylesheet
// link in index.html: that link holds the first paint and every script until
// Google answers, so on a Wi-Fi with no internet the app was blank for 45 s.
if (typeof document !== 'undefined') {
  const numberFont = document.createElement('link');
  numberFont.rel = 'stylesheet';
  numberFont.href = 'https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;700&display=swap';
  document.head.append(numberFont);
}

installSurveyAnalytics();
// A drag whose release the browser never heard ends where it was.
endLostDrags();
// Pasted words come in without the signs nobody sees.
cleanEveryPaste();
// A text drag that ends outside a dialog must not close it.
installDialogDragGuard();
// Exports in the iOS/Android app go to the share sheet (no-op elsewhere).
installNativeDownloadShim();
// Tapped Survey links open in the app (no-op elsewhere).
installNativeDeepLinks();
// Survey as a Microsoft Teams tab: tell Teams the page is ready (only at
// /teams inside Teams; the Teams library is never loaded anywhere else).
if (isTeamsTab()) startTeamsTab();
// WebMCP agent tools: loaded only in browsers that offer them.
if (typeof window !== 'undefined' && (
  typeof window.navigator?.modelContext?.registerTool === 'function'
  || typeof window.document?.modelContext?.registerTool === 'function'
)) {
  Promise.all([
    import('./agent/webmcp'),
    import('./supabaseClient'),
    import('./hooks/useSubscriptionLimits'),
  ]).then(([{ installWebMcp }, { supabase }, { TIER_LIMITS }]) => {
    if (supabase) installWebMcp(window, { supabase, tierLimits: TIER_LIMITS });
  }).catch((err) => console.warn('[webmcp] not started', err));
}
// Feature flags (src/featureFlags.js): save this person's server answers for
// the next load, and again whenever they sign in or out. Features read their
// flag once at load, so the first answer is also what the very first load
// waits for (see waitForFirstFlags).
let firstFlagsAnswer = Promise.resolve();
if (typeof window !== 'undefined') {
  firstFlagsAnswer = Promise.all([import('./featureFlags'), import('./supabaseClient')])
    .then(([{ refreshFeatureFlags, releaseChannel }, { supabase }]) => {
      // So nobody mistakes Survey Nightly for the real app.
      if (releaseChannel() === 'nightly') {
        import('./nightlyBrand').then(({ applyNightlyBrand }) => applyNightlyBrand()).catch(() => {});
        if (supabase) import('./nightlyGate').then(({ installNightlyGate }) => installNightlyGate(supabase)).catch(() => {});
      }
      if (!supabase) return;
      const refresh = () => refreshFeatureFlags(supabase).catch(() => {});
      supabase.auth?.onAuthStateChange?.((event) => {
        if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') refresh();
      });
      return refresh();
    })
    .catch((err) => console.warn('[flags] not loaded', err))
    // A brand-new browser has no saved flags when the look is put on at the
    // top of this file, so it is put on again once the server's first answer
    // is in (wave 1 recheck: one-look was on in the code but not on the page).
    // The first render waits on this chain (waitForFirstFlags).
    .then(() => installSuiteLook());
}
// Crash reports (Settings -> Crash reports): the full record stays on this device...
installCrashLog({
  build: [
    typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'unknown',
    typeof __BUILD_STAMP__ !== 'undefined' && __BUILD_STAMP__ ? __BUILD_STAMP__ : null,
  ].filter(Boolean).join(' '),
});
// ...and a scrubbed copy goes to the client_errors table (src/utils/crashReporter.js).
if (typeof window !== 'undefined') {
  Promise.all([import('./utils/crashReporter'), import('./supabaseClient')])
    .then(([{ installCrashReporter }, { supabase }]) => installCrashReporter(supabase, { maySend: () => !readUsageStatsOff() }))
    .catch(() => {});
  // Failed requests to Survey's own servers count as crashes too.
  import('./utils/requestErrorLog')
    .then(({ installRequestErrorLog }) => installRequestErrorLog({ supabaseUrl: import.meta.env.VITE_SUPABASE_URL }))
    .catch(() => {});
}

// Stale-deploy recovery: when a lazy-loaded code chunk fails to load (usually a
// new version deployed while this tab was open, so the old hashed chunk is
// gone — e.g. clicking a PDF and the viewer chunk 404s), reload once to fetch
// the current version instead of showing a broken screen. Guarded against
// reload loops (won't re-reload within 20s of the last recovery).
if (typeof window !== 'undefined') {
  const RELOAD_KEY = '__vite_preload_reloaded_at';
  window.addEventListener('vite:preloadError', () => {
    try {
      // 2026-10-07 (phone loading): offline, a reload cannot fetch anything
      // either - it only swapped the app for the browser's "No internet" page.
      // Let the import fail quietly; the viewer's own retry line reloads once
      // the connection is back.
      if (window.navigator?.onLine === false) return;
      // Code nobody asked for yet: nothing on screen is broken (KAL-1052).
      if (isFetchingAhead()) return;
      const last = Number(window.sessionStorage.getItem(RELOAD_KEY) || 0);
      if (!Number.isFinite(last) || Date.now() - last > 20000) {
        window.sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
        // KAL-977, KAL-1052: a weak connection fails the same way, and a
        // reload then left a blank page or took what was being typed. Reload
        // only when a newer version really is out.
        newerBuildIsOut().then((ok) => {
          if (ok) window.location.reload();
          else window.sessionStorage.removeItem(RELOAD_KEY);
        }).catch(() => {});
      }
    } catch (_e) { /* never let recovery logic itself break boot */ }
  });
}

// Console log capture — stores all console output for "Save Log" button
// Writes to /Users/isaiahcalvo/Desktop/Survey-BetaSafeS2/1.log
(() => {
  const MAX_LINES = 1200;
  const MAX_LINE_CHARS = 4000;
  const SESSION_KEY = '__consoleLogBuffer';
  const buffer = [];

  // REHYDRATE across reloads (2026-06-03): the buffer lives at module-init level,
  // so any full page reload (engine toggle, signOut, YDoc failure-banner action,
  // ErrorBoundary, a chunk-load failure during a heavy PDF open, etc.) re-evaluates
  // this IIFE with an EMPTY buffer and silently wipes the timeline. To keep ONE
  // continuous log spanning launch → open → reloads → Cmd+Shift+L capture, we
  // persist the ring to sessionStorage (survives reload within the same tab,
  // auto-clears on app quit) and restore it here BEFORE installing the patched
  // console. A visible PAGE RELOAD marker is appended so reloads show up in the
  // timeline rather than silently truncating it. Everything is try/catch'd and
  // dependency-free so logging can never break.
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY);
    if (raw) {
      const restored = JSON.parse(raw);
      if (Array.isArray(restored)) {
        for (const line of restored) {
          if (typeof line === 'string') buffer.push(line);
        }
        // Trim from the front if a prior session left more than the cap.
        while (buffer.length > MAX_LINES) buffer.shift();
        buffer.push(`=== PAGE RELOAD (navigation) @ ${new Date().toISOString()} ===`);
        if (buffer.length > MAX_LINES) buffer.shift();
      }
    }
  } catch (_e) { /* never break logging on rehydrate failure */ }

  window.__consoleLogBuffer = buffer;

  // Throttled persist so a burst of log lines doesn't stringify the ring on every
  // push. Always flush on pagehide/beforeunload so the last lines survive a reload.
  let persistTimer = null;
  const persistNow = () => {
    persistTimer = null;
    try { window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(buffer)); } catch (_e) { /* swallow */ }
  };
  const schedulePersist = () => {
    if (persistTimer != null) return;
    try { persistTimer = setTimeout(persistNow, 500); } catch (_e) { persistNow(); }
  };
  try {
    window.addEventListener('pagehide', persistNow, true);
    window.addEventListener('beforeunload', persistNow, true);
  } catch (_e) { /* swallow */ }

  const _log = console.log;
  const _warn = console.warn;
  const _error = console.error;
  const capture = (prefix, origFn, args) => {
    const rawLine = prefix + args.map((a) => {
      try {
        if (a instanceof Error) {
          return JSON.stringify({
            name: a.name || null,
            message: a.message || String(a),
            stack: a.stack || null,
            cause: a.cause instanceof Error
              ? {
                  name: a.cause.name || null,
                  message: a.cause.message || String(a.cause),
                  stack: a.cause.stack || null,
                }
              : a.cause || null,
          });
        }
        return typeof a === 'object' ? JSON.stringify(a) : String(a);
      } catch (_err) {
        return '[unserializable console argument]';
      }
    }).join(' ');
    if (!shouldCaptureConsoleLine(rawLine, window)) {
      origFn.apply(console, args);
      return;
    }
    const line = rawLine.length > MAX_LINE_CHARS
      ? `${rawLine.slice(0, MAX_LINE_CHARS)}… [truncated ${rawLine.length - MAX_LINE_CHARS} chars]`
      : rawLine;
    buffer.push(line);
    if (buffer.length > MAX_LINES) buffer.shift();
    schedulePersist();
    origFn.apply(console, args);
  };
  console.log = (...args) => capture('', _log, args);
  console.warn = (...args) => capture('console.warn @ ', _warn, args);
  console.error = (...args) => capture('console.error @ ', _error, args);
})();

// Build identity belongs in console/save logs, never in product chrome. This
// runs before route selection so desktop, web, Expo, Capacitor, and dev-only
// harness routes all report the exact build they loaded.
(() => {
  const version = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'unknown';
  const devStamp = typeof __BUILD_STAMP__ !== 'undefined' ? __BUILD_STAMP__ : '';
  if (devStamp) {
    console.log('[Survey build]', { version, runtime: 'dev-server', build: devStamp });
    return;
  }

  const releaseUrl = new URL('release.json', document.baseURI).href;
  fetch(releaseUrl, { cache: 'no-store' })
    .then((response) => (response.ok ? response.json() : Promise.reject(new Error(`HTTP ${response.status}`))))
    .then((release) => {
      console.log('[Survey build]', { version, runtime: 'release', ...release });
      setCrashLogBuild([version, release?.commit || release?.sha || release?.build || release?.marker].filter(Boolean).join(' '));
    })
    .catch((error) => console.log('[Survey build]', { version, runtime: 'release', marker: 'unavailable', error: error.message }));
})();

// BULLETPROOF Cmd+Shift+L (2026-05-03) — capture-phase, install-once,
// outside-React keydown handler. Lives at module-init level so it survives
// any React crash, error-boundary fallback, route change, or unmount of
// the in-App subscriber. Capture phase + dual window/document attachment
// guarantees no child stopPropagation can swallow it. Every step is
// individually try/catch'd so a downstream failure (no electron bridge,
// missing network logger, GitHub push throws, etc.) never prevents the
// next step from running. The user requirement is "Cmd+Shift+L should
// always just be a natural hotkey to save the logs, both locally and to
// GitHub — no matter what state the app is in." This is the contract.
(() => {
  const handler = (event) => {
    try {
      const key = event.key || '';
      const isShortcut = (event.metaKey || event.ctrlKey)
        && event.shiftKey
        && (key === 'L' || key === 'l' || event.code === 'KeyL');
      if (!isShortcut) return;
      try { event.preventDefault(); } catch (_e) { /* swallow */ }
      try { event.stopPropagation(); } catch (_e) { /* swallow */ }

      const buf = (typeof window !== 'undefined') ? window.__consoleLogBuffer : null;
	      const rawConsoleText = Array.isArray(buf) && buf.length > 0
	        ? buf.join('\n')
	        : '(no console output captured)';
	      const builtConsoleText = typeof window.__buildSaveLogConsoleText === 'function'
	        ? window.__buildSaveLogConsoleText(rawConsoleText)
	        : rawConsoleText;
	      const consoleText = sanitizeConsoleLogText(builtConsoleText, window);

      let networkSnapshot = null;
      try {
        if (typeof window !== 'undefined' && typeof window.__networkLogSnapshot === 'function') {
          networkSnapshot = window.__networkLogSnapshot();
        }
      } catch (netErr) {
        try { console.warn('[SaveLog] bulletproof: network snapshot failed', netErr?.message || netErr); } catch (_e) { /* swallow */ }
      }

      let overlayPerformance = null;
      let overlayRecorderStatus = null;
      let trackpadInteractionDebug = null;
      let trackpadInteractionDebugDump = null;
      let trackpadInteractionExtraFiles = [];
      try {
        if (typeof window !== 'undefined' && typeof window.pdfOverlayRecorder?.summary === 'function') {
          overlayPerformance = window.pdfOverlayRecorder.summary();
        }
        if (typeof window !== 'undefined' && typeof window.pdfOverlayRecorder?.status === 'function') {
          overlayRecorderStatus = window.pdfOverlayRecorder.status();
        }
      } catch (perfErr) {
        try { console.warn('[SaveLog] bulletproof: overlay performance snapshot failed', perfErr?.message || perfErr); } catch (_e) { /* swallow */ }
      }
      try {
        if (typeof window !== 'undefined' && typeof window.__trackpadZoomDebug?.dump === 'function') {
          const dump = window.__trackpadZoomDebug.dump();
          trackpadInteractionDebugDump = dump || null;
          trackpadInteractionDebug = dump?.summary || null;
          const lines = [];
          lines.push(`# Trackpad Interaction Debug - ${dump?.metadata?.capturedAt || new Date().toISOString()}`);
          lines.push(`events=${dump?.summary?.eventCount ?? 0}`);
          lines.push(`sessions=${dump?.summary?.sessionCount ?? 0}`);
          lines.push(`rawWheel=${dump?.summary?.totals?.rawWheel ?? 0}`);
          lines.push(`rawZoomWheel=${dump?.summary?.totals?.rawZoomWheel ?? 0}`);
          lines.push(`rawScrollWheel=${dump?.summary?.totals?.rawScrollWheel ?? 0}`);
          lines.push(`processedZoom=${dump?.summary?.totals?.processedZoom ?? 0}`);
          lines.push(`skippedZoom=${dump?.summary?.totals?.skippedZoom ?? 0}`);
          lines.push(`processedScroll=${dump?.summary?.totals?.processedScroll ?? 0}`);
          lines.push(`nativeScroll=${dump?.summary?.totals?.nativeScroll ?? 0}`);
          lines.push(`pointerPanMoves=${dump?.summary?.totals?.pointerPanMoves ?? 0}`);
          lines.push(`zoomAvgLatencyMs=${dump?.summary?.zoomAvgLatencyMs ?? 'n/a'}`);
          lines.push(`zoomMaxLatencyMs=${dump?.summary?.zoomMaxLatencyMs ?? 'n/a'}`);
          lines.push(`zoomAvgRequestedDeltaPct=${dump?.summary?.zoomAvgRequestedDeltaPct ?? 'n/a'}`);
          lines.push(`zoomAvgActualDeltaPct=${dump?.summary?.zoomAvgActualDeltaPct ?? 'n/a'}`);
          lines.push(`scrollAvgLatencyMs=${dump?.summary?.scrollAvgLatencyMs ?? 'n/a'}`);
          lines.push(`scrollMaxLatencyMs=${dump?.summary?.scrollMaxLatencyMs ?? 'n/a'}`);
          lines.push('');
          lines.push('## Recent sessions');
          (dump?.summary?.recentSessions || []).forEach((session) => {
            lines.push(`- #${session.id} ${session.family}/${session.direction || 'unknown'} events=${session.eventCount} raw=${session.rawWheelCount} processed=${session.processedCount} ignored=${session.ignoredCount} zoomReq=${session.zoomRequestedAbs ?? 0} zoomActual=${session.zoomActualAbs ?? 0} maxLatency=${session.maxLatencyMs ?? 0}ms`);
          });
          trackpadInteractionExtraFiles = [
            { name: 'trackpad-interaction-debug.json', content: JSON.stringify(dump, null, 2) },
            { name: 'trackpad-interaction-summary.txt', content: lines.join('\n') },
          ];
        } else if (typeof document !== 'undefined') {
          trackpadInteractionDebug = {
            markerOnly: true,
            enabled: document.documentElement?.dataset?.trackpadDebugEnabled || null,
            eventCount: Number(document.documentElement?.dataset?.trackpadDebugEvents || 0),
            sessionCount: Number(document.documentElement?.dataset?.trackpadDebugSessions || 0),
            lastType: document.documentElement?.dataset?.trackpadDebugLastType || null,
            lastFamily: document.documentElement?.dataset?.trackpadDebugLastFamily || null,
          };
          trackpadInteractionDebugDump = { summary: trackpadInteractionDebug };
        }
      } catch (trackpadErr) {
        try { console.warn('[SaveLog] bulletproof: trackpad interaction snapshot failed', trackpadErr?.message || trackpadErr); } catch (_e) { /* swallow */ }
      }

      // Local dated snapshot (Electron). The user can grab this folder
      // even if every other path fails.
      try {
        const api = (typeof window !== 'undefined') ? window.electronAPI : null;
        if (api && typeof api.saveLogSnapshot === 'function') {
          // 2026-06-04 — Prefer the continuous main-process console log when
          // available. The Electron main process captures EVERY renderer console
          // message from launch through every reload/realm, so it has the full
          // timeline even when the in-page buffer (`buf`) has been reset by a
          // navigation (engine toggle, sign-out, PDF-open chunk re-eval). We
          // resolve it asynchronously, then fall back to the in-page buffer text
          // (`consoleText`, already built above) if main has nothing. The keydown
          // handler stays synchronous; this just defers the disk write by one
          // microtask. Everything is try/catch'd so logging can never break.
          const readMainLog = () => {
            try {
              if (typeof api.readContinuousLog === 'function') {
                return api.readContinuousLog().catch(() => null);
              }
            } catch (_e) { /* swallow */ }
            return Promise.resolve(null);
          };
          readMainLog().then((mainRes) => {
            let finalConsoleText = consoleText;
            let finalLineCount = Array.isArray(buf) ? buf.length : 0;
            try {
              const mainText = (mainRes && mainRes.ok && typeof mainRes.text === 'string') ? mainRes.text : '';
              if (mainText && mainText.length) {
                const builtMain = typeof window.__buildSaveLogConsoleText === 'function'
                  ? window.__buildSaveLogConsoleText(mainText)
                  : mainText;
                finalConsoleText = sanitizeConsoleLogText(builtMain, window);
                finalLineCount = finalConsoleText
                  ? finalConsoleText.split('\n').filter((l) => l.length > 0).length
                  : 0;
              }
            } catch (_e) { /* fall back to the in-page buffer text */ }
            return api.saveLogSnapshot({
            consoleText: finalConsoleText,
            network: networkSnapshot,
            extraFiles: trackpadInteractionExtraFiles,
            summary: {
              triggeredBy: 'cmd-shift-l-bulletproof',
              userAgent: (typeof navigator !== 'undefined' ? navigator.userAgent : null),
              screen: (typeof window !== 'undefined') ? { w: window.innerWidth, h: window.innerHeight } : null,
              consoleLineCount: finalLineCount,
              consoleSource: (finalConsoleText !== consoleText) ? 'main-process-continuous' : 'in-page-buffer',
              url: (typeof window !== 'undefined' && window.location) ? window.location.href : null,
              overlayPerformance,
              overlayRecorderStatus,
              trackpadInteractionDebug,
              trackpadInteractionDebugDump,
            },
          });
          }).then((res) => {
            try {
              if (res?.ok) {
                if (typeof api.writeFile === 'function' && Array.isArray(trackpadInteractionExtraFiles)) {
                  trackpadInteractionExtraFiles.forEach((file) => {
                    if (!file || typeof file.name !== 'string') return;
                    api.writeFile(`${res.dir}/${file.name}`, typeof file.content === 'string' ? file.content : JSON.stringify(file.content ?? null, null, 2))
                      .catch((err) => {
                        try { console.warn('[SaveLog] bulletproof extra file write failed: ' + file.name + ' ' + (err?.message || err)); } catch (_e) { /* swallow */ }
                      });
                  });
                }
                console.log('[SaveLog] bulletproof local snapshot saved at ' + res.dir);
              } else {
                console.warn('[SaveLog] bulletproof local snapshot failed: ' + (res?.error || 'unknown'));
              }
            } catch (_e) { /* swallow */ }
          }).catch((err) => {
            try { console.warn('[SaveLog] bulletproof local snapshot threw: ' + (err?.message || err)); } catch (_e) { /* swallow */ }
          });
        }
      } catch (snapErr) {
        try { console.warn('[SaveLog] bulletproof local trigger error: ' + (snapErr?.message || snapErr)); } catch (_e) { /* swallow */ }
      }

      // Tell the in-React banner if it's still mounted. Harmless if not —
      // the dated snapshot above already landed on disk, and the in-App
      // useEffect has its own GitHub-push path. This event is fire-and-
      // forget; we don't await it.
      try {
        if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
          window.dispatchEvent(new CustomEvent('save-log-banner-start', {
            detail: { consoleText }
          }));
        }
      } catch (evtErr) {
        try { console.warn('[SaveLog] bulletproof event dispatch failed: ' + (evtErr?.message || evtErr)); } catch (_e) { /* swallow */ }
      }
    } catch (outerErr) {
      // Last-resort: a bulletproof handler must never throw upward.
      try { console.warn('[SaveLog] bulletproof handler outer error: ' + (outerErr?.message || outerErr)); } catch (_e) { /* swallow */ }
    }
  };
  try { if (typeof window !== 'undefined') window.addEventListener('keydown', handler, true); } catch (_e) { /* swallow */ }
  try { if (typeof document !== 'undefined') document.addEventListener('keydown', handler, true); } catch (_e) { /* swallow */ }
})();

import { createRoot } from 'react-dom/client';
import { waitForFirstFlags } from './featureFlags';
import App from './AppShell';
import ErrorBoundary from './components/ErrorBoundary';
// KeyboardShortcutsOverlay moved into App so it only renders on the home tab — UX 2026-05-13.
import { AuthProvider } from './contexts/AuthContext';
import { MSGraphProvider } from './contexts/MSGraphContext';
// Fill-bleed diagnostic globals: __shapeSpyOn / __shapeSpyOff / __captureAllShapes
// + Cmd/Ctrl+Shift+D page dump + Cmd/Ctrl+Shift+click shape capture. Inert until
// toggled on. See src/utils/shapeBleedDiagnostics.js.
import './utils/shapeBleedDiagnostics';
// Right-click context-menu diagnostic — logs every contextmenu event at
// document level so we can confirm whether right-click reaches PAL's
// onContextMenu handler. Remove once wiring is fixed.
import './utils/contextMenuDiagnostics';
import './utils/cursorScoping';
// Lightweight global network logger. Wraps fetch + XHR with a ring-buffer
// observer so Cmd+Shift+L can ship a network trace alongside the console log.
import { installNetworkLogger } from './utils/networkLogger';
installNetworkLogger();
import './styles.css';
import { installGlyphOnlyButtons } from './utils/glyphOnlyButtons';
// No grey press box on any glyph-only button (see the module's note).
if (typeof document !== 'undefined') installGlyphOnlyButtons();
import { installStrayFileDropGuard } from './utils/fileDrop.js';
// A file dropped where the app does not take it must never make the browser
// or the Electron window leave the app to show that file (2026-10-13).
if (typeof window !== 'undefined') installStrayFileDropGuard(window);
import { installNativeContextMenuGuard } from './utils/nativeContextMenuGuard.js';
// The browser's own right-click menu never shows (owner 2026-11-12): surfaces
// with actions open the app's menu, text gets Cut / Copy / Paste, empty space
// gets nothing. See the module's note.
if (typeof window !== 'undefined') installNativeContextMenuGuard(window);
import { installHeldRowMenu } from './utils/heldRowMenu.js';
// A finger held on a row opens its right-click menu: an iPad sends none.
if (typeof window !== 'undefined') installHeldRowMenu(window);
import { installFirstFrames } from './utils/safariFirstFrames.js';
// Safari: a motion a press starts is seen from its first picture on.
if (typeof window !== 'undefined') installFirstFrames(window, undefined, { ridden: true });
import AppContextMenuHost from './components/AppContextMenuHost.jsx';
// Its own root, so the standalone pages (invite, reset password, flags ...)
// get the text-field menu too, not only the app.
if (typeof document !== 'undefined' && document.body && !document.getElementById('app-context-menu-root')) {
  const contextMenuRoot = document.createElement('div');
  contextMenuRoot.id = 'app-context-menu-root';
  document.body.appendChild(contextMenuRoot);
  createRoot(contextMenuRoot).render(<AppContextMenuHost />);
}
import { installInputModalityTracking } from './utils/inputModality.js';
// <html data-input="mouse|pen|touch">: the input in use right now (last press
// or hover). Selection grabbers size their hit pads from it (touch audit T3).
if (typeof window !== 'undefined') installInputModalityTracking(window);
import { installFocusRingSource } from './utils/focusRingSource.js';
import { installAppKeys } from './utils/appKeys.js';
// <html data-focus-ring="pointer|keyboard">: focus rings only while the
// keyboard is moving focus (owner 2026-10-26, the stray "white border").
if (typeof window !== 'undefined') installFocusRingSource(window);
if (typeof window !== 'undefined') installAppKeys(window);
import { installFinishTypingOnLeave } from './utils/finishTypingOnLeave.js';
// A reload or a closed window keeps what is still being typed in a field.
if (typeof window !== 'undefined') installFinishTypingOnLeave(window);
import { frameEdges, installKeepOnScreen } from './utils/keepOnScreen.js';
import { installMenuExit } from './utils/menuExitWatcher.js';
// Every floating menu and list stays inside the window, capped and scrolling
// when the window is too small for it (KAL-793; see the module's note), and on
// a phone on its side clear of the camera.
if (typeof document !== 'undefined' && document.body) installKeepOnScreen({ edge: () => frameEdges(document.getElementById('root')) });
// #2365: every floating menu fades out on the menu exit time.
if (typeof document !== 'undefined' && document.body) installMenuExit();

// Suppress PDF.js "TT: undefined function" warnings
// Suppress PDF.js "TT: undefined function" warnings
const originalWarn = console.warn;
console.warn = (...args) => {
  // Check all arguments for the specific warning string
  const isPdfWarning = args.some(arg =>
    typeof arg === 'string' && (
      arg.includes('TT: undefined function') ||
      arg.includes('Warning: TT: undefined function')
    )
  );

  if (isPdfWarning) return;
  originalWarn(...args);
};

// Teams returns the Graph code to the tab before mounting the Survey session.
const teamsMicrosoftPopup = readTeamsMicrosoftPopup(window);
let devRouteActive = Boolean(teamsMicrosoftPopup);
if (teamsMicrosoftPopup) {
  const root = document.getElementById('root');
  root.textContent = 'Connecting Microsoft 365…';
  runTeamsMicrosoftPopup(window, teamsMicrosoftPopup).catch(() => {
    root.textContent = 'Microsoft sign-in could not finish. Close this window and try again.';
  });
} else if (import.meta.env.DEV) {
  // Test routes skip auth, the dashboard, and all Supabase services.
  const params = new URLSearchParams(window.location.search);
  if (params.get('pdfImportDebug') === '1') {
    window.__PDF_IMPORT_DEBUG = true;
  }
  const eraserRace = params.get('eraserRace');
  if (eraserRace === '1') {
    devRouteActive = true;
    import('./dev/EraserTwoClientRaceHarness').then(({ default: EraserTwoClientRaceHarness }) => {
      createRoot(document.getElementById('root')).render(<EraserTwoClientRaceHarness />);
    });
  }

  const atomicEraseHarness = params.get('atomicEraseHarness');
  if (!devRouteActive && atomicEraseHarness) {
    devRouteActive = true;
    import('./prototype/AtomicEraseHarness.jsx').then(({ default: AtomicEraseHarness }) => {
      createRoot(document.getElementById('root')).render(<AtomicEraseHarness />);
    });
  }
  const mobileTextFormattingHarness = params.get('mobileTextFormattingHarness');
  if (!devRouteActive && mobileTextFormattingHarness) {
    devRouteActive = true;
    import('./dev/MobileTextFormattingHarness').then(({ default: MobileTextFormattingHarness }) => {
      createRoot(document.getElementById('root')).render(<MobileTextFormattingHarness />);
    });
  }
  const testPdf = params.get('testPdf');
  if (!devRouteActive && testPdf) {
    devRouteActive = true;
    import('./DevTestRoute').then(({ DevTestRoute }) => {
      createRoot(document.getElementById('root')).render(
        <DevTestRoute
          pdfName={testPdf}
          displayName={params.get('previewName')}
          returnTab={params.get('returnTab')}
        />
      );
    });
  }

  // DEV-ONLY: Survey Hub home-redesign preview — `?hubPreview=1` renders the
  // new home in isolation with mock data, no auth or Supabase.
  const hubPreview = params.get('hubPreview');
  if (!devRouteActive && hubPreview) {
    devRouteActive = true;
    import('./home/HubPreview').then(({ default: HubPreview }) => {
      createRoot(document.getElementById('root')).render(<HubPreview />);
    });
  }

  const spike = params.get('spike');

  // TEMPORARY DEVELOPMENT REFERENCE (KAL-371). Keep this route inside the DEV
  // guard so it never ships to customers. Remove it after Isaiah approves that
  // production matches or beats the PDF.js demo.
  if (!devRouteActive && spike === 'features') {
    devRouteActive = true;
    import('./prototype/FeatureSpike').then(({ default: FeatureSpike }) => {
      createRoot(document.getElementById('root')).render(<FeatureSpike />);
    });
  }
}

// Recovery/confirm links (any emailed link) that expired or were already used
// bounce back to the site root with an `#error=...&error_code=otp_expired`
// hash. Route those to the reset-password page so the user sees a clear
// "request a new link" screen instead of the bare app with an unexplained
// error in the URL.
if (!devRouteActive && typeof window !== 'undefined') {
  const errHash = window.location.hash || '';
  const onAuthRoute = /^\/(invite|reset-password)/.test(window.location.pathname || '');
  if (!onAuthRoute && expiredEmailLinkIn(errHash)) {
    devRouteActive = true;
    window.location.replace(EXPIRED_EMAIL_LINK_PATH + errHash);
  }
}

// KAL-31 Phase D: the invite page uses the same root and auth boot as Survey.
const isInviteRoute = typeof window !== 'undefined'
  && /^\/invite\/[^/?#]+/.test(window.location.pathname || '');

// Account-flow: `/reset-password` landing page for Supabase recovery links
// (AuthContext.resetPassword redirects here). Rendered inside AuthProvider so
// the page can read the recovery session established by detectSessionInUrl
// and call updatePassword.
const isResetPasswordRoute = typeof window !== 'undefined'
  && /^\/reset-password(?:\/|$)/.test(window.location.pathname || '');

if (!devRouteActive && isResetPasswordRoute) {
  devRouteActive = true;
  import('./components/ResetPasswordPage').then(({ default: ResetPasswordPage }) => {
    createRoot(document.getElementById('root')).render(
      <ErrorBoundary>
        <AuthProvider>
          <ResetPasswordPage />
        </AuthProvider>
      </ErrorBoundary>
    );
  });
}

// `/agent-link`: approve an AI agent's sign-in code, and `/oauth/consent`:
// the consent screen for outside agents (see public/auth.md). Also shown in
// place (no redirect, so the sign-in data in the URL is used once) when a
// sign-up email or Google sign-in returns to the front page while an agent
// code or consent request is waiting.
const isAgentLinkRoute = typeof window !== 'undefined'
  && (/^\/(?:agent-link|oauth\/consent|agentid\/callback)(?:\/|$)/.test(window.location.pathname || '')
    || (() => { try { return Boolean(agentLinkResumeUrl(window.location, window.localStorage)); } catch { return false; } })());

if (!devRouteActive && !isInviteRoute && isAgentLinkRoute) {
  devRouteActive = true;
  import('./home/AgentLinkPage').then(({ default: AgentLinkPage }) => {
    createRoot(document.getElementById('root')).render(
      <ErrorBoundary>
        <AuthProvider>
          <AgentLinkPage />
        </AuthProvider>
      </ErrorBoundary>
    );
  });
}

// `/sign/<token>`: a phone signs for the Add signature dialog on a computer
// (Nightly 'phone-sign'). No sign-in: the token is the key.
const isPhoneSignRoute = typeof window !== 'undefined'
  && /^\/sign\/[^/?#]+\/?$/.test(window.location.pathname || '');

if (!devRouteActive && isPhoneSignRoute) {
  devRouteActive = true;
  import('./home/PhoneSignPage').then(({ default: PhoneSignPage }) => {
    createRoot(document.getElementById('root')).render(
      <ErrorBoundary>
        <PhoneSignPage />
      </ErrorBoundary>
    );
  });
}

// `/flags`: flag admins turn unfinished features on for testers or everyone.
const isFlagsRoute = typeof window !== 'undefined'
  && /^\/flags(?:\/|$)/.test(window.location.pathname || '');

if (!devRouteActive && isFlagsRoute) {
  devRouteActive = true;
  import('./home/FeatureFlagsPage').then(({ default: FeatureFlagsPage }) => {
    createRoot(document.getElementById('root')).render(
      <ErrorBoundary>
        <AuthProvider>
          <FeatureFlagsPage />
        </AuthProvider>
      </ErrorBoundary>
    );
  });
}

// `/kits`: Survey's admins publish kits and give them to customer accounts.
const isKitsRoute = typeof window !== 'undefined'
  && /^\/kits(?:\/|$)/.test(window.location.pathname || '');

if (!devRouteActive && isKitsRoute) {
  devRouteActive = true;
  import('./home/KitsAdminPage').then(({ default: KitsAdminPage }) => {
    createRoot(document.getElementById('root')).render(
      <ErrorBoundary>
        <AuthProvider>
          <KitsAdminPage />
        </AuthProvider>
      </ErrorBoundary>
    );
  });
}

if (!devRouteActive && typeof window !== 'undefined' && !isKnownAppPath(window.location)) {
  devRouteActive = true;
  import('./home/NotFoundPage').then(({ default: NotFoundPage }) => {
    createRoot(document.getElementById('root')).render(<NotFoundPage />);
  });
}

// Features read their flag once at load: a brand-new browser waits (briefly)
// for the server's first flag answer before the first render.
if (!devRouteActive) Promise.all([
  waitForFirstFlags(firstFlagsAnswer),
  addressMove,
  isInviteRoute ? import('./home/InviteAcceptPage') : null,
]).then(([, moved, invitePage]) => {
  // The page is on its way to survey.kalvoe.com: don't start the app here.
  if (moved) return;
  const InviteAcceptPage = invitePage?.default;
  createRoot(document.getElementById('root')).render(
    <ErrorBoundary>
      <AuthProvider>
        {InviteAcceptPage ? <InviteAcceptPage /> : (
          <MSGraphProvider>
            <App />
          </MSGraphProvider>
        )}
      </AuthProvider>
    </ErrorBoundary>
  );
});
