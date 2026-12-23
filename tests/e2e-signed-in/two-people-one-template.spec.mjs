// Two people (or one person on two devices) change the same template at once
// (2026-12-22). The last save used to write its whole copy over the other
// person's work; now each save adds only its own changes, and says so when
// somebody else's came in with it.
import { randomUUID } from 'node:crypto';
import { E2E_ACCOUNTS } from './accounts.mjs';
import { adminClient, expect, signIn, test } from './helpers.mjs';

let ids = {};
let template = null;

const visible = (locator) => locator.filter({ visible: true }).first();
const storedConfig = async () => {
  const { data, error } = await adminClient().from('templates').select('name, config').eq('id', template.id).single();
  if (error) throw error;
  return data;
};
const linesOf = (config, category) => config.modules[0].categories
  .find((c) => c.name === category)?.checklist.map((line) => line.text);

test.beforeAll(async () => {
  const { data, error } = await adminClient().auth.admin.listUsers({ perPage: 1000 });
  if (error) throw error;
  const idOf = (account) => data.users.find((u) => u.email === account.email).id;
  ids = { owner: idOf(E2E_ACCOUNTS.owner), editor: idOf(E2E_ACCOUNTS.editor) };
});

test.beforeEach(async () => {
  template = { id: randomUUID(), name: `Two people ${Date.now() % 1000000}` };
  const { error } = await adminClient().from('templates').insert({
    id: template.id,
    user_id: ids.owner,
    name: template.name,
    config: {
      modules: [{
        id: 'two-mod',
        name: 'Installation',
        categories: [
          { id: 'two-door', name: 'Door', checklist: [{ id: 'two-door-a', text: 'Frame set' }] },
          { id: 'two-cam', name: 'Camera', checklist: [{ id: 'two-cam-a', text: 'Mounted' }] },
        ],
      }],
      // Entities carry the colour choices, which the editor keeps apart.
      entities: [{ id: 'two-gc', name: 'GC', color: '#E53935' }],
    },
  });
  if (error) throw error;
});

test.afterEach(async () => {
  const admin = adminClient();
  await admin.from('template_collaborators').delete().eq('template_id', template.id);
  await admin.from('templates').delete().eq('id', template.id);
});

async function openTemplate(page, account) {
  await signIn(page, account);
  // Home may still be settling right after sign-in and take the first press.
  await expect(async () => {
    await visible(page.getByRole('tab', { name: /Templates/ }).or(page.getByRole('button', { name: /^Templates(\s*\d+)?$/ }))).click();
    await visible(page.getByText(template.name, { exact: true })).click({ timeout: 5_000 });
  }).toPass({ timeout: 40_000 });
  await expect(visible(page.getByRole('textbox', { name: 'Template name' }))).toHaveValue(template.name);
}

const lineInput = (page, id) => visible(page.locator(`input[data-checklist-item-id="${id}"]`));

async function openCategory(page, category) {
  const expand = visible(page.getByRole('button', { name: `Expand ${category}` }));
  if (await expand.isVisible().catch(() => false)) await expand.click();
}

async function changeLine(page, category, id, to) {
  await openCategory(page, category);
  await lineInput(page, id).fill(to);
  await page.keyboard.press('Tab');
}

const saveButton = (page) => visible(page.getByRole('button', { name: 'Save', exact: true }));

async function save(page) {
  await saveButton(page).click();
  await expect(page.getByRole('button', { name: 'Save', exact: true }).filter({ visible: true })).toHaveCount(0);
}

async function bothChangesStay(first, second) {
  // Both are part way through a change before either saves.
  await changeLine(first, 'Door', 'two-door-a', 'Frame set and level');
  await changeLine(second, 'Camera', 'two-cam-a', 'Mounted and aimed');
  await save(first);
  await expect.poll(async () => linesOf((await storedConfig()).config, 'Door')).toEqual(['Frame set and level']);

  await save(second);
  await expect(visible(second.getByText(`Someone else changed ${template.name} too. Both changes are kept.`))).toBeVisible();
  await expect.poll(async () => {
    const { config } = await storedConfig();
    return [linesOf(config, 'Door'), linesOf(config, 'Camera')];
  }).toEqual([['Frame set and level'], ['Mounted and aimed']]);

  // The second screen now shows the first person's words, also in a line it
  // had open all along, and a save after that keeps them.
  await changeLine(second, 'Camera', 'two-cam-a', 'Mounted, aimed and cleaned');
  await openCategory(second, 'Door');
  await expect(lineInput(second, 'two-door-a')).toHaveValue('Frame set and level');
  await save(second);
  await expect.poll(async () => {
    const { config } = await storedConfig();
    return [linesOf(config, 'Door'), linesOf(config, 'Camera'), config.entities.map((e) => `${e.name} ${e.color}`.toUpperCase())];
  }).toEqual([['Frame set and level'], ['Mounted, aimed and cleaned'], ['GC #E53935']]);
}

test('one person on two devices: both changes to a template stay', async ({ page, browser, contextOptions }) => {
  test.setTimeout(90_000);
  const other = await browser.newContext(contextOptions);
  try {
    const second = await other.newPage();
    await Promise.all([openTemplate(page, E2E_ACCOUNTS.owner), openTemplate(second, E2E_ACCOUNTS.owner)]);
    await bothChangesStay(page, second);
  } finally {
    await other.close();
  }
});

test('the owner and a person it is shared with: both changes stay, whoever saves last', async ({ page, browser, contextOptions }) => {
  test.setTimeout(90_000);
  const { error } = await adminClient().from('template_collaborators')
    .insert({ template_id: template.id, user_id: ids.editor, role: 'editor', status: 'active' });
  if (error) throw error;
  const other = await browser.newContext(contextOptions);
  try {
    const second = await other.newPage();
    await Promise.all([openTemplate(page, E2E_ACCOUNTS.owner), openTemplate(second, E2E_ACCOUNTS.editor)]);
    // The person it is shared with saves first, the owner last.
    await bothChangesStay(second, page);
  } finally {
    await other.close();
  }
});
