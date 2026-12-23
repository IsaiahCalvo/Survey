#!/usr/bin/env node
// Starts an installed desktop app with no internet, on a computer that never
// had it, twice (KAL-993): node scripts/check-desktop-app.mjs <app's program>
// A package missing from the installer shows here as an app that won't start.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron } from '@playwright/test';

const executablePath = resolve(process.argv[2]);
const profile = mkdtempSync(join(tmpdir(), 'survey-desktop-check-'));

async function open(label) {
  const app = await _electron.launch({
    executablePath,
    // Nothing answers on port 9: the same as no internet.
    args: [`--user-data-dir=${profile}`, '--proxy-server=127.0.0.1:9', ...(process.platform === 'linux' ? ['--no-sandbox', '--disable-gpu'] : [])],
    timeout: 90_000,
  });
  try {
    const page = await app.firstWindow({ timeout: 90_000 });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.getByRole('button', { name: /sign in|continue/i }).first().waitFor({ timeout: 90_000 });
    const version = await app.evaluate(({ app: running }) => running.getVersion());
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
} finally {
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
}
