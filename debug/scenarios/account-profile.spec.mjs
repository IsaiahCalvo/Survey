import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';

// Real modal and auth contexts with local-only callbacks. No sign-in, mail,
// provider, analytics or billing requests leave this isolated browser.
async function mount(page, phone) {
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
  await page.goto('/?hubPreview=1&workflowE2E=1&signedIn=1' + (phone ? '&mobileNav=tabs' + (paid ? '' : '&nativeShell=expo') : ''));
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
      getLinkedIdentities: async () => { check('identities'); return qa.identities; },
      linkGoogleAccount: async () => check('linkGoogle'),
      unlinkIdentityAccount: async identity => {
        check('unlink', identity.identity_id);
        qa.identities = qa.identities.filter(entry => entry !== identity);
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
const tab = (root, name) => root.getByRole('tab', { name, exact: true });
const calls = page => page.evaluate(() => window.accountQA.calls);
const fail = (page, failures) => page.evaluate(value => { window.accountQA.failures = value; }, failures);
async function reopen(page, press) {
  await press(button(page.locator('.account-settings-modal'), 'Close'));
  await expect(page.locator('.account-settings-modal')).toHaveCount(0);
  await page.evaluate(() => { window.accountQA.open = true; window.accountQA.render(); });
  await expect(page.locator('.account-profile-list')).toBeVisible();
}

for (const width of [390, 1440, 320]) test.describe('Settings ' + width, () => {
  const phone = width < 768;
  const viewport = { width, height: width === 320 ? 650 : phone ? 844 : 900 };
  const press = loc => phone ? loc.tap() : loc.click();
  test.use({ viewport, screen: viewport, hasTouch: phone, isMobile: phone });
  test.beforeEach(async ({ page }) => mount(page, phone));

  test('profile drafts survive refresh, validation, save failure and Cancel', async ({ page }) => {
    const modal = page.locator('.account-settings-modal');
    const first = modal.locator('#firstName'), last = modal.locator('#lastName');
    const edit = button(modal, 'Edit profile'), save = button(modal, 'Save changes');
    await press(edit);
    await expect(save).toBeDisabled();
    await expect(modal.locator('#email')).toBeDisabled();
    await first.fill('Draft');
    await last.fill('Test');
    await page.evaluate(() => { const qa = window.accountQA; qa.user = { ...qa.user }; qa.render(); });
    await expect(first).toHaveValue('Draft');
    await expect(last).toHaveValue('Test');
    await press(button(modal, 'Cancel'));
    await reopen(page, press);
    await press(edit);
    await expect(first).toHaveValue('Taylor');
    await expect(last).toHaveValue('West');
    for (const [input, text] of [[first, 'Taylor'], [last, 'West']]) {
      await input.fill('   ');
      await press(save);
      await expect(modal.getByRole('alert')).toContainText(/name/);
      expect(await calls(page)).toEqual([]);
      await input.fill(text);
    }
    await first.fill('  Morgan ');
    await last.fill('  North West   ');
    await fail(page, { profile: 'Try again later' });
    await press(save);
    await expect(modal.getByRole('alert')).toContainText('Try again later');
    await expect(modal.getByRole('alert')).toBeInViewport();
    await expect(first).toHaveValue('  Morgan ');
    await fail(page, {});
    await press(save);
    await expect(edit).toBeVisible();
    await reopen(page, press);
    const values = modal.locator('.account-profile-list dd');
    await expect(values.nth(0)).toHaveText('Morgan');
    await expect(values.nth(1)).toHaveText('North West');
    await expect(values.nth(2)).toContainText('qa@example.invalid');
    expect((await calls(page)).at(-1)).toEqual(['profile', { first_name: 'Morgan', last_name: 'North West', full_name: 'Morgan North West' }]);
  });

  test('password checks, failure, reset, retry and cancel', async ({ page }) => {
    const modal = page.locator('.account-settings-modal');
    const edit = button(modal, 'Edit profile'), save = button(modal, 'Save changes');
    const reset = button(modal, 'Forgot your current password? Email me a reset link');
    const current = modal.locator('#currentPassword'), next = modal.locator('#newPassword'), confirm = modal.locator('#confirmPassword');
    const error = modal.locator('.account-error');
    const candidate = 'Fixture@Demo3!';
    await press(edit);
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
    await expect(modal.locator('.account-message')).toContainText('qa@example.invalid');
    await expect(modal.locator('.account-message')).toBeInViewport();
    await press(button(modal, 'Cancel'));
    await reopen(page, press);
    await press(edit);
    for (const field of [current, next, confirm]) await expect(field).toHaveValue('');
    await current.fill('TestOnly$1234'); await next.fill(candidate); await confirm.fill(candidate);
    await modal.locator('#firstName').fill('Blair');
    await fail(page, { password: 'Password rejected' });
    await press(save);
    await expect(error).toContainText(/name.*saved.*Password rejected/i);
    await fail(page, {});
    await press(save);
    await expect(edit).toBeVisible();
    await reopen(page, press);
    await expect(modal.locator('.account-profile-list')).toContainText('Blair');
    await press(edit);
    for (const field of [current, next, confirm]) await expect(field).toHaveValue('');
    const actions = await calls(page);
    expect(actions.map(([name]) => name)).toEqual(['signIn', 'signIn', 'reset', 'reset', 'signIn', 'profile', 'password', 'signIn', 'password']);
    expect(actions.filter(([name]) => name === 'password').every(([, valid]) => valid)).toBe(true);
  });

  test('unavailable linked accounts, reconnect, unlink and guard last sign-in', async ({ page }) => {
    const modal = page.locator('.account-settings-modal');
    const services = tab(modal, 'Connected services');
    const microsoft = modal.locator('[data-linked-account=microsoft]');
    const google = modal.locator('[data-linked-account=google]');
    await page.evaluate(() => {
      const qa = window.accountQA;
      qa.identities = [{ provider: 'google', identity_id: 'g', identity_data: { email: 'long-provider-account-name-at-a-customer@example.invalid' } }, { provider: 'azure', identity_id: 'a' }];
    });
    await fail(page, { identities: 'Could not load sign-in methods' });
    await press(services);
    await expect(modal.getByRole('alert')).toContainText('Could not load sign-in methods');
    await expect(microsoft).toHaveCount(0);
    await fail(page, { msLogin: 'Connection interrupted' });
    await press(button(modal, 'Retry'));
    await press(button(microsoft, 'Reconnect'));
    await expect(modal.getByRole('alert')).toContainText('Connection interrupted');
    await fail(page, {});
    await press(button(microsoft, 'Reconnect'));
    await expect(microsoft).toContainText('sign-in and OneDrive');
    await fail(page, { msLogout: 'Cannot disconnect yet' });
    await press(button(microsoft, 'Unlink'));
    await expect(modal.getByRole('alert')).toContainText('Cannot disconnect yet');
    await expect(microsoft).toContainText('OneDrive');
    await fail(page, {});
    await press(button(microsoft, 'Unlink'));
    await expect(microsoft).toContainText('Not linked');
    await expect(button(google, 'Unlink')).toBeDisabled();
    await expect(google).toContainText(/Link another/);
    expect(await google.locator('.account-connected-account-details').evaluate(e => e.scrollWidth <= e.clientWidth)).toBe(true);
    await reopen(page, press);
    await press(services);
    await expect(microsoft).toContainText('Not linked');
    await expect(button(google, 'Unlink')).toBeDisabled();
    expect((await calls(page)).filter(([name]) => name === 'unlink')).toEqual([['unlink', 'a']]);
  });

  test('account change discards sensitive fields and sign-in state', async ({ page }) => {
    const modal = page.locator('.account-settings-modal');
    const edit = button(modal, 'Edit profile');
    await press(edit);
    await modal.locator('#currentPassword').fill('TestOnly$1234');
    await modal.locator('#firstName').fill('Draft');
    await page.evaluate(() => {
      const qa = window.accountQA;
      qa.user = { id: 'other', email: 'other@example.invalid', user_metadata: { full_name: 'Morgan' } };
      qa.render();
    });
    await expect(modal.locator('.account-profile-list')).toContainText('other@example.invalid');
    await press(edit);
    await expect(modal.locator('#currentPassword')).toHaveValue('');
    await expect(modal.locator('#firstName')).toHaveValue('Morgan');
    await expect(modal.locator('#lastName')).toHaveValue('');
    await modal.locator('#currentPassword').fill('TestOnly$1234');
    await modal.locator('#newPassword').fill('Fixture@Demo3!');
    await modal.locator('#confirmPassword').fill('Fixture@Demo3!');
    await press(button(modal, 'Save changes'));
    await expect(edit).toBeVisible();
    expect(await calls(page)).toEqual([['signIn', ''], ['password', true]]);
  });

  test('privacy changes, failed consent, usage and drawing choices survive reopen', async ({ page }) => {
    const modal = page.locator('.account-settings-modal');
    const privacy = tab(modal, 'Privacy');
    const annotations = tab(modal, 'Annotations');
    const improve = modal.locator('[data-pref=improve-survey-opt-in]');
    const usage = modal.locator('[data-pref=usage-stats]');
    const text = modal.locator('[data-pref=textbox-auto-fit]');
    const units = modal.getByRole('radiogroup', { name: 'Units' });
    const checked = async loc => (await loc.getAttribute('aria-checked')) === 'true';
    await press(privacy);
    await expect(modal.getByRole('link', { name: 'Privacy policy' })).toHaveAttribute('href', 'https://kalvoe.com/privacy');
    await expect(modal.locator('[data-agent-allowance]')).toContainText('42 requests and 27%');
    await expect(improve).toHaveAttribute('aria-checked', 'false');
    await fail(page, { profile: 'Access changed' });
    await press(improve);
    await expect(modal.getByRole('alert')).toContainText('Access changed');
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
    await expect(modal.locator('.account-profile-list')).toContainText('other@example.invalid');
    await press(privacy);
    await expect(improve).toHaveAttribute('aria-checked', 'false');
    await expect(usage).toHaveAttribute('aria-checked', String(!previousUsage));
    await page.evaluate(() => { const qa = window.accountQA; qa.user = qa.first; qa.render(); });
    await expect(modal.locator('.account-profile-list')).toContainText('qa@example.invalid');
    await press(annotations);
    await expect(modal.getByRole('heading', { name: 'Text boxes' })).toBeVisible();
    await press(units.getByRole('radio', { name: 'Metric' }));
    const snap = modal.locator('[data-pref=snap-content]');
    const previousSnap = await checked(snap);
    await press(snap);
    const angle = modal.getByRole('radio', { name: '45 degrees' });
    await press(angle);
    const previousText = await checked(text);
    await press(text);
    await reopen(page, press);
    await press(privacy);
    await expect(improve).toHaveAttribute('aria-checked', 'true');
    await expect(usage).toHaveAttribute('aria-checked', String(!previousUsage));
    await press(improve); await press(usage);
    await press(annotations);
    await expect(text).toHaveAttribute('aria-checked', String(!previousText));
    await expect(units.getByRole('radio', { name: 'Metric' })).toHaveAttribute('aria-checked', 'true');
    await expect(snap).toHaveAttribute('aria-checked', String(!previousSnap));
    await expect(angle).toHaveAttribute('aria-checked', 'true');
    await press(snap);
    await press(modal.getByRole('radio', { name: '15 degrees' }));
    await press(text);
    await press(units.getByRole('radio', { name: 'Imperial' }));
    await reopen(page, press);
    await press(privacy);
    await expect(improve).toHaveAttribute('aria-checked', 'false');
    await expect(usage).toHaveAttribute('aria-checked', String(previousUsage));
    await press(annotations);
    await expect(text).toHaveAttribute('aria-checked', String(previousText));
    await expect(snap).toHaveAttribute('aria-checked', String(previousSnap));
    await expect(modal.getByRole('radio', { name: '15 degrees' })).toHaveAttribute('aria-checked', 'true');
    await expect(units.getByRole('radio', { name: 'Imperial' })).toHaveAttribute('aria-checked', 'true');
  });

  test('local crash copy and clear, cancel both account deletion prompts, recover failed sign-out', async ({ page }) => {
    const modal = page.locator('.account-settings-modal');
    const crash = tab(modal, 'Crash reports');
    await page.evaluate(async () => {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async text => { window.accountQA.copy = text; } } });
      const { recordCrash } = await import('/src/utils/crashLog.js');
      recordCrash({ message: 'Synthetic crash' });
    });
    await press(crash);
    await expect(modal).toContainText('Synthetic crash');
    await press(button(modal, 'Copy'));
    await expect(modal.getByRole('status')).toContainText('Copied.');
    expect(await page.evaluate(() => window.accountQA.copy)).toContain('Synthetic crash');
    await press(button(modal, 'Clear'));
    await expect(modal.getByRole('status')).toContainText('Cleared.');
    await reopen(page, press);
    await press(crash);
    await expect(modal).not.toContainText('Synthetic crash');
    await press(tab(modal, 'General'));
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
    await expect(page.getByText('This cannot be undone.', { exact: false })).toBeVisible();
    await press(button(page, 'Cancel'));
    await expect(remove).toBeVisible();
    expect(await calls(page)).toEqual([]);
    await fail(page, { signOut: 'Please retry' });
    await press(button(modal, 'Sign out'));
    await expect(modal.getByRole('alert')).toContainText('Please retry');
    await fail(page, {});
    await press(button(modal, 'Sign out'));
    await expect(modal).toHaveCount(0);
    expect(await calls(page)).toEqual([['signOut', ''], ['signOut', '']]);
  });

  test('subscription billing period, usage, restricted native view and workspace draft', async ({ page }) => {
    const modal = page.locator('.account-settings-modal');
    const subscription = tab(modal, 'Subscription');
    await page.evaluate(() => {
      window.accountQA.tier = 'free';
      window.accountQA.render();
    });
    await press(subscription);
    const monthly = modal.getByRole('radio', { name: 'Monthly' });
    const annual = modal.getByRole('radio', { name: /Annual/ });
    await expect(monthly).toHaveAttribute('aria-checked', 'true');
    await press(annual);
    await expect(annual).toHaveAttribute('aria-checked', 'true');
    await expect(modal.locator('.price-amount', { hasText: /^.120$/ })).toBeVisible();
    await press(monthly);
    await expect(modal.locator('.price-amount', { hasText: /^.12$/ })).toBeVisible();
    await press(button(modal, 'Contact sales'));
    expect(await page.evaluate(() => window.handoffs)).toEqual([expect.stringMatching(/^mailto:.+subject=Enterprise Plan Inquiry/)]);
    if (phone) for (const option of [monthly, annual, button(modal, 'Usage'), button(modal, 'Contact sales')]) {
      expect((await option.boundingBox()).height).toBeGreaterThanOrEqual(44);
    }
    await press(button(modal, 'Usage'));
    await expect(button(modal, 'Usage')).toHaveAttribute('aria-pressed', 'true');
    await expect(modal).toContainText('75.0 MB / 100.0 MB');
    await expect(modal).toContainText('Running low on space');
    await expect(modal.getByRole('progressbar', { name: 'Storage' })).toHaveAttribute('aria-valuenow', '75');
    await press(button(modal, 'Manage subscription'));
    await expect(monthly).toHaveAttribute('aria-checked', 'true');
    const company = tab(modal, 'Company');
    {
      await press(company);
      await modal.getByLabel('Company name').fill('  ');
      await expect(button(modal, 'Create')).toBeDisabled();
      await modal.getByLabel('Company name').fill('Synthetic');
      await expect(button(modal, 'Create')).toBeEnabled();
      await reopen(page, press);
      await press(company);
      await expect(modal.getByLabel('Company name')).toHaveValue('');
    }
    if (phone) {
      await page.evaluate(() => { window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'ios' }; });
      await reopen(page, press);
      await press(subscription);
      await expect(modal.getByTestId('native-plan-status')).toContainText('Free plan');
      await expect(monthly).toHaveCount(0);
      await expect(annual).toHaveCount(0);
      await expect(modal.getByText('Contact sales')).toHaveCount(0);
    } else {
      await reopen(page, press);
      await press(subscription);
      await expect(monthly).toHaveAttribute('aria-checked', 'true');
    }
  });

  test('billing handoff failure closes its empty tab, retry and cancelled subscription', async ({ page }) => {
    const modal = page.locator('.account-settings-modal');
    const manage = button(modal, 'Manage Billing & Payments');
    await press(tab(modal, 'Subscription'));
    await expect(modal).toContainText(`ends June 2, 2030 and won't renew`);
    if (phone) expect((await manage.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await press(manage);
    await expect(modal.getByRole('alert')).toContainText('Failed to open billing portal');
    await expect(manage).toBeEnabled();
    await press(manage);
    await expect.poll(() => page.evaluate(() => window.handoffs)).toEqual(['closed', 'https://example.invalid/portal']);
    await reopen(page, press);
    await press(tab(modal, 'Subscription'));
    await expect(manage).toBeEnabled();
    await expect(modal).toContainText(`won't renew`);
  });

  test('usage retry preserves finite storage and unlimited count rules', async ({ page }) => {
    const modal = page.locator('.account-settings-modal');
    await press(tab(modal, 'Subscription'));
    await press(button(modal, 'Usage'));
    await expect(modal.getByRole('alert')).toContainText('Could not load usage');
    await expect(modal.getByRole('progressbar')).toHaveCount(0);
    await press(button(modal, 'Retry'));
    await expect(modal).toContainText('75.0 MB / 10.0 GB');
    await expect(modal.getByRole('progressbar')).toHaveCount(1);
    await expect(modal.getByRole('progressbar', { name: 'Storage' })).toHaveAttribute('aria-valuenow', String(75 / 10240 * 100));
    await expect(modal.getByText('0 / ∞')).toHaveCount(2);
  });

  test('export error and retry produce a readable local archive', async ({ page }) => {
    const modal = page.locator('.account-settings-modal');
    const download = button(modal, 'Download my data');
    await press(download);
    await expect(modal.getByRole('alert')).toBeInViewport();
    const [file] = await Promise.all([page.waitForEvent('download', { timeout: 5000 }), press(download)]);
    const archive = await JSZip.loadAsync(await readFile(await file.path()));
    const profile = JSON.parse(await archive.file('data.json').async('string'));
    expect(profile.account.id).toBe('local');
    await expect(modal.getByRole('status')).toContainText('ZIP');
    await reopen(page, press);
    await expect(download).toBeEnabled();
  });

  test('link and remove providers without losing the remaining method', async ({ page }) => {
    const modal = page.locator('.account-settings-modal');
    const services = tab(modal, 'Connected services');
    const microsoft = modal.locator('[data-linked-account=microsoft]');
    const google = modal.locator('[data-linked-account=google]');
    await page.evaluate(() => { const qa = window.accountQA; qa.ms = {}; qa.render(); });
    await press(services);
    for (const [provider, label, method] of [[google, 'Link Google', 'linkGoogle'], [microsoft, 'Link Microsoft', 'msLogin']]) {
      await fail(page, { [method]: 'Sign-in cancelled' });
      await press(button(provider, label));
      await expect(modal.getByRole('alert')).toContainText('Sign-in cancelled');
      await expect(provider).toContainText('Not linked');
      await fail(page, {});
      await press(button(provider, label));
      await expect(modal.getByRole('alert')).toHaveCount(0);
    }
    await page.evaluate(() => {
      window.accountQA.identities = [...window.accountQA.identities, { provider: 'google', identity_id: 'g' }];
    });
    await reopen(page, press);
    await press(services);
    await expect(microsoft).toContainText('OneDrive');
    await fail(page, { unlink: 'Try again later' });
    await press(button(google, 'Unlink'));
    await expect(modal.getByRole('alert')).toContainText('Try again later');
    await expect(google).toContainText('Linked as');
    await fail(page, {});
    await press(button(google, 'Unlink'));
    await expect(google).toContainText('Not linked');
    await press(button(microsoft, 'Unlink'));
    await expect(microsoft).toContainText('Not linked');
    expect(await page.evaluate(() => window.accountQA.identities)).toEqual([{ identity_id: 'e', provider: 'email' }]);
    expect((await calls(page)).map(([name]) => name)).toEqual([
      'identities', 'linkGoogle', 'linkGoogle', 'msLogin', 'msLogin', 'identities', 'unlink', 'unlink', 'msLogout',
    ]);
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
      await press(tab(modal, 'Subscription'));
      await press(button(modal, 'Usage'));
      await expect(modal).toContainText('Your storage is full');
      await expect(modal.getByText(factor + ' / 1', { exact: true })).toBeVisible();
      await expect(modal.getByText(5 * factor + ' / 5', { exact: true })).toBeVisible();
      await expect(modal.getByText(100 * factor + '.0 MB / 100.0 MB', { exact: true })).toBeVisible();
      for (const name of ['Storage', 'Projects', 'Documents']) {
        await expect(modal.getByRole('progressbar', { name })).toHaveAttribute('aria-valuenow', '100');
      }
    }
  });
});
