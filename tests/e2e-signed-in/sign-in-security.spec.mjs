// KAL-1086: passkeys and two-step sign-in as a person uses them: the accounts
// page, the app's own form (what the desktop and phone apps show), and the way
// a desktop app gets a passkey sign-in back. Real browser, with a passkey
// device made of software (Chrome's virtual authenticator).
import { createRequire } from 'node:module';
import { askForPasskey } from '../../src/utils/passkeyHandOver.js';
import { totp } from '../helpers/softPasskey.mjs';
import { makeUser, must } from './accountFixtures.mjs';
import { adminClient, apiClientFor, expect, test } from './helpers.mjs';

const { createBrowserSignIn } = createRequire(import.meta.url)('../../src/electron/browserSignIn.cjs');

// A passkey belongs to a name, never to 127.0.0.1.
const SITE = 'http://localhost:5199';

// One built page serves every address of accounts.kalvoe.com
// (functions/_middleware.js); here it does the same under /accounts/.
async function openAccounts(page, path) {
  await page.route(/\/accounts\/(security|sign-in|password|passkey)(\?|$)/, async (route) => {
    const answer = await route.fetch({ url: `${SITE}/accounts/` });
    await route.fulfill({ response: answer });
  });
  await page.goto(`${SITE}/accounts/${path}`);
}

async function addPasskeyDevice(page) {
  const chrome = await page.context().newCDPSession(page);
  await chrome.send('WebAuthn.enable');
  await chrome.send('WebAuthn.addVirtualAuthenticator', { options: {
    protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true,
    isUserVerified: true, automaticPresenceSimulation: true,
  } });
}

const shoot = (page, name) => page.screenshot({ path: test.info().outputPath(`${name}.png`), fullPage: true });

async function fillIn(page, person) {
  await page.getByLabel('Email').fill(person.email);
  await page.getByLabel('Password', { exact: true }).fill(person.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

const digits = (page) => page.getByLabel('Code from your authenticator app');

test('add a passkey, turn on two-step sign-in, and sign in every way', async ({ page }) => {
  test.setTimeout(180_000);
  const person = await makeUser(adminClient(), 'ways-in');
  await addPasskeyDevice(page);
  await openAccounts(page, 'security');
  await expect(page.getByRole('button', { name: 'Sign in with a passkey' })).toBeVisible();
  await shoot(page, '01-sign-in');
  await fillIn(page, person);

  // A passkey.
  await expect(page.getByRole('heading', { name: 'Sign-in and security' })).toBeVisible();
  await expect(page.getByText('Two-step sign-in Off')).toBeVisible();
  await shoot(page, '02-security-empty');
  await page.getByRole('button', { name: 'Add a passkey' }).click();
  await expect(page.getByText(/^Your passkey is ready/)).toBeVisible();
  await expect(page.getByText(/^Passkey from /)).toBeVisible();

  // Two-step sign-in: the picture and its key, the code, the recovery code.
  await page.getByRole('button', { name: 'Turn on' }).click();
  await expect(page.getByAltText('Code to scan with your authenticator app')).toBeVisible();
  const secret = await page.locator('[data-copy-value]').innerText();
  await shoot(page, '03-set-up');
  await digits(page).fill('000000');
  await expect(page.getByRole('alert')).toContainText("isn't right");
  await digits(page).fill(totp(secret));
  await expect(page.getByRole('heading', { name: 'Your recovery code' })).toBeVisible();
  const recovery = await page.locator('[data-copy-value]').innerText();
  await shoot(page, '04-recovery-code');
  await page.getByRole('button', { name: 'I saved it' }).click();
  await expect(page.getByText('Two-step sign-in On')).toBeVisible();
  await shoot(page, '05-security-on');

  // Out, and back in with the password: the code is asked for, and a reload
  // still asks for it.
  const out = async () => {
    await page.goto(`${SITE}/accounts/`);
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page.getByLabel('Email')).toBeVisible();
  };
  await out();
  await fillIn(page, person);
  await expect(page.getByRole('heading', { name: 'Enter your code' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Enter your code' })).toBeVisible();
  await shoot(page, '06-code');
  await digits(page).fill(totp(secret, Date.now() + 30_000));
  await expect(page.getByRole('heading', { name: "You're signed in" })).toBeVisible();

  // The passkey alone is enough.
  await out();
  await page.getByRole('button', { name: 'Sign in with a passkey' }).click();
  await expect(page.getByRole('heading', { name: "You're signed in" })).toBeVisible();

  // The app's own form asks too, and the lost-phone code gets in.
  await out();
  await page.goto(`${SITE}/`);
  const card = page.getByRole('dialog', { name: 'Welcome back' });
  await expect(card).toBeVisible({ timeout: 30_000 });
  await fillIn(card, person);
  const code = page.getByRole('dialog', { name: 'Enter your code' });
  await expect(code).toBeVisible();
  await shoot(page, '07-app-code');
  await code.getByRole('button', { name: 'Use another account' }).click();
  await expect(card).toBeVisible();
  await fillIn(card, person);
  await code.getByRole('button', { name: 'Lost your phone?' }).click();
  await shoot(page, '08-app-lost-phone');
  await code.getByLabel('Recovery code').fill(recovery);
  await code.getByRole('button', { name: 'Continue' }).click();
  await expect(code).toBeHidden();
  await expect(page.getByRole('button', { name: 'Open account menu' })).toBeVisible();

  // Off now: the password alone signs in again.
  const plain = await apiClientFor(person);
  await must('files', plain.from('documents').select('id'));
});

test('on a phone: the code card and the security page fit', async ({ page }) => {
  test.setTimeout(120_000);
  const person = await makeUser(adminClient(), 'phone-ways');
  const client = await apiClientFor(person);
  await must('ask', client.rpc('begin_auth_change', { p_action: 'second_step' }));
  const factor = await must('enroll', client.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Authenticator app' }));
  await must('prove', client.auth.mfa.challengeAndVerify({ factorId: factor.id, code: totp(factor.totp.secret) }));

  await page.setViewportSize({ width: 375, height: 667 });
  await openAccounts(page, 'security');
  await fillIn(page, person);
  await digits(page).fill(totp(factor.totp.secret, Date.now() + 30_000));
  await expect(page.getByText('Two-step sign-in On')).toBeVisible();
  await shoot(page, 'phone-security');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.evaluate(() => localStorage.setItem('kalvoe.appearance', 'light'));
  await page.reload();
  await expect(page.getByText('Two-step sign-in On')).toBeVisible();
  await shoot(page, 'phone-security-light');

  // Changing the password asks for the code, and this page stays signed in.
  await openAccounts(page, 'password');
  await page.getByLabel('Current password').fill(person.password);
  const next = `New-${person.password}`;
  await page.getByLabel('New password', { exact: true }).fill(next);
  await page.getByLabel('Confirm new password').fill(next);
  await shoot(page, 'phone-password');
  // A code works once: wait for the next one.
  await page.waitForTimeout(31_000);
  await page.getByLabel('Code from your authenticator app').fill(totp(factor.totp.secret, Date.now() + 30_000));
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByText('Your new password works in Survey, Walkthru and Plot.')).toBeVisible();
  await page.goto(`${SITE}/accounts/`);
  await expect(page.getByRole('heading', { name: "You're signed in" })).toBeVisible();
});

test('a desktop app gets its passkey sign-in back from the browser', async ({ page }) => {
  const person = await makeUser(adminClient(), 'desktop-passkey');
  await addPasskeyDevice(page);
  await openAccounts(page, 'security');
  await fillIn(page, person);
  await page.getByRole('button', { name: 'Add a passkey' }).click();
  await expect(page.getByText(/^Your passkey is ready/)).toBeVisible();

  // The real listener of the desktop apps; "opening the browser" is this page.
  const listener = createBrowserSignIn({ appName: 'Survey', openExternal: (url) => openAccounts(page, `passkey${new URL(url).hash}`) });
  const { returnTo } = await listener.start();
  const ask = askForPasskey({ app: 'survey', back: returnTo });
  const waiting = listener.open(ask.url);
  await expect(page.getByRole('heading', { name: 'Sign in to Survey' })).toBeVisible();
  expect(new URL(page.url()).hash).toBe('');
  await shoot(page, 'hand-over');
  await page.getByRole('button', { name: 'Use my passkey' }).click();
  const { refreshToken } = ask.read((await waiting).url);
  await expect(page.getByRole('heading', { name: 'Go back to Survey' })).toBeVisible();
  const desktop = await apiClientFor(null);
  await must('take it', desktop.auth.refreshSession({ refresh_token: refreshToken }));
  expect((await must('who', desktop.auth.getUser())).user.id).toBe(person.id);

  // No longer waiting, or opened by hand: it says where to start.
  await openAccounts(page, 'passkey');
  await expect(page.getByRole('heading', { name: 'Open this from the app' })).toBeVisible();
});
