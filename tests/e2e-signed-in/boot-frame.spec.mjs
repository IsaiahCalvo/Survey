// #2353: before the app's code runs, the window already shows Home's frame:
// the 32px tab bar with its line and the 168px left rail with its edge, on a
// first start too (suite rule "Show the frame at once").
import { expect, test } from './helpers.mjs';

for (const saved of [true, false]) {
  test(`boot frame: tab bar and left rail before the app runs (${saved ? 'look saved' : 'first start'})`, async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 800 });
    if (saved) await page.addInitScript(() => localStorage.setItem('survey:look', '1'));
    else await page.addInitScript(() => localStorage.removeItem('survey:look'));
    // Hold the app's code back, so only index.html paints.
    await page.route(/\/src\/entry\.jsx/, (route) => route.abort());
    await page.goto('/');
    const frame = page.locator('#root > .boot-frame');
    await expect(frame).toHaveCount(1);
    const look = await frame.evaluate((el) => {
      const bar = getComputedStyle(el);
      const rail = getComputedStyle(el, '::after');
      return {
        bar: { display: bar.display, height: bar.height, line: `${bar.borderBottomWidth} ${bar.borderBottomColor}` },
        rail: { content: rail.content, position: rail.position, top: rail.top, width: rail.width, edge: `${rail.borderRightWidth} ${rail.borderRightColor}` },
        ground: getComputedStyle(document.body).backgroundColor,
      };
    });
    expect(look.bar).toEqual({ display: 'block', height: '32px', line: '1px rgb(44, 44, 47)' });
    expect(look.rail).toEqual({ content: '""', position: 'fixed', top: '33px', width: '168px', edge: '1px rgb(44, 44, 47)' });
    expect(look.ground).toBe('rgb(19, 19, 21)');
    await page.screenshot({ path: test.info().outputPath('boot-frame.png') });
  });
}
