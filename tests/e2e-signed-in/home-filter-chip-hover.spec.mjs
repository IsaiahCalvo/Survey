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
  // Everything that paints the chip's box: fill, gradient, border, shadow, filter.
  const fill = (locator) => locator.evaluate((el) => {
    const cs = getComputedStyle(el);
    return [cs.backgroundColor, cs.backgroundImage, cs.borderColor, cs.boxShadow, cs.filter].join(' | ');
  });
  // Wait past the chip's own transition (its longest duration + delay, read
  // from the page), then read twice with a plain wait of that length between.
  const transitionMs = (locator) => locator.evaluate((el) => {
    const cs = getComputedStyle(el);
    const ms = (v) => v.split(',').map((t) => (t.trim().endsWith('ms') ? parseFloat(t) : parseFloat(t) * 1000) || 0);
    const d = ms(cs.transitionDuration);
    const w = ms(cs.transitionDelay);
    return Math.max(0, ...d.map((x, i) => x + (w[i % w.length] || 0)));
  });
  const settled = async (locator) => {
    const wait = (await transitionMs(locator)) + 50;
    await page.waitForTimeout(wait);
    const first = await fill(locator);
    await page.waitForTimeout(wait);
    const second = await fill(locator);
    expect(second, 'the paint has stopped changing').toBe(first);
    return second;
  };

  await page.mouse.move(2, 2);
  const pickedRest = await settled(picked);
  const unpickedRest = await settled(unpicked);
  expect(pickedRest).not.toBe(unpickedRest);

  // Positive control: the check sees a hover when there is one. Wait until
  // the unpicked chip has visibly changed, then let it settle.
  await unpicked.hover();
  await expect.poll(() => fill(unpicked), { intervals: [50, 100, 100, 200], timeout: 5_000 }).not.toBe(unpickedRest);
  const unpickedHover = await settled(unpicked);
  expect(unpickedHover, 'an unpicked chip shows the hover').not.toBe(unpickedRest);

  // The picked chip: the hover gets the same wait the unpicked one needed
  // to show its change, plus the settle, before it is read.
  await picked.hover();
  const pickedHover = await settled(picked);
  expect(await picked.evaluate((el) => el.matches(':hover')), 'the picked chip is hovered when it is read').toBe(true);
  expect(pickedHover, 'the picked chip keeps its fill under hover').toBe(pickedRest);
  await page.screenshot({ path: test.info().outputPath('picked-chip-hover.png') });
});
