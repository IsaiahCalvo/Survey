#!/usr/bin/env node
// Starts an installed desktop app with no internet, on a computer that never
// had it, twice (KAL-993): node scripts/check-desktop-app.mjs <app's program>
// Then once more with the internet, where it must reach the sign-in server and
// open the sample drawing.
// A package missing from the installer shows here as an app that won't start.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron } from '@playwright/test';

const executablePath = resolve(process.argv[2]);
const profile = mkdtempSync(join(tmpdir(), 'survey-desktop-check-'));

async function openSample(page) {
  // The sign-in server's own health page: no sign-in, no database read.
  const status = await page.evaluate(() => fetch('https://cvamwtpsuvxvjdnotbeg.supabase.co/auth/v1/health', { mode: 'no-cors' }).then(() => 'reached', (error) => error.message));
  if (status !== 'reached') throw new Error(`the sign-in server did not answer: ${status}`);
  await page.getByRole('button', { name: 'Continue without an account' }).click({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Try a sample drawing' }).first().click({ timeout: 30_000 });
  // A dark dot on the page means the plan's lines are drawn, not just its paper.
  await page.waitForFunction(() => {
    const canvas = document.querySelector('.survey-pdfjs-page-canvas');
    if (!canvas?.width) return false;
    const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
    for (let at = 0; at < data.length; at += 4) if (data[at + 3] === 255 && data[at] < 80) return true;
    return false;
  }, undefined, { timeout: 60_000 });
}

async function open(label, { online = false } = {}) {
  const app = await _electron.launch({
    executablePath,
    // Nothing answers on port 9: the same as no internet.
    args: [`--user-data-dir=${profile}`, ...(online ? [] : ['--proxy-server=127.0.0.1:9']), ...(process.platform === 'linux' ? ['--no-sandbox', '--disable-gpu'] : [])],
    timeout: 90_000,
  });
  try {
    const page = await app.firstWindow({ timeout: 90_000 });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.getByRole('button', { name: /sign in|continue/i }).first().waitFor({ timeout: 90_000 });
    const version = await app.evaluate(({ app: running }) => running.getVersion());
    if (online) await openSample(page);
    if (process.env.CHECK_SHOTS) await page.screenshot({ path: join(process.env.CHECK_SHOTS, `${label}.png`) });
    if (errors.length) throw new Error(`the page failed: ${errors.join('; ')}`);
    console.log(`PASS ${label}: Survey ${version}`);
  } finally {
    await app.close();
  }
}

try {
  await open('first-start-with-no-internet');
  await open('opened-again-with-no-internet');
  await open('opened-with-the-internet', { online: true });
} finally {
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
}
