// #2332: with paid plans off ('pro-lock' off), a Free account that presses
// Survey gets one toast with one way forward (See plans), and the Survey
// panel stays shut: its empty picker offered New template, which Free can't
// keep, and a second Templates toast stacked on the first.
// Local stack only: helpers' `test` aborts every request outside LOCAL_HOSTS.
import { E2E_ACCOUNTS } from './accounts.mjs';
import { adminClient, expect, openSampleDocument, settingsSectionRow, signIn, test } from './helpers.mjs';

const ACCOUNT = E2E_ACCOUNTS.editor;
const MESSAGE = 'Survey templates are part of Pro. Upgrade to use them.';

async function setTier(tier) {
  const admin = adminClient();
  const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (error) throw error;
  const user = data.users.find((u) => u.email === ACCOUNT.email);
  if (!user) throw new Error('[E2E_SIGNED_IN] seeded editor account is missing; run npm run e2e:seed');
  const { error: upsertError } = await admin.from('user_subscriptions')
    .upsert({ user_id: user.id, tier, status: 'active' }, { onConflict: 'user_id' });
  if (upsertError) throw upsertError;
}

test.describe.configure({ timeout: 180_000 });

test.beforeEach(async ({ context }) => {
  await context.addInitScript(() => {
    try { window.localStorage.setItem('survey.flag.pro-lock', '0'); } catch { /* storage off */ }
  });
});

test.afterAll(async () => { await setTier(ACCOUNT.tier); });

test('Free plan, paid plans off: Survey gives one toast with See plans and stays shut', async ({ page }) => {
  await setTier('free');
  await signIn(page, ACCOUNT);
  await openSampleDocument(page);

  const surveyTab = page.locator('.survey-rail-strip').getByRole('button', { name: 'Survey', exact: true });
  await surveyTab.click();
  const toasts = page.locator('.app-toast').filter({ hasText: /Pro/ });
  await expect(toasts.filter({ hasText: MESSAGE })).toBeVisible();
  await expect(surveyTab).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#survey-rail-panel')).toBeHidden();
  await expect(page.locator('[data-survey-new-template]')).toHaveCount(0);

  // A second press replaces the toast; it never stacks.
  await surveyTab.click();
  await expect(toasts).toHaveCount(1);
  await expect(surveyTab).toHaveAttribute('aria-expanded', 'false');

  // The one way forward: See plans opens Settings on Plan and billing.
  await toasts.getByRole('button', { name: 'See plans' }).click();
  await expect(settingsSectionRow(page, 'Plan and billing')).toHaveAttribute('aria-current', 'page');
});
