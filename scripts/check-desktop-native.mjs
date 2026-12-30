#!/usr/bin/env node
// What only a real Mac or Windows computer can show of the desktop app
// (KAL-1053): node scripts/check-desktop-native.mjs <app's program>
//   1. the system's own Open window, driven with the keyboard, opens a PDF
//   2. the window's title bar and buttons, as a picture of the whole screen
//   3. a misspelled word gets the system dictionary's suggestions
//   4. closing the window: a Mac keeps the app and the Dock opens it again,
//      Windows quits
// Each part says PASS or FAIL and the rest still run. Pictures: CHECK_SHOTS.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { _electron } from '@playwright/test';

const MAC = process.platform === 'darwin';
const executablePath = resolve(process.argv[2]);
const profile = mkdtempSync(join(tmpdir(), 'survey-native-check-'));
const shots = process.env.CHECK_SHOTS || tmpdir();
const failed = [];

/** A one-page PDF of its own, so the check needs no file from the repo. */
function makePdf(path) {
  const text = 'BT /F1 36 Tf 72 700 Td (Opened from the system window) Tj ET';
  const parts = [
    '<</Type/Catalog/Pages 2 0 R>>',
    '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>',
    `<</Length ${text.length}>>stream\n${text}\nendstream`,
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>',
  ];
  let body = '%PDF-1.4\n';
  const starts = parts.map((part, i) => { const at = body.length; body += `${i + 1} 0 obj\n${part}\nendobj\n`; return at; });
  const table = body.length;
  body += `xref\n0 6\n0000000000 65535 f \n${starts.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${table}\n%%EOF`;
  writeFileSync(path, body);
  return path;
}
const pdf = makePdf(join(mkdtempSync(join(tmpdir(), 'survey-native-file-')), 'native-check.pdf'));

const powershell = (script) => execFileSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8', timeout: 40_000 });
const osascript = (script) => execFileSync('osascript', ['-e', script], { encoding: 'utf8', timeout: 40_000 });

/** A picture of the whole screen: the system's windows are not in the page's own. */
function screen(name) {
  const file = join(shots, `native-${name}.png`);
  try {
    if (MAC) execFileSync('screencapture', ['-x', file], { timeout: 20_000 });
    else if (process.platform === 'linux') execFileSync('import', ['-window', 'root', file], { timeout: 20_000 });
    else {
      powershell(`Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.SystemInformation]::VirtualScreen; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; $g=[System.Drawing.Graphics]::FromImage($i); $g.CopyFromScreen($b.Left,$b.Top,0,0,$i.Size); $i.Save('${file}')`);
    }
  } catch (error) { console.log(`no picture of ${name}: ${error.message.split('\n')[0]}`); }
}

/** Type a path into the system's Open window and press Open. */
async function pickInSystemWindow(path) {
  if (MAC) {
    osascript('tell application "System Events" to keystroke "g" using {command down, shift down}');
    await wait(1500);
    osascript(`tell application "System Events" to keystroke "${path}"`);
    await wait(1500);
    osascript('tell application "System Events" to key code 36');
    await wait(1500);
    osascript('tell application "System Events" to key code 36');
  } else if (process.platform === 'linux') {
    execFileSync('xdotool', ['type', '--delay', '40', path]);
    // Return means Cancel in this one: press the Open button in its corner.
    const box = execFileSync('xdotool', ['search', '--name', 'Open document', 'getwindowgeometry', '--shell'], { encoding: 'utf8' });
    const [x, y, width, height] = ['X', 'Y', 'WIDTH', 'HEIGHT'].map((key) => Number(box.match(new RegExp(`^${key}=(-?\\d+)`, 'm'))[1]));
    execFileSync('xdotool', ['mousemove', String(x + width - 40), String(y + height - 22), 'click', '1']);
  } else {
    // SendKeys reads ~ as Enter, and Windows' short paths hold one (RUNNER~1).
    const keys = path.replace(/[+^%~(){}[\]]/g, '{$&}');
    powershell(`Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('${keys}'); Start-Sleep -Milliseconds 800; [System.Windows.Forms.SendKeys]::SendWait('{ENTER}')`);
  }
}

async function part(name, run) {
  try {
    const said = await run();
    console.log(`PASS ${name}${said ? `: ${said}` : ''}`);
  } catch (error) {
    failed.push(name);
    screen(`failed-${failed.length}`);
    console.log(`FAIL ${name}: ${String(error.message).split('\n')[0]}`);
  }
}

/** Answer the app's "Save changes?" with Don't Save, and keep what it asked. */
const askedFile = join(profile, 'asked.txt');
const asked = () => { try { return readFileSync(askedFile, 'utf8').trim(); } catch { return ''; } };
const answerDontSave = () => app.evaluate(({ dialog }, file) => {
  dialog.showMessageBox = async (...all) => {
    // To a file: the app is gone when the check reads it.
    process.getBuiltinModule('fs').appendFileSync(file, `${all[all.length - 1].message}\n`);
    return { response: 1 };
  };
}, askedFile);

const until = async (check, ms, what) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const answer = await check();
    if (answer) return answer;
    await wait(300);
  }
  throw new Error(what);
};

const app = await _electron.launch({ executablePath, args: [`--user-data-dir=${profile}`], timeout: 90_000 });
const page = await app.firstWindow({ timeout: 90_000 });
try {
  await page.getByRole('button', { name: 'Continue without an account' }).click({ timeout: 90_000 });
  // The second start knows which features are on (they come from the server).
  await wait(5000);
  await page.reload();
  await page.getByRole('button', { name: 'New / Import' }).filter({ visible: true }).first().waitFor({ timeout: 60_000 });
  await wait(2000);

  await part('the window has the system title bar', async () => {
    const [outer, inner, title] = await app.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0];
      win.focus();
      return [win.getBounds().height, win.getContentBounds().height, win.getTitle()];
    });
    screen('window');
    if (outer - inner < 20) throw new Error(`the title bar is ${outer - inner} px`);
    return `${outer - inner} px, "${title}"`;
  });

  await part('File > Open PDF opens a file from the system window', async () => {
    await app.evaluate(({ Menu, BrowserWindow }) => {
      const file = Menu.getApplicationMenu().items.find((item) => item.label === 'File');
      const open = file.submenu.items.find((item) => /^Open PDF/.test(item.label));
      BrowserWindow.getAllWindows()[0].focus();
      setTimeout(() => open.click(undefined, BrowserWindow.getAllWindows()[0]), 50);
    });
    await wait(4000);
    screen('open-window');
    await pickInSystemWindow(pdf);
    // The upload window asks first, or the document opens at once.
    const upload = page.getByRole('button', { name: 'Upload', exact: true }).filter({ visible: true }).last();
    const sheet = page.locator('.survey-pdfjs-page-canvas').filter({ visible: true }).first();
    await until(async () => (await upload.count()) || (await sheet.count()), 40_000, `the file did not arrive in Survey (it says: ${(await page.locator('[role="alert"], [role="status"]').allInnerTexts()).join(' | ')})`);
    if (await upload.count()) await upload.click();
    await sheet.waitFor({ timeout: 60_000 });
    await wait(1500);
    screen('opened');
  });

  // Marks on a file from this computer: closing must ask about it.
  await part('a mark goes on the page', async () => {
    const sheet = await page.locator('.survey-pdfjs-page-canvas').filter({ visible: true }).first().boundingBox();
    await page.keyboard.press('r');
    await wait(600);
    await page.mouse.move(sheet.x + 80, sheet.y + 120);
    await page.mouse.down();
    await page.mouse.move(sheet.x + 200, sheet.y + 200, { steps: 8 });
    await page.mouse.up();
    await wait(800);
    await page.keyboard.press('Escape');
    screen('marked');
  });

  await part('a misspelled word gets suggestions', async () => {
    await page.evaluate(() => {
      const box = document.createElement('textarea');
      box.id = 'spelling-check';
      box.spellcheck = true;
      box.style.cssText = 'position:fixed;left:300px;top:200px;width:300px;height:60px;z-index:2147483647';
      document.body.append(box);
    });
    await page.locator('#spelling-check').click();
    await page.keyboard.type('recieve the drawing ', { delay: 40 });
    await app.evaluate(({ BrowserWindow }) => {
      globalThis.spellingFound = [];
      BrowserWindow.getAllWindows()[0].webContents.on('context-menu', (_event, params) => globalThis.spellingFound.push([params.misspelledWord, params.dictionarySuggestions]));
    });
    // The dictionary may still be on its way from the internet (Windows).
    const found = await until(async () => {
      await page.locator('#spelling-check').click({ button: 'right', position: { x: 18, y: 12 } });
      await wait(1200);
      await page.keyboard.press('Escape');
      return app.evaluate(() => globalThis.spellingFound.find(([word, list]) => word && list.length));
    }, 45_000, 'no suggestions for "recieve"');
    await page.evaluate(() => document.getElementById('spelling-check').remove());
    if (!found[1].includes('receive')) throw new Error(`"${found[0]}" gave ${found[1].join(', ')}`);
    return `"${found[0]}" gave ${found[1].join(', ')}`;
  });

  if (MAC) {
    await part('closing the window keeps the app, and the Dock opens it again', async () => {
      const count = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((win) => !win.isDestroyed() && win.isVisible()).length);
      await answerDontSave();
      await app.evaluate(({ BrowserWindow }) => { setTimeout(() => BrowserWindow.getAllWindows()[0].close(), 50); });
      await until(async () => (await count()) === 0, 15_000, 'the window did not close');
      // The same message the Dock icon sends.
      osascript(`tell application "${executablePath.replace(/\/Contents\/MacOS\/.*$/, '')}" to reopen`);
      await until(async () => (await count()) === 1, 20_000, 'no window came back');
      await wait(3000);
      screen('reopened');
      if (!asked()) throw new Error('it did not ask about the unsaved file');
      return `it asked "${asked()}"`;
    });
  } else {
    await part('closing the window quits the app', async () => {
      const gone = new Promise((done) => { app.process().once('exit', done); });
      await answerDontSave();
      await app.evaluate(({ BrowserWindow }) => { setTimeout(() => BrowserWindow.getAllWindows()[0].close(), 50); });
      const late = Symbol('late');
      if (await Promise.race([gone, wait(20_000, late)]) === late) throw new Error('still running after 20 s');
      if (!asked()) throw new Error('it did not ask about the unsaved file');
      return `it asked "${asked()}"`;
    });
  }
} finally {
  await Promise.race([app.close().catch(() => {}), wait(10_000)]);
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
}
if (failed.length) { console.log(`${failed.length} failed`); process.exit(1); }
