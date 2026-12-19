// #2290: with no signal, an answer the plain rules can read took ~15 s to
// apply, and a message sent while a turn was still working vanished. The
// model is scripted (the survey-agent function is answered by a route);
// the app's tools, the offline rules and the chat are real. The page stays
// offline to the end of the offline test, so nothing it does reaches the
// server and later specs see the drawing as before.
import { E2E_ACCOUNTS, E2E_SURVEY } from './accounts.mjs';
import { expect, signIn, test } from './helpers.mjs';

async function scriptModel(page, seen, { slowMs = 0 } = {}) {
  await page.route('**/functions/v1/survey-agent', async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' } });
      return;
    }
    const body = route.request().postDataJSON();
    const reply = (json) => route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' }, body: JSON.stringify(json) });
    if (body.action === 'status') return reply({ enabled: true, reason: null, transcription: false, over_cap: false });
    if (body.action !== 'turn') return reply({ ok: true });
    const lastUser = (body.messages || []).filter((m) => m.role === 'user').pop();
    const said = String(lastUser?.content || '').split('\n')[0].trim();
    seen.push(said);
    if (slowMs) await new Promise((r) => setTimeout(r, slowMs));
    return reply({ message: { content: `Heard: ${said}`, tool_calls: [] } });
  });
}

async function openChat(page) {
  await page.addInitScript(() => {
    localStorage.setItem('survey.flag.survey-agent', '1');
    localStorage.setItem('survey.flag.survey-agent-offline', '1');
    localStorage.setItem('survey.agent.speak', '0');
  });
  await signIn(page, E2E_ACCOUNTS.owner);
  await page.getByText(E2E_SURVEY.documentName, { exact: true }).first().click();
  await page.getByRole('button', { name: 'Open file' }).click();
  await page.locator('.survey-pdfjs-page-div[data-page-number="1"]:visible').first().waitFor({ timeout: 60_000 });
  const category = page.getByRole('button', { name: `Show Survey Markers in ${E2E_SURVEY.categoryName}` });
  if (!(await category.isVisible().catch(() => false))) {
    await page.getByRole('button', { name: 'Survey', exact: true }).click();
    const chooser = page.getByText('Choose a survey template', { exact: true });
    await expect(chooser.or(category).first()).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Use latest version' }).click({ timeout: 2_000 }).catch(() => {});
    if (await chooser.isVisible()) {
      await page.getByText(E2E_SURVEY.templateName, { exact: true }).last().click();
      await page.getByRole('button', { name: 'Use latest version' }).click({ timeout: 3_000 }).catch(() => {});
    }
  }
  await page.getByRole('button', { name: 'Open Survey agent chat' }).click();
  const panel = page.getByRole('region', { name: 'Survey agent' });
  const input = panel.getByRole('textbox', { name: 'Message the Survey agent' });
  const allow = panel.getByRole('button', { name: 'Allow and continue' });
  await expect(allow.or(input)).toBeVisible({ timeout: 30_000 });
  if (await allow.isVisible()) await allow.click();
  await expect(input).toBeEnabled({ timeout: 30_000 });
  return { panel, input };
}

test('offline, an answer the rules can read is applied in a few seconds', async ({ page, context }) => {
  const seen = [];
  await scriptModel(page, seen);
  const { panel, input } = await openChat(page);
  await context.setOffline(true);
  await input.fill(`${E2E_SURVEY.itemName} cables pulled yes`);
  const sentAt = Date.now();
  await input.press('Enter');
  await expect(panel.getByTestId('survey-agent-offline-done').last()).toBeVisible({ timeout: 30_000 });
  const tookMs = Date.now() - sentAt;
  console.log(`[2290] offline answer took ${tookMs} ms`);
  expect(tookMs).toBeLessThan(3_000);
  expect(seen).toEqual([]);
});

test('a message sent while a turn works shows at once, then goes next', async ({ page }) => {
  const seen = [];
  await scriptModel(page, seen, { slowMs: 4_000 });
  const { panel, input } = await openChat(page);
  await input.fill('first message');
  await input.press('Enter');
  await expect.poll(() => seen.length).toBe(1);
  await input.fill('second message');
  await input.press('Enter');
  await expect(panel.getByText('second message', { exact: true })).toBeVisible();
  await expect(panel.getByTestId('survey-agent-waiting')).toHaveText('Sends after the reply above');
  await expect(input).toHaveValue('');
  await expect(panel.getByText('Heard: first message')).toBeVisible({ timeout: 15_000 });
  await expect(panel.getByText('Heard: second message')).toBeVisible({ timeout: 15_000 });
  expect(seen).toEqual(['first message', 'second message']);
  await expect(panel.getByTestId('survey-agent-waiting')).toHaveCount(0);
});
