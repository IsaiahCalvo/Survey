// #2351 #2352 #2354: loads the REAL src/electron-main.js with a stub
// `electron` module (as electronMainIpcHarness.cjs does for KAL-369) and
// reports the main window's options, the app menu and what the menu items and
// the window's close button do. One JSON line per probe.
//
// usage: node electronMenuWindowHarness.cjs <repo root> <fixture dir>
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

const log = { sent: [], js: [], quits: 0, hidden: 0 };
const appHandlers = new Map();
const app = withFallback({
  getAppPath: () => appPath,
  getPath: () => path.join(base, 'userData'),
  isPackaged: false,
  whenReady: () => Promise.resolve(),
  on: (event, fn) => appHandlers.set(event, fn),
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
    isVisible: () => true,
    hide: () => { log.hidden++; },
    webContents: withFallback({
      id: `wc-${windows.length}`,
      on: noop,
      send: (channel) => log.sent.push(channel),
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
  ipcMain: { handle: noop, on: noop, removeHandler: noop },
  BrowserWindow,
  dialog: loose(),
  shell: loose(),
  Menu: { buildFromTemplate: (t) => { template = t; return {}; }, setApplicationMenu: noop },
  safeStorage: loose(),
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
  report('quitMenus', template.flatMap((m, index) => m.submenu?.some(item => item.role === 'quit') ? [index] : []));
  report('file', find('File').submenu.filter((i) => i.type !== 'separator').slice(-2).map(shape));
  report('view', find('View').submenu.filter((i) => i.type !== 'separator').map(shape));
  report('window', find('Window').submenu.map(shape));

  find('File').submenu.find((i) => i.label === 'Close Document').click();
  report('closeDocument:sent', log.sent.slice());
  for (const label of ['Zoom In', 'Zoom Out', 'Fit Page']) find('View').submenu.find((i) => i.label === label).click();
  report('zoom:js', log.js.slice());

  let prevented = false;
  win.winHandlers.get('close')({ preventDefault: () => { prevented = true; } });
  report('close:first', { prevented, hidden: log.hidden, quits: log.quits });
})().catch((error) => {
  quiet.error(error);
  process.exitCode = 1;
}).finally(() => process.exit());
