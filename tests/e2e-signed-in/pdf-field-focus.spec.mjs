// #2221: a keyboard user reaching the PDF's own text field gets a name and
// the same 2px ring as the checkbox beside it. A click still draws no ring
// on a typing field (styles.css: the caret shows where you are).
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { E2E_ACCOUNTS, E2E_PROJECT } from './accounts.mjs';
import { adminClient, expect, signIn, test } from './helpers.mjs';

async function seedDocument() {
  const admin = adminClient();
  const { data } = await admin.auth.admin.listUsers({ perPage: 1000 });
  const ownerId = data.users.find((u) => u.email === E2E_ACCOUNTS.owner.email).id;
  const bytes = fs.readFileSync(path.resolve('debug/fixtures/clickable-link-test.pdf'));
  const id = randomUUID();
  const filePath = `${ownerId}/${id}.pdf`;
  const up = await admin.storage.from('documents').upload(filePath, new Blob([bytes], { type: 'application/pdf' }), { contentType: 'application/pdf', upsert: true });
  if (up.error) throw up.error;
  const name = `E2E pdf field focus ${Date.now()}.pdf`;
  const doc = await admin.from('documents').insert({
    id, user_id: ownerId, project_id: E2E_PROJECT.id, name, file_path: filePath, file_size: bytes.length, page_count: 1,
  });
  if (doc.error) throw doc.error;
  return {
    name,
    async remove() {
      await admin.from('documents').delete().eq('id', id);
      await admin.storage.from('documents').remove([filePath]);
    },
  };
}

const ringOf = (page) => page.evaluate(() => {
  const el = document.activeElement;
  const section = el?.closest('.pdfjsFormLayer section');
  if (!section) return null;
  const look = (node) => { const s = getComputedStyle(node); return s.outlineStyle === 'none' ? 'none' : `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor}`; };
  return { type: el.type, name: el.getAttribute('aria-label'), control: look(el), section: look(section) };
});

async function tabTo(page, type) {
  for (let i = 0; i < 120; i += 1) {
    await page.keyboard.press('Tab');
    const ring = await ringOf(page);
    if (ring?.type === type) return ring;
  }
  throw new Error(`Tab never reached the PDF ${type} field`);
}

test('the PDF text field has a name and a keyboard ring like the checkbox', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  const doc = await seedDocument();
  try {
    await signIn(page, E2E_ACCOUNTS.owner);
    await page.getByText(doc.name, { exact: true }).filter({ visible: true }).first().click();
    await page.getByRole('button', { name: 'Open file' }).click();
    const field = page.locator('.pdfjsFormLayer input[type="text"]').first();
    await expect(field).toBeVisible({ timeout: 60_000 });
    await expect(field).toHaveAttribute('aria-label', 'name');
    await expect(page.locator('.pdfjsFormLayer input[type="checkbox"]').first()).toHaveAttribute('aria-label', 'agree');

    // Keyboard: Tab onto the text field, then on to the checkbox.
    await page.locator('body').click({ position: { x: 5, y: 450 } }).catch(() => {});
    await field.evaluate((el) => el.blur());
    const text = await tabTo(page, 'text');
    const box = await tabTo(page, 'checkbox');
    // On the section, which the zoom does not scale.
    expect(box.section).toMatch(/^solid 2px /);
    expect(box.control).toBe('none');
    expect(text.control).toBe('none');
    expect(text.section).toBe(box.section);

    // A click on the typing field draws no ring.
    await field.click();
    await expect.poll(async () => (await ringOf(page))?.section).toBe('none');
    expect((await ringOf(page)).control).toBe('none');
  } finally {
    await doc.remove();
  }
});
