// #2551: with one Issue open in two people's tabs, a comment one of them
// sends or deletes shows in the other tab without a reload.
import crypto from 'node:crypto';
import { E2E_ACCOUNTS } from './accounts.mjs';
import { RUN, must } from './accountFixtures.mjs';
import { adminClient, apiClientFor, expect, signIn, test } from './helpers.mjs';

const visible = (locator) => locator.filter({ visible: true }).first();
const userId = async (account) => (await (await apiClientFor(account)).auth.getUser()).data.user.id;

async function openIssue(page, account, projectId) {
  await page.addInitScript(() => localStorage.setItem('survey.flag.project-issues', '1'));
  await signIn(page, account);
  await visible(page.getByRole('button', { name: 'Projects', exact: true })).click();
  await visible(page.locator(`[data-project-id="${projectId}"]`)).click();
  await visible(page.locator('[data-project-items-tabs]').getByRole('tab', { name: 'Issues' })).click();
  await visible(page.locator('[data-item-row]', { hasText: 'Live comments' })).click();
  const detail = visible(page.locator('[data-item-detail]'));
  await expect(detail.getByTestId('item-comment-input')).toBeVisible();
  return detail;
}

test('a teammate\'s comment shows and goes in an open Issue without a reload', async ({ browser }) => {
  test.setTimeout(120_000);
  const admin = adminClient();
  const [ownerId, editorId] = [await userId(E2E_ACCOUNTS.owner), await userId(E2E_ACCOUNTS.editor)];
  const projectId = crypto.randomUUID();
  await must('project', admin.from('projects').insert({ id: projectId, user_id: ownerId, name: `Live comments ${RUN}`.slice(0, 60) }));
  const contexts = [];
  try {
    await must('team', admin.from('project_collaborators').insert({ project_id: projectId, user_id: editorId, role: 'editor', status: 'active', email: E2E_ACCOUNTS.editor.email }));
    const api = await apiClientFor(E2E_ACCOUNTS.owner);
    await must('issue', api.from('project_items').insert({ project_id: projectId, kind: 'issue', title: 'Live comments' }));
    const [mine, theirs] = await Promise.all([E2E_ACCOUNTS.owner, E2E_ACCOUNTS.editor].map(async (account) => {
      const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
      contexts.push(context);
      return openIssue(await context.newPage(), account, projectId);
    }));
    const talk = (detail) => detail.locator('[data-item-discussion]');
    // The channel needs a moment to join; a comment sent before that is in
    // neither the first read nor the channel, so send until one is heard.
    let n = 0;
    await expect(async () => {
      n += 1;
      await mine.getByTestId('item-comment-input').fill(`Seen it ${n}.`);
      await mine.getByTestId('item-comment-send').click();
      await expect(talk(theirs)).toContainText(`Seen it ${n}.`, { timeout: 5_000 });
    }).toPass({ timeout: 40_000 });
    const last = `Seen it ${n}.`;
    await expect(talk(mine).getByText(last, { exact: true })).toHaveCount(1);
    await mine.locator('.item-comment', { hasText: last }).getByRole('button', { name: 'Delete comment' }).click();
    await expect(talk(theirs)).not.toContainText(last, { timeout: 15_000 });
  } finally {
    await Promise.all(contexts.map((c) => c.close()));
    await admin.from('projects').delete().eq('id', projectId);
  }
});
