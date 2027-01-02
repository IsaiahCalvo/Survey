// Shared helpers for the signed-in E2E specs. Every spec signs in through the
// real AuthModal (email + password) against the local stack.
import { test as base, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { E2E_DOCUMENT } from './accounts.mjs';

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost']);

// Every page gets a context that cannot reach the internet: the dev build
// posts analytics to the production host, and nothing in this suite may touch
// production. Local Vite + local Supabase only.
export const test = base.extend({
  context: async ({ context }, use) => {
    await context.route(
      (url) => !['data:', 'blob:'].includes(url.protocol) && !LOCAL_HOSTS.has(url.hostname),
      (route) => route.abort('blockedbyclient'),
    );
    await use(context);
  },
  // Fixed waits are the suite's biggest cost after sign-in (KAL-922): each
  // test with a second or more of them prints the total, so the job log shows
  // where to look next. It changes nothing a test does.
  page: async ({ page }, use, testInfo) => {
    let waited = 0;
    const wait = page.waitForTimeout.bind(page);
    page.waitForTimeout = (ms) => { waited += Number(ms) || 0; return wait(ms); };
    await use(page);
    if (waited >= 1000) {
      const where = `${testInfo.file.split('/').pop()}:${testInfo.line}`;
      console.log(`[fixed-waits] ${where} ${Math.round(waited)}ms of ${Math.round(testInfo.duration)}ms ${testInfo.title}`);
    }
  },
});
export { expect };

/** Sign in through the app's own sign-in dialog and wait for the profile chip. */
export async function signIn(page, account) {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const dialog = page.getByRole('dialog', { name: 'Welcome back' });
  await expect(dialog).toBeVisible({ timeout: 60_000 });
  await dialog.getByLabel('Email').fill(account.email);
  await dialog.getByLabel('Password').fill(account.password);
  await dialog.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(profileChip(page, account)).toBeVisible();
  // The loading screen has a shell of its own. A click that straddles the
  // moment the loaded one takes its place lands on neither.
  await expect(page.locator('.hub-loading-region')).toHaveCount(0);
}

// Home's Documents row (rail) or tab (phone). The row carries its file count
// ("Documents 2"), so an exact name match finds it only until the count loads.
export function documentsTab(page) {
  const name = /^Documents(\s*\d+)?$/;
  return page.getByRole('button', { name })
    .or(page.getByRole('tab', { name }))
    .filter({ visible: true })
    .first();
}

/** The bottom-left profile chip ("<name>" + "Up to date · <plan>"). */
export function profileChip(page, account) {
  // The hub renders the chip once per shell; only one is on screen.
  return page.getByRole('button', { name: 'Open account menu' })
    .filter({ visible: true })
    .filter({ hasText: account.label })
    .first();
}

/** Open the seeded sample document from the Documents list. */
export async function openSampleDocument(page) {
  await page.getByText(E2E_DOCUMENT.name, { exact: true }).first().click();
  await page.getByRole('button', { name: 'Open file' }).click();
  await expect(page.getByRole('button', { name: `Close ${E2E_DOCUMENT.name}` })).toBeVisible();
  // The PDF page itself has rendered (pdf.js text layer of the fixture).
  await expect(page.getByText('Type your name in the box:')).toBeVisible({ timeout: 60_000 });
}

/**
 * A Supabase client authenticated with the session the browser got from the
 * UI sign-in (read from the app's own auth storage), for server-side probes.
 */
export async function clientFromPageSession(page) {
  const session = await page.evaluate(() => {
    const key = Object.keys(window.localStorage).find((name) => /^sb-.*-auth-token$/.test(name));
    return key ? JSON.parse(window.localStorage.getItem(key)) : null;
  });
  if (!session?.access_token) throw new Error('[E2E_SIGNED_IN] no Supabase session in the page after sign-in');
  return createClient(process.env.E2E_SUPABASE_URL, process.env.E2E_SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${session.access_token}` } },
  });
}

/** Service-role client for test setup/teardown only (local stack). */
export function adminClient() {
  return createClient(process.env.E2E_SUPABASE_URL, process.env.E2E_SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/**
 * A Supabase client signed in as a seeded local-stack account through the
 * auth API, for database-level probes that need no browser (RLS sweeps).
 * Pass null for a signed-out client.
 */
export async function apiClientFor(account) {
  const client = createClient(process.env.E2E_SUPABASE_URL, process.env.E2E_SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, experimental: { passkey: true } },
  });
  if (!account) return client;
  const { error } = await client.auth.signInWithPassword({ email: account.email, password: account.password });
  if (error) throw new Error(`[E2E_SIGNED_IN] sign-in ${account.email}: ${error.message}`);
  return client;
}

/**
 * URL of an edge function. The stack's edge runtime serves them; where that
 * runtime cannot start, E2E_FUNCTIONS_URL points at scripts/e2e-serve-functions.ts.
 */
export function functionUrl(name) {
  const base = process.env.E2E_FUNCTIONS_URL || `${process.env.E2E_SUPABASE_URL}/functions/v1`;
  return `${base.replace(/\/+$/, '')}/${name}`;
}

/**
 * Pick an option in the app's drop-down (ValueSelect): press the pill named
 * `name` inside `scope`, then the option `optionLabel` in its list. The list
 * is portalled to <body>, so it is found on the page.
 */
export async function pickValue(page, scope, name, optionLabel) {
  await scope.getByRole('button', { name, exact: true }).filter({ visible: true }).first().click();
  await page.getByRole('listbox', { name }).getByRole('option', { name: optionLabel, exact: true }).click();
  await expect(page.getByRole('listbox', { name })).toHaveCount(0);
}

export async function pickMeasureTool(page, tool, { touch = false } = {}) {
  const control = page.locator(`[data-measure-tool="${tool}"]`).filter({ visible: true });
  const group = page.getByRole('button', { name: 'Measure', exact: true });
  // One look is not enough: the group can still be closing (Escape) or opening
  // when it is read, so the click opens nothing or shuts it (#2326). Look
  // again until the tool stands still and takes the press.
  await expect(async () => {
    if (!(await control.isVisible())) await (touch ? group.tap({ timeout: 2_000 }) : group.click({ timeout: 2_000 }));
    await (touch ? control.tap({ timeout: 2_000 }) : control.click({ timeout: 2_000 }));
  }).toPass({ timeout: 20_000 });
}

/**
 * Make this page a phone or a computer part-way through a test. A phone is a
 * small screen with a finger as its main pointer (src/utils/layoutMode.js), so
 * a viewport size alone stays a computer. Chromium only.
 */
export async function setScreen(page, { width, height }) {
  const phone = width < 600;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', phone ? { enabled: true, maxTouchPoints: 5 } : { enabled: false });
  await page.setViewportSize({ width, height });
}

/** A drawing's page is up on a phone. A phone draws the page's words as part of
 * its picture and keeps no text over it, so look for ink on the page itself. */
export async function expectDrawnPage(page) {
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('.survey-pdfjs-page-div canvas')].some((canvas) => {
    if (!canvas.checkVisibility() || !canvas.width || !canvas.height) return false;
    const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 200 && data[i] < 100 && data[i + 1] < 100 && data[i + 2] < 100) return true;
    return false;
  })), { timeout: 60_000 }).toBe(true);
}

/** Settings, from the account menu, at any size. */
export async function openSettings(page) {
  await page.getByRole('button', { name: 'Open account menu' }).filter({ visible: true }).first().click();
  await page.getByRole('menuitem', { name: 'Settings' }).filter({ visible: true }).first().click();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await expect(settings).toBeVisible();
  return settings;
}

/** A section's row in Settings. On a phone it also says what the section is set to. */
export function settingsSectionRow(settings, name) {
  return settings.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: new RegExp(`^${name}`) });
}

/**
 * Settings on one of its sections, by the name on its row, at any size. Opens
 * Settings when it is shut; on a phone, goes back to the list of sections first.
 */
export async function openSettingsSection(page, name) {
  const settings = page.getByRole('dialog', { name: 'Settings' });
  if (!(await settings.isVisible())) await openSettings(page);
  const back = settings.locator('.kvset[data-view="page"] .kvset-head__back');
  if (await back.isVisible()) await back.click();
  await settingsSectionRow(settings, name).click();
  await expect(settings.getByRole('heading', { name, exact: true, level: 2 })).toBeVisible();
  return settings;
}
