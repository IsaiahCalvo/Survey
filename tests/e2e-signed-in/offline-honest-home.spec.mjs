// Home with no signal says what happened in plain words, and nothing looks
// saved that isn't: a Project rename (#2208), Send to Walkthru (#2533), and an
// upload cut off while its tab is open, which goes up by itself (#2425).
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { E2E_ACCOUNTS } from './accounts.mjs';
import { adminClient, expect, signIn, test } from './helpers.mjs';

const admin = adminClient();

async function ownerId() {
  const { data } = await admin.auth.admin.listUsers({ perPage: 1000 });
  return data.users.find((u) => u.email === E2E_ACCOUNTS.owner.email).id;
}

async function openProjectsList(page) {
  await signIn(page, E2E_ACCOUNTS.owner);
  await page.getByRole('button', { name: 'Projects', exact: true }).filter({ visible: true }).first().click();
}

test('a Project rename and Send to Walkthru with no signal say so, and the old name comes back', async ({ page, context }) => {
  test.setTimeout(150_000);
  await page.addInitScript(() => localStorage.setItem('survey.flag.suite', '1'));
  const id = randomUUID();
  const name = `Birch ${id.slice(0, 6)}`;
  const made = await admin.from('projects').insert({ id, user_id: await ownerId(), name });
  if (made.error) throw made.error;
  try {
    await openProjectsList(page);
    const row = page.getByText(name, { exact: true }).filter({ visible: true }).first();
    await expect(row).toBeVisible({ timeout: 30_000 });
    await context.setOffline(true);

    await row.click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Rename' }).click();
    const field = page.getByRole('dialog').getByRole('textbox').first();
    await field.fill('Oak offline');
    await field.press('Enter');
    await expect(page.getByText("You're offline. Renaming a project needs a connection.")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/TypeError|Failed to fetch/)).toHaveCount(0);
    await expect(row).toBeVisible();
    await page.mouse.move(900, 600); // a name chip under the pointer keeps the words it opened with
    await expect(page.getByText('Oak offline', { exact: true }).filter({ visible: true })).toHaveCount(0);

    await page.getByRole('button', { name: 'Send to Walkthru' }).filter({ visible: true }).first().click();
    await expect(page.getByText("You're offline. Sending to Walkthru needs a connection.")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/https?:\/\//).filter({ visible: true })).toHaveCount(0);
  } finally {
    await context.setOffline(false).catch(() => {});
    await admin.from('projects').delete().eq('id', id);
  }
});

test('an upload cut off while its tab is open goes up by itself', async ({ page }) => {
  test.setTimeout(150_000);
  await page.addInitScript(() => {
    localStorage.setItem('survey.flag.upload-review', '0');
    localStorage.setItem('survey.flag.upload-check', '0');
  });
  const me = await ownerId();
  const name = `Cut ${randomUUID().slice(0, 6)}.pdf`;
  // Its own bytes, so it never matches a file another spec uploaded.
  const buffer = Buffer.concat([fs.readFileSync(path.resolve('debug/fixtures/clickable-link-test.pdf')), Buffer.from(`\n%${name}\n`)]);
  let cut = 0;
  const objects = '**/storage/v1/object/documents/**';
  const cutIt = async (route) => {
    if (route.request().method() === 'GET') return route.fallback();
    cut += 1;
    return route.abort('connectionreset');
  };
  try {
    await signIn(page, E2E_ACCOUNTS.owner);
    await expect(page.locator('[data-home-new]').filter({ visible: true }).first()).toBeVisible({ timeout: 45_000 });
    await page.route(objects, cutIt);
    await page.locator('input[type="file"]:not([multiple])').first().setInputFiles({ name, mimeType: 'application/pdf', buffer });
    await expect(page.locator('.survey-pdfjs-page-div[data-page-number="1"] canvas').first()).toBeVisible({ timeout: 60_000 });
    await expect.poll(() => cut, { timeout: 30_000 }).toBeGreaterThan(0);
    const { data: [doc] } = await admin.from('documents').select('id,file_path').eq('user_id', me).eq('name', name);
    expect((await admin.storage.from('documents').download(doc.file_path)).data).toBeNull();

    await page.unroute(objects, cutIt);
    await expect.poll(async () => Boolean((await admin.storage.from('documents').download(doc.file_path)).data), { timeout: 40_000 }).toBe(true);
  } finally {
    const { data: rows } = await admin.from('documents').select('id,file_path').eq('user_id', me).eq('name', name);
    for (const row of rows || []) {
      await admin.from('documents').delete().eq('id', row.id);
      await admin.storage.from('documents').remove([row.file_path]);
    }
  }
});
