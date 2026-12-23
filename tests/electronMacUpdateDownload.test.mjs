// KAL-978: macOS installs an update by itself only into an app signed with an
// Apple Developer ID, and the Mac build has none. So Install on a Mac opened a
// half-gigabyte download that then failed without a word. On a Mac the prompt
// now opens the .dmg in the browser; Windows still installs by itself. Runs the
// real updater code cut out of src/electron-main.js, with stand-ins round it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../src/electron-main.js', import.meta.url), 'utf8');
const start = source.indexOf('const MAC_UPDATES_BY_HAND');
const end = source.indexOf("ipcMain.handle('updater:check'");
assert.ok(start > 0 && end > start, 'the updater code is where this test reads it');
const updaterCode = source.slice(start, end);

const DMG = 'https://github.com/IsaiahCalvo/Survey/releases/download/v9.9.9/survey-9.9.9-arm64.dmg';
const FILES = [{ url: DMG.replace('.dmg', '-mac.zip') }, { url: DMG }];

async function offerUpdate({ platform, response, files = FILES }) {
  const handlers = {};
  const seen = { prompts: [], opened: [], downloads: 0 };
  const autoUpdater = {
    on: (name, handler) => { handlers[name] = handler; },
    checkForUpdates: async () => {},
    downloadUpdate: async () => { seen.downloads += 1; },
  };
  const dialog = { showMessageBox: async (_win, options) => { seen.prompts.push(options); return { response }; } };
  const shell = { openExternal: async (url) => { seen.opened.push(url); } };
  const quiet = { log() {}, warn() {} };
  new Function('process', 'autoUpdater', 'app', 'dialog', 'shell', 'console', `let updaterManualCheckWindow = null;\n${updaterCode}\nsetupAutoUpdater(null);`)(
    { platform, env: {} }, autoUpdater, { isPackaged: true }, dialog, shell, quiet,
  );
  await handlers['update-available']({ version: '9.9.9', files });
  return seen;
}

test('on a Mac, Download opens the .dmg in the browser and nothing downloads in the app', async () => {
  const seen = await offerUpdate({ platform: 'darwin', response: 0 });
  assert.deepEqual(seen.prompts[0].buttons, ['Download', 'Later']);
  assert.match(seen.prompts[0].detail, /drag Survey to Applications/);
  assert.deepEqual(seen.opened, [DMG]);
  assert.equal(seen.downloads, 0);
});

test('on a Mac, a feed with no .dmg opens that version\'s release page', async () => {
  const seen = await offerUpdate({ platform: 'darwin', response: 0, files: [] });
  assert.deepEqual(seen.opened, ['https://github.com/IsaiahCalvo/Survey/releases/tag/v9.9.9']);
});

test('on Windows, Install still downloads and installs in the app', async () => {
  const seen = await offerUpdate({ platform: 'win32', response: 0 });
  assert.deepEqual(seen.prompts[0].buttons, ['Install', 'Later']);
  assert.deepEqual(seen.opened, []);
  assert.equal(seen.downloads, 1);
});

test('Later does nothing on either', async () => {
  for (const platform of ['darwin', 'win32']) {
    const seen = await offerUpdate({ platform, response: 1 });
    assert.deepEqual([seen.opened, seen.downloads], [[], 0]);
  }
});
