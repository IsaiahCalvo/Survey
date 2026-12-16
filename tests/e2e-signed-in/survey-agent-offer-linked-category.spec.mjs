// #2301: on Pro, Yes on the agent's "add this line?" card failed with "Could not add it"
// when the template's Category is linked to the library (libraryEntryId).
// KAL-529 (Nightly flag agent-template-offers): the Survey agent offers to
// add a checklist line it keeps hearing ("no power" on a door). The model is
// scripted (the survey-agent function is answered by a route); the card, the
// template save and the answer on the item are the app's own.
import { E2E_ACCOUNTS, E2E_SURVEY } from './accounts.mjs';
import { adminClient, expect, signIn, test } from './helpers.mjs';

const call = (id, name, args) => ({ id, type: 'function', function: { name, arguments: JSON.stringify(args) } });
const LINE = 'Power at door';

const SCRIPT = {
  'D-1-17 has no power': [
    [call('a1', 'offer_checklist_line', { category_id: E2E_SURVEY.categoryId, text: LINE, item_id: E2E_SURVEY.markerId, answer: 'N' })],
    'Want a Power at door line on every door? Tap Yes.',
  ],
  'check the item': [
    [call('b1', 'get_item', { item_id: E2E_SURVEY.markerId })],
    'Checked.',
  ],
};

let savedConfig = null;
const LINK = 'e2e00000-0000-4000-8000-000000002301';
test.beforeEach(async () => {
  const { data, error } = await adminClient().from('templates').select('config').eq('id', E2E_SURVEY.templateId).single();
  if (error) throw error;
  savedConfig = data.config;
});
// The Door Category linked to the library, as Home's library pass saves it.
async function linkDoorCategory() {
  const config = JSON.parse(JSON.stringify(savedConfig));
  for (const m of config.modules || []) for (const c of m.categories || []) if (c.id === E2E_SURVEY.categoryId) c.libraryEntryId = LINK;
  if (config.spaces) config.spaces = config.modules;
  const up = await adminClient().from('templates').update({ config }).eq('id', E2E_SURVEY.templateId);
  if (up.error) throw up.error;
}
// The seed's template, as it was: other specs count its lines.
test.afterEach(async () => {
  if (savedConfig) await adminClient().from('templates').update({ config: savedConfig }).eq('id', E2E_SURVEY.templateId);
});

async function scriptModel(page, seen) {
  await page.route('**/functions/v1/survey-agent', async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' } });
      return;
    }
    const body = route.request().postDataJSON();
    const reply = (json) => route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' }, body: JSON.stringify(json) });
    if (body.action === 'status') return reply({ enabled: true, reason: null, transcription: false, over_cap: false });
    seen.push(body);
    const messages = body.messages || [];
    const lastUser = messages.map((m, i) => [m, i]).filter(([m]) => m.role === 'user').pop();
    const said = String(lastUser?.[0]?.content || '').split('\n')[0].trim();
    const steps = SCRIPT[said];
    const answered = new Set(messages.slice(lastUser[1] + 1).filter((m) => m.role === 'tool').map((m) => m.tool_call_id));
    const stepIndex = (steps || []).filter((st) => Array.isArray(st) && st.every((c) => answered.has(c.id))).length;
    const step = steps?.[stepIndex];
    if (!step) return reply({ message: { content: 'I did not follow.', tool_calls: [] } });
    if (typeof step === 'string') return reply({ message: { content: step, tool_calls: [] } });
    return reply({ message: { content: '', tool_calls: step } });
  });
}

async function openSurvey(page) {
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
      const latest = page.getByRole('button', { name: 'Use latest version' });
      if (await latest.waitFor({ timeout: 3_000 }).then(() => true, () => false)) await latest.click();
    }
  }
  await expect(category).toBeVisible({ timeout: 30_000 });
}

test('a Category linked to the library after the drawing used the template: Yes adds the line, and the link stays', async ({ page }) => {
  const seen = [];
  await page.addInitScript(() => {
    localStorage.setItem('survey.flag.survey-agent', '1');
    localStorage.setItem('survey.flag.agent-template-offers', '1');
    localStorage.setItem('survey.agent.speak', '0');
  });
  await scriptModel(page, seen);
  await signIn(page, E2E_ACCOUNTS.owner);
  // The drawing used the template before the link: it keeps that version.
  await openSurvey(page);
  await linkDoorCategory();
  await page.reload();
  const pageOne = page.locator('.survey-pdfjs-page-div[data-page-number="1"]:visible').first();
  if (!(await pageOne.waitFor({ timeout: 60_000 }).then(() => true, () => false))) await openSurvey(page);
  const category = page.getByRole('button', { name: `Show Survey Markers in ${E2E_SURVEY.categoryName}` });
  if (!(await category.isVisible().catch(() => false))) await page.getByRole('button', { name: 'Survey', exact: true }).click().catch(() => {});
  // A library link is not a new version of the template: nothing to choose.
  const choose = page.getByRole('button', { name: 'Keep previous version' });
  const asked = await choose.waitFor({ timeout: 5_000 }).then(() => true, () => false);
  if (asked) await choose.click();
  await expect(category).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Open Survey agent chat' }).click();
  const panel = page.getByRole('region', { name: 'Survey agent' });
  const input = panel.getByRole('textbox', { name: 'Message the Survey agent' });
  const allow = panel.getByRole('button', { name: 'Allow and continue' });
  await expect(allow.or(input)).toBeVisible({ timeout: 30_000 });
  if (await allow.isVisible()) await allow.click();
  await expect(input).toBeEnabled({ timeout: 30_000 });
  await input.fill('D-1-17 has no power');
  await input.press('Enter');
  const card = panel.getByTestId('survey-agent-offer');
  await expect(card).toContainText(`Add “${LINE}”`, { timeout: 30_000 });
  await card.getByRole('button', { name: 'Yes' }).click();
  await expect(card).toContainText('Added to the template', { timeout: 15_000 });
  await expect(card).not.toContainText('Could not add it');
  expect(asked, 'no "Survey template updated" choice for a library link').toBe(false);
  await expect.poll(async () => {
    const { data } = await adminClient().from('templates').select('config').eq('id', E2E_SURVEY.templateId).single();
    const door = data.config.modules[0].categories.find((c) => c.id === E2E_SURVEY.categoryId);
    return { lines: door.checklist.map((l) => l.text), link: door.libraryEntryId || null };
  }, { timeout: 15_000 }).toEqual({ lines: [...E2E_SURVEY.checklist.map((l) => l.text), LINE], link: LINK });
});
