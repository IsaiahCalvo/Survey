// The Survey mode chip plays its exit when the person taps Exit (styles.css
// .survey-mode-chip-motion[data-motion-state="closing"], survey-mode-chip-out).
// PR 2307 made the chip still on a tab switch; its first cut dropped the
// closing state MotionPresence lays on the chip, so Exit made it vanish.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { E2E_ACCOUNTS, E2E_PROJECT } from './accounts.mjs';
import { adminClient, expect, signIn, test } from './helpers.mjs';

test('Exit plays the Survey mode chip exit, then the chip is gone', async ({ page }) => {
  test.setTimeout(180_000);
  const admin = adminClient();
  const { data } = await admin.auth.admin.listUsers({ perPage: 1000 });
  const ownerId = data.users.find((u) => u.email === E2E_ACCOUNTS.owner.email).id;
  const stamp = Date.now();
  const docId = randomUUID();
  const templateId = randomUUID();
  const bytes = fs.readFileSync(path.resolve('debug/fixtures/clickable-link-test.pdf'));
  const filePath = `${ownerId}/${docId}.pdf`;
  const docName = `E2E Chip exit ${stamp}.pdf`;
  const templateName = `E2E Chip exit ${stamp}`;
  try {
    const up = await admin.storage.from('documents').upload(filePath, new Blob([bytes], { type: 'application/pdf' }), { contentType: 'application/pdf', upsert: true });
    if (up.error) throw up.error;
    const doc = await admin.from('documents').insert({ id: docId, user_id: ownerId, project_id: E2E_PROJECT.id, name: docName, file_path: filePath, file_size: bytes.length, page_count: 1 });
    if (doc.error) throw doc.error;
    const template = await admin.from('templates').insert({
      id: templateId, user_id: ownerId, name: templateName, description: 'survey-mode-chip-exit.spec',
      config: { modules: [{ id: 'm-sec', name: 'Security', categories: [{ id: 'c-cam', name: 'Camera', checklist: [] }] }], entities: [] },
    });
    if (template.error) throw template.error;
    const link = await admin.from('document_templates').insert({ document_id: docId, template_id: templateId, linked_by: ownerId });
    if (link.error) throw link.error;

    await signIn(page, E2E_ACCOUNTS.owner);
    await page.getByText(docName, { exact: true }).first().click();
    await page.getByRole('button', { name: 'Open file' }).click();
    await expect(page.locator('[data-touch-pdf-surface]:visible .survey-pdfjs-page-div[data-page-number="1"] canvas').first()).toBeVisible({ timeout: 60_000 });
    await page.getByRole('button', { name: 'Survey', exact: true }).first().click();
    await page.getByText(templateName, { exact: true }).first().click().catch(() => {});
    const chip = page.locator('.survey-mode-chip-motion');
    await expect(chip).toHaveCount(1, { timeout: 15_000 });
    // KAL-971: on a portrait iPad the full chip pushed the Survey tools into Pin and Share.
    await page.locator('.survey-rail__template-row').filter({ hasText: templateName }).click();
    const wide = page.viewportSize();
    await page.setViewportSize({ width: 768, height: 1024 });
    await expect.poll(() => page.evaluate(() => {
      const tools = document.querySelector('[data-toolbar-subtools]').getBoundingClientRect();
      const firstRight = [...document.querySelectorAll('[data-toolbar-export]')].map((el) => el.getBoundingClientRect()).find((r) => r.width > 0);
      return tools.width > 0 && tools.right <= firstRight.left;
    }), { timeout: 5_000 }).toBe(true);
    await page.setViewportSize(wide);
    // Watch the chip from inside the page, so a 120 ms exit can't slip by.
    await page.evaluate(() => {
      window.__chipClosing = false;
      new MutationObserver(() => {
        const el = document.querySelector('.survey-mode-chip-motion');
        if (el?.getAttribute('data-motion-state') === 'closing' && getComputedStyle(el).animationName.includes('survey-mode-chip-out')) window.__chipClosing = true;
      }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-motion-state'] });
    });
    await page.getByRole('button', { name: 'Exit Survey mode' }).click();
    await expect.poll(() => page.evaluate(() => window.__chipClosing), { timeout: 5_000 }).toBe(true);
    await expect(chip).toHaveCount(0, { timeout: 5_000 });
  } finally {
    await admin.from('document_templates').delete().eq('document_id', docId);
    await admin.from('templates').delete().eq('id', templateId);
    await admin.from('documents').delete().eq('id', docId);
    await admin.storage.from('documents').remove([filePath]);
  }
});
