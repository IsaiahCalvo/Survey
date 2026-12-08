// Home's one New / Import button (#2280, KAL-914) replaced the old Upload
// button and the New menu. It opens the New / Import dialog: Create in Survey
// (New document, New project, Notebook paper, Other templates), From Cloud
// Storage (OneDrive / SharePoint, Google Drive, Link PDF from OneDrive) and
// From this device (Choose a file). Specs open it here (#2419).
import { expect } from '@playwright/test';

export function homeNewButton(page) {
  return page.locator('[data-home-new]').filter({ visible: true }).first();
}

export function homeNewSheet(page) {
  return page.locator('[data-home-new-sheet]');
}

// `press` lets a spec click with its own pointer helper (touch, mouse).
export async function openHomeNew(page, { timeout = 60_000, press = null } = {}) {
  const sheet = homeNewSheet(page);
  // Cancelling a step it started (the upload check) brings the sheet back.
  if (await sheet.isVisible()) return sheet;
  const button = homeNewButton(page);
  await expect(button).toBeVisible({ timeout });
  await (press ? press(button) : button.click());
  await expect(sheet).toBeVisible({ timeout: 20_000 });
  return sheet;
}

export async function chooseHomeAction(page, name, options) {
  const sheet = await openHomeNew(page, options);
  const action = sheet.getByRole('button', { name, exact: true });
  await (options?.press ? options.press(action) : action.click());
  return sheet;
}

// The device file picker: New / Import, then Choose a file.
export async function chooseFileFromHome(page, files, options) {
  const sheet = await openHomeNew(page, options);
  const pick = sheet.getByRole('button', { name: 'Choose a file', exact: true });
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    options?.press ? options.press(pick) : pick.click(),
  ]);
  await chooser.setFiles(files);
}
