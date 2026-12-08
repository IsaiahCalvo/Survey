// #2311: someone changed the template while a drawing that uses it stayed
// open (no reload; realtime off on the local stack, so the app's list did not
// hear). Yes on the agent's "add this line?" card then saved the open
// drawing's old copy plus the new line over that change. The save now reads
// the stored template first and writes nothing when it moved.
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
const REAL = 'Real change while open';
test.beforeEach(async () => {
  const { data, error } = await adminClient().from('templates').select('config').eq('id', E2E_SURVEY.templateId).single();
  if (error) throw error;
  savedConfig = data.config;
});
// Someone else adds a line to the Door Category, straight to the template row.
async function changeTemplateElsewhere() {
  const config = JSON.parse(JSON.stringify(savedConfig));
  for (const m of config.modules || []) for (const c of m.categories || []) if (c.id === E2E_SURVEY.categoryId) c.checklist = [...(c.checklist || []), { id: 'item-e2e-2311', text: REAL }];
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

test('a template changed while the drawing stays open: Yes saves nothing over the change', async ({ page }) => {
  const seen = [];
  await page.addInitScript(() => {
    localStorage.setItem('survey.flag.survey-agent', '1');
    localStorage.setItem('survey.flag.agent-template-offers', '1');
    localStorage.setItem('survey.agent.speak', '0');
  });
  await scriptModel(page, seen);
  await signIn(page, E2E_ACCOUNTS.owner);
  await openSurvey(page);
  await page.getByRole('button', { name: 'Open Survey agent chat' }).click();
  const panel = page.getByRole('region', { name: 'Survey agent' });
  const input = panel.getByRole('textbox', { name: 'Message the Survey agent' });
  const allow = panel.getByRole('button', { name: 'Allow and continue' });
  await expect(allow.or(input)).toBeVisible({ timeout: 30_000 });
  if (await allow.isVisible()) await allow.click();
  await expect(input).toBeEnabled({ timeout: 30_000 });
  // No reload: the drawing still holds the template as it opened.
  await changeTemplateElsewhere();
  await input.fill('D-1-17 has no power');
  await input.press('Enter');
  const card = panel.getByTestId('survey-agent-offer');
  await expect(card).toContainText(`Add “${LINE}”`, { timeout: 30_000 });
  await card.getByRole('button', { name: 'Yes' }).click();
  await expect(card).toContainText('Could not add it', { timeout: 15_000 });
  await expect(card).not.toContainText('Added to the template');
  // The other person's change is still there, and nothing was written over it.
  const { data } = await adminClient().from('templates').select('config').eq('id', E2E_SURVEY.templateId).single();
  const door = data.config.modules[0].categories.find((c) => c.id === E2E_SURVEY.categoryId);
  expect(door.checklist.map((l) => l.text)).toEqual([...E2E_SURVEY.checklist.map((l) => l.text), REAL]);
  // And the drawing asks which version to use, as after a reload.
  await expect(page.getByRole('button', { name: 'Keep previous version' })).toBeVisible({ timeout: 10_000 });
});
