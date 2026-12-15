import { test, expect } from '@playwright/test';

// Exercise the production form with a local account provider. No mail or real login.
for (const width of [320, 1440]) {
  test('changing auth form clears the previous password and consent at ' + width, async ({ page, baseURL }) => {
    const origin = new URL(baseURL).origin;
    await page.setViewportSize({ width, height: width === 320 ? 568 : 900 });
    await page.route(url => url.origin !== origin, route => route.abort());
    await page.routeWebSocket(url => url.host !== new URL(origin).host, socket => socket.close());
    await page.goto('/?hubPreview=1&workflowE2E=1&signedIn=1');
    await page.locator('.survey-hub').first().waitFor();
    await page.evaluate(async () => {
      const [{ AuthModal }, { AuthContext }, { default: React }, { default: { createRoot } }] = await Promise.all([
        import('/src/components/AuthModal.jsx'), import('/src/contexts/AuthContext.jsx'),
        import('/@id/react'), import('/@id/react-dom/client'),
      ]);
      const host = document.body.appendChild(document.createElement('div'));
      const root = createRoot(host);
      const h = React.createElement;
      window.resetRequests = [];
      const value = { resetPassword: async email => window.resetRequests.push(email) };
      root.render(h(AuthContext.Provider, { value }, h(AuthModal, { isOpen: true, onClose: () => root.unmount() })));
    });
    const modal = page.locator('.auth-modal');
    const click = name => modal.getByRole('button', { name, exact: true }).click();
    await click('Create an account');
    await modal.locator('#email').fill('test@example.invalid');
    await modal.locator('#password').fill('example only');
    await modal.locator('#confirmPassword').fill('example only');
    const terms = modal.locator('[data-auth-terms]');
    await terms.check();
    await click('Sign in');
    await expect(modal.locator('#password')).toHaveValue('');
    await click('Create an account');
    await expect(modal.locator('#confirmPassword')).toHaveValue('');
    await expect(terms).not.toBeChecked();
    await click('Sign in');
    await click('Forgot password?');
    await page.clock.install();
    await click('Send reset link');
    await expect(modal.getByRole('status')).toContainText('check your email');
    await expect(modal.locator('button[type=submit]')).toBeDisabled();
    await click('← Back to sign in');
    await click('Create an account');
    // The old automatic return to sign-in would interrupt this new form.
    await page.clock.fastForward(3500);
    await expect(terms).toBeVisible();
    expect(await page.evaluate(() => window.resetRequests)).toEqual(['test@example.invalid']);
  });
}
