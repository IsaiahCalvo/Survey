// #2333: the picked Home filter chip wears the one selected fill, and a mouse
// hover never repaints it. Checked on screen: a phone-width window with a
// mouse (so hover applies) hovers the picked chip and reads its painted
// background against its rested one; an unpicked chip's hover is read too,
// so the check is known to see a hover when there is one.
import { E2E_ACCOUNTS } from './accounts.mjs';
import { expect, test } from './helpers.mjs';

test.use({ viewport: { width: 390, height: 844 } });

async function signIn(page, account) {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const dialog = page.getByRole('dialog', { name: 'Welcome back' });
  await expect(dialog).toBeVisible({ timeout: 60_000 });
  await dialog.getByLabel('Email').fill(account.email);
  await dialog.getByLabel('Password').fill(account.password);
  await dialog.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(dialog).toBeHidden();
}

test('the picked filter chip keeps its fill under a mouse hover; an unpicked one shows the hover (#2333)', async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => localStorage.setItem('survey.flag.home-shared-views', '1'));
  await signIn(page, E2E_ACCOUNTS.owner);
  const chips = page.locator('[data-home-chips]').filter({ visible: true }).first();
  await expect(chips).toBeVisible({ timeout: 45_000 });
  const picked = chips.locator('button.home-filter-chip[aria-pressed="true"]').first();
  const unpicked = chips.locator('button.home-filter-chip[aria-pressed="false"]').first();
  await expect(picked).toBeVisible();
  await expect(unpicked).toBeVisible();
  const fill = (locator) => locator.evaluate((el) => { const cs = getComputedStyle(el); return `${cs.backgroundColor} ${cs.backgroundImage}`; });
  // Read once the state transitions have settled (the suite's 150 ms).
  const settled = async (locator) => {
    let last = await fill(locator);
    await expect.poll(async () => { const now = await fill(locator); const same = now === last; last = now; return same; }, { intervals: [200, 200, 200] }).toBe(true);
    return last;
  };

  await page.mouse.move(2, 2);
  const pickedRest = await settled(picked);
  const unpickedRest = await settled(unpicked);
  expect(pickedRest).not.toBe(unpickedRest);

  await unpicked.hover();
  const unpickedHover = await settled(unpicked);
  expect(unpickedHover, 'an unpicked chip shows the hover').not.toBe(unpickedRest);

  await picked.hover();
  const pickedHover = await settled(picked);
  expect(pickedHover, 'the picked chip keeps its fill under hover').toBe(pickedRest);
  await page.screenshot({ path: test.info().outputPath('picked-chip-hover.png') });
});
