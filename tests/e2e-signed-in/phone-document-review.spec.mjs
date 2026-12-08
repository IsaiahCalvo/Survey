// 2318 tester pass: on a phone, a document's review status and owner can be
// set. The row's More menu opens Details, the phone's details sheet, which
// holds the same review fields as the desktop preview.
import crypto from 'node:crypto';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { E2E_ACCOUNTS, E2E_PROJECT } from './accounts.mjs';
import { RUN, must } from './accountFixtures.mjs';
import { adminClient, apiClientFor, expect, signIn, test } from './helpers.mjs';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

test('phone: row More > Details sets the review status and owner', async ({ page }) => {
  test.setTimeout(150_000);
  const admin = adminClient();
  const owner = await apiClientFor(E2E_ACCOUNTS.owner);
  const ownerId = (await owner.auth.getUser()).data.user.id;
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  pdf.addPage([612, 792]).drawText('Phone review drawing', { x: 72, y: 700, size: 24, font });
  const bytes = Buffer.from(await pdf.save());
  const id = crypto.randomUUID();
  const path = `${ownerId}/${id}.pdf`;
  const name = `Phone review ${RUN}.pdf`;
  await must('upload', admin.storage.from('documents').upload(path, new Blob([bytes], { type: 'application/pdf' }), { contentType: 'application/pdf' }));
  await must('row', admin.from('documents').insert({
    id, user_id: ownerId, project_id: E2E_PROJECT.id, name, file_path: path, file_size: bytes.length, page_count: 1,
    content_sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
  }));
  const review = async () => (await admin.from('document_reviews').select('status, owner_id').eq('document_id', id).maybeSingle()).data;
  try {
    await page.addInitScript(() => localStorage.setItem('survey.flag.document-review', '1'));
    await signIn(page, E2E_ACCOUNTS.owner);
    const row = page.locator(`[data-document-id="${id}"]`).filter({ visible: true }).first();
    await expect(row).toBeVisible({ timeout: 30_000 });
    // A finger on More shows the press at once (the glyph shrinks), before
    // the finger lifts.
    const more = row.getByRole('button', { name: 'More', exact: true });
    const moreBox = await more.boundingBox();
    const cdp = await page.context().newCDPSession(page);
    const touch = { x: moreBox.x + moreBox.width / 2, y: moreBox.y + moreBox.height / 2, id: 1 };
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [touch] });
    await expect(more).toHaveAttribute('data-press', '');
    await expect.poll(() => more.evaluate((el) => getComputedStyle(el.querySelector('svg')).transform)).toMatch(/^matrix\(0\.88/);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.getByRole('menuitem', { name: 'Details', exact: true }).tap();
    const sheet = page.locator('[data-doc-review-panel]').filter({ visible: true }).first();
    await expect(sheet).toBeVisible();
    await sheet.getByLabel('Review status').selectOption({ label: 'Approved' });
    await expect.poll(async () => (await review())?.status, { timeout: 15_000 }).toBe('approved');
    const ownerSelect = sheet.getByLabel('Review owner');
    await expect.poll(() => ownerSelect.locator('option').count()).toBeGreaterThan(1);
    await ownerSelect.selectOption({ value: ownerId });
    await expect.poll(async () => (await review())?.owner_id, { timeout: 15_000 }).toBe(ownerId);
    await expect(sheet.getByLabel('Review status')).toHaveValue('approved');

    // Close: the sheet leaves on the dialog exit, not in one frame.
    // An observer armed before the tap records the closing mark, so a slow
    // machine can't miss the 120 ms window.
    await page.evaluate(() => {
      window.__e2eSheetClosing = false;
      const observer = new MutationObserver(() => {
        if (document.querySelector('.documents-mobile-detail-scrim[data-motion-state="closing"]')) { window.__e2eSheetClosing = true; observer.disconnect(); }
      });
      observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-motion-state'] });
    });
    await page.getByRole('button', { name: 'Close details' }).tap();
    await expect(page.locator('.documents-mobile-detail-scrim')).toHaveCount(0);
    expect(await page.evaluate(() => window.__e2eSheetClosing)).toBe(true);

    // Reduce motion: the More glyph takes no motion.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect.poll(() => more.evaluate((el) => getComputedStyle(el.querySelector('svg')).transitionDuration)).toBe('0s');
  } finally {
    await admin.from('document_reviews').delete().eq('document_id', id);
    await admin.from('documents').delete().eq('id', id);
    await admin.storage.from('documents').remove([path]);
  }
});
