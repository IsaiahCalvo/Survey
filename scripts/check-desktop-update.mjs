#!/usr/bin/env node
// An older Windows app updates itself to the newest one (KAL-1053):
//   node scripts/check-desktop-update.mjs <app's program> <old version> <new version>
// It answers the app's own two questions ("Install", then "Restart now") and
// waits until the new version is on the computer and has started by itself.
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { _electron } from '@playwright/test';

const [program, from, to] = process.argv.slice(2);
const executablePath = resolve(program);
const profile = mkdtempSync(join(tmpdir(), 'survey-update-check-'));
const powershell = (script) => execFileSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8', timeout: 40_000 }).trim();
const installed = () => { try { return powershell(`(Get-Item '${executablePath}').VersionInfo.ProductVersion`); } catch { return ''; } };

if (!installed().startsWith(from)) throw new Error(`the old app is ${installed()}, not ${from}`);
const app = await _electron.launch({ executablePath, args: [`--user-data-dir=${profile}`], timeout: 90_000 });
await app.evaluate(({ dialog }) => {
  globalThis.asked = [];
  dialog.showMessageBox = async (...all) => { const said = all[all.length - 1]; globalThis.asked.push(`${said.message} [${said.buttons.join(' / ')}]`); return { response: 0 }; };
});
await app.firstWindow({ timeout: 90_000 });
const gone = new Promise((done) => { app.process().once('exit', done); });
const end = Date.now() + 8 * 60_000;
let asked = [];
while (Date.now() < end) {
  asked = await Promise.race([app.evaluate(() => globalThis.asked).catch(() => null), wait(5000, null)]) || asked;
  if (await Promise.race([gone.then(() => true), wait(1000, false)])) break;
}
console.log(`asked: ${asked.join(' | ') || 'nothing'}`);
for (let i = 0; i < 90 && !installed().startsWith(to); i += 1) await wait(2000);
if (!installed().startsWith(to)) { console.log(`FAIL the app is still ${installed()}`); process.exit(1); }
console.log(`PASS updated from ${from} to ${installed()}`);
let running = '';
for (let i = 0; i < 30 && !running; i += 1) { await wait(2000); running = powershell("(Get-Process survey -ErrorAction SilentlyContinue | Select-Object -First 1).Id"); }
console.log(running ? 'PASS the new version started by itself' : 'FAIL the new version did not start by itself');
powershell('Get-Process survey -ErrorAction SilentlyContinue | Stop-Process -Force');
process.exit(running ? 0 : 1);
