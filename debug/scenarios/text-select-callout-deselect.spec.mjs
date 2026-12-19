import { expect, test } from '@playwright/test';

const calloutHandles = (page) => page.locator(
  '[data-callout-part^="textBox-t"], [data-callout-part^="textBox-b"]',
);

async function selectCalloutWithTextSelect(page) {
  // A second click at the same point starts editing. Test distinct selections.
  await page.waitForTimeout(550);
  await page.keyboard.press('Shift+v');
  await expect(page.getByRole('button', { name: 'Text Select', exact: true }).first()).toHaveAttribute('aria-pressed', 'true');
  const box = await page.locator('[data-callout-part="textBox"]').first().boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  // Each corner has separate paint and hit targets at touch sizes.
  await expect.poll(() => calloutHandles(page).evaluateAll(nodes =>
    new Set(nodes.map(node => node.dataset.calloutPart)).size)).toBe(4);
}

test.describe('Text Select callout deselection', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/?testPdf=e2e/prog-10-all-subtypes.pdf');
    await page.locator('.survey-pdfjs-page-div[data-page-number="1"]').waitFor();
    await page.locator('[data-callout-part="textBox"]').first().waitFor();
  });

  test('blank page, Escape, and tool switch each clear callout handles', async ({ page }) => {
    const pageBox = await page.locator('.survey-pdfjs-page-div[data-page-number="1"]').boundingBox();
    expect(pageBox).not.toBeNull();
    const blankPoint = { x: pageBox.x + 30, y: pageBox.y + 30 };

    await selectCalloutWithTextSelect(page);
    await page.mouse.click(blankPoint.x, blankPoint.y);
    await expect(calloutHandles(page)).toHaveCount(0);

    await selectCalloutWithTextSelect(page);
    await page.keyboard.press('Escape');
    await expect(calloutHandles(page)).toHaveCount(0);

    await selectCalloutWithTextSelect(page);
    await page.getByRole('button', { name: 'Pan', exact: true }).click();
    await expect(calloutHandles(page)).toHaveCount(0);
  });
});
