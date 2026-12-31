// electron-main.js
// electron-main.js
const { app, BrowserWindow, ipcMain: electronIpcMain, dialog, shell, Menu, nativeTheme, safeStorage, screen, session } = require('electron');
const path = require('path');
const fs = require('fs');
const { exec, spawn } = require('child_process');
const os = require('os');
const { isTrustedElectronAnalyticsSender } = require('./electronAnalyticsBridge');
const { writeFileAtomic } = require('./electron/atomicFileWriter.cjs');
const { createTrustedIpcMain } = require('./electron/trustedIpc.cjs');
const { excelLockNamesBeside, isAppDataPath, isClearableDirectory, isOpenableSpreadsheet, isPathAllowed } = require('./electron/fsPathGuard.cjs');
const { createDialogPathStore } = require('./electron/dialogPathStore.cjs');
const { openingBounds, smallestWindow, readWindowState, writeWindowState } = require('./electron/windowState.cjs');
const { isFinishPage, watchSheetSyncConsent } = require('./electron/sheetSyncConsent.cjs');
const { createBrowserSignIn } = require('./electron/browserSignIn.cjs');
const {
  resolveTrustedSupabaseOrigin,
  isTrustedSignInHost,
  matchMainWindowCallback,
} = require('./electron/mainWindowAuthPolicy.cjs');

const DEV_PORT = process.env.DEV_PORT || '5173';
const SURVEY_ANALYTICS_PROXY_URL = 'https://surveytool.app/api/analytics/track';
const SURVEY_ANALYTICS_MAX_BYTES = 32 * 1024;
let surveyMainWindow = null;

// One running Survey per profile. A second copy (a double-click on the icon
// while Survey is open) can't share the first one's storage and showed a blank
// white window; now it hands over to the open window and stops. Local
// development may run beside the installed app.
const isFirstCopy = process.env.NODE_ENV === 'development' || Boolean(app.requestSingleInstanceLock());
if (!isFirstCopy) app.exit(0);

// KAL-369: main-window sign-in and callback rules live in
// src/electron/mainWindowAuthPolicy.cjs, including both Survey web origins.
// Only Survey's own Supabase project is trusted, not every *.supabase.co site.
const TRUSTED_SUPABASE_ORIGIN = resolveTrustedSupabaseOrigin(process.env);

function isSignInHost(host) {
  return isTrustedSignInHost(host, { supabaseOrigin: TRUSTED_SUPABASE_ORIGIN });
}

function isAllowedMainWindowUrl(parsedUrl) {
  if (parsedUrl.protocol === 'file:') return true; // checked above: only dist/index.html
  if (process.env.NODE_ENV === 'development'
      && parsedUrl.protocol === 'http:'
      && (parsedUrl.hostname === 'localhost' || parsedUrl.hostname === '127.0.0.1')
      && parsedUrl.port === String(DEV_PORT)) {
    return true;
  }
  return parsedUrl.protocol === 'https:' && isSignInHost(parsedUrl.hostname.toLowerCase());
}

// KAL-369: every IPC handler below is registered through this wrapper, so a
// call is served only when it comes from the Survey app page in the main
// window (same test analytics:track has always used). A page the window was
// navigated to, or an injected iframe, gets an EPERM rejection instead.
// See src/electron/trustedIpc.cjs.
function isTrustedAppIpcEvent(event) {
  return isTrustedElectronAnalyticsSender({
    senderWebContents: event?.sender,
    mainWebContents: surveyMainWindow?.webContents,
    senderUrl: String(event?.senderFrame?.url || ''),
    development: process.env.NODE_ENV === 'development',
    devPort: DEV_PORT,
    appPath: app.getAppPath(),
    platform: process.platform,
  });
}
// The camera, microphone and location are for the app's own page. Electron says
// yes to any page that asks, a sign-in page in the same window included.
const DEVICE_PERMISSIONS = new Set(['media', 'geolocation', 'midi', 'midiSysex', 'display-capture', 'idle-detection']);
function guardDevicePermissions(session) {
  if (!session?.setPermissionRequestHandler) return;
  const allowed = (sender, permission, url) => !DEVICE_PERMISSIONS.has(permission)
    || isTrustedAppIpcEvent({ sender, senderFrame: { url: url || sender?.getURL?.() } });
  session.setPermissionRequestHandler((sender, permission, answer, details) => {
    answer(allowed(sender, permission, details?.isMainFrame === false ? 'about:blank' : details?.requestingUrl));
  });
  session.setPermissionCheckHandler?.((sender, permission, _origin, details) => (
    allowed(sender, permission, details?.isMainFrame === false ? 'about:blank' : details?.requestingUrl)));
}
const ipcMain = createTrustedIpcMain(electronIpcMain, isTrustedAppIpcEvent);

// 2026-06-04 — Continuous main-process renderer console capture.
// The in-page console buffer (window.__consoleLogBuffer in src/main.jsx) lives in
// a single renderer JS realm and is re-created empty on every full page reload
// (engine toggle, sign-out, YDoc banner, ErrorBoundary, chunk re-eval during a
// heavy PDF open). Its sessionStorage rehydrate is debounced and frequently
// loses the just-seen lines when a renderer-initiated location.reload() tears the
// realm down before the persist commits — so Cmd+Shift+L saves an empty log even
// though DevTools (Chromium's own sink) still shows the lines. The Electron main
// process is the ONLY process that sees EVERY renderer console message from
// launch through every reload/realm with no debounce. We append every message to
// one continuous file on disk; main.jsx reads it at capture time and prefers it
// over the fragile in-page buffer. Everything here is fire-and-forget + try/catch
// so logging can never crash main.
// An installed app's own folder is one sealed file (app.asar): nothing can be
// written there, so its logs go to the profile folder.
const LOGS_ROOT = path.join(app.isPackaged ? app.getPath('userData') : app.getAppPath(), 'Logs');
const CONTINUOUS_LOG_PATH = path.join(LOGS_ROOT, 'renderer-console.continuous.log');
const CONTINUOUS_LOG_MAX_BYTES = 5 * 1024 * 1024; // 5MB cap
const CONTINUOUS_LOG_KEEP_BYTES = 2 * 1024 * 1024; // truncate down to last ~2MB
let _continuousLogDirReady = false;
let _continuousAppendCount = 0;
function continuousLevelName(level) {
  // Electron numeric levels: 0 verbose, 1 info, 2 warning, 3 error.
  switch (level) {
    case 0: return 'verbose';
    case 1: return 'info';
    case 2: return 'warning';
    case 3: return 'error';
    default: return (typeof level === 'string' && level) ? level : 'info';
  }
}
// Scrub auth secrets from any line before it's persisted to the continuous log.
// That file lives on disk indefinitely, and MSAL / Supabase auth flows can emit
// tokens in debug lines — redact them while keeping the rest of the line readable.
function redactSecrets(text) {
  if (text == null) return text;
  let s = String(text);
  // JSON Web Tokens (Supabase access/refresh tokens, MSAL id tokens) always start "eyJ".
  s = s.replace(/eyJ[A-Za-z0-9._-]{10,}/g, '[REDACTED_JWT]');
  // key=value / key: value style secrets.
  s = s.replace(/(access_token|refresh_token|id_token|provider_token|provider_refresh_token|client_secret|api[_-]?key)(["']?\s*[=:]\s*["']?)[A-Za-z0-9._-]+/gi, '$1$2[REDACTED]');
  s = s.replace(/\b(code|token)(["']?\s*[=:]\s*["']?)[A-Za-z0-9._-]{8,}/gi, '$1$2[REDACTED]');
  // Authorization: Bearer <token>.
  s = s.replace(/\bBearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]');
  return s;
}

function appendContinuous(level, message, lineNo, sourceId) {
  try {
    if (!_continuousLogDirReady) {
      try { fs.mkdirSync(path.dirname(CONTINUOUS_LOG_PATH), { recursive: true }); } catch (_e) { /* swallow */ }
      _continuousLogDirReady = true;
    }
    // Opportunistic size cap so the file can't grow unbounded across long sessions.
    // This fires for EVERY renderer console line, so only touch the filesystem
    // every 256th call and do the check + truncation asynchronously — never block
    // the main-process event loop on the logging hot path.
    _continuousAppendCount = (_continuousAppendCount + 1) % 256;
    if (_continuousAppendCount === 0) {
      fs.promises.stat(CONTINUOUS_LOG_PATH).then((st) => {
        if (st && st.size > CONTINUOUS_LOG_MAX_BYTES) {
          return fs.promises.readFile(CONTINUOUS_LOG_PATH).then((buf) => {
            const sliced = buf.slice(buf.length - CONTINUOUS_LOG_KEEP_BYTES);
            return fs.promises.writeFile(CONTINUOUS_LOG_PATH, sliced);
          });
        }
      }).catch(() => { /* file may not exist yet, or stat failed — ignore */ });
    }
    const levelName = continuousLevelName(level);
    const src = `${sourceId == null ? '' : sourceId}:${lineNo == null ? '' : lineNo}`;
    const safeMessage = redactSecrets(message == null ? '' : String(message));
    const line = `[${new Date().toISOString()}] [${levelName}] ${src} ${safeMessage}\n`;
    fs.appendFile(CONTINUOUS_LOG_PATH, line, (_err) => { /* fire-and-forget */ });
  } catch (_e) { /* logging must never crash main */ }
}

// Suppress security warnings in development
if (process.env.NODE_ENV === 'development') {
  process.env.ELECTRON_DISABLE_SECURITY_WARNINGS = 'true';
}

// 2026-04-26 — Developer-mode gate. Default OFF for shipped builds so the
// View menu doesn't expose Reload / Toggle DevTools and the keyboard
// shortcuts (Cmd+R, Cmd+Shift+I, F12) are blocked. The renderer flips this
// ON via IPC after auth detects a developer-tier account, and the menu
// rebuilds. Dev mode (NODE_ENV=development) auto-enables it so local
// development still has full tooling.
let developerMode = process.env.NODE_ENV === 'development';

// Auto-updater reads the public app feed in package.json. GitHub keeps the
// build archive and may be private. Only packaged builds check for updates.
let autoUpdater = null;
let updaterManualCheckWindow = null; // tracks window that requested a manual check
try {
  autoUpdater = require('electron-updater').autoUpdater;
  autoUpdater.autoDownload = false; // wait for user consent before downloading
  autoUpdater.autoInstallOnAppQuit = true;
} catch (err) {
  console.warn('[updater] electron-updater not available:', err.message);
}

// macOS installs an update by itself only into an app signed with an Apple
// Developer ID, and the Mac build has none (it needs a paid Apple account).
// So on a Mac the update opens as a download, instead of a half-gigabyte
// download that then fails without a word. Set to false once builds are signed.
const MAC_UPDATES_BY_HAND = process.platform === 'darwin';

// The feed's own link to the .dmg for this Mac's chip, else the release page.
function macDownloadUrl(info) {
  const chip = process.arch === 'arm64' || app.runningUnderARM64Translation ? 'arm64' : 'x64';
  const dmg = (info?.files || []).map((file) => file?.url).find((url) => /^https:\/\/\S+\.dmg$/i.test(url || '') && url.includes(`-${chip}.`));
  return dmg || `https://github.com/IsaiahCalvo/Survey/releases/tag/v${info?.version}`;
}

let autoUpdaterReady = false;
function setupAutoUpdater() {
  // Once: on a Mac the window can be closed and opened again, and a second
  // set of listeners would ask everything twice.
  if (!autoUpdater || autoUpdaterReady) return;
  autoUpdaterReady = true;
  if (process.env.NODE_ENV === 'development' || !app.isPackaged) {
    console.log('[updater] dev/unpackaged build — auto-update skipped');
    return;
  }

  const send = (channel, payload) => {
    const win = surveyMainWindow;
    if (win && !win.isDestroyed()) {
      win.webContents.send(channel, payload);
    }
  };
  // On the window when there is one, else on its own (a Mac with it closed).
  const ask = (options) => (surveyMainWindow && !surveyMainWindow.isDestroyed()
    ? dialog.showMessageBox(surveyMainWindow, options)
    : dialog.showMessageBox(options));
  const showProgress = (part) => {
    try { surveyMainWindow?.setProgressBar(part); } catch { /* window closing */ }
  };

  autoUpdater.on('checking-for-update', () => {
    console.log('[updater] checking for updates…');
    send('updater:status', { state: 'checking' });
  });
  autoUpdater.on('update-available', async (info) => {
    console.log('[updater] update available:', info.version);
    updaterManualCheckWindow = null;
    send('updater:status', { state: 'available', version: info.version, notes: info.releaseNotes || null });
    // UX 2026-04-22: show a native prompt so the user sees the offer even if
    // no renderer listener is wired up yet. "Install" downloads then installs;
    // "Later" dismisses until next launch / manual check.
    try {
      const { response } = await ask({
        type: 'info',
        buttons: [MAC_UPDATES_BY_HAND ? 'Download' : 'Install', 'Later'],
        defaultId: 0,
        cancelId: 1,
        title: 'Update available',
        message: `A new version (${info.version}) is available.`,
        detail: MAC_UPDATES_BY_HAND
          ? 'Your browser downloads it. Open the file, then drag Survey to Applications.'
          : 'Download it now? Survey asks before it restarts to install it.'
      });
      if (response === 0 && MAC_UPDATES_BY_HAND) {
        shell.openExternal(macDownloadUrl(info)).catch((err) => {
          console.warn('[updater] could not open the download:', err?.message || err);
        });
      } else if (response === 0) {
        autoUpdater.downloadUpdate().catch((err) => {
          console.warn('[updater] download failed:', err?.message || err);
          showProgress(-1);
          // The person pressed Install and is waiting for it.
          ask({
            type: 'info',
            buttons: ['OK'],
            title: 'Update not downloaded',
            message: 'The update could not be downloaded.',
            detail: 'Survey keeps working as it is. Check your internet connection, then try again with Help > Check for Updates.'
          }).catch(() => {});
        });
      }
    } catch (dErr) {
      console.warn('[updater] dialog failed:', dErr?.message || dErr);
    }
  });
  autoUpdater.on('update-not-available', (info) => {
    console.log('[updater] up to date:', info.version);
    send('updater:status', { state: 'up-to-date', version: info.version });
    // Only show a "you're up to date" dialog if the user manually triggered
    // the check (from the menu). Startup auto-checks stay silent.
    if (updaterManualCheckWindow) {
      const manual = updaterManualCheckWindow;
      updaterManualCheckWindow = null;
      try {
        dialog.showMessageBox(manual, {
          type: 'info',
          buttons: ['OK'],
          title: 'Up to Date',
          message: `You're running the latest version (${app.getVersion()}).`
        });
      } catch {}
    }
  });
  autoUpdater.on('error', (err) => {
    console.warn('[updater] error:', err?.message || err);
    send('updater:status', { state: 'error', error: err?.message || String(err) });
  });
  autoUpdater.on('download-progress', (p) => {
    showProgress(Math.min(1, (p.percent || 0) / 100));
    send('updater:status', { state: 'downloading', percent: Math.round(p.percent || 0) });
  });
  autoUpdater.on('update-downloaded', async (info) => {
    console.log('[updater] downloaded:', info.version);
    showProgress(-1);
    send('updater:status', { state: 'downloaded', version: info.version });
    try {
      const { response } = await ask({
        type: 'info',
        buttons: ['Restart now', 'Later'],
        defaultId: 0,
        cancelId: 1,
        title: 'Update ready',
        message: `Version ${info.version} is ready to install.`,
        detail: 'Restart the app now to finish installing, or close the app later to apply on next launch.'
      });
      if (response === 0) await restartToUpdate();
    } catch (dErr) {
      console.warn('[updater] dialog failed:', dErr?.message || dErr);
    }
  });

  autoUpdater.checkForUpdates().catch((err) => {
    console.warn('[updater] startup check failed:', err?.message || err);
  });
}

// The updater starts the installer first and quits after, so unsaved work on
// local files is asked about before any of that.
async function restartToUpdate() {
  const win = surveyMainWindow;
  if (win && !win.isDestroyed()) {
    if (quitCheckRunning) return false;
    quitCheckRunning = true;
    const go = await runQuitCheck(win).catch(() => false);
    quitCheckRunning = false;
    if (!go) return false;
    quitCheckPassed = true;
  }
  autoUpdater.quitAndInstall(false, true);
  return true;
}

ipcMain.handle('updater:check', async () => {
  if (!autoUpdater) return { ok: false, error: 'updater-unavailable' };
  if (!app.isPackaged) return { ok: false, error: 'dev-mode' };
  try {
    const r = await autoUpdater.checkForUpdates();
    return { ok: true, version: r?.updateInfo?.version || null };
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  }
});

ipcMain.handle('updater:download', async () => {
  if (!autoUpdater) return { ok: false, error: 'updater-unavailable' };
  try {
    await autoUpdater.downloadUpdate();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  }
});

ipcMain.handle('updater:installNow', async () => {
  if (!autoUpdater) return { ok: false, error: 'updater-unavailable' };
  try {
    return { ok: await restartToUpdate() };
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  }
});

// 2026-04-26 — Renderer flips developer mode on/off here based on the
// signed-in user's tier. Developer-tier accounts get Reload, Toggle
// DevTools, and the keyboard shortcuts back; everyone else sees a clean
// shipped-app menu. Local NODE_ENV=development always boots in developer
// mode so day-to-day development stays unaffected.
ipcMain.handle('developer-mode:set', async (_event, enabled) => {
  const next = process.env.NODE_ENV === 'development' ? true : !!enabled;
  if (next === developerMode) return { ok: true, developerMode };
  developerMode = next;
  try { createAppMenu(); } catch (err) {
    console.warn('[developer-mode] menu rebuild failed:', err?.message || err);
  }
  return { ok: true, developerMode };
});

const MIN_WINDOW_WIDTH = 800;
const MIN_WINDOW_HEIGHT = 700;

// #2352: View > Zoom In / Zoom Out / Fit Page and their keys both zoom the
// PDF. Ctrl/Cmd+0 is Fit page in the viewer (KAL-444), so the menu says so.
const PDF_ZOOM_MENU_ITEMS = Object.freeze([
  { label: 'Fit Page', accelerator: 'CmdOrCtrl+0', direction: 'reset' },
  { label: 'Zoom In', accelerator: 'CmdOrCtrl+Plus', direction: 'in' },
  { label: 'Zoom Out', accelerator: 'CmdOrCtrl+-', direction: 'out' },
]);

function sendPdfZoom(win, direction) {
  if (!win || win.isDestroyed() || !['in', 'out', 'reset'].includes(direction)) return;
  win.webContents.executeJavaScript(
    `window.dispatchEvent(new CustomEvent('pdf-zoom', { detail: { direction: '${direction}' } }))`
  ).catch(() => {});
}

// Edit > Undo, Cut and the rest, picked with the mouse. Electron's own rows
// only reach text boxes, so on a drawing they did nothing. The page gets the
// key first, as if it had been pressed (undo the last mark, copy the picked
// one); a key it leaves alone goes to the text box, as before.
const EDIT_MENU_ITEMS = Object.freeze([
  { label: 'Undo', accelerator: 'CmdOrCtrl+Z', key: 'z', action: 'undo' },
  { label: 'Redo', accelerator: process.platform === 'win32' ? 'Ctrl+Y' : 'Shift+CmdOrCtrl+Z', key: 'z', shift: true, action: 'redo' },
  null,
  { label: 'Cut', accelerator: 'CmdOrCtrl+X', key: 'x', action: 'cut' },
  { label: 'Copy', accelerator: 'CmdOrCtrl+C', key: 'c', action: 'copy' },
  { label: 'Paste', accelerator: 'CmdOrCtrl+V', key: 'v', action: 'paste' },
  { label: 'Select All', accelerator: 'CmdOrCtrl+A', key: 'a', action: 'selectAll' },
]);

async function runEditMenuItem(win, { key, shift = false, action }, { fromKeyboard = false } = {}) {
  if (!win || win.isDestroyed()) return;
  // macOS: the key goes to whatever is typed in, the Save window's name box
  // too, not only to the page.
  if (fromKeyboard && process.platform === 'darwin') {
    Menu.sendActionToFirstResponder(`${action}:`);
    return;
  }
  const contents = win.webContents;
  let taken = false;
  // A key press reached the page before it reached the menu (macOS).
  if (!fromKeyboard) {
    const init = {
      key: shift ? key.toUpperCase() : key,
      code: `Key${key.toUpperCase()}`,
      shiftKey: shift,
      [process.platform === 'darwin' ? 'metaKey' : 'ctrlKey']: true,
      bubbles: true,
      cancelable: true,
      composed: true,
    };
    taken = await contents.executeJavaScript(
      `!(document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', ${JSON.stringify(init)}))`,
      true,
    ).catch(() => false);
  }
  if (taken !== true && !contents.isDestroyed()) contents[action]();
}

const windowStatePath = () => path.join(app.getPath('userData'), 'window-state.json');
let windowState = null;
const windowGround = () => (nativeTheme.shouldUseDarkColors ? '#131315' : '#f4f4f6');

// The title bar and the empty window follow Settings > Appearance. The page's
// preload says the choice when it loads and when it changes.
ipcMain.on('appearance:changed', (_event, choice) => {
  if (!['light', 'dark', 'system'].includes(choice)) return;
  nativeTheme.themeSource = choice;
  surveyMainWindow?.setBackgroundColor(windowGround());
  if (windowState && windowState.appearance !== choice) {
    windowState = { ...windowState, appearance: choice };
    writeWindowState(windowStatePath(), windowState);
  }
});

function keepWindowPlace(win) {
  let timer = null;
  const save = () => {
    clearTimeout(timer);
    timer = null;
    if (win.isDestroyed() || win.isMinimized()) return;
    windowState = { ...windowState, bounds: win.getNormalBounds(), maximized: win.isMaximized() };
    writeWindowState(windowStatePath(), windowState);
  };
  const later = () => { clearTimeout(timer); timer = setTimeout(save, 400); };
  for (const name of ['resize', 'move', 'maximize', 'unmaximize']) win.on(name, later);
  win.on('close', save);
  win.once('closed', () => clearTimeout(timer));
}

function createWindow() {
  // Set icon path based on platform and environment
  // Use app.getAppPath() to get the actual app directory, which works in both dev and production
  const appPath = app.getAppPath();
  let iconPath;
  
  if (process.platform === 'darwin') {
    // macOS - use .icns if available, otherwise fall back to .png
    const icnsPath = path.join(appPath, 'build', 'icon.icns');
    const pngPath = path.join(appPath, 'build', 'icon.png');
    if (fs.existsSync(icnsPath)) {
      iconPath = icnsPath;
    } else if (fs.existsSync(pngPath)) {
      iconPath = pngPath;
    }
  } else if (process.platform === 'win32') {
    // Windows - use .ico if available, otherwise .png
    const icoPath = path.join(appPath, 'build', 'icon.ico');
    const pngPath = path.join(appPath, 'build', 'icon.png');
    if (fs.existsSync(icoPath)) {
      iconPath = icoPath;
    } else if (fs.existsSync(pngPath)) {
      iconPath = pngPath;
    }
  } else {
    // Linux - use .png
    iconPath = path.join(appPath, 'build', 'icon.png');
  }

  if (!iconPath || !fs.existsSync(iconPath)) {
  }

  // Preload path - in production, __dirname is app.asar/src, so preload.js is in the same directory
  // In development, __dirname is the src directory
  const preloadPath = path.join(__dirname, 'preload.js');
  
  windowState = readWindowState(windowStatePath());
  nativeTheme.themeSource = ['light', 'system'].includes(windowState.appearance) ? windowState.appearance : 'dark';
  const workAreas = screen.getAllDisplays().map((display) => display.workArea);
  const smallest = smallestWindow(workAreas, { minWidth: MIN_WINDOW_WIDTH, minHeight: MIN_WINDOW_HEIGHT });
  const win = new BrowserWindow({
    ...openingBounds(windowState, workAreas, smallest),
    // The page's ground, so the window never flashes white before it draws.
    backgroundColor: windowGround(),
    // #2354: the layout fits down to 800 x 700 (Home's columns and Preview,
    // and the viewer's left rail down to History and the account button).
    // Below that things overlapped, so the window stops there, as Acrobat and
    // Bluebeam do. A smaller screen gets a window its own size.
    ...smallest,
    icon: iconPath,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: preloadPath,
      webSecurity: true, // Keep web security enabled for OAuth
      zoomFactor: 1.0,
      // Red underlines on misspelled words in every text box (owner
      // 2026-11-12: spelling correction everywhere). On by default; said
      // out loud so nobody turns it off by accident.
      spellcheck: true,
    },
  });
  surveyMainWindow = win;
  guardDevicePermissions(win.webContents.session);
  if (windowState.maximized === true) win.maximize();
  keepWindowPlace(win);

  // #2351: on Windows and Linux, closing the window quits the app. Go through
  // app.quit() first, so the quit asks about unsaved local files and then has
  // the page save, while the window still exists (the same path as File >
  // Quit). Without this the window was gone before before-quit ran.
  let macCloseAsked = false;
  let macClosePassed = false;
  win.on('close', (event) => {
    if (process.platform === 'darwin') { macCloseAsked = !isQuitting; return; }
    if (isQuitting && !quitCheckRunning) return;
    event.preventDefault();
    if (!quitCheckRunning) app.quit();
  });
  // Once the person has answered the quit prompt (Save, or Don't Save), the
  // page's leave-page guard must not stop the close: Don't Save left the
  // tab's unsaved state set, beforeunload cancelled the close, and Survey kept
  // running with its window hidden (tester recheck of #2351). In Electron,
  // preventDefault here means "unload anyway".
  win.webContents.on('will-prevent-unload', (event) => {
    if (quitCheckPassed || macClosePassed) { event.preventDefault(); return; }
    // The red button on a Mac only closes the window. The page's guard held it
    // without a word: ask, as Quit does, then close.
    if (!macCloseAsked || quitCheckRunning) return;
    macCloseAsked = false;
    quitCheckRunning = true;
    runQuitCheck(win, 'closing').catch(() => false).then((go) => {
      quitCheckRunning = false;
      if (go !== true || win.isDestroyed()) return;
      macClosePassed = true;
      win.close();
    });
  });

  // Spelling fixes on right-click in a text box. Survey draws its own menu
  // (the browser's never shows, owner 2026-11-12), but only Chromium knows
  // the misspelled word and its suggestions: hand them to the page, which
  // puts them at the top of Survey's Cut / Copy / Paste menu
  // (components/AppContextMenuHost.jsx). This fires only when the page left
  // the right-click alone, which it does just for text boxes.
  win.webContents.on('context-menu', (_event, params) => {
    if (!params || !params.isEditable) return;
    try {
      win.webContents.send('editable-context-menu', {
        misspelledWord: String(params.misspelledWord || ''),
        suggestions: Array.isArray(params.dictionarySuggestions) ? params.dictionarySuggestions.slice(0, 5).map(String) : [],
      });
    } catch (_e) { /* window closing */ }
  });
  win.once('closed', () => {
    if (surveyMainWindow === win) surveyMainWindow = null;
  });

  // 2026-06-04 — Continuous renderer console capture (the robust logging floor).
  // Fires for the top frame on every renderer console.* call regardless of in-page
  // realm resets, so it survives every reload (engine toggle, sign-out, PDF open
  // chunk re-eval). did-finish-load writes a navigation boundary marker so reloads
  // are visible in the one continuous file rather than silently truncating it.
  try {
    appendContinuous('info', '=== APP LAUNCH ===', 0, 'main');
    win.webContents.on('console-message', (_event, level, message, lineNo, sourceId) => {
      appendContinuous(level, message, lineNo, sourceId);
    });
    win.webContents.on('did-finish-load', () => {
      try {
        appendContinuous('info', `=== did-finish-load (navigation) ${win.webContents.getURL()} ===`, 0, 'main');
      } catch (_e) { /* swallow */ }
    });
  } catch (_e) { /* never let logging wiring block window creation */ }

  // Intercept Ctrl/Cmd+Plus/Minus/0 — prevent Electron UI zoom, forward to in-app PDF zoom
  win.webContents.on('before-input-event', (event, input) => {
    if ((input.control || input.meta) && (input.key === '+' || input.key === '-' || input.key === '=' || input.key === '0')) {
      event.preventDefault();
      // Forward zoom intent to renderer via custom DOM event
      const direction = (input.key === '+' || input.key === '=') ? 'in' : (input.key === '-' ? 'out' : 'reset');
      sendPdfZoom(win, direction);
    }
    // 2026-04-26 — Block developer keyboard shortcuts unless developer
    // mode is on. Cmd/Ctrl+R reloads the app, Cmd/Ctrl+Shift+R force
    // reloads, Cmd+Alt+I or Ctrl+Shift+I opens DevTools, F12 toggles
    // DevTools. These are appropriate for developer-tier accounts and
    // local dev mode but should NOT be available to free / Pro /
    // Enterprise users — the app should feel like a shipped native app.
    if (!developerMode) {
      const key = (input.key || '').toLowerCase();
      const mod = input.control || input.meta;
      const isReload = mod && key === 'r';
      const isInspect = mod && input.shift && (key === 'i' || key === 'j' || key === 'c');
      const isMacInspect = input.meta && input.alt && key === 'i';
      const isF12 = key === 'f12';
      if (isReload || isInspect || isMacInspect || isF12) {
        event.preventDefault();
      }
    }
  });

  // Hand a sign-in callback to the app. Only a callback that lands on the
  // app's own address, while the window is on a trusted sign-in page, and that
  // carries real OAuth parameters counts (KAL-369); only those parameters are
  // passed on. Supabase usually reaches the app by a server redirect, which
  // fires will-redirect rather than will-navigate, so both are checked.
  const handOAuthCallbackToApp = (event, navigationUrl) => {
    const callback = matchMainWindowCallback({
      fromUrl: win.webContents.getURL(),
      toUrl: navigationUrl,
      supabaseOrigin: TRUSTED_SUPABASE_ORIGIN,
      development: process.env.NODE_ENV === 'development',
      devPort: DEV_PORT,
      appPath: app.getAppPath(),
    });
    if (!callback) return false;
    event.preventDefault();
    if (process.env.NODE_ENV === 'development') {
      win.loadURL(`http://localhost:${DEV_PORT}/` + callback.hash);
    } else {
      const distPath = path.join(app.getAppPath(), 'dist', 'index.html');
      win.loadFile(distPath).then(() => {
        win.webContents.once('did-finish-load', () => {
          // JSON.stringify escapes quotes, backslashes and newlines, so the
          // hash can't break out of the string literal.
          win.webContents.executeJavaScript(`window.location.hash = ${JSON.stringify(callback.hash)};`).catch(err => {
            console.error('Error setting OAuth hash:', err);
          });
        });
      }).catch(err => {
        console.error('Error loading OAuth callback:', err);
      });
    }
    return true;
  };

  win.webContents.on('will-redirect', (event, navigationUrl) => {
    try {
      handOAuthCallbackToApp(event, navigationUrl);
    } catch (err) {
      console.warn('Redirect URL check error:', err);
    }
  });

  win.webContents.on('will-navigate', (event, navigationUrl) => {
    try {
      const parsedUrl = new URL(navigationUrl);

      // 2026-10-13 (drag-and-drop upload): a file dragged onto the window must
      // never replace the app with that file. The renderer already refuses
      // stray drops (src/utils/fileDrop.js); this is the backstop. Only the
      // app's own index.html may be navigated to over file://.
      if (parsedUrl.protocol === 'file:' && !/\/dist\/index\.html$/.test(decodeURIComponent(parsedUrl.pathname))) {
        event.preventDefault();
        return;
      }

      if (handOAuthCallbackToApp(event, navigationUrl)) return;

      // The main window holds the app's file bridge, so it only ever shows the
      // app itself or a sign-in page. Any other web page opens in the browser.
      if (!isAllowedMainWindowUrl(parsedUrl)) {
        event.preventDefault();
        if (parsedUrl.protocol === 'https:' || parsedUrl.protocol === 'http:') {
          shell.openExternal(parsedUrl.href);
        }
      }
    } catch (err) {
      // If URL parsing fails, allow navigation (might be a relative path)
      console.warn('Navigation URL parse error:', err);
    }
  });

  // The sign-in page opens in this window. When it can't be reached the
  // window went blank with no way back: open the app again and say why.
  win.webContents.on('did-fail-load', (event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    console.error('Navigation failed:', errorCode, errorDescription, validatedURL);
    // -3: replaced by another page. file: the app itself, never in a loop.
    if (!isMainFrame || errorCode === -3 || !/^https:/.test(validatedURL || '') || process.env.NODE_ENV === 'development') return;
    const distPath = path.join(app.getAppPath(), 'dist', 'index.html');
    win.loadFile(distPath).then(() => dialog.showMessageBox(win, {
      type: 'info',
      buttons: ['OK'],
      title: 'Sign-in page not opened',
      message: 'The sign-in page could not be opened.',
      detail: 'Check your internet connection, then try again.',
    })).catch(err => {
      console.error('Failed to reload app after navigation error:', err);
    });
  });

  // Also handle external links (like OAuth providers)
  win.webContents.setWindowOpenHandler(({ url }) => {
    // MSAL opens about:blank first, then navigates to the IdP — allow it.
    if (url === 'about:blank') {
      return { action: 'allow' };
    }
    // Allow a child window only for https URLs whose host is a known identity
    // provider. The old substring checks (url.includes('google')) were trivially
    // bypassable by e.g. https://attacker.com/?r=google.
    try {
      const parsed = new URL(url);
      const host = parsed.hostname.toLowerCase();
      const isAllowedHost = isSignInHost(host);
      if (parsed.protocol === 'https:' && isAllowedHost) {
        return { action: 'allow' };
      }
      // Open genuine external web links in the default browser.
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:') {
        shell.openExternal(url);
      }
    } catch (_e) {
      // Unparseable URL — deny silently.
    }
    return { action: 'deny' };
  });

  // Live sheet sign-in: read the one-time code off the consent window's last
  // page so nobody has to type it (src/electron/sheetSyncConsent.cjs).
  win.webContents.on('did-create-window', (child) => {
    watchSheetSyncConsent(child, win.webContents);
  });

  if (process.env.NODE_ENV === 'development') {
    win.loadURL(`http://localhost:${DEV_PORT}`);
  } else {
    // In production, __dirname is app.asar/src, so we need to go up one level to app.asar
    // then into dist. Use app.getAppPath() which gives us the app.asar directory
    const distPath = path.join(app.getAppPath(), 'dist', 'index.html');
    win.loadFile(distPath);
  }

  // UX 2026-04-22: wire auto-updater now that the window exists, so the
  // "update available" toast can reach the renderer. No-op in dev mode.
  setupAutoUpdater();
}

function createAppMenu() {
  const isMac = process.platform === 'darwin';

  const getTargetWindow = () => {
    return BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
  };

  // UX 2026-04-22: Shared handlers so Mac's app-name menu AND the Help menu
  // (which exists on both Mac and Windows) stay in sync. Users asked for a
  // single Help menu so Windows can reach Check for Updates / About — Mac
  // still exposes the same items in its native Help submenu too.
  const triggerCheckForUpdates = async () => {
    const win = getTargetWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send('menu:check-for-updates');
    }
    if (!autoUpdater) return;
    if (!app.isPackaged) {
      if (win && !win.isDestroyed()) {
        dialog.showMessageBox(win, {
          type: 'info',
          buttons: ['OK'],
          title: 'Developer build',
          message: 'Auto-update only works in installed builds.',
          detail: 'You\'re running the app in development mode, which cannot be updated.'
        });
      }
      return;
    }
    updaterManualCheckWindow = win;
    try {
      await autoUpdater.checkForUpdates();
    } catch (err) {
      console.warn('[updater] manual check failed:', err?.message || err);
      updaterManualCheckWindow = null;
      if (win && !win.isDestroyed()) {
        dialog.showMessageBox(win, {
          type: 'error',
          buttons: ['OK'],
          title: 'Update check failed',
          message: 'Could not check for updates.',
          detail: 'Check your internet connection, then try again.'
        });
      }
    }
  };

  const showAboutDialog = () => {
    const win = getTargetWindow();
    if (!win || win.isDestroyed()) return;
    const platformLabel = process.platform === 'darwin'
      ? `macOS (${process.arch})`
      : process.platform === 'win32'
        ? `Windows (${process.arch})`
        : `${process.platform} (${process.arch})`;
    dialog.showMessageBox(win, {
      type: 'info',
      buttons: ['OK'],
      title: 'About Survey',
      message: `Survey ${app.getVersion()}`,
      detail:
        `Platform: ${platformLabel}\n` +
        `Electron: ${process.versions.electron}\n` +
        `Node: ${process.versions.node}\n` +
        `Chromium: ${process.versions.chrome}`
    });
  };

  const template = [
    ...(isMac
      ? [{
        // app.name stays "survey": the Mac keychain files the kept Microsoft
        // sign-in under it. People read "Survey".
        label: 'Survey',
        submenu: [
          { role: 'about', label: 'About Survey' },
          { type: 'separator' },
          { role: 'services' },
          { type: 'separator' },
          { role: 'hide', label: 'Hide Survey' },
          { role: 'hideOthers' },
          { role: 'unhide' },
          { type: 'separator' },
          { role: 'quit', label: 'Quit Survey' }
        ]
      }]
      : []),
    {
      label: 'File',
      submenu: [
        {
          label: 'Open PDF…',
          accelerator: 'CmdOrCtrl+O',
          click: () => {
            const win = getTargetWindow();
            if (win && !win.isDestroyed()) {
              win.webContents.send('menu:open-pdf');
            }
          }
        },
        {
          label: 'Export annotated PDF…',
          accelerator: 'CmdOrCtrl+Shift+E',
          click: () => {
            const win = getTargetWindow();
            if (win && !win.isDestroyed()) {
              win.webContents.send('menu:export-annotated-pdf');
            }
          }
        },
        {
          // KAL-393: XFDF sidecar; the source PDF is not changed.
          label: 'Export annotations (XFDF)…',
          click: () => {
            const win = getTargetWindow();
            if (win && !win.isDestroyed()) {
              win.webContents.send('menu:export-xfdf');
            }
          }
        },
        {
          // KAL-410: XFDF + audit log + page pictures in one ZIP.
          label: 'Export review package (ZIP)…',
          click: () => {
            const win = getTargetWindow();
            if (win && !win.isDestroyed()) {
              win.webContents.send('menu:export-review-bundle');
            }
          }
        },
        { type: 'separator' },
        {
          label: 'Re-import PDF Bookmarks',
          click: () => {
            const win = getTargetWindow();
            if (win && !win.isDestroyed()) {
              win.webContents.send('menu:reimport-pdf-bookmarks');
            }
          }
        },
        { type: 'separator' },
        {
          label: 'Print PDF…',
          accelerator: 'CmdOrCtrl+P',
          click: () => {
            const win = getTargetWindow();
            console.log('[electron-main] Print PDF menu clicked, targetWindow alive:', !!(win && !win.isDestroyed()));
            if (win && !win.isDestroyed()) {
              win.webContents.send('menu:print-pdf');
            }
          }
        },
        {
          label: 'Print PDF with annotations…',
          accelerator: 'CmdOrCtrl+Shift+P',
          click: () => {
            const win = getTargetWindow();
            console.log('[electron-main] Print PDF with Annotations menu clicked, targetWindow alive:', !!(win && !win.isDestroyed()));
            if (win && !win.isDestroyed()) {
              win.webContents.send('menu:print-pdf-markup');
            }
          }
        },
        { type: 'separator' },
        {
          label: 'Save log',
          accelerator: 'CmdOrCtrl+Shift+L',
          click: () => {
            const win = getTargetWindow();
            console.log('[electron-main] Save Log menu clicked, targetWindow alive:', !!(win && !win.isDestroyed()));
            if (win && !win.isDestroyed()) {
              win.webContents.send('menu:save-log');
            }
          }
        },
        { type: 'separator' },
        {
          // #2351: Ctrl/Cmd+W closes the open document, as in Acrobat, Revu
          // and browsers. It used to be Window > Close, which closed the
          // whole app. The page closes the tab through the same path as the
          // tab's own x (it asks first when there are unsaved changes).
          label: 'Close Document',
          accelerator: 'CmdOrCtrl+W',
          click: () => {
            const win = getTargetWindow();
            if (win && !win.isDestroyed()) {
              win.webContents.send('menu:close-document');
            }
          }
        },
        ...(isMac ? [] : [{ role: 'quit' }])
      ]
    },
    {
      label: 'Edit',
      submenu: [
        ...EDIT_MENU_ITEMS.map((item) => (item ? {
          label: item.label,
          accelerator: item.accelerator,
          registerAccelerator: false, // the page has the keys (Windows, Linux)
          click: (_menuItem, _window, event) => runEditMenuItem(getTargetWindow(), item, {
            fromKeyboard: event?.triggeredByAccelerator === true,
          }),
        } : { type: 'separator' })),
      ]
    },
    {
      label: 'View',
      submenu: [
        // 2026-04-26 — Reload + force-reload + DevTools are developer-only.
        // Hidden in shipped builds so free/Pro/Enterprise see a clean
        // native-feeling app. Re-shown when the renderer flips developer
        // mode on for a developer-tier account.
        ...(developerMode
          ? [
            { role: 'reload' },
            { role: 'forceReload' },
            { role: 'toggleDevTools' },
            { type: 'separator' }
          ]
          : []),
        // #2352: the zoom items zoom the drawing, the same as the keys
        // printed beside them (before-input-event above sends those keys to
        // the PDF). Electron's zoom roles scaled the whole interface instead.
        // registerAccelerator: false leaves the keys to before-input-event,
        // so one key press zooms once.
        ...PDF_ZOOM_MENU_ITEMS.map(({ label, accelerator, direction }) => ({
          label,
          accelerator,
          registerAccelerator: false,
          click: () => sendPdfZoom(getTargetWindow(), direction),
        })),
        { type: 'separator' },
        { role: 'togglefullscreen' }
      ]
    },
    {
      label: 'Window',
      submenu: [
        // Off the Mac, Ctrl+M is the page's own key (Keep this zoom).
        isMac ? { role: 'minimize' } : { label: 'Minimize', click: () => getTargetWindow()?.minimize() },
        { role: 'zoom' },
        ...(isMac
          ? [
            { type: 'separator' },
            { role: 'front' }
          ]
          // #2351: no Ctrl+W here any more; it closes the document (File).
          : [{ label: 'Close Window', click: () => getTargetWindow()?.close() }])
      ]
    },
    {
      role: 'help',
      label: 'Help',
      submenu: [
        // KAL-444: the shortcuts sheet, from the menu people look in for
        // help. No accelerator on purpose: a menu accelerator fires even while
        // typing in a field, and "?" / Cmd+/ must stay text there — the
        // renderer owns those keys and checks focus first.
        {
          label: 'Keyboard Shortcuts',
          click: () => {
            const win = getTargetWindow();
            if (win && !win.isDestroyed()) {
              win.webContents.send('menu:keyboard-shortcuts');
            }
          }
        },
        { type: 'separator' },
        {
          label: 'About Survey',
          click: showAboutDialog
        },
        {
          label: 'Check for Updates…',
          click: triggerCheckForUpdates
        },
        { type: 'separator' },
        {
          label: 'Survey website',
          click: () => {
            shell.openExternal('https://surveytool.app');
          }
        }
      ]
    }
  ];

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}

// File watchers storage
const fileWatchers = new Map();
let chokidar = null;

// Dynamically import chokidar (ES module)
(async () => {
  try {
    chokidar = await import('chokidar');
    console.log('Chokidar loaded successfully');
  } catch (err) {
    console.error('Failed to load chokidar:', err);
  }
})();

// ─── IPC Filesystem Path Allowlist (KAL-259) ────────────────────────────────
// Purpose: prevent a compromised renderer from supplying arbitrary host paths
// to the fs/fileWatcher/shell IPC handlers. Every renderer-supplied path must
// either live inside a static trusted root OR have been returned by a native
// OS dialog (user explicitly chose it).
//
// Design:
//  - dialogAllowedPaths: Set of paths (and their parent dirs) the user has
//    explicitly chosen via dialog:openFile / dialog:saveFile. Populated by
//    recordDialogPath() immediately after each dialog resolves.
//  - buildAllowedRoots(): static trusted directories computed once per call
//    (returns fresh strings; safe to call multiple times).
//  - assertAllowedPath(p, { forWrite }): resolves p then throws EPERM if it
//    is not inside any allowed root / dialog path. Call this as the FIRST
//    statement inside every handler that accepts a renderer-supplied path.
//
// Cross-restart trust: dialog-picked paths are persisted to userData and
// reloaded on startup (see dialogPathStore below), per Survey account (#2339), so a locally-stored
// Excel the user linked in a prior session — anywhere on disk, not just the
// CloudStorage/OneDrive roots — stays trusted after an app restart without
// forcing a fresh dialog pick. Only paths the user actually chose via a dialog
// are persisted, so this never widens the allowlist to arbitrary renderer input.

/** Files that the user explicitly picked via a dialog. */
const dialogAllowedPaths = new Set();

/**
 * Persist user-chosen paths to userData and reload them on the next launch, so a
 * previously-linked local Excel (anywhere on disk) stays trusted across restarts.
 * Best-effort; only ever stores paths the user picked via a dialog.
 * #2339: the list belongs to the signed-in Survey account (fs:setAccount from
 * the page); dialogAllowedPaths holds only that account's paths. See
 * src/electron/dialogPathStore.cjs.
 */
function dialogAllowStorePath() {
  try { return path.join(app.getPath('userData'), 'allowed-file-paths.json'); }
  catch (_) { return null; }
}
const dialogPathStore = createDialogPathStore({
  active: dialogAllowedPaths,
  read: () => {
    const store = dialogAllowStorePath();
    return store ? JSON.parse(fs.readFileSync(store, 'utf8')) : null;
  },
  write: (data) => {
    const store = dialogAllowStorePath();
    if (store) fs.writeFile(store, JSON.stringify(data), () => {});
  },
});

/**
 * Trust a user-chosen file for later reads, writes and watches, without another
 * dialog. Only the file, never its folder (#2348): picking ~/plan.pdf opened
 * the whole home folder to the page. The atomic writer makes its own temporary
 * file here in the main process, and Excel's "~$name" lock file beside a picked
 * workbook is answered through excelLockNamesBeside() below.
 */
function recordDialogPath(filePath) {
  if (!filePath || typeof filePath !== 'string') return;
  const resolved = path.resolve(filePath);
  dialogPathStore.record([resolved]);
}

/**
 * Return the list of static trusted root directories. Called fresh each time
 * so app.getPath() / os calls are never invoked before app is ready.
 */
function buildAllowedRoots() {
  return [
    path.resolve(app.getAppPath()),
    // userData is not a root: it is the app's own folder (#2339, isAppDataPath).
    path.resolve(os.tmpdir()),
    // macOS iCloud Drive / OneDrive via CloudStorage mount point
    path.resolve(path.join(os.homedir(), 'Library', 'CloudStorage')),
    // Windows / cross-platform OneDrive top-level folder
    path.resolve(path.join(os.homedir(), 'OneDrive')),
  ];
}

/**
 * Assert that `p` is an allowed filesystem path.
 *
 * Permitted if the resolved path equals or is a child of (using strict
 * path.sep prefix, NOT substring) any of the entries below, AND its real
 * location after following links is inside the real location of one of them:
 *   1. A static trusted root from buildAllowedRoots()
 *   2. A path in dialogAllowedPaths (user explicitly chose it via a dialog)
 *
 * Throws an Error with .code='EPERM' on rejection.
 *
 * @param {string} p - The renderer-supplied path to validate.
 * @param {{ forWrite?: boolean }} [opts]
 */
function assertAllowedPath(p, { forWrite = false } = {}) {
  if (!p || typeof p !== 'string') {
    const err = new Error(`fs allowlist: invalid path argument (${JSON.stringify(p)})`);
    err.code = 'EPERM';
    throw err;
  }
  const resolved = path.resolve(p);

  // #2339: userData (the picked-files list, the Microsoft sign-in cache,
  // Chromium's profile and web cache) is never the page's, even when it sits
  // inside a dialog-picked folder.
  if (isAppDataPath(resolved, { userData: app.getPath('userData') })) {
    const err = new Error(`fs allowlist: the app's own folder is not readable or writable from the page: ${resolved}`);
    err.code = 'EPERM';
    throw err;
  }

  // KAL-369: the path text must be inside a dialog-chosen path or a static
  // root (exact match or child, as before) AND its real location on disk,
  // after following links, must be inside the real location of one of them.
  // This closes the symlink / junction bypass of the text-only check. See
  // src/electron/fsPathGuard.cjs.
  if (isPathAllowed(resolved, { entries: [...dialogAllowedPaths, ...buildAllowedRoots()] })) {
    return; // permitted
  }

  const err = new Error(
    `fs allowlist: path not in allowed roots${forWrite ? ' (write)' : ''}: ${resolved}`
  );
  err.code = 'EPERM';
  throw err;
}
// ────────────────────────────────────────────────────────────────────────────

ipcMain.handle('analytics:track', async (event, input = {}) => {
  const senderUrl = String(event.senderFrame?.url || '');
  const trustedSender = isTrustedElectronAnalyticsSender({
    senderWebContents: event.sender,
    mainWebContents: surveyMainWindow?.webContents,
    senderUrl,
    development: process.env.NODE_ENV === 'development',
    devPort: DEV_PORT,
    appPath: app.getAppPath(),
    platform: process.platform,
  });
  if (!trustedSender) return { ok: false, status: 403, contentType: 'application/json', body: { accepted: false } };

  const accessToken = typeof input?.accessToken === 'string' ? input.accessToken : '';
  const payload = input?.payload && typeof input.payload === 'object' ? input.payload : null;
  let body = '';
  try { body = JSON.stringify(payload); } catch { /* handled below */ }
  if (!/^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(accessToken)
    || !body || Buffer.byteLength(body) > SURVEY_ANALYTICS_MAX_BYTES) {
    return { ok: false, status: 400, contentType: 'application/json', body: { accepted: false } };
  }

  try {
    const result = await fetch(SURVEY_ANALYTICS_PROXY_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body,
      signal: AbortSignal.timeout(5_000),
    });
    const contentType = result.headers.get('content-type') || '';
    const responseBody = contentType.includes('application/json')
      ? await result.json().catch(() => null)
      : null;
    return { ok: result.ok, status: result.status, contentType, body: responseBody };
  } catch {
    return { ok: false, status: 0, contentType: 'application/json', body: { accepted: false } };
  }
});

ipcMain.handle('dialog:openFile', async (event, options = {}) => {
  const { canceled, filePaths } = await dialog.showOpenDialog({
    title: options.title || 'Open file',
    defaultPath: options.defaultPath,
    filters: options.filters || [{ name: 'PDF files', extensions: ['pdf'] }],
    properties: ['openFile']
  });

  if (canceled || !filePaths || filePaths.length === 0) {
    return { canceled: true };
  }

  const filePath = filePaths[0];

  // Register the user-chosen path so future reads/writes/watches are permitted
  // without requiring another dialog (covers the file and its parent dir).
  recordDialogPath(filePath);

  try {
    // Read async (fs.promises) so a large PDF doesn't block the main-process event
    // loop, and return a Uint8Array which IPC transfers over the fast binary path
    // instead of serializing a million-element plain number array.
    const data = await fs.promises.readFile(filePath);
    const stats = await fs.promises.stat(filePath);
    const fileName = path.basename(filePath);

    return {
      canceled: false,
      filePath,
      fileName,
      fileSize: stats.size,
      data: new Uint8Array(data)
    };
  } catch (error) {
    console.error('Failed to read file:', error);
    throw error;
  }
});

ipcMain.handle('dialog:saveFile', async (event, { title, defaultPath, filters, data }) => {
  const { canceled, filePath } = await dialog.showSaveDialog({
    title,
    defaultPath,
    filters
  });

  if (canceled || !filePath) {
    return { canceled: true };
  }

  // Register the user-chosen save path so future writes to the same location
  // (e.g. re-export, overwrite) are permitted without another dialog.
  recordDialogPath(filePath);

  try {
    // data is expected to be a Buffer or Uint8Array sent from renderer
    await writeFileAtomic(filePath, data);
    return { canceled: false, filePath };
  } catch (error) {
    console.error('Failed to save file:', error);
    throw error;
  }
});

ipcMain.handle('shell:openPath', async (event, filePath) => {
  if (typeof filePath !== 'string' || !filePath) {
    return 'Invalid file path';
  }
  if (!isOpenableSpreadsheet(filePath)) {
    return 'Only spreadsheet files can be opened';
  }
  assertAllowedPath(filePath);
  // On macOS, use the native 'open' command which works more reliably than shell.openPath.
  // Use spawn with shell:false so the path is passed as a literal argv element — the shell
  // never interprets it, so backticks, $(), ;, newlines etc. in the path can't run commands.
  if (process.platform === 'darwin') {
    return new Promise((resolve) => {
      const child = spawn('open', [filePath], { shell: false });
      child.on('error', (error) => {
        console.error('Failed to open file with open command:', error);
        resolve(error.message);
      });
      child.on('close', (code) => {
        resolve(code === 0 ? '' : `open exited with code ${code}`);
      });
    });
  }

  // On other platforms, use the standard shell.openPath
  return await shell.openPath(filePath);
});

// The spelling rows of Survey's text-box menu (see 'editable-context-menu').
ipcMain.handle('spelling:replace', async (event, word) => {
  if (typeof word !== 'string' || !word) return false;
  event.sender.replaceMisspelling(word);
  return true;
});
ipcMain.handle('spelling:addWord', async (event, word) => {
  if (typeof word !== 'string' || !word.trim()) return false;
  return event.sender.session.addWordToSpellCheckerDictionary(word.trim());
});

ipcMain.handle('shell:openExternal', async (event, url) => {
  // Only open web/mail links externally. All app callers pass http(s) URLs
  // (survey web links, Stripe checkout, the GitHub repo); reject anything else
  // (file:, javascript:, custom schemes) so a crafted URL can't launch them.
  const allowedProtocols = ['http:', 'https:', 'mailto:'];
  try {
    const parsed = new URL(url);
    if (!allowedProtocols.includes(parsed.protocol)) {
      console.warn(`Rejected openExternal URL with disallowed protocol: ${url}`);
      return '';
    }
  } catch {
    console.warn(`Rejected openExternal with invalid URL: ${url}`);
    return '';
  }
  return await shell.openExternal(url);
});

// KAL-1078: a sign-in opens in the person's own browser and answers on this
// computer (src/electron/browserSignIn.cjs).
const browserSignIn = createBrowserSignIn({
  appName: 'Survey',
  isFinishPage,
  openExternal: (url) => shell.openExternal(url),
  onConsent: (finish) => {
    if (surveyMainWindow && !surveyMainWindow.isDestroyed()) surveyMainWindow.webContents.send('sheetSync:consent', finish);
  },
  onAnswer: () => {
    if (!surveyMainWindow || surveyMainWindow.isDestroyed()) return;
    if (surveyMainWindow.isMinimized()) surveyMainWindow.restore();
    surveyMainWindow.show();
    app.focus({ steal: true });
    surveyMainWindow.focus();
  },
});
function signInPage(url) {
  const { protocol, hostname, href } = new URL(url);
  const local = protocol === 'http:' && (hostname === '127.0.0.1' || hostname === 'localhost'); // a test server
  if (protocol !== 'https:' && !local) throw new Error('Not a sign-in page');
  return href;
}
ipcMain.handle('signIn:start', () => browserSignIn.start());
ipcMain.handle('signIn:open', (_event, url) => browserSignIn.open(signInPage(url)));
ipcMain.handle('signIn:openConsent', (_event, url) => browserSignIn.openConsent(signInPage(url)));
ipcMain.handle('signIn:cancel', () => browserSignIn.cancel());

// #2339: the page says which Survey account is signed in (null when none), so
// only that account's dialog-picked files stay trusted.
ipcMain.handle('fs:setAccount', async (_event, userId) => {
  const id = typeof userId === 'string' && userId.length <= 200 ? userId : null;
  dialogPathStore.setAccount(id);
  return { ok: true };
});

ipcMain.handle('fs:readFile', async (event, path) => {
  assertAllowedPath(path);
  try {
    const data = await fs.promises.readFile(path);
    return data; // Returns Buffer (Uint8Array on the renderer)
  } catch (error) {
    console.error('Failed to read file:', error);
    throw error;
  }
});

ipcMain.handle('fs:writeFile', async (event, { path: filePath, data }) => {
  assertAllowedPath(filePath, { forWrite: true });
  try {
    const dir = path.dirname(filePath);
    if (dir) {
      await fs.promises.mkdir(dir, { recursive: true });
    }
    await fs.promises.writeFile(filePath, Buffer.from(data));
    return { success: true };
  } catch (error) {
    console.error('Failed to write file:', error);
    throw error;
  }
});

ipcMain.handle('fs:appendFile', async (event, { path: filePath, data }) => {
  assertAllowedPath(filePath, { forWrite: true });
  try {
    const dir = path.dirname(filePath);
    if (dir) {
      await fs.promises.mkdir(dir, { recursive: true });
    }
    await fs.promises.appendFile(filePath, Buffer.from(data));
    return { success: true };
  } catch (error) {
    console.error('Failed to append file:', error);
    throw error;
  }
});

// Diagnostics: clear a folder's contents (files + subfolders), recreating the folder.
// Guarded by the path allowlist (assertAllowedPath) so only trusted roots are writable.
// The old includes('TestLogs') substring check was bypassable (e.g. a path containing
// "TestLogs" anywhere in it, even in unrelated segments); replaced with the strict
// allowlist guard per KAL-259.
// KAL-369: the allowlist alone still let this recursive delete wipe a whole
// trusted root (all of OneDrive, tmp) or any dialog-picked folder.
// Save Log's TestLogs folder in the app folder is the only caller, so that
// exact folder is the only one that may be cleared.
const DIAGNOSTICS_CLEARABLE_DIRS = () => [path.join(app.getAppPath(), 'TestLogs')];
ipcMain.handle('fs:clearDir', async (event, dirPath) => {
  assertAllowedPath(dirPath, { forWrite: true });
  if (!isClearableDirectory(dirPath, DIAGNOSTICS_CLEARABLE_DIRS())) {
    const err = new Error(`fs:clearDir refused: only the diagnostics folder may be cleared: ${path.resolve(String(dirPath))}`);
    err.code = 'EPERM';
    throw err;
  }
  try {
    if (fs.existsSync(dirPath)) {
      fs.rmSync(dirPath, { recursive: true, force: true });
    }
    fs.mkdirSync(dirPath, { recursive: true });
    return { success: true };
  } catch (error) {
    console.error('Failed to clear directory:', error);
    throw error;
  }
});

// Diagnostics: full-window screenshot via Electron's native webContents.capturePage().
// Returns a Node Buffer (PNG bytes) — IPC deserializes it as Uint8Array on the renderer side.
ipcMain.handle('screenshot:capturePage', async (event) => {
  try {
    const image = await event.sender.capturePage();
    return image.toPNG();
  } catch (error) {
    console.error('Failed to capture page:', error);
    throw error;
  }
});

ipcMain.handle('fs:fileExists', async (event, filePath) => {
  try {
    assertAllowedPath(filePath);
  } catch (err) {
    if (err.code !== 'EPERM' || typeof filePath !== 'string') throw err;
    // Not in the allowlist: treat as non-existent, except a picked workbook's lock file.
    const locks = excelLockNamesBeside(path.dirname(filePath), dialogAllowedPaths);
    if (!locks.has(path.basename(filePath).toLowerCase())) return false;
  }
  try {
    return fs.existsSync(filePath);
  } catch (error) {
    return false;
  }
});

ipcMain.handle('fs:getFileStats', async (event, filePath) => {
  assertAllowedPath(filePath);
  try {
    const stats = fs.statSync(filePath);
    return {
      mtime: stats.mtime.toISOString(),
      size: stats.size,
      isFile: stats.isFile(),
      isDirectory: stats.isDirectory()
    };
  } catch (error) {
    return null;
  }
});

ipcMain.handle('os:getHomeDir', async () => {
  const os = require('os');
  return os.homedir();
});

ipcMain.handle('fs:listDir', async (event, dirPath) => {
  // The folder of a picked workbook shows only that workbook's Excel lock file.
  const locks = excelLockNamesBeside(dirPath, dialogAllowedPaths);
  let onlyLocks = false;
  try {
    assertAllowedPath(dirPath);
  } catch (err) {
    if (err.code !== 'EPERM' || locks.size === 0) throw err;
    onlyLocks = true;
  }
  try {
    if (!fs.existsSync(dirPath)) {
      return [];
    }
    const names = fs.readdirSync(dirPath);
    return onlyLocks ? names.filter((name) => locks.has(name.toLowerCase())) : names;
  } catch (error) {
    console.error('Failed to list directory:', error);
    return [];
  }
});

// Atomic replacement keeps the previous file intact until new bytes are flushed.
ipcMain.handle('fs:writeFileAtomic', async (event, { path: filePath, data }) => {
  // Guard before the writer derives its unique sibling temporary path.
  assertAllowedPath(filePath, { forWrite: true });
  return writeFileAtomic(filePath, data);
});

// File watcher handlers
ipcMain.handle('fileWatcher:start', async (event, { filePath, watchId }) => {
  assertAllowedPath(filePath);
  try {
    if (!chokidar) {
      throw new Error('File watcher not initialized');
    }

    // Stop existing watcher if any
    if (fileWatchers.has(watchId)) {
      fileWatchers.get(watchId).close();
    }

    // Create new watcher with debouncing
    const watcher = chokidar.default.watch(filePath, {
      persistent: true,
      ignoreInitial: true,
      awaitWriteFinish: {
        stabilityThreshold: 500,
        pollInterval: 100
      }
    });

    // Guard every send: if the renderer closed its tab/window, event.sender is
    // destroyed and send() would throw repeatedly on each filesystem event.
    const safeSend = (channel, payload) => {
      if (!event.sender.isDestroyed()) event.sender.send(channel, payload);
    };

    // Handle file changes
    watcher.on('change', (path) => {
      safeSend('fileWatcher:changed', { watchId, filePath: path, event: 'change' });
    });

    // Handle file deletion
    watcher.on('unlink', (path) => {
      safeSend('fileWatcher:changed', { watchId, filePath: path, event: 'unlink' });
    });

    watcher.on('error', (error) => {
      console.error('File watcher error:', error);
      safeSend('fileWatcher:error', { watchId, error: error.message });
    });

    // If the renderer goes away before fileWatcher:stop is called, auto-close the
    // watcher so it stops firing on a destroyed WebContents.
    event.sender.once('destroyed', () => {
      try { watcher.close(); } catch (_e) { /* ignore */ }
      fileWatchers.delete(watchId);
    });

    fileWatchers.set(watchId, watcher);
    return { success: true };
  } catch (error) {
    console.error('Failed to start file watcher:', error);
    throw error;
  }
});

ipcMain.handle('fileWatcher:stop', async (event, watchId) => {
  try {
    if (fileWatchers.has(watchId)) {
      await fileWatchers.get(watchId).close();
      fileWatchers.delete(watchId);
    }
    return { success: true };
  } catch (error) {
    console.error('Failed to stop file watcher:', error);
    throw error;
  }
});

// UX 2026-04-23: Custom Print Panel — enumerate installed printers for the
// panel's destination picker. Prefers the modern async API and falls back to
// the deprecated sync one if the Electron version lacks it.
ipcMain.handle('print:list-printers', async (event) => {
  try {
    const webContents = event?.sender;
    if (!webContents) return [];
    if (typeof webContents.getPrintersAsync === 'function') {
      const printers = await webContents.getPrintersAsync();
      return Array.isArray(printers) ? printers : [];
    }
    if (typeof webContents.getPrinters === 'function') {
      return webContents.getPrinters();
    }
    return [];
  } catch (error) {
    console.warn('[print:list-printers] failed:', error?.message || error);
    return [];
  }
});

// UX 2026-04-23: Fire the real print job from the renderer's webContents with
// the Print Panel's options. Runs non-silent by default so the OS print
// confirmation shows (copies, duplex, pageSize, deviceName all flow through).
ipcMain.handle('print:job', async (event, options = {}) => {
  try {
    const webContents = event?.sender;
    if (!webContents) return { ok: false, error: 'no webContents' };
    const printOptions = {
      silent: options.silent === true,
      printBackground: options.printBackground !== false,
      color: options.color !== false,
      landscape: options.landscape === true,
      copies: Math.max(1, parseInt(options.copies, 10) || 1),
      collate: options.collate !== false,
      pageRanges: Array.isArray(options.pageRanges) ? options.pageRanges : undefined,
    };
    if (options.deviceName) printOptions.deviceName = options.deviceName;
    if (options.duplexMode) printOptions.duplexMode = options.duplexMode;
    if (options.pageSize) printOptions.pageSize = options.pageSize;
    if (options.margins) printOptions.margins = options.margins;
    return await new Promise((resolve) => {
      webContents.print(printOptions, (success, failureReason) => {
        if (success) resolve({ ok: true });
        else resolve({ ok: false, error: failureReason || 'print canceled or failed' });
      });
    });
  } catch (error) {
    console.error('[print:job] error:', error);
    return { ok: false, error: error?.message || String(error) };
  }
});

// UX 2026-04-24: Silent-print pipeline — receives the composed print HTML
// from the renderer, loads it into a hidden BrowserWindow, fires a silent
// webContents.print() with the chosen device + options, then closes the
// hidden window. Skips the OS print dialog entirely so the custom Print
// Panel acts as the single source of truth for every option.
ipcMain.handle('print:html-silent', async (event, payload = {}) => {
  const { html, options = {} } = payload || {};
  if (!html || typeof html !== 'string') return { ok: false, error: 'no html' };
  let hidden = null;
  try {
    hidden = new BrowserWindow({
      show: false,
      width: 800,
      height: 1000,
      webPreferences: {
        offscreen: false,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    const dataUrl = 'data:text/html;charset=utf-8,' + encodeURIComponent(html);
    await hidden.loadURL(dataUrl);
    await new Promise((r) => setTimeout(r, 50));
    const printOptions = {
      silent: true,
      printBackground: options.printBackground !== false,
      color: options.color !== false,
      landscape: options.landscape === true,
      copies: Math.max(1, parseInt(options.copies, 10) || 1),
      collate: options.collate !== false,
    };
    if (options.deviceName) printOptions.deviceName = options.deviceName;
    if (options.duplexMode) printOptions.duplexMode = options.duplexMode;
    if (options.pageSize) printOptions.pageSize = options.pageSize;
    if (options.margins) printOptions.margins = options.margins;
    if (options.pageRanges) printOptions.pageRanges = options.pageRanges;
    console.log('[print:html-silent] dispatch with options:', printOptions);
    const result = await new Promise((resolve) => {
      hidden.webContents.print(printOptions, (success, failureReason) => {
        if (success) resolve({ ok: true });
        else resolve({ ok: false, error: failureReason || 'print canceled or failed' });
      });
    });
    return result;
  } catch (error) {
    console.error('[print:html-silent] error:', error);
    return { ok: false, error: error?.message || String(error) };
  } finally {
    try { if (hidden && !hidden.isDestroyed()) hidden.close(); } catch {}
  }
});

// UX 2026-04-24: companion to silent print — when the user picks
// "Save as PDF" as the destination, render the composed HTML to a real
// PDF on disk via webContents.printToPDF and prompt the user for a
// save location. Honors the same per-page @page CSS so mixed paper
// sizes survive the round-trip.
ipcMain.handle('print:html-to-pdf', async (event, payload = {}) => {
  const { html, suggestedName = 'Print.pdf', options = {} } = payload || {};
  if (!html || typeof html !== 'string') return { ok: false, error: 'no html' };
  let hidden = null;
  try {
    const parentWindow = BrowserWindow.fromWebContents(event.sender) || null;
    const saveResult = await dialog.showSaveDialog(parentWindow, {
      title: 'Save print output as PDF',
      defaultPath: suggestedName,
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (saveResult.canceled || !saveResult.filePath) {
      return { ok: false, error: 'canceled' };
    }
    hidden = new BrowserWindow({
      show: false,
      width: 800,
      height: 1000,
      webPreferences: {
        offscreen: false,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    const dataUrl = 'data:text/html;charset=utf-8,' + encodeURIComponent(html);
    await hidden.loadURL(dataUrl);
    await new Promise((r) => setTimeout(r, 100));
    const pdfBuffer = await hidden.webContents.printToPDF({
      printBackground: options.printBackground !== false,
      preferCSSPageSize: true,
      landscape: options.landscape === true,
    });
    fs.writeFileSync(saveResult.filePath, pdfBuffer);
    console.log('[print:html-to-pdf] wrote', saveResult.filePath, pdfBuffer.length, 'bytes');
    return { ok: true, filePath: saveResult.filePath };
  } catch (error) {
    console.error('[print:html-to-pdf] error:', error);
    return { ok: false, error: error?.message || String(error) };
  } finally {
    try { if (hidden && !hidden.isDestroyed()) hidden.close(); } catch {}
  }
});

// UX 2026-04-22: Push the current Save Log dump to the Survey repo's "logs"
// branch on GitHub, using whatever `gh` CLI auth the user already has. Each
// save lands as its own timestamped file tagged with the device (platform +
// hostname) so Mac / Windows / other-device logs never overwrite each other.
// Returns { ok, url, error }. Never throws — worst case returns ok:false.
ipcMain.handle('logs:pushToGithub', async (event, payload = {}) => {
  const { content, fallbackToken } = payload;
  try {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const platformTag = process.platform === 'darwin'
      ? 'mac'
      : process.platform === 'win32'
        ? 'windows'
        : process.platform === 'linux' ? 'linux' : process.platform;
    const hostname = (os.hostname() || 'unknown')
      .replace(/\.local$/i, '')
      .replace(/[^a-zA-Z0-9_-]/g, '-')
      .toLowerCase();
    const baseFilename = `${platformTag}-${hostname}-${timestamp}.log`;
    // The installed app keeps the log on this computer and shows the file. The
    // upload is for developers only: the repo is public, and a log names the
    // computer, the signed-in email and the files that were open (KAL-1025).
    if (app.isPackaged) {
      await fs.promises.mkdir(LOGS_ROOT, { recursive: true });
      const filePath = path.join(LOGS_ROOT, baseFilename);
      await fs.promises.writeFile(filePath, String(content ?? ''), 'utf8');
      shell.showItemInFolder(filePath);
      return { ok: true, local: true, filename: baseFilename };
    }
    const b64 = Buffer.from(String(content ?? ''), 'utf-8').toString('base64');
    const makeFilename = (attempt) => {
      if (attempt <= 0) return baseFilename;
      const suffix = `${process.pid}-${Date.now().toString(36)}-${attempt}`;
      return baseFilename.replace(/\.log$/i, `-${suffix}.log`);
    };

    console.log(`[logs:pushToGithub] uploading ${baseFilename} (${b64.length} base64 chars)`);

    // UX 2026-04-22: send the JSON body (incl. base64 log content) via stdin,
    // not as CLI args. Passing a ~100KB base64 blob as `-f content=...` blows
    // Windows' command-line length cap and surfaces to the user as ENAMETOOLONG.
    // Stdin has no such limit on any OS (mac/win/linux), so this is the portable fix.
    const uploadViaGh = (filename, attempt) => new Promise((resolve) => {
      const commitMessage = `save-log from ${platformTag} (${hostname}) @ ${timestamp}`;
      const ghBody = JSON.stringify({
        message: attempt > 0 ? `${commitMessage} retry ${attempt}` : commitMessage,
        content: b64,
        branch: 'logs',
      });
      const child = spawn('gh', [
        'api',
        '--method', 'PUT',
        '/repos/IsaiahCalvo/Survey/contents/' + filename,
        '--input', '-'
      ], { shell: false });
      let out = '';
      let err = '';
      child.stdout.on('data', (d) => { out += d.toString(); });
      child.stderr.on('data', (d) => { err += d.toString(); });
      child.on('error', (e) => resolve({ ok: false, error: `gh spawn failed: ${e.message}` }));
      child.on('close', (code) => {
        if (code === 0) {
          let url = null;
          try { url = JSON.parse(out)?.content?.html_url || null; } catch {}
          resolve({ ok: true, url, filename });
        } else {
          resolve({ ok: false, error: `gh exited ${code}: ${err.trim() || out.trim()}`, filename });
        }
      });
      try {
        child.stdin.write(ghBody);
        child.stdin.end();
      } catch (stdinErr) {
        resolve({ ok: false, error: `gh stdin write failed: ${stdinErr?.message || stdinErr}`, filename });
      }
    });

    let ghResult = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const filename = makeFilename(attempt);
      ghResult = await uploadViaGh(filename, attempt);
      if (ghResult.ok) break;
      if (!/HTTP 409|Conflict|is at .* expected/i.test(String(ghResult.error || ''))) break;
      console.warn(`[logs:pushToGithub] gh conflict retry ${attempt + 1}/2 — ${ghResult.error}`);
      await new Promise((r) => setTimeout(r, 300 + attempt * 400));
    }

    if (ghResult.ok) {
      console.log(`[logs:pushToGithub] pushed via gh — ${ghResult.url || ghResult.filename}`);
      return ghResult;
    }
    console.warn(`[logs:pushToGithub] gh path failed — ${ghResult.error}`);

    // UX 2026-04-25: Fallback path for end-user Windows installs that don't
    // have the `gh` CLI on PATH. We use Electron's built-in Node fetch with
    // a token baked into the renderer bundle at build time and forwarded
    // through the IPC payload. Same auto-triage workflow fires on the
    // logs branch as the gh path.
    if (!fallbackToken) {
      const reason = `gh failed and no fallback token was provided (${ghResult.error})`;
      console.warn(`[logs:pushToGithub] ${reason}`);
      return { ok: false, error: reason, filename: ghResult.filename || baseFilename };
    }

    try {
      let lastReason = 'not attempted';
      let lastFilename = baseFilename;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const filename = makeFilename(attempt + 3);
        lastFilename = filename;
        const commitMessage = `save-log from ${platformTag} (${hostname}) @ ${timestamp}`;
        const res = await fetch(
          `https://api.github.com/repos/IsaiahCalvo/Survey/contents/${filename}`,
          {
            method: 'PUT',
            headers: {
              Authorization: `token ${fallbackToken}`,
              Accept: 'application/vnd.github+json',
              'Content-Type': 'application/json',
              'User-Agent': 'survey-electron-savelog'
            },
            body: JSON.stringify({
              message: attempt > 0 ? `${commitMessage} retry ${attempt}` : commitMessage,
              content: b64,
              branch: 'logs'
            })
          }
        );
        if (res.ok) {
          let url = null;
          try {
            const data = await res.json();
            url = data?.content?.html_url || null;
          } catch {}
          console.log(`[logs:pushToGithub] pushed via fetch fallback — ${url || filename}`);
          return { ok: true, url, filename };
        }
        let reason = `HTTP ${res.status}`;
        try {
          const errBody = await res.json();
          if (errBody?.message) reason += `: ${errBody.message.slice(0, 120)}`;
        } catch {}
        lastReason = reason;
        if (res.status !== 409) break;
        console.warn(`[logs:pushToGithub] fetch fallback conflict retry ${attempt + 1}/2 — ${reason}`);
        await new Promise((r) => setTimeout(r, 300 + attempt * 400));
      }
      console.warn(`[logs:pushToGithub] fetch fallback failed — ${lastReason}`);
      return { ok: false, error: `gh failed (${ghResult.error}); fetch fallback ${lastReason}`, filename: lastFilename };
    } catch (fetchErr) {
      const msg = fetchErr?.message || String(fetchErr);
      console.warn(`[logs:pushToGithub] fetch fallback threw — ${msg}`);
      return { ok: false, error: `gh failed (${ghResult.error}); fetch fallback threw: ${msg}`, filename: ghResult.filename || baseFilename };
    }
  } catch (error) {
    console.error('[logs:pushToGithub] unexpected error:', error);
    return { ok: false, error: error?.message || String(error) };
  }
});

// 2026-04-29 — Local snapshot save fired alongside the GitHub push. Each invocation
// creates a dated subfolder under <project-root>/Logs/ containing console.log,
// network.json, and summary.json. After writing, prunes the Logs folder to the
// 20 most-recent snapshots — older folders get fully removed (recursive rmSync).
// 2026-06-04 — Renderer pulls the continuous main-process console log at
// Cmd+Shift+L time. This is the robust source of truth: it spans launch through
// every reload/realm, unlike the in-page buffer which resets on navigation.
ipcMain.handle('logs:readContinuous', async () => {
  try {
    const txt = await fs.promises.readFile(CONTINUOUS_LOG_PATH, 'utf8');
    return { ok: true, text: txt };
  } catch (e) {
    return { ok: false, text: '', error: e?.message || String(e) };
  }
});

ipcMain.handle('logs:saveSnapshot', async (event, payload = {}) => {
  const MAX_SNAPSHOTS = 20;
  try {
    const startedAt = Date.now();
    const { consoleText = '', network = [], summary = {}, extraFiles = [] } = payload;
    const logsRoot = LOGS_ROOT;
    await fs.promises.mkdir(logsRoot, { recursive: true });

    const now = new Date();
    const stamp = now.toISOString().replace(/[:.]/g, '-').replace('T', '_').slice(0, 19);
    const snapshotDir = path.join(logsRoot, stamp);
    await fs.promises.mkdir(snapshotDir, { recursive: true });

    const extraFileWrites = Array.isArray(extraFiles)
      ? extraFiles
        .filter((file) => file && typeof file.name === 'string' && /^[a-zA-Z0-9._-]+$/.test(file.name))
        .slice(0, 20)
        .map((file) => fs.promises.writeFile(
          path.join(snapshotDir, file.name),
          typeof file.content === 'string' ? file.content : JSON.stringify(file.content ?? null, null, 2),
          'utf8'
        ))
      : [];

    await Promise.all([
      fs.promises.writeFile(path.join(snapshotDir, 'console.log'), String(consoleText), 'utf8'),
      fs.promises.writeFile(
        path.join(snapshotDir, 'network.json'),
        JSON.stringify(Array.isArray(network) ? network : [], null, 2),
        'utf8'
      ),
      fs.promises.writeFile(
        path.join(snapshotDir, 'summary.json'),
        JSON.stringify({ ...summary, savedAtIso: now.toISOString(), snapshotName: stamp }, null, 2),
        'utf8'
      ),
      ...extraFileWrites
    ]);

    // Prune to MAX_SNAPSHOTS most-recent dated subfolders. Anything that isn't a
    // dated stamp is left alone so the existing top-level "1.log" file the user
    // already has is untouched.
    const STAMP_RE = /^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}$/;
    const entries = (await fs.promises.readdir(logsRoot, { withFileTypes: true }))
      .filter((d) => d.isDirectory() && STAMP_RE.test(d.name))
      .map((d) => d.name)
      .sort(); // ISO-like stamp sorts oldest-first lexicographically.
    const removed = [];
    while (entries.length > MAX_SNAPSHOTS) {
      const oldest = entries.shift();
      try {
        await fs.promises.rm(path.join(logsRoot, oldest), { recursive: true, force: true });
        removed.push(oldest);
      } catch (rmErr) {
        console.warn('[logs:saveSnapshot] failed to remove old snapshot', oldest, rmErr?.message);
      }
    }

    const durationMs = Date.now() - startedAt;
    console.log(`[logs:saveSnapshot] wrote ${snapshotDir} (pruned ${removed.length} old, ${durationMs}ms async)`);
    return { ok: true, dir: snapshotDir, pruned: removed, durationMs };
  } catch (error) {
    console.error('[logs:saveSnapshot] unexpected error:', error);
    return { ok: false, error: error?.message || String(error) };
  }
});

// Microsoft sign-in via the SYSTEM browser with main-process token custody
// (PLAN.md Amendment 2026-06-08(b) #5). Registers msauth:signIn / getAccessToken /
// status / signOut. The embedded oauth:openWindow flow below stays as the legacy
// fallback while this rolls out.
const { registerMicrosoftAuthIpc } = require('./electron/msalAuthMain.js');
registerMicrosoftAuthIpc({ ipcMain, app, shell, safeStorage });

// Origin allowlist guarding the legacy embedded OAuth window below (KAL-289).
const { validateOAuthWindowRequest, isRedirectCallback } = require('./electron/oauthWindowPolicy.cjs');

// OAuth window handler for Microsoft authentication
// Opens a separate window for OAuth flow, captures the redirect, and returns the result
ipcMain.handle('oauth:openWindow', async (event, { authUrl, redirectUri }) => {
  return new Promise((resolve, reject) => {
    // KAL-289: both URLs are checked against a hard-coded origin allowlist
    // BEFORE any window is created. Previously only the auth URL's scheme was
    // validated and the redirect URI was trusted verbatim, so a redirect URI of
    // "https://" prefix-matched the first navigation and leaked the
    // authorization code back to the caller. Fails closed: an unrecognised
    // origin gets no window, no navigation and no code. See
    // src/electron/oauthWindowPolicy.cjs for the allowlist and the rationale.
    const policy = validateOAuthWindowRequest({ authUrl, redirectUri });
    if (!policy.ok) {
      // Log the refusal reason and the offending ORIGIN only — never the full
      // URL, which can carry an authorization code or token.
      console.warn(
        '[oauth:openWindow] refused',
        policy.error,
        policy.origin ? `origin=${policy.origin}` : ''
      );
      resolve({ success: false, error: policy.error });
      return;
    }
    const allowedRedirect = policy.redirect;
    const authWindow = new BrowserWindow({
      width: 500,
      height: 700,
      show: true,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
      },
      // Make it a child of the main window
      parent: BrowserWindow.fromWebContents(event.sender),
      modal: false,
      title: 'Sign in to Microsoft',
    });

    // Remove menu bar from auth window
    authWindow.setMenuBarVisibility(false);

    // Track if we've already resolved (to prevent double resolution)
    let resolved = false;

    // Listen for navigation to the redirect URI
    const handleNavigation = (url) => {
      if (resolved) return;

      // Check if this is the redirect URL. Origin + path equality, never a
      // string prefix match (KAL-289).
      if (isRedirectCallback(url, allowedRedirect)) {
        resolved = true;

        // Close the auth window
        authWindow.close();

        // Return the full redirect URL so MSAL can parse it
        resolve({ success: true, url: url });
      }
    };

    // Listen for URL changes
    authWindow.webContents.on('will-navigate', (e, url) => {
      handleNavigation(url);
    });

    authWindow.webContents.on('will-redirect', (e, url) => {
      handleNavigation(url);
    });

    // Also check after page loads (for hash-based redirects)
    authWindow.webContents.on('did-navigate', (e, url) => {
      handleNavigation(url);
    });

    authWindow.webContents.on('did-navigate-in-page', (e, url) => {
      handleNavigation(url);
    });

    // Handle window close (user cancelled)
    authWindow.on('closed', () => {
      if (!resolved) {
        resolved = true;
        resolve({ success: false, error: 'User cancelled authentication' });
      }
    });

    // Handle load errors
    authWindow.webContents.on('did-fail-load', (event, errorCode, errorDescription) => {
      // Ignore aborted loads (happens during redirects)
      if (errorCode === -3) return;

      if (!resolved) {
        resolved = true;
        authWindow.close();
        resolve({ success: false, error: `Failed to load: ${errorDescription}` });
      }
    });

    // Load the auth URL (the allowlist-validated, re-serialised copy).
    authWindow.loadURL(policy.authUrl);
  });
});

// #2351: quitting (File > Quit, Cmd+Q, the window's close button) with
// unsaved marks on local files asks first, in one prompt listing them:
// Save / Don't Save / Cancel, as Drawboard and desktop editors do. Survey
// never writes a local PDF on quit without that answer. This listener is
// registered before the save-before-quit one below and runs first; while it
// waits it holds isQuitting so that one stands by, then quits again.
let quitCheckPassed = false;
let quitCheckRunning = false;
let quitReplySeq = 0;
const quitReplyWaiters = new Map();

ipcMain.on('app:quitReply', (_event, reply) => {
  const waiter = quitReplyWaiters.get(reply?.requestId);
  if (!waiter) return;
  quitReplyWaiters.delete(reply.requestId);
  waiter(reply);
});
// A failed save cancels the quit (below); the next quit asks again.
ipcMain.on('app:saveComplete', (_event, result) => {
  if (result?.saved === false) quitCheckPassed = false;
});

function askPageForQuit(win, channel, timeoutMs, payload = {}) {
  return new Promise((resolve) => {
    const requestId = ++quitReplySeq;
    const timer = setTimeout(() => { quitReplyWaiters.delete(requestId); resolve(null); }, timeoutMs);
    quitReplyWaiters.set(requestId, (reply) => { clearTimeout(timer); resolve(reply); });
    try { win.webContents.send(channel, { ...payload, requestId }); }
    catch (_) { clearTimeout(timer); quitReplyWaiters.delete(requestId); resolve(null); }
  });
}

// Resolves 'nothing' when no file is unsaved, else true to go on, false to stay.
async function runQuitCheck(win, doing = 'quitting') {
  // An older page that doesn't answer: nothing to ask about, quit as before.
  const listed = await askPageForQuit(win, 'app:quitListUnsaved', 1500);
  const names = Array.isArray(listed?.names)
    ? listed.names.filter((name) => typeof name === 'string' && name).slice(0, 20)
    : [];
  if (names.length === 0) return 'nothing';
  const kept = new Set(Array.isArray(listed?.keptInSurvey) ? listed.keptInSurvey : []);
  if (!win.isVisible()) win.show();
  const { response } = await dialog.showMessageBox(win, quitPromptFor(names, kept, doing));
  if (response === 2) return false;
  // Save writes each file (the same as Ctrl+S); Don't Save drops the marks.
  // No answer from the page, or a failed save, keeps the app open.
  const done = await askPageForQuit(win, 'app:quitDecision', 60000, { decision: response === 0 ? 'save' : 'discard' });
  return done?.ok === true;
}

// A file whose marks Survey keeps either way (a Ctrl+O file: only its PDF on
// this computer is behind) is never said to lose its changes.
function quitDontSaveWords(names, kept) {
  const lost = names.filter((name) => !kept.has(name));
  if (lost.length === names.length) return "If you don't save, your changes are lost.";
  if (lost.length === 0) {
    return names.length === 1
      ? "If you don't save, the PDF on this computer stays as it was. Your marks stay in Survey."
      : "If you don't save, the PDFs on this computer stay as they were. Your marks stay in Survey.";
  }
  return `If you don't save, changes to ${lost.map((name) => `"${name}"`).join(', ')} are lost. The others keep their marks in Survey.`;
}

function quitPromptFor(names, kept = new Set(), doing = 'quitting') {
  const one = names.length === 1;
  return {
    type: 'warning',
    buttons: ['Save', "Don't Save", 'Cancel'],
    defaultId: 0,
    cancelId: 2,
    noLink: true,
    message: one
      ? `Save changes to "${names[0]}" before ${doing}?`
      : `Save changes to ${names.length} documents before ${doing}?`,
    detail: `${one ? '' : `${names.join('\n')}\n\n`}${quitDontSaveWords(names, kept)}`,
  };
}

app.on('before-quit', (event) => {
  if (quitCheckPassed) return;
  if (isQuitting && !quitCheckRunning) return;
  const win = surveyMainWindow;
  if (!win || win.isDestroyed()) return;
  event.preventDefault();
  if (quitCheckRunning) return;
  quitCheckRunning = true;
  isQuitting = true;
  runQuitCheck(win).catch(() => false).then((go) => {
    quitCheckRunning = false;
    isQuitting = false;
    if (!go) {
      if (!win.isDestroyed() && !win.isVisible()) win.show();
      return;
    }
    quitCheckPassed = true;
    // The save-before-quit step can take up to 5 s; the window goes now.
    if (process.platform !== 'darwin' && !win.isDestroyed()) win.hide();
    app.quit();
  });
});

// Track if we're in the process of quitting
let isQuitting = false;
let quitAttempt = 0;

const STORAGE_FLUSH_MS = 2000;

app.whenReady().then(() => {
  if (!isFirstCopy) return;
  // Chromium writes localStorage to disk 5 to 60 seconds late. Projects,
  // documents and templates made with no internet wait there to be sent
  // (services/offlineLibrary.js), so a crash or a power cut lost them. With
  // nothing new to write this does nothing.
  setInterval(() => session.defaultSession.flushStorageData(), STORAGE_FLUSH_MS).unref?.();
  createWindow();
  createAppMenu();
});

function showMainWindow() {
  const win = surveyMainWindow;
  if (!win || win.isDestroyed()) { createWindow(); return; }
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

// Survey was started again while it is open (see isFirstCopy). While it is
// still saving on its way out, it opens again once it has quit.
let reopenAfterQuit = false;
app.on('second-instance', () => {
  if (!app.isReady()) return;
  if (isQuitting && !quitCheckRunning) reopenAfterQuit = true;
  else showMainWindow();
});
app.on('will-quit', () => { if (reopenAfterQuit) app.relaunch(); });
// macOS keeps the app running with its window closed; a click on its Dock
// icon opens the window again.
app.on('activate', () => { if (app.isReady() && !surveyMainWindow) showMainWindow(); });

app.on('before-quit', (event) => {
  if (!isQuitting) {
    event.preventDefault();
    isQuitting = true;
    const attempt = ++quitAttempt;

    // Notify all windows to save their work
    const windows = BrowserWindow.getAllWindows();

    if (windows.length === 0) {
      app.quit();
      return;
    }

    // Send save request to all windows
    let windowsResponded = 0;
    const checkAndQuit = () => {
      if (!isQuitting || attempt !== quitAttempt) return;
      windowsResponded++;
      if (windowsResponded >= windows.length) {
        // All windows have responded, now quit
        setTimeout(() => {
          if (!isQuitting || attempt !== quitAttempt) return;
          // Clean up file watchers
          fileWatchers.forEach((watcher) => {
            watcher.close();
          });
          fileWatchers.clear();

          app.quit();
        }, 100);
      }
    };

    windows.forEach((win) => {
      if (win.isDestroyed()) {
        checkAndQuit();
        return;
      }

      // Send message to renderer to save
      win.webContents.send('app:beforeQuit', { quitAttemptId: attempt });

      // Give each window 5 seconds to save, then continue
      setTimeout(checkAndQuit, 5000);
    });
  }
});

// Handle save completion from renderer
ipcMain.on('app:saveComplete', (event, result) => {
  if (isQuitting && result?.saved === false && result.quitAttemptId === quitAttempt) {
    // A failed local save in ANY tab cancels this quit. Other tabs reporting
    // success cannot undo it, and old timeout callbacks cannot quit a retry.
    isQuitting = false;
    reopenAfterQuit = false;
    quitAttempt++;
    console.warn('Quit canceled: local document changes could not be saved.');
    // #2351: a window hidden by its close button comes back, so the person
    // sees the document that could not be saved.
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed() && typeof win.isVisible === 'function' && !win.isVisible()) win.show();
    }
  }
  // Successful saves retain the existing timeout-based quit behavior.
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
