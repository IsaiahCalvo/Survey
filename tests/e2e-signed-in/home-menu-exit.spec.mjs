// #2365: Home's and Projects' menus, and Manage team, leave on the suite's
// exit (a menu fades out in 80 ms, a dialog in 120 ms) instead of vanishing in
// one frame. Each check arms an observer before the close, so a slow machine
// can't miss the short closing window.
import { E2E_ACCOUNTS, E2E_DOCUMENT, E2E_PROJECT } from './accounts.mjs';
import { expect, signIn, test } from './helpers.mjs';

test.use({ viewport: { width: 1280, height: 800 } });

/** Arms an observer that notes when `selector` shows the closing state. */
const armClosing = (page, selector) => page.evaluate((sel) => {
  window.__e2eClosing = { seen: false, kind: null };
  const check = () => {
    const el = document.querySelector(`${sel}[data-motion-state="closing"]`);
    if (el) { window.__e2eClosing = { seen: true, kind: el.getAttribute('data-motion-kind') }; observer.disconnect(); }
  };
  const observer = new MutationObserver(check);
  observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-motion-state'] });
}, selector);
const closingSeen = (page) => page.evaluate(() => window.__e2eClosing);

test('Home and Projects menus and Manage team play their exit', async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ACCOUNTS.owner);
  const row = page.locator(`[data-document-id="${E2E_DOCUMENT.id}"]`).filter({ visible: true }).first();
  await expect(row).toBeVisible({ timeout: 30_000 });
  const menu = page.locator('.documents-row-menu');

  // A row's More, closed with Escape.
  await row.getByRole('button', { name: 'More', exact: true }).click();
  await expect(menu).toBeVisible();
  await armClosing(page, '.documents-row-menu');
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  expect(await closingSeen(page)).toEqual({ seen: true, kind: 'menu' });

  // A right-click on the row, closed by a click outside.
  await row.click({ button: 'right' });
  await expect(menu).toBeVisible();
  await armClosing(page, '.documents-row-menu');
  await page.mouse.click(640, 780);
  await expect(menu).toHaveCount(0);
  expect(await closingSeen(page)).toEqual({ seen: true, kind: 'menu' });

  // Projects: a project row's menu (right-click), closed with Escape.
  await page.getByRole('button', { name: 'Projects', exact: true }).filter({ visible: true }).first().click();
  const projectName = page.getByText(E2E_PROJECT.name, { exact: true }).filter({ visible: true }).first();
  await projectName.click({ button: 'right' });
  const projectMenu = page.locator('.hub-menu[role="menu"]').filter({ visible: true });
  await expect(projectMenu).toHaveCount(1);
  await armClosing(page, '.hub-menu[role="menu"]');
  await page.keyboard.press('Escape');
  await expect(page.locator('.hub-menu[role="menu"]')).toHaveCount(0);
  expect(await closingSeen(page)).toEqual({ seen: true, kind: 'menu' });

  // Manage team, closed with Escape: its scrim leaves on the dialog exit.
  await projectName.click();
  await page.getByRole('button', { name: 'Manage team' }).filter({ visible: true }).first().click();
  const team = page.getByRole('dialog', { name: 'Manage team' });
  await expect(team).toBeVisible();
  await armClosing(page, '*:has(> [role="dialog"][aria-label="Manage team"])');
  await page.keyboard.press('Escape');
  await expect(page.locator('[role="dialog"][aria-label="Manage team"]')).toHaveCount(0);
  expect(await closingSeen(page)).toEqual({ seen: true, kind: 'dialog' });
});
