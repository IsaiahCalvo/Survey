import { expect } from '@playwright/test';

// Suite groups eraser modes and places the numeric field in a popover.
export async function choosePartialEraser(page) {
  await page.getByRole('button', { name: 'Eraser', exact: true }).click();
  const mode = page.getByRole('group', { name: 'Eraser type' })
    .getByRole('button', { name: /^Partial [Ee]raser?$/ });
  await mode.click();
  await expect(mode).toHaveAttribute('aria-pressed', 'true');
}

export async function setInkSize(page, value) {
  const opener = page.getByRole('button', { name: /^(Width|Size): / });
  const field = page.getByRole('textbox', { name: /^(Width|Size)$/ });
  if (await opener.isVisible()) await opener.click();
  await field.fill(String(value));
  await field.press('Enter');
  if (await opener.isVisible()) {
    await expect(opener).toHaveAccessibleName(new RegExp('^(Width|Size): ' + value + ' pt$'));
    if (await field.isVisible()) await opener.click();
    await expect(field).toBeHidden();
  }
}
