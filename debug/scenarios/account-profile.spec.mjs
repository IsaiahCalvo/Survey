import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';

// Real modal and auth contexts with local-only callbacks. No sign-in, mail,
// provider, analytics or billing requests leave this isolated browser.
// What the made-up server holds: the drives, and what it says no to next.
let server;
async function mount(page, phone) {
  server = { down: false, refuse: {}, microsoft: null, google: null, connectsAt: 0, asked: [] };
  const origin = new URL(test.info().project.use.baseURL).origin;
  await page.context().route(url => url.origin !== origin, route => route.abort());
  await page.context().routeWebSocket(url => url.host !== new URL(origin).host, ws => ws.close());
  // These preferences normally wait for the server rollout. Enable them
  // only in the preferences case, in this disposable browser context.
  if (test.info().title.startsWith('privacy changes')) {
    await page.addInitScript(() => {
      localStorage.setItem('survey.flag.default-units', '1');
      localStorage.setItem('survey.flag.snap-content', '1');
      localStorage.setItem('survey.flag.survey-agent', '1');
    });
  }
  if (test.info().title.startsWith('subscription billing')) {
    await page.addInitScript(() => localStorage.setItem('survey.flag.company-admin', '1'));
  }
  let exportCount = 0;
  let portalCount = 0;
  const paid = test.info().title.startsWith('billing handoff');
  // The phone app shows no prices, so the cases about those run in the web's own shell.
  const web = /^(billing|subscription|usage)/.test(test.info().title);
  let failUsage = test.info().title.startsWith('usage retry');
  const plan = { status: 'active', user_id: 'local', tier: 'free' };
  if (paid) Object.assign(plan, { tier: 'pro', stripe_customer_id: 'synthetic', metadata: { cancel_at: '2030-06-02T12:00:00Z' } });
  await page.route('**/rest/v1/**', route => {
    const req = route.request();
    const name = new URL(req.url()).pathname.split('/').at(-1);
    if (name === 'get_my_organization') return route.fulfill({ body: 'null', contentType: 'application/json' });
    if (name === 'user_subscriptions') return route.fulfill({ json: [plan] });
    if (name === 'get_actual_storage_usage') {
      if (failUsage) {
        failUsage = false;
        return route.fulfill({ status: 403, json: { message: 'Synthetic error' } });
      }
      return route.fulfill({ json: 75 * 1024 * 1024 });
    }
    if (req.method() === 'HEAD') return route.fulfill({ status: 200, headers: { 'access-control-expose-headers': 'content-range', 'content-range': '*/0' } });
    return route.fulfill({ json: [] });
  });
  await page.route('**/auth/v1/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/settings')) return route.fulfill({ json: { passkeys_enabled: true } });
    if (path.endsWith('/passkeys')) return route.fulfill({ json: [] });
    if (path.endsWith('/user')) return route.fulfill({ json: { id: 'local', factors: [], identities: await page.evaluate(() => window.accountQA?.identities || []) } });
    return route.fulfill({ status: 204 });
  });
  await page.route('**/functions/v1/sheet-sync', route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
    const { action, provider } = route.request().postDataJSON();
    server.asked.push(action);
    if (server.down) return route.fulfill({ status: 500, json: {} });
    if (server.refuse[action]) return route.fulfill({ status: 400, json: { error: server.refuse[action], code: 'refused' } });
    if (action === 'connect') { server.connectsAt = Date.now() + 1000; return route.fulfill({ json: { url: 'https://example.invalid/consent' } }); }
    if (action === 'disconnect') { server[provider === 'google' ? 'google' : 'microsoft'] = null; server.connectsAt = 0; return route.fulfill({ json: { ok: true } }); }
    if (server.connectsAt && Date.now() > server.connectsAt) server.microsoft = 'qa@corp.invalid';
    const drive = email => ({ connected: Boolean(email), email });
    return route.fulfill({ json: { configured: true, microsoft: drive(server.microsoft), google: drive(server.google) } });
  });
  await page.route('**/functions/v1/survey-agent', route => route.fulfill({ json: { usage_left: { requests: 42, cost_share: 0.27 } } }));
  await page.route('**/functions/v1/create-portal-session', route => {
    if (!portalCount++) return route.fulfill({ status: 500, json: { error: 'Synthetic error' } });
    return route.fulfill({ json: { url: 'https://example.invalid/portal' } });
  });
  await page.route('**/functions/v1/export-account', route => {
    if (!exportCount++) return route.fulfill({ status: 500, json: { error: 'Synthetic error' } });
    return route.fulfill({ json: {
      format: 1, files: [], account: { id: 'local' }, tables: {}, exported_at: '2026-01-01T00:00:00Z',
    } });
  });
  await page.goto('/?hubPreview=1&workflowE2E=1&signedIn=1' + (phone ? '&mobileNav=tabs' + (web ? '' : '&nativeShell=expo') : ''));
  await page.locator('.survey-hub').first().waitFor();
  await expect.poll(() => page.evaluate(() => [
    document.documentElement.dataset.look,
    getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(),
  ])).toEqual(['suite', '#d8a84e']);
  await page.evaluate(async () => {
    const [{ AccountSettings }, { AuthContext }, { MSGraphContext }, { default: React }, { default: { createRoot } }] = await Promise.all([
      import('/src/components/AccountSettings.jsx'), import('/src/contexts/AuthContext.jsx'),
      import('/src/contexts/MSGraphContext.jsx'), import('/@id/react'), import('/@id/react-dom/client'),
    ]);
    const h = React.createElement;
    // Somebody is signed in, as far as the sign-in server's made-up answers go.
    const { supabase } = await import('/src/supabaseClient.js');
    supabase.auth.getSession = async () => ({ data: { session: { access_token: 'local', user: { id: 'local' } } }, error: null });
    // Capture handoffs without opening a tab, mail app or external destination.
    window.handoffs = [];
    window.open = url => {
      if (url) window.handoffs.push(url);
      return { document: { body: { style: {} } }, close: () => window.handoffs.push('closed'),
        location: { replace: destination => window.handoffs.push(destination) } };
    };
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    const qa = window.accountQA = {
      open: true, calls: [], failures: {}, identities: [{ identity_id: 'e', provider: 'email' }],
      user: { id: 'local', email: 'qa@example.invalid', user_metadata: { first_name: 'Taylor', last_name: 'West' } },
      ms: { needsReconnect: true, isAuthenticated: false },
    };
    function check(name, value = '') {
      qa.calls.push([name, value]);
      if (qa.failures[name]) throw new Error(qa.failures[name]);
    }
    const auth = {
      tier: 'pro', tierUserId: 'local',
      signIn: async () => check('signIn'),
      updatePassword: async (password, { currentPassword }) => check('password', !!currentPassword && password !== currentPassword),
      resetPassword: async email => check('reset', email),
      signOut: async () => check('signOut'),
      deleteAccount: async () => check('deleteAccount'),
      updateProfile: async patch => {
        check('profile', patch);
        qa.user = { ...qa.user, user_metadata: { ...qa.user.user_metadata, ...patch } };
        qa.render();
      },
      linkGoogleAccount: async () => check('linkGoogle'),
      linkMicrosoftAccount: async () => check('linkMicrosoft'),
      unlinkIdentityAccount: async identity => {
        check('unlink', identity.identity_id);
        qa.identities = qa.identities.filter(entry => entry.identity_id !== identity.identity_id);
        return qa.identities;
      },
    };
    const login = async () => { check('msLogin'); qa.ms = { isAuthenticated: true }; qa.render(); };
    const logout = async () => { check('msLogout'); qa.ms = { isAuthenticated: false }; qa.render(); };
    qa.render = () => root.render(h(AuthContext.Provider, { value: { ...auth, tier: qa.tier || auth.tier, user: qa.user } },
      h(MSGraphContext.Provider, { value: { ...qa.ms, login, logout } },
        qa.open && h(AccountSettings, { isOpen: true, onClose: () => { qa.open = false; qa.render(); } }))));
    qa.render();
  });
}

const button = (root, name) => root.getByRole('button', { name, exact: true });
const calls = page => page.evaluate(() => window.accountQA.calls);
const fail = (page, failures) => page.evaluate(value => { window.accountQA.failures = value; }, failures);
const row = (modal, setting) => modal.locator(`[data-setting="${setting}"]`);
const wrong = modal => modal.locator('.kvset-note.is-bad');
const told = modal => modal.locator('.kvset-note:not(.is-bad)');
// The question Settings asks before a step that can't be taken back.
const answer = (page, title, name) => button(page.getByRole('dialog', { name: title }).or(page.getByRole('alertdialog', { name: title })), name);
// How tall the spot is that a press lands on, a clear pad round a button included.
const pressHeight = loc => loc.evaluate(el => {
  el.scrollIntoView({ block: 'center' });
  const box = el.getBoundingClientRect();
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  const hits = at => { const top = document.elementFromPoint(x, at); return Boolean(top && (top === el || el.contains(top))); };
  let up = 0, down = 0;
  while (up < 60 && hits(y - up - 1)) up += 1;
  while (down < 60 && hits(y + down + 1)) down += 1;
  return up + down + 1;
});
async function reopen(page, press) {
  const modal = page.locator('.account-settings-modal');
  // A phone has an X on the list and one on each page: the one in view.
  const list = modal.locator('.kvset[data-view="list"] .kvset-top').getByRole('button', { name: 'Close' });
  await press(await list.isVisible() ? list : modal.locator('.kvset-head__close'));
  await expect(modal).toHaveCount(0);
  await page.evaluate(() => { window.accountQA.open = true; window.accountQA.render(); });
  await expect(modal).toBeVisible();
}

for (const width of [390, 1440, 320]) test.describe('Settings ' + width, () => {
  const phone = width < 768;
  const viewport = { width, height: width === 320 ? 650 : phone ? 844 : 900 };
  const press = loc => phone ? loc.tap() : loc.click();
  test.use({ viewport, screen: viewport, hasTouch: phone, isMobile: phone });
  test.beforeEach(async ({ page }) => mount(page, phone));
  /** One of the sections; a phone goes back to the list first. */
  const section = async (modal, name) => {
    const back = modal.locator('.kvset[data-view="page"] .kvset-head__back');
    if (await back.isVisible()) await press(back);
    await press(modal.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: new RegExp('^' + name) }));
    await expect(modal.getByRole('heading', { name, exact: true, level: 2 })).toBeInViewport();
  };

  test('name drafts survive refresh, validation, save failure and Cancel', async ({ page }) => {
    const modal = page.locator('.account-settings-modal');
    const first = modal.getByLabel('First name'), last = modal.getByLabel('Last name');
    const edit = button(modal, 'Change your name'), save = button(modal, 'Save');
    await section(modal, 'Account');
    await expect(row(modal, 'email')).toContainText('qa@example.invalid');
    await press(edit);
    await expect(save).toBeDisabled();
    await first.fill('Draft');
    await last.fill('Test');
    await page.evaluate(() => { const qa = window.accountQA; qa.user = { ...qa.user }; qa.render(); });
    await expect(first).toHaveValue('Draft');
    await expect(last).toHaveValue('Test');
    await press(button(modal, 'Cancel'));
    await reopen(page, press);
    await section(modal, 'Account');
    await press(edit);
    await expect(first).toHaveValue('Taylor');
    await expect(last).toHaveValue('West');
    for (const [input, text] of [[first, 'Taylor'], [last, 'West']]) {
      await input.fill('   ');
      await press(save);
      await expect(wrong(modal)).toContainText(/name/);
      expect(await calls(page)).toEqual([]);
      await input.fill(text);
    }
    await first.fill('  Morgan ');
    await last.fill('  North West   ');
    await fail(page, { profile: 'Try again later' });
    await press(save);
    await expect(wrong(modal)).toContainText('Try again later');
    await expect(wrong(modal)).toBeInViewport();
    await expect(first).toHaveValue('  Morgan ');
    await fail(page, {});
    await press(save);
    await expect(edit).toBeVisible();
    await expect(told(modal)).toContainText('Your name has been updated.');
    await reopen(page, press);
    await section(modal, 'Account');
    await expect(row(modal, 'name')).toContainText('Morgan North West');
    expect((await calls(page)).at(-1)).toEqual(['profile', { first_name: 'Morgan', last_name: 'North West', full_name: 'Morgan North West' }]);
  });

  test('password checks, failure, reset, retry and cancel', async ({ page }) => {
    const modal = page.locator('.account-settings-modal');
    const edit = row(modal, 'password').getByRole('button', { name: 'Change', exact: true });
    const save = button(modal, 'Change password');
    const reset = button(modal, 'Forgot your current password? Email me a reset link');
    const current = modal.locator('#currentPassword'), next = modal.locator('#newPassword'), confirm = modal.locator('#confirmPassword');
    const error = wrong(modal);
    const candidate = 'Fixture@Demo3!';
    await section(modal, 'Sign-in and security');
    await press(edit);
    await expect(save).toBeDisabled();
    if (phone) expect((await reset.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await next.fill(candidate);
    await confirm.fill(candidate);
    await press(save);
    await expect(error).toContainText('current password');
    await expect(error).toBeInViewport();
    await current.fill('TestOnly$1234');
    for (const [password, repeated, problem] of [
      ['', '', 'enter a new password'], ['weak', 'weak', 'requirements'],
      [candidate, 'different', 'do not match'], ['TestOnly$1234', 'TestOnly$1234', 'must be different'],
    ]) {
      await next.fill(password); await confirm.fill(repeated);
      await press(save);
      await expect(error).toContainText(problem);
      await expect(error).toBeInViewport();
    }
    expect(await calls(page)).toEqual([]);
    await next.fill(candidate); await confirm.fill(candidate);
    await fail(page, { signIn: 'Failed to fetch' });
    await press(save);
    await expect(error).toContainText(/connection/i);
    await fail(page, { signIn: 'Invalid login credentials' });
    await press(save);
    await expect(error).toContainText('incorrect');
    await fail(page, { reset: 'Reset temporarily unavailable' });
    await press(reset);
    await expect(error).toContainText('Reset temporarily unavailable');
    await fail(page, {});
    await press(reset);
    await expect(told(modal)).toContainText('qa@example.invalid');
    await expect(told(modal)).toBeInViewport();
    await press(button(modal, 'Cancel'));
    await expect(current).toHaveCount(0);
    await press(edit);
    for (const field of [current, next, confirm]) await expect(field).toHaveValue('');
    await current.fill('TestOnly$1234'); await next.fill(candidate); await confirm.fill(candidate);
    await fail(page, { password: 'Password rejected' });
    await press(save);
    await expect(error).toContainText('Password rejected');
    await fail(page, {});
    await press(save);
    await expect(edit).toBeVisible();
    await expect(told(modal)).toContainText('Your password has been updated.');
    await press(edit);
    for (const field of [current, next, confirm]) await expect(field).toHaveValue('');
    const actions = await calls(page);
    expect(actions.map(([name]) => name)).toEqual(['signIn', 'signIn', 'reset', 'reset', 'signIn', 'password', 'signIn', 'password']);
    expect(actions.filter(([name]) => name === 'password').every(([, valid]) => valid)).toBe(true);
  });

  test('a drive that can’t be checked, reconnect, refused and real disconnect', async ({ page }) => {
    const modal = page.locator('.account-settings-modal');
    const onedrive = row(modal, 'onedrive'), google = row(modal, 'google-drive');
    server.down = true;
    server.google = 'long-provider-account-name-at-a-customer@example.invalid';
    await section(modal, 'Connected services');
    // Not known is never "Not connected".
    for (const drive of [onedrive, google]) {
      await expect(drive).toHaveAttribute('data-connected', 'unknown');
      await expect(drive).not.toContainText('Not connected');
    }
    server.down = false;
    await press(button(onedrive, 'Try again'));
    await expect(google).toContainText('long-provider-account-name');
    expect(await google.locator('.kvset-words').evaluate(e => e.scrollWidth <= e.clientWidth)).toBe(true);
    await expect(onedrive).toContainText('The sign-in ran out');
    server.refuse = { connect: 'Microsoft said no' };
    await press(button(onedrive, 'Reconnect'));
    await expect(wrong(modal)).toContainText('Microsoft said no');
    server.refuse = {};
    await press(button(onedrive, 'Reconnect'));
    await expect(onedrive).toContainText('qa@corp.invalid', { timeout: 15_000 });
    await expect(wrong(modal)).toHaveCount(0);
    server.refuse = { disconnect: 'Microsoft can’t let go yet' };
    await press(button(onedrive, 'Disconnect'));
    await press(answer(page, 'Disconnect OneDrive?', 'Cancel'));
    expect(server.asked).not.toContain('disconnect');
    await press(button(onedrive, 'Disconnect'));
    await press(answer(page, 'Disconnect OneDrive?', 'Disconnect'));
    await expect(wrong(modal)).toContainText('let go yet');
    await expect(onedrive).toContainText('qa@corp.invalid');
    server.refuse = {};
    await press(button(onedrive, 'Disconnect'));
    await press(answer(page, 'Disconnect OneDrive?', 'Disconnect'));
    await expect(onedrive).toContainText('Not connected');
    await expect(google).toContainText('long-provider-account-name');
    await reopen(page, press);
    await section(modal, 'Connected services');
    await expect(button(onedrive, 'Connect')).toBeVisible();
    expect((await calls(page)).map(([name]) => name)).toEqual(['msLogout']);
  });

  test('account change discards sensitive fields and the page', async ({ page }) => {
    const modal = page.locator('.account-settings-modal');
    const change = row(modal, 'password').getByRole('button', { name: 'Change', exact: true });
    await section(modal, 'Account');
    await press(button(modal, 'Change your name'));
    await modal.getByLabel('First name').fill('Draft');
    await section(modal, 'Sign-in and security');
    await press(change);
    await modal.locator('#currentPassword').fill('TestOnly$1234');
    await page.evaluate(() => {
      const qa = window.accountQA;
      qa.user = { id: 'other', email: 'other@example.invalid', user_metadata: { full_name: 'Morgan' } };
      qa.render();
    });
    await expect(modal.locator('#currentPassword')).toHaveCount(0);
    await section(modal, 'Account');
    await expect(row(modal, 'email')).toContainText('other@example.invalid');
    await press(button(modal, 'Change your name'));
    await expect(modal.getByLabel('First name')).toHaveValue('Morgan');
    await expect(modal.getByLabel('Last name')).toHaveValue('');
    await section(modal, 'Sign-in and security');
    await press(change);
    await expect(modal.locator('#currentPassword')).toHaveValue('');
    await modal.locator('#currentPassword').fill('TestOnly$1234');
    await modal.locator('#newPassword').fill('Fixture@Demo3!');
    await modal.locator('#confirmPassword').fill('Fixture@Demo3!');
    await press(button(modal, 'Change password'));
    await expect(change).toBeVisible();
    expect(await calls(page)).toEqual([['signIn', ''], ['password', true]]);
  });

  test('privacy changes, failed consent, usage and drawing choices survive reopen', async ({ page }) => {
    const modal = page.locator('.account-settings-modal');
    const improve = modal.locator('[data-pref=improve]');
    const usage = modal.locator('[data-pref=usage-stats]');
    const text = modal.locator('[data-pref=text-fit]');
    const snap = modal.locator('[data-pref=snap-drawing]');
    const units = modal.getByRole('radiogroup', { name: 'Units' });
    const angle = degrees => modal.getByRole('radio', { name: degrees + ' degrees' }); // a computer's: a phone has no Shift
    const checked = async loc => (await loc.getAttribute('aria-checked')) === 'true';
    await section(modal, 'Plan and billing');
    await expect(modal.locator('[data-agent-allowance]')).toContainText('42 requests, 27% left');
    await section(modal, 'Privacy and data');
    await expect(modal.getByRole('link', { name: 'Privacy policy' })).toHaveAttribute('href', 'https://kalvoe.com/privacy');
    await expect(improve).toHaveAttribute('aria-checked', 'false');
    await fail(page, { profile: 'Access changed' });
    await press(improve);
    await expect(wrong(modal)).toContainText('Access changed');
    await expect(improve).toHaveAttribute('aria-checked', 'false');
    await fail(page, {});
    await press(improve);
    await expect(improve).toHaveAttribute('aria-checked', 'true');
    const previousUsage = await checked(usage);
    await press(usage);
    await page.evaluate(() => {
      const qa = window.accountQA;
      qa.first = qa.user;
      qa.user = { id: 'other', email: 'other@example.invalid', user_metadata: {} };
      qa.render();
    });
    await expect(row(modal, 'email')).toContainText('other@example.invalid');
    await section(modal, 'Privacy and data');
    await expect(improve).toHaveAttribute('aria-checked', 'false');
    await expect(usage).toHaveAttribute('aria-checked', String(!previousUsage));
    await page.evaluate(() => { const qa = window.accountQA; qa.user = qa.first; qa.render(); });
    await expect(row(modal, 'email')).toContainText('qa@example.invalid');
    await section(modal, 'General');
    await press(units.getByRole('radio', { name: 'Metric' }));
    await section(modal, 'Annotations');
    const previousSnap = await checked(snap);
    await press(snap);
    if (phone) await expect(angle(45)).toHaveCount(0);
    else await press(angle(45));
    const previousText = await checked(text);
    await press(text);
    await reopen(page, press);
    await section(modal, 'Privacy and data');
    await expect(improve).toHaveAttribute('aria-checked', 'true');
    await expect(usage).toHaveAttribute('aria-checked', String(!previousUsage));
    await press(improve); await press(usage);
    await section(modal, 'General');
    await expect(units.getByRole('radio', { name: 'Metric' })).toHaveAttribute('aria-checked', 'true');
    await press(units.getByRole('radio', { name: 'Imperial' }));
    await section(modal, 'Annotations');
    await expect(text).toHaveAttribute('aria-checked', String(!previousText));
    await expect(snap).toHaveAttribute('aria-checked', String(!previousSnap));
    if (!phone) {
      await expect(angle(45)).toHaveAttribute('aria-checked', 'true');
      await press(angle(15));
    }
    await press(snap);
    await press(text);
    await reopen(page, press);
    await section(modal, 'Privacy and data');
    await expect(improve).toHaveAttribute('aria-checked', 'false');
    await expect(usage).toHaveAttribute('aria-checked', String(previousUsage));
    await section(modal, 'General');
    await expect(units.getByRole('radio', { name: 'Imperial' })).toHaveAttribute('aria-checked', 'true');
    await section(modal, 'Annotations');
    await expect(text).toHaveAttribute('aria-checked', String(previousText));
    await expect(snap).toHaveAttribute('aria-checked', String(previousSnap));
    if (!phone) await expect(angle(15)).toHaveAttribute('aria-checked', 'true');
  });

  test('local crash copy and clear, cancel both account deletion prompts, recover failed sign-out', async ({ page }) => {
    const modal = page.locator('.account-settings-modal');
    const crash = row(modal, 'crash-reports');
    await page.evaluate(async () => {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async text => { window.accountQA.copy = text; } } });
      const { recordCrash } = await import('/src/utils/crashLog.js');
      recordCrash({ message: 'Synthetic crash' });
    });
    await section(modal, 'Help and about');
    await expect(crash).toContainText('Synthetic crash');
    await press(button(crash, 'Copy'));
    await expect(crash.getByRole('status')).toContainText('Copied.');
    expect(await page.evaluate(() => window.accountQA.copy)).toContain('Synthetic crash');
    await press(button(crash, 'Clear'));
    await expect(crash.getByRole('status')).toContainText('Cleared.');
    await reopen(page, press);
    await section(modal, 'Help and about');
    await expect(crash).toContainText('None on this device');
    await expect(crash).not.toContainText('Synthetic crash');
    await section(modal, 'Account');
    const remove = button(modal, 'Delete account');
    await press(remove);
    const prompt = page.locator('.dialog-prompt-input');
    await prompt.fill('wrong');
    await expect(button(page, 'Continue')).toBeDisabled();
    await press(button(page, 'Cancel'));
    await expect(prompt).toHaveCount(0);
    await press(remove);
    await prompt.fill('DELETE');
    await press(button(page, 'Continue'));
    await expect(page.getByText("This can't be undone.", { exact: false })).toBeVisible();
    await press(button(page, 'Cancel'));
    await expect(remove).toBeVisible();
    expect(await calls(page)).toEqual([]);
    await fail(page, { signOut: 'Please retry' });
    await press(button(modal, 'Sign out of Survey'));
    await expect(wrong(modal)).toContainText('Please retry');
    await fail(page, {});
    await press(button(modal, 'Sign out of Survey'));
    await expect(modal).toHaveCount(0);
    expect(await calls(page)).toEqual([['signOut', ''], ['signOut', '']]);
  });

  test('subscription billing period, usage, restricted native view and workspace draft', async ({ page }) => {
    const modal = page.locator('.account-settings-modal');
    const price = plan => modal.locator(`[data-plan-card=${plan}] .kvset-plan__price`);
    await page.evaluate(() => {
      window.accountQA.tier = 'free';
      window.accountQA.render();
    });
    await section(modal, 'Plan and billing');
    const monthly = modal.getByRole('radio', { name: 'Monthly' });
    const annual = modal.getByRole('radio', { name: /Annual/ });
    await expect(monthly).toHaveAttribute('aria-checked', 'true');
    await press(annual);
    await expect(annual).toHaveAttribute('aria-checked', 'true');
    await expect(price('pro')).toHaveText('$120a year');
    await press(monthly);
    await expect(price('pro')).toHaveText('$12a month');
    const sales = modal.getByRole('link', { name: 'Contact sales' });
    await expect(sales).toHaveAttribute('href', /^mailto:.+subject=Enterprise Plan Inquiry/);
    if (phone) for (const option of [monthly, annual, sales]) expect(await pressHeight(option)).toBeGreaterThanOrEqual(44);
    await expect(modal).toContainText('75.0 MB of 100.0 MB');
    await expect(modal).toContainText('Running low on space');
    await expect(modal.getByRole('progressbar', { name: 'Online storage' })).toHaveAttribute('aria-valuenow', '75');
    await section(modal, 'Company');
    await modal.getByLabel('Company name').fill('  ');
    await expect(button(modal, 'Create')).toBeDisabled();
    await modal.getByLabel('Company name').fill('Synthetic');
    await expect(button(modal, 'Create')).toBeEnabled();
    await reopen(page, press);
    await section(modal, 'Company');
    await expect(modal.getByLabel('Company name')).toHaveValue('');
    if (phone) await page.evaluate(() => { window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'ios' }; });
    await reopen(page, press);
    await section(modal, 'Plan and billing');
    await expect(row(modal, 'plan-current')).toContainText('Free');
    if (phone) {
      // The store apps name the plan and never show a price or a way to pay.
      await expect(monthly).toHaveCount(0);
      await expect(annual).toHaveCount(0);
      await expect(modal.getByText('Contact sales')).toHaveCount(0);
      await expect(modal.locator('.kvset-page')).not.toContainText('$');
    } else await expect(monthly).toHaveAttribute('aria-checked', 'true');
  });

  test('billing handoff failure closes its empty tab, retry and cancelled subscription', async ({ page }) => {
    const modal = page.locator('.account-settings-modal');
    const manage = button(modal, 'Change or cancel');
    await section(modal, 'Plan and billing');
    await expect(row(modal, 'plan-current')).toContainText(`Ends June 2, 2030 and won't renew`);
    if (phone) expect(await pressHeight(manage)).toBeGreaterThanOrEqual(44);
    await press(manage);
    await expect(wrong(modal)).toContainText('Failed to open billing portal');
    await expect(wrong(modal)).toBeInViewport();
    await expect(manage).toBeEnabled();
    await press(manage);
    await expect.poll(() => page.evaluate(() => window.handoffs)).toEqual(['closed', 'https://example.invalid/portal']);
    await reopen(page, press);
    await section(modal, 'Plan and billing');
    await expect(manage).toBeEnabled();
    await expect(modal).toContainText(`won't renew`);
  });

  test('usage retry preserves finite storage and unlimited count rules', async ({ page }) => {
    const modal = page.locator('.account-settings-modal');
    const usage = row(modal, 'plan-usage');
    await section(modal, 'Plan and billing');
    await expect(usage.getByRole('alert')).toContainText('Could not load usage');
    await expect(usage.getByRole('progressbar')).toHaveCount(0);
    await press(button(usage, 'Try again'));
    await expect(usage).toContainText('75.0 MB of 10.0 GB');
    await expect(usage.getByRole('progressbar')).toHaveCount(1);
    await expect(usage.getByRole('progressbar', { name: 'Online storage' })).toHaveAttribute('aria-valuenow', String(75 / 10240 * 100));
    await expect(usage.getByText('0, no limit')).toHaveCount(2);
  });

  test('export error and retry produce a readable local archive', async ({ page }) => {
    const modal = page.locator('.account-settings-modal');
    const download = row(modal, 'download-data').getByRole('button');
    await section(modal, 'Privacy and data');
    await press(download);
    await expect(wrong(modal)).toBeInViewport();
    const [file] = await Promise.all([page.waitForEvent('download', { timeout: 5000 }), press(download)]);
    const archive = await JSZip.loadAsync(await readFile(await file.path()));
    const profile = JSON.parse(await archive.file('data.json').async('string'));
    expect(profile.account.id).toBe('local');
    await expect(told(modal)).toContainText('ZIP');
    await reopen(page, press);
    await section(modal, 'Privacy and data');
    await expect(download).toBeEnabled();
  });

  test('add and remove logins without losing the last one', async ({ page }) => {
    const modal = page.locator('.account-settings-modal');
    const google = row(modal, 'sign-in-google'), microsoft = row(modal, 'sign-in-microsoft');
    await section(modal, 'Sign-in and security');
    for (const [login, name, method] of [[google, 'Google', 'linkGoogle'], [microsoft, 'Microsoft', 'linkMicrosoft']]) {
      await expect(login).toContainText('Off');
      await fail(page, { [method]: 'Sign-in cancelled' });
      await press(button(login, `Add ${name} sign-in`));
      await expect(wrong(modal)).toContainText('Sign-in cancelled');
      await expect(login).toContainText('Off');
      await fail(page, {});
      await press(button(login, `Add ${name} sign-in`));
      await expect(wrong(modal)).toHaveCount(0);
    }
    await page.evaluate(() => {
      window.accountQA.identities = [
        { provider: 'google', identity_id: 'g', identity_data: { email: 'long-provider-account-name-at-a-customer@example.invalid' } },
        { provider: 'azure', identity_id: 'a', identity_data: { email: 'qa@corp.invalid' } },
      ];
    });
    await reopen(page, press);
    await section(modal, 'Sign-in and security');
    await expect(google).toContainText('long-provider-account-name');
    expect(await google.locator('.kvset-words').evaluate(e => e.scrollWidth <= e.clientWidth)).toBe(true);
    const remove = button(microsoft, 'Remove Microsoft sign-in');
    await press(remove);
    await press(answer(page, 'Stop signing in with Microsoft?', 'Cancel'));
    await expect(microsoft).toContainText('qa@corp.invalid');
    await fail(page, { unlink: 'Try again later' });
    await press(remove);
    await press(answer(page, 'Stop signing in with Microsoft?', 'Remove'));
    await expect(wrong(modal)).toContainText('Try again later');
    await expect(microsoft).toContainText('qa@corp.invalid');
    await fail(page, {});
    await press(remove);
    await press(answer(page, 'Stop signing in with Microsoft?', 'Remove'));
    await expect(microsoft).toContainText('Off');
    // The last way in stays, and says why.
    await expect(button(google, 'Remove Google sign-in')).toBeDisabled();
    await expect(google).toContainText('the only way you sign in');
    expect((await calls(page)).map(([name]) => name)).toEqual(['linkGoogle', 'linkGoogle', 'linkMicrosoft', 'linkMicrosoft', 'unlink', 'unlink']);
    expect(await page.evaluate(() => window.accountQA.identities.map(one => one.identity_id))).toEqual(['g']);
  });

  test('usage at and above free limits keeps bars capped and actual totals visible', async ({ page }) => {
    const modal = page.locator('.account-settings-modal');
    await page.evaluate(() => { const qa = window.accountQA; qa.tier = 'free'; qa.render(); });
    for (const factor of [1, 2]) {
      await page.route('**/rest/v1/**', route => {
        const name = new URL(route.request().url()).pathname.split('/').at(-1);
        if (name === 'get_actual_storage_usage') return route.fulfill({ json: 100 * factor * 1024 * 1024 });
        if (route.request().method() !== 'HEAD') return route.fallback();
        const count = (name === 'projects' ? 1 : 5) * factor;
        return route.fulfill({ headers: { 'access-control-expose-headers': 'content-range', 'content-range': '0-0/' + count } });
      });
      await reopen(page, press);
      await section(modal, 'Plan and billing');
      await expect(modal).toContainText('Your storage is full');
      await expect(modal.getByText(factor + ' of 1', { exact: true })).toBeVisible();
      await expect(modal.getByText(5 * factor + ' of 5', { exact: true })).toBeVisible();
      await expect(modal.getByText(100 * factor + '.0 MB of 100.0 MB', { exact: true })).toBeVisible();
      for (const name of ['Online storage', 'Projects', 'Documents']) {
        await expect(modal.getByRole('progressbar', { name })).toHaveAttribute('aria-valuenow', '100');
      }
    }
  });
});
