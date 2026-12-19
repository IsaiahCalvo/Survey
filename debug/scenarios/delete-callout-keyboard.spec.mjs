import { test, expect } from '@playwright/test';

// KBD-01 E2E: Delete/Backspace with single-selected callout removes it
// from the store with undo support. Focus-guarded when text input focused.
//
test.describe('KBD-01 delete callout keyboard', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/?testPdf=order-pages.pdf');
    await expect(page.locator('.survey-pdfjs-page-div[data-page-number="1"] canvas').first()).toBeVisible({ timeout: 30_000 });
  });

  test('Delete is suppressed while typing in an INPUT', async ({ page }) => {
    // Bootstrap: create an input element on the page and focus it.
    // We don't need the PDF to be loaded for this focus-guard test —
    // the guard is document-level (document.activeElement).
    await page.evaluate(() => {
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.id = 'test-input';
      document.body.appendChild(inp);
      inp.focus();
    });
    const focused = await page.evaluate(() => document.activeElement?.id);
    expect(focused).toBe('test-input');

    // Press Delete — should NOT throw and should NOT preventDefault.
    await page.keyboard.press('Delete');
    const stillFocused = await page.evaluate(() => document.activeElement?.id);
    expect(stillFocused).toBe('test-input');
  });

  const callouts = page => page.locator('[data-callout-id] [data-callout-part="textBox"]');
  const ids = page => callouts(page).evaluateAll(nodes => [
    ...new Set(nodes.map(node => node.closest('[data-callout-id]').dataset.calloutId)),
  ]);

  async function createOneCallout(page) {
    const box = await page.locator('.survey-pdfjs-page-div[data-page-number="1"]').boundingBox();
    await page.keyboard.press('q');
    await page.mouse.move(box.x + 100, box.y + 140);
    await page.mouse.down();
    await page.mouse.move(box.x + 320, box.y + 220, { steps: 10 });
    await page.mouse.up();
    await expect.poll(() => ids(page)).toHaveLength(1);
    await expect(page.locator('textarea:focus, [contenteditable="plaintext-only"]:focus, [contenteditable="true"]:focus')).toHaveCount(1);
    await page.keyboard.type('Keep this note');
  }

  async function selectCallout(page) {
    await createOneCallout(page);
    await page.getByRole('button', { name: 'Rectangle Select', exact: true }).first().click();
    const box = await callouts(page).first().boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.getByRole('button', { name: 'Delete', exact: true }).first()).toBeVisible();
  }

  for (const key of ['Delete', 'Backspace']) {
    test(key + ' removes the selected callout', async ({ page }) => {
      await selectCallout(page);
      await page.keyboard.press(key);
      await expect(callouts(page)).toHaveCount(0);
    });
  }

  test('Delete edits the text without removing the callout', async ({ page }) => {
    await createOneCallout(page);
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Delete');
    await expect.poll(() => ids(page)).toHaveLength(1);
    await expect(page.locator('textarea:focus, [contenteditable="plaintext-only"]:focus, [contenteditable="true"]:focus')).toHaveCount(1);
  });

  test('Undo restores the deleted callout', async ({ page }) => {
    await selectCallout(page);
    await page.keyboard.press('Delete');
    await expect(callouts(page)).toHaveCount(0);
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(() => ids(page)).toHaveLength(1);
    await expect(page.getByText('Keep this note', { exact: true }).first()).toBeVisible();
  });
});
