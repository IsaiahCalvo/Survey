// #2355: under the suite look, Home's left rail rows and the account button
// at its foot ease their hover over the suite state time (150 ms ease out),
// as Upload and New do, and press at once (SUITE-RULES "Timing").
import { E2E_ACCOUNTS } from './accounts.mjs';
import { expect, signIn, test } from './helpers.mjs';

test('Home rail rows and the account button ease their hover and press at once', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.addInitScript(() => localStorage.setItem('survey.flag.one-look', '1'));
  await signIn(page, E2E_ACCOUNTS.owner);
  await expect(page.locator('html')).toHaveAttribute('data-look', 'suite');
  // Home swaps its loading frame for the loaded list (a new rail): measure
  // the loaded one.
  await page.waitForLoadState('networkidle');

  const timing = (loc) => loc.evaluate((el) => {
    const cs = getComputedStyle(el);
    const props = cs.transitionProperty.split(',').map((s) => s.trim());
    const durs = cs.transitionDuration.split(',').map((s) => s.trim());
    const eases = cs.transitionTimingFunction.split(/,(?![^(]*\))/).map((s) => s.trim());
    const at = props.indexOf('background-color');
    return at < 0 ? null : { dur: durs[at % durs.length], ease: eases[at % eases.length] };
  });
  const projects = page.locator('.survey-hub .nav button').filter({ hasText: 'Projects' }).filter({ visible: true }).first();
  const account = page.locator('.survey-hub .who > button[aria-label="Open account menu"]').filter({ visible: true }).first();
  for (const loc of [projects, account]) {
    await expect(loc).toBeVisible();
    await expect.poll(() => timing(loc)).toEqual({ dur: '0.15s', ease: 'cubic-bezier(0.33, 1, 0.68, 1)' });
    const b = await loc.boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    // Pressed: no background ease (0s, or no background transition at all).
    await expect.poll(async () => { const t = await timing(loc); return t === null || t.dur === '0s'; }).toBe(true);
    await page.mouse.move(b.x + b.width / 2, b.y + 400);
    await page.mouse.up();
  }
});
