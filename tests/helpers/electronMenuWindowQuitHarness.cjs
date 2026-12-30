// #2351 #2352 #2354 and the #2351 quit prompt: loads the REAL
// src/electron-main.js with a stub `electron` module (as
// electronMenuWindowHarness.cjs does) and also drives before-quit, the quit
// prompt (dialog.showMessageBox), the page replies (ipcMain app:quitReply) and
// the will-prevent-unload guard. One JSON line per probe. Used by
// electronDesktopMenuWindowQuit2351.test.mjs.
//
// usage: node electronMenuWindowQuitHarness.cjs <repo root> <fixture dir>
const Module = require('module');
const path = require('path');
const fs = require('fs');

// Keep the Linux contract independent of the computer running this child.
const [repo, base, platform = 'linux'] = process.argv.slice(2);
Object.defineProperty(process, 'platform', { value: platform, configurable: true });
const appPath = path.join(base, 'app');
fs.mkdirSync(appPath, { recursive: true });

const noop = () => {};
const loose = () => new Proxy(function stub() {}, {
  get: (_t, key) => {
    if (key === 'then' || typeof key === 'symbol') return undefined;
    if (key === 'toString' || key === 'valueOf') return () => '';
    return loose();
  },
  apply: () => loose(),
  construct: () => loose(),
});
const withFallback = (target) => new Proxy(target, {
  get: (t, key) => (key in t ? t[key] : (key === 'then' || typeof key === 'symbol' ? undefined : loose())),
});

const log = { payloads: [], sent: [], js: [], quits: 0, hidden: 0, shown: 0, prompts: [] };
const appHandlers = new Map();
const ipcOn = new Map();
let promptResponse = 2;
const app = withFallback({
  getAppPath: () => appPath,
  getPath: () => path.join(base, 'userData'),
  isPackaged: false,
  whenReady: () => Promise.resolve(),
  on: (event, fn) => appHandlers.set(event, [...(appHandlers.get(event) || []), fn]),
  once: noop,
  getVersion: () => '0.0.0',
  getName: () => 'Survey',
  quit: () => { log.quits++; },
});
const windows = [];
function BrowserWindow(options) {
  const winHandlers = new Map();
  const win = withFallback({
    options,
    winHandlers,
    on: (event, fn) => { winHandlers.set(event, fn); return win; },
    once: noop,
    isDestroyed: () => false,
    visible: true,
    isVisible: () => win.visible,
    hide: () => { log.hidden++; win.visible = false; },
    show: () => { log.shown++; win.visible = true; },
    webContents: withFallback({
      id: `wc-${windows.length}`,
      handlers: new Map(),
      on(event, fn) { this.handlers.set(event, fn); return this; },
      send: (channel, payload) => { log.sent.push(channel); log.payloads.push({ channel, payload }); },
      executeJavaScript: (code) => { log.js.push(code); return Promise.resolve(); },
    }),
  });
  windows.push(win);
  return win;
}
BrowserWindow.getAllWindows = () => windows;
BrowserWindow.getFocusedWindow = () => windows[0];
BrowserWindow.fromWebContents = () => null;
let template = null;
const electron = {
  app,
  ipcMain: { handle: noop, on: (channel, fn) => ipcOn.set(channel, [...(ipcOn.get(channel) || []), fn]), removeHandler: noop },
  BrowserWindow,
  dialog: withFallback({ showMessageBox: async (_win, options) => { log.prompts.push(options); return { response: promptResponse }; } }),
  shell: loose(),
  session: { defaultSession: loose() }, // its storage is written out every 2 s, which a slow run reaches
  Menu: { buildFromTemplate: (t) => { template = t; return {}; }, setApplicationMenu: noop },
  safeStorage: loose(),
  nativeTheme: { shouldUseDarkColors: true, themeSource: 'system' },
  screen: { getAllDisplays: () => [{ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }] },
};
const originalLoad = Module._load;
Module._load = function load(request, ...rest) {
  if (request === 'electron') return electron;
  if (request === 'electron-updater') return { autoUpdater: loose() };
  return originalLoad.call(this, request, ...rest);
};
const quiet = { error: console.error };
console.log = console.warn = console.error = console.info = noop;
require(path.join(repo, 'src', 'electron-main.js'));
const report = (name, value) => process.stdout.write(`${JSON.stringify({ name, value })}\n`);

(async () => {
  await new Promise((resolve) => setTimeout(resolve, 100)); // whenReady -> createWindow + menu
  const win = windows[0];
  report('minSize', [win.options.minWidth, win.options.minHeight]);
  const find = (label) => template.find((m) => m.label === label);
  const shape = (item) => ({ label: item.label, role: item.role, accelerator: item.accelerator, registerAccelerator: item.registerAccelerator });
  report('file', find('File').submenu.filter((i) => i.type !== 'separator').slice(-2).map(shape));
  report('view', find('View').submenu.filter((i) => i.type !== 'separator').map(shape));
  report('window', find('Window').submenu.map(shape));

  find('File').submenu.find((i) => i.label === 'Close Document').click();
  report('closeDocument:sent', log.sent.slice());
  for (const label of ['Zoom In', 'Zoom Out', 'Fit Page']) find('View').submenu.find((i) => i.label === label).click();
  report('zoom:js', log.js.slice());

  const page = { sender: win.webContents, senderFrame: { url: `file://${path.join(appPath, 'dist', 'index.html')}` } };
  const tick = () => new Promise((resolve) => setTimeout(resolve, 20));
  const lastAsk = (channel) => log.payloads.filter((p) => p.channel === channel).pop()?.payload;
  const reply = (payload) => (ipcOn.get('app:quitReply') || []).forEach((fn) => fn(page, payload));
  const beforeQuit = () => {
    const event = { prevented: false, preventDefault() { event.prevented = true; } };
    (appHandlers.get('before-quit') || []).forEach((fn) => fn(event));
    return event.prevented;
  };
  const counts = () => ({ quits: log.quits, hidden: log.hidden, shown: log.shown, beforeQuitSent: log.sent.filter((c) => c === 'app:beforeQuit').length });

  // The page's leave-page guard (beforeunload) asks main whether to stay.
  const unloadIgnored = () => {
    const event = { prevented: false, preventDefault() { event.prevented = true; } };
    win.webContents.handlers.get('will-prevent-unload')?.(event);
    return event.prevented;
  };
  report('unload:beforeAnswer', unloadIgnored());

  // A Mac's red button only closes the window; the guard then asks.
  if (platform === 'darwin') {
    win.close = () => { log.closed = (log.closed || 0) + 1; };
    promptResponse = 1;
    win.winHandlers.get('close')({ preventDefault: noop });
    report('macClose:held', !unloadIgnored());
    reply({ requestId: lastAsk('app:quitListUnsaved').requestId, names: ['plan.pdf'] });
    await tick();
    reply({ requestId: lastAsk('app:quitDecision').requestId, ok: true });
    await tick();
    report('macClose', { message: log.prompts[0].message, closed: log.closed, quits: log.quits, letGo: unloadIgnored() });
    return;
  }

  let prevented = false;
  win.winHandlers.get('close')({ preventDefault: () => { prevented = true; } });
  report('close:first', { prevented, quits: log.quits });

  // Cancel: one unsaved local file, the person picks Cancel.
  report('quit:cancel:prevented', beforeQuit());
  reply({ requestId: lastAsk('app:quitListUnsaved').requestId, names: ['plan.pdf'] });
  await tick();
  report('quit:cancel:prompt', log.prompts[0]);
  report('quit:cancel', { ...counts(), decisions: log.sent.filter((c) => c === 'app:quitDecision').length });

  // A Ctrl+O file (marks kept in Survey) beside a plain local file: the
  // words never say the kept one loses anything. Cancel again.
  beforeQuit();
  reply({ requestId: lastAsk('app:quitListUnsaved').requestId, names: ['site.pdf'], keptInSurvey: ['site.pdf'] });
  await tick();
  report('quit:kept:detail', log.prompts[log.prompts.length - 1].detail);
  beforeQuit();
  reply({ requestId: lastAsk('app:quitListUnsaved').requestId, names: ['plan.pdf', 'site.pdf'], keptInSurvey: ['site.pdf'] });
  await tick();
  report('quit:mixed:detail', log.prompts[log.prompts.length - 1].detail);

  // Save, and the page writes the files.
  promptResponse = 0;
  beforeQuit();
  reply({ requestId: lastAsk('app:quitListUnsaved').requestId, names: ['plan.pdf', 'site.pdf'] });
  await tick();
  report('quit:save:decision', lastAsk('app:quitDecision').decision);
  report('quit:save:promptMessage', log.prompts[log.prompts.length - 1].message);
  reply({ requestId: lastAsk('app:quitDecision').requestId, ok: true });
  await tick();
  report('quit:save', counts());
  // app.quit() runs before-quit again: the save-before-quit step now goes.
  report('quit:save:second', { prevented: beforeQuit(), ...counts() });
  // Answered: the page's guard no longer keeps the window (Don't Save left the
  // tab's unsaved state set, and the app stayed running hidden).
  report('unload:afterAnswer', unloadIgnored());
})().catch((error) => {
  quiet.error(error);
  process.exitCode = 1;
}).finally(() => process.exit());
