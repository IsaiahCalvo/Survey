// Work made with no internet waits in localStorage (services/offlineLibrary.js),
// which Chromium writes to disk up to a minute late: a crash lost it. The
// desktop app writes it out itself, before the window opens.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const main = readFileSync(new URL('../src/electron-main.js', import.meta.url), 'utf8');

test('the desktop app writes localStorage to disk every few seconds', () => {
  assert.match(main, /const \{[^}]*\bsession\b[^}]*\} = require\('electron'\)/);
  const start = main.slice(main.indexOf('app.whenReady().then('), main.indexOf('createAppMenu();\n});'));
  assert.match(start, /setInterval\(\(\) => session\.defaultSession\.flushStorageData\(\), STORAGE_FLUSH_MS\)[\s\S]*createWindow\(\)/);
  assert.ok(Number(main.match(/STORAGE_FLUSH_MS = (\d+)/)[1]) <= 5000);
});
