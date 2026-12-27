// KAL-1025: "Save log" in the installed app pushed the log to the public
// GitHub repo whenever the computer had a signed-in `gh`. A log names the
// computer, the signed-in email and the open files, so the installed app now
// only writes it to its own Logs folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const MAIN = fs.readFileSync(new URL('../src/electron-main.js', import.meta.url), 'utf8');

function handlerFor({ isPackaged, logsRoot, spawned, shown }) {
  const start = MAIN.indexOf("ipcMain.handle('logs:pushToGithub'");
  const end = MAIN.indexOf('\n});', start) + 4;
  assert.ok(start > 0 && end > start);
  let handler;
  new Function('ipcMain', 'app', 'fs', 'path', 'os', 'shell', 'spawn', 'process', 'LOGS_ROOT', 'console', MAIN.slice(start, end))(
    { handle: (_name, fn) => { handler = fn; } },
    { isPackaged }, fs, path, os,
    { showItemInFolder: (file) => shown.push(file) },
    (...args) => { spawned.push(args); throw new Error('no gh here'); },
    process, logsRoot, { log() {}, warn() {}, error() {} },
  );
  return handler;
}

test('the installed app keeps the log on this computer and never starts gh', async () => {
  const logsRoot = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'survey-log-')), 'Logs');
  const spawned = [];
  const shown = [];
  const answer = await handlerFor({ isPackaged: true, logsRoot, spawned, shown })(null, { content: 'what broke' });
  assert.equal(answer.ok, true);
  assert.equal(answer.local, true);
  assert.equal(spawned.length, 0);
  assert.deepEqual(shown, [path.join(logsRoot, answer.filename)]);
  assert.equal(fs.readFileSync(shown[0], 'utf8'), 'what broke');
});

test('a developer run still uses gh', async () => {
  const spawned = [];
  await handlerFor({ isPackaged: false, logsRoot: os.tmpdir(), spawned, shown: [] })(null, { content: 'x' });
  assert.equal(spawned.length, 1);
  assert.equal(spawned[0][0], 'gh');
});
