// #2339: loads the REAL src/electron-main.js with a stub `electron` module
// (the same way as electronMainIpcHarness.cjs, KAL-369) and drives the page's
// fs IPC handlers against a synthetic Survey profile. Prints one JSON line per
// probe. Run as a child process by tests/electronDialogPathsPerAccount.test.mjs.
//
// usage: node electronAppDataHarness.cjs <repo root> <fixture dir> [picks]
// With `picks` (#2348) it picks files in the Open dialog instead and asks what
// else in their folder the page can reach; run it with TMPDIR elsewhere, as the
// whole tmp folder is trusted.
// The fixture dir sits in tmp (a trusted root) and holds:
//   app/                 the app folder (getAppPath)
//   Survey/              userData, with a synthetic Chromium + Survey profile
//   Survey-sibling/      a same-prefix sibling folder that must stay reachable
const Module = require('module');
const path = require('path');
const fs = require('fs');

const [repo, base, mode] = process.argv.slice(2);
const appPath = path.join(base, 'app');
const userData = path.join(base, 'Survey');
const sibling = path.join(base, 'Survey-sibling');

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

const handlers = new Map();
let nextPick = null;
const windows = [];
const app = withFallback({
  getAppPath: () => appPath,
  getPath: () => userData,
  isPackaged: false,
  whenReady: () => Promise.resolve(),
  on: noop,
  once: noop,
  getVersion: () => '0.0.0',
  getName: () => 'Survey',
  quit: noop,
});
function BrowserWindow() {
  const win = withFallback({ webContents: withFallback({ id: `wc-${windows.length}` }) });
  windows.push(win);
  return win;
}
BrowserWindow.getAllWindows = () => windows;
BrowserWindow.fromWebContents = () => null;
const electron = {
  app,
  ipcMain: { handle: (channel, fn) => handlers.set(channel, fn), on: noop, removeHandler: noop },
  BrowserWindow,
  dialog: withFallback({ showOpenDialog: async () => ({ canceled: false, filePaths: [nextPick] }) }),
  shell: loose(),
  session: { defaultSession: loose() }, // its storage is written out every 2 s, which a slow run reaches
  Menu: loose(),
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

// The synthetic profile: Survey's own files and a few Chromium ones, among
// them names a deny list missed (the web cache, DIPS-wal).
const profile = {
  'allowed-file-paths.json': '{"version":2,"lastAccount":"alice","byAccount":{"alice":["/Users/alice/Jobs/plan.pdf"]}}',
  'ms-auth-cache.bin': 'token',
  'Cache/Cache_Data/f_000001': '[{"name":"Alice job.pdf"}]',
  'Local Storage/leveldb/000003.log': 'session',
  'DIPS-wal': 'x',
  'Network Persistent State': '{}',
};
fs.mkdirSync(appPath, { recursive: true });
for (const [rel, text] of Object.entries(profile)) {
  fs.mkdirSync(path.dirname(path.join(userData, rel)), { recursive: true });
  fs.writeFileSync(path.join(userData, rel), text);
}
fs.mkdirSync(sibling, { recursive: true });
fs.writeFileSync(path.join(sibling, 'ok.txt'), 'fine');

const quiet = { error: console.error };
console.log = console.warn = console.error = console.info = noop;
require(path.join(repo, 'src', 'electron-main.js'));

const report = (name, value) => process.stdout.write(`${JSON.stringify({ name, value })}\n`);
async function outcome(fn) {
  try {
    const value = await fn();
    return { served: true, value: Buffer.isBuffer(value) ? value.toString('utf8') : value };
  } catch (error) {
    return { served: false, code: error?.code || null };
  }
}

(async () => {
  await new Promise((resolve) => setTimeout(resolve, 100)); // whenReady -> createWindow
  const page = { sender: windows[0].webContents, senderFrame: { url: `file://${path.join(appPath, 'dist', 'index.html')}` } };
  const call = (channel, arg) => outcome(() => handlers.get(channel)(page, arg));

  if (mode === 'picks') {
    const jobs = path.join(base, 'Jobs');
    fs.mkdirSync(path.join(jobs, 'sub'), { recursive: true });
    for (const name of ['plan.pdf', 'book.xlsx', '~$book.xlsx', '~$other.xlsx', 'secret.txt', 'sub/deep.txt']) fs.writeFileSync(path.join(jobs, name), name);
    nextPick = path.join(jobs, 'plan.pdf');
    await call('dialog:openFile', {});
    report('list:pdf-only', await call('fs:listDir', jobs));
    nextPick = path.join(jobs, 'book.xlsx');
    await call('dialog:openFile', {});
    for (const name of ['plan.pdf', 'book.xlsx', '~$book.xlsx', 'secret.txt', 'sub/deep.txt']) report(`read:${name}`, await call('fs:readFile', path.join(jobs, name)));
    for (const name of ['~$book.xlsx', '~$other.xlsx', 'secret.txt']) report(`exists:${name}`, await call('fs:fileExists', path.join(jobs, name)));
    report('list:jobs', await call('fs:listDir', jobs));
    report('write:beside', await call('fs:writeFile', { path: path.join(jobs, 'planted.txt'), data: [1] }));
    report('write:picked', await call('fs:writeFile', { path: path.join(jobs, 'book.xlsx'), data: [104, 105] }));
    report('atomic:picked', await call('fs:writeFileAtomic', { path: path.join(jobs, 'plan.pdf'), data: [104, 105] }));
    report('after', [fs.readFileSync(path.join(jobs, 'book.xlsx'), 'utf8'), fs.readFileSync(path.join(jobs, 'plan.pdf'), 'utf8'), fs.existsSync(path.join(jobs, 'planted.txt'))]);
    return;
  }

  for (const rel of Object.keys(profile)) {
    report(`read:${rel}`, await call('fs:readFile', path.join(userData, rel)));
    report(`exists:${rel}`, await call('fs:fileExists', path.join(userData, rel)));
  }
  report('list:userData', await call('fs:listDir', userData));
  report('list:Cache', await call('fs:listDir', path.join(userData, 'Cache', 'Cache_Data')));
  report('write:Cache', await call('fs:writeFile', { path: path.join(userData, 'Cache', 'planted'), data: [1] }));
  report('write:Cache:created', fs.existsSync(path.join(userData, 'Cache', 'planted')));
  report('write:list', await call('fs:writeFile', { path: path.join(userData, 'allowed-file-paths.json'), data: [123, 125] }));
  report('write:list:kept', fs.readFileSync(path.join(userData, 'allowed-file-paths.json'), 'utf8') === profile['allowed-file-paths.json']);
  report('read:dotdot', await call('fs:readFile', path.join(sibling, '..', 'Survey', 'ms-auth-cache.bin')));

  report('read:sibling', await call('fs:readFile', path.join(sibling, 'ok.txt')));
  report('exists:sibling', await call('fs:fileExists', path.join(sibling, 'ok.txt')));
  report('list:sibling', await call('fs:listDir', sibling));
  report('write:sibling', await call('fs:writeFile', { path: path.join(sibling, 'new.txt'), data: [104, 105] }));
  report('write:sibling:content', fs.readFileSync(path.join(sibling, 'new.txt'), 'utf8'));
})().catch((error) => {
  quiet.error(error);
  process.exitCode = 1;
}).finally(() => process.exit());
