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
  // Wait past the chip's own transition: its longest duration plus its
  // longest delay (no list pairing), plus 50 ms. Read twice with a plain wait
  // of that length between; with `hovered`, each read also checks, in the
  // same evaluate, that the chip matches :hover. The paint is everything that
  // colours the chip's box: fill, gradient, border, shadow, filter.
  const transitionMs = (locator) => locator.evaluate((el) => {
    const cs = getComputedStyle(el);
    const ms = (v) => v.split(',').map((t) => (t.trim().endsWith('ms') ? parseFloat(t) : parseFloat(t) * 1000) || 0);
    return Math.max(0, ...ms(cs.transitionDuration)) + Math.max(0, ...ms(cs.transitionDelay));
  });
  const read = (locator) => locator.evaluate((el) => {
    const cs = getComputedStyle(el);
    return { paint: [cs.backgroundColor, cs.backgroundImage, cs.borderColor, cs.boxShadow, cs.filter].join(' | '), hover: el.matches(':hover') };
  });
  const settled = async (locator, { hovered = false } = {}) => {
    const wait = (await transitionMs(locator)) + 50;
    await page.waitForTimeout(wait);
    const first = await read(locator);
    await page.waitForTimeout(wait);
    const second = await read(locator);
    if (hovered) {
      expect(first.hover, 'hovered at the first read').toBe(true);
      expect(second.hover, 'hovered at the second read').toBe(true);
    }
    expect(second.paint, 'the paint has stopped changing').toBe(first.paint);
    return second.paint;
  };

  await page.mouse.move(2, 2);
  const pickedRest = await settled(picked);
  const unpickedRest = await settled(unpicked);
  expect(pickedRest).not.toBe(unpickedRest);

  // Positive control: the check sees a hover when there is one. Wait until
  // the unpicked chip has visibly changed, then let it settle.
  await unpicked.hover();
  await expect.poll(async () => (await read(unpicked)).paint, { intervals: [50, 100, 100, 200], timeout: 5_000 }).not.toBe(unpickedRest);
  const unpickedHover = await settled(unpicked, { hovered: true });
  expect(unpickedHover, 'an unpicked chip shows the hover').not.toBe(unpickedRest);

  // The picked chip: the hover gets the same wait the unpicked one needed
  // to show its change, plus the settle, before it is read.
  await picked.hover();
  const pickedHover = await settled(picked, { hovered: true });
  expect(pickedHover, 'the picked chip keeps its fill under hover').toBe(pickedRest);
  await page.screenshot({ path: test.info().outputPath('picked-chip-hover.png') });
});
