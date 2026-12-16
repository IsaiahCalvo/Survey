// #2358: on a phone, every control on Projects' header and in Settings takes
// a 44px press, and the Settings tabs fade at the edge instead of reading as
// a word cut short. Compact 28px header controls keep their look and get a
// transparent 44px pad (hub.css); the Settings buttons are 44 tall.
import { E2E_ACCOUNTS } from './accounts.mjs';
import { expect, signIn, test } from './helpers.mjs';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

// The area a press lands on, measured from the control's centre outwards.
const hitArea = (page, locator) => locator.evaluate((el) => {
  const r = el.getBoundingClientRect();
  const cx = r.x + r.width / 2;
  const cy = r.y + r.height / 2;
  const on = (x, y) => { const t = document.elementFromPoint(x, y); return !!t && (t === el || el.contains(t)); };
  let up = 0; let down = 0; let left = 0; let right = 0;
  while (up < 40 && on(cx, cy - up - 1)) up += 1;
  while (down < 40 && on(cx, cy + down + 1)) down += 1;
  while (left < 200 && on(cx - left - 1, cy)) left += 1;
  while (right < 200 && on(cx + right + 1, cy)) right += 1;
  return { w: left + right + 1, h: up + down + 1 };
});

test('phone Projects header and Settings: 44px presses, tabs fade at the edge', async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => localStorage.setItem('survey.flag.one-look', '1'));
  await signIn(page, E2E_ACCOUNTS.owner);
  await page.waitForLoadState('networkidle');
  await page.locator('.hub-title-switch').first().tap();
  await page.getByRole('menuitem', { name: /Projects/ }).or(page.getByRole('button', { name: /^Projects/ })).first().tap();
  const create = page.locator('.projects-mobile-create-button').filter({ visible: true }).first();
  await expect(create).toBeVisible({ timeout: 15_000 });

  const header = {
    account: page.locator('.mobile-profile [aria-label="Open account menu"]').filter({ visible: true }).first(),
    'New project': create,
    search: page.locator('.projects-mobile-search-actions .hub-search').filter({ visible: true }).first(),
  };
  for (const [name, loc] of Object.entries(header)) {
    const area = await hitArea(page, loc);
    expect(area.h, `${name} press height`).toBeGreaterThanOrEqual(44);
    expect(area.w, `${name} press width`).toBeGreaterThanOrEqual(44);
  }

  await header.account.tap();
  await page.getByRole('menuitem', { name: 'Settings' }).filter({ visible: true }).first().tap();
  const close = page.locator('.account-settings-close').filter({ visible: true }).first();
  await expect(close).toBeVisible({ timeout: 15_000 });
  const closeArea = await hitArea(page, close);
  expect(closeArea.w).toBeGreaterThanOrEqual(44);
  expect(closeArea.h).toBeGreaterThanOrEqual(44);
  for (const name of ['Edit profile', 'Download my data', 'Sign out', 'Delete account']) {
    const button = page.locator('.account-settings-modal button.account-btn-sm').filter({ hasText: name }).filter({ visible: true }).first();
    await expect(button).toBeVisible();
    // Polled: the dialog grows in from 0.98, which scales what it measures.
    await expect.poll(async () => Math.round((await button.boundingBox()).height), { message: name }).toBeGreaterThanOrEqual(44);
  }
  // The tab row scrolls sideways; at rest its right edge fades over 64px.
  const tabs = await page.locator('.account-settings-sidebar').filter({ visible: true }).first().evaluate((el) => {
    const cs = getComputedStyle(el);
    return { scrolls: el.scrollWidth > el.clientWidth, mask: cs.maskImage || cs.webkitMaskImage };
  });
  expect(tabs.scrolls).toBe(true);
  expect(tabs.mask).toContain('calc(100% - 64px)');  // the scroll-linked fade (Chromium)
});
