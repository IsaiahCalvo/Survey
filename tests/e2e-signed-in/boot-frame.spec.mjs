// #2353: before the app's code runs, the window already shows Home's frame:
// the 32px tab bar with its line and the 168px left rail with its edge, on a
// first start too (suite rule "Show the frame at once").
import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from './helpers.mjs';

// The app's code: the dev server's entry, or the built entry (E2E_SERVE=build),
// which would otherwise run and replace the frame before it is read.
const APP_CODE = /\/src\/entry\.jsx|\/assets\/index-[\w-]+\.js(\?|$)/;

for (const saved of [true, false]) {
  test(`boot frame: tab bar and left rail before the app runs (${saved ? 'look saved' : 'first start'})`, async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 800 });
    if (saved) await page.addInitScript(() => localStorage.setItem('survey:look', '1'));
    else await page.addInitScript(() => localStorage.removeItem('survey:look'));
    // Hold the app's code back, so only index.html paints.
    await page.route(APP_CODE, (route) => route.abort());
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

// The rail is Home's alone: a page of its own, a ?docId= link or a saved
// document tab to reopen gets the bar alone, so the frame never shows a
// screen that is not coming.
const railCases = [
  { name: 'a public card page', path: '/sign/not-a-real-token', rail: false },
  { name: 'a reset-password link', path: '/reset-password', rail: false },
  { name: 'a share link to a document', path: '/?docId=00000000-0000-0000-0000-000000000000', rail: false },
  { name: 'a saved document tab to reopen', path: '/', session: { v: 1, tabs: [{ id: 'd1', name: 'A.pdf' }], active: 'd1' }, rail: false },
  { name: 'saved tabs with Home in front', path: '/', session: { v: 1, tabs: [{ id: 'd1', name: 'A.pdf' }], active: null }, rail: true },
];
for (const c of railCases) {
  test(`boot frame: ${c.rail ? 'Home\'s rail' : 'the bar alone'} for ${c.name}`, async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 800 });
    await page.addInitScript((session) => {
      for (const key of Object.keys(localStorage)) if (key.startsWith('survey.openTabs.v1:')) localStorage.removeItem(key);
      if (session) localStorage.setItem('survey.openTabs.v1:e2e-user', JSON.stringify(session));
    }, c.session || null);
    await page.route(APP_CODE, (route) => route.abort());
    await page.goto(c.path);
    const frame = page.locator('#root > .boot-frame');
    await expect(frame).toHaveCount(1);
    const look = await frame.evaluate((el) => ({
      bar: getComputedStyle(el).height,
      rail: getComputedStyle(el, '::after').content,
    }));
    expect(look.bar).toBe('32px');
    expect(look.rail).toBe(c.rail ? '""' : 'none');
  });
}

// The desktop app loads index.html from disk (file://.../index.html): Home.
// The rail script is run here with the desktop app's location (a page can't
// be opened from file:// under this config).
test('boot frame: Home\'s rail when the desktop app loads index.html from disk', () => {
  const html = fs.readFileSync(path.resolve('index.html'), 'utf8');
  const script = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)]
    .map((m) => m[1]).find((body) => body.includes('data-boot-rail'));
  expect(script).toBeTruthy();
  const railFor = (location) => {
    const attrs = {};
    const window = { location, localStorage: { length: 0, key: () => null, getItem: () => null } };
    const document = { documentElement: { setAttribute: (name) => { attrs[name] = true; } } };
    new Function('window', 'document', 'URLSearchParams', script)(window, document, URLSearchParams);
    return Boolean(attrs['data-boot-rail']);
  };
  expect(railFor({ protocol: 'file:', pathname: '/Applications/Survey.app/Contents/Resources/app/dist/index.html', search: '' })).toBe(true);
  expect(railFor({ protocol: 'file:', pathname: '/C:/Program%20Files/Survey/resources/app/dist/index.html', search: '' })).toBe(true);
  expect(railFor({ protocol: 'file:', pathname: '/app/dist/index.html', search: '?docId=abc' })).toBe(false);
  expect(railFor({ protocol: 'https:', pathname: '/sign/abc', search: '' })).toBe(false);
});
