import { expect } from '@playwright/test';

// Home's New / Import trigger, only while Home is the active surface: an
// open drawing makes Home inert, and an upload disables the button.
const TRIGGER = '[data-home-new][aria-haspopup="dialog"]:not(:disabled):not([inert] *)';

export function homeNewButton(page) {
  return page.locator(TRIGGER).filter({ visible: true });
}

// The live New / Import dialog. The card's closing copy sits under an
// aria-hidden, inert overlay, so it never matches.
export function homeNewSheet(page) {
  return page
    .getByRole('dialog', { name: 'New / Import' })
    .and(page.locator('[data-home-new-sheet]:not([inert] *):not([aria-hidden="true"] *)'));
}

export async function openHomeNew(page, { timeout = 60_000, press = null } = {}) {
  const sheet = homeNewSheet(page);
  // Cancelling a step it started (the upload check) brings the dialog back.
  if (await sheet.count() === 1 && await sheet.isVisible()) return sheet;
  const button = homeNewButton(page);
  await expect(button).toHaveCount(1, { timeout });
  await (press ? press(button) : button.click());
  await expect(sheet).toHaveCount(1, { timeout: 20_000 });
  await expect(sheet).toBeVisible();
  return sheet;
}

export async function chooseHomeAction(page, name, options) {
  const sheet = await openHomeNew(page, options);
  const action = sheet.getByRole('button', { name, exact: true });
  await (options?.press ? options.press(action) : action.click());
  return sheet;
}

// The file window (KAL-1082). Its rows and places say their names in data-*.
export const fileWindow = (page) => page.locator('[data-file-browser="true"]:not([inert] *):not([aria-hidden="true"] *)');
export const fileRow = (page, name) => fileWindow(page).locator(`[data-row="${name}"]`);

// New / Import, then OneDrive / SharePoint: the window opens on Recent.
export async function openOneDriveFromHome(page, { place = null, ...options } = {}) {
  await chooseHomeAction(page, 'OneDrive / SharePoint', options);
  if (!place) return;
  const button = fileWindow(page).locator(`[data-place="${place}"]`);
  await (options?.press ? options.press(button) : button.click());
}

export async function chooseFileFromHome(page, files, options) {
  const sheet = await openHomeNew(page, options);
  const pick = sheet.getByRole('button', { name: 'Choose a file', exact: true });
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    options?.press ? options.press(pick) : pick.click(),
  ]);
  await chooser.setFiles(files);
}
