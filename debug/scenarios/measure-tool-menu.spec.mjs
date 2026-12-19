import { test, expect } from '@playwright/test';

for (const phone of [false, true]) {
  test.describe(phone ? 'Phone Shapes' : 'Desktop Shapes', () => {
    test.use(phone ? {
      viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1',
    } : { viewport: { width: 1440, height: 900 } });

    test('Escape dismisses only Measure, and switching tools takes one press', async ({ page }) => {
      await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, route => route.abort());
      await page.addInitScript(() => localStorage.setItem('survey.flag.tool-groups-five', '0'));
      await page.goto('/?testPdf=order-pages.pdf' + (phone ? '&mobileNav=tabs&nativeShell=expo' : ''));
      await expect(page.locator('.survey-pdfjs-page-div').first()).toBeVisible({ timeout: 30000 });
      const button = name => page.getByRole('button', { name, exact: true }).filter({ visible: true }).first();
      const press = item => phone ? item.tap() : item.click();
      await press(button('Shapes'));
      await press(button('Counter'));
      const measure = button('Measure');
      await measure.focus();
      await page.keyboard.press('Enter');
      const menu = page.getByRole('menu', { name: 'Measure' });
      const options = menu.getByRole('menuitem');
      await expect(options.first()).toBeFocused();
      await page.keyboard.press('End');
      await expect(options.last()).toBeFocused();
      await page.keyboard.press('ArrowDown');
      await expect(options.first()).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(menu).toBeHidden();
      await expect(measure).toBeFocused();
      await expect(button('Counter')).toHaveAttribute('aria-pressed', 'true');
      await press(measure);
      await press(button('Rectangle'));
      await expect(menu).toBeHidden();
      await expect(button('Rectangle')).toHaveAttribute('aria-pressed', 'true');
      await press(measure);
      await press(menu.locator('[data-measure-tool="area"]'));
      await expect(measure).toHaveAttribute('aria-pressed', 'true');
      await measure.focus();
      await page.keyboard.press('Enter');
      await expect(menu.locator('[data-measure-tool="area"]')).toBeFocused();
      if (phone) await page.setViewportSize({ width: 740, height: 320 });
      await expect(options.last()).toBeInViewport({ ratio: 0.99 });
      await page.keyboard.press('Escape');
      await expect(menu).toBeHidden();
      await expect(measure).toBeFocused();
    });

    for (const list of [false, true]) {
      test(`Counter rename keeps focus on Enter and Escape (${list ? 'list' : 'classic'})`, async ({ page }) => {
        await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, route => route.abort());
        await page.addInitScript(enabled => localStorage.setItem('survey.flag.counter-list', enabled ? '1' : '0'), list);
        await page.goto('/?testPdf=order-pages.pdf' + (phone ? '&mobileNav=tabs&nativeShell=expo' : ''));
        const plan = page.locator('.survey-pdfjs-page-div').first();
        await expect(plan).toBeVisible({ timeout: 30000 });
        const button = name => page.getByRole('button', { name, exact: true }).filter({ visible: true }).first();
        const press = name => phone ? button(name).tap() : button(name).click();
        await press(await button('Measure').isVisible() ? 'Measure' : 'Shapes');
        await press('Counter');
        await expect(page.locator('[data-counter-overlay]').first()).toBeVisible();
        const box = await plan.boundingBox();
        const x = box.x + box.width * 0.37;
        const y = box.y + box.height * 0.29;
        if (phone) await page.touchscreen.tap(x, y);
        else await page.mouse.click(x, y);
        await expect(button('Undo')).toBeEnabled();
        await press('Counter series');
        await expect(page.locator(list ? '[data-counter-list]' : '.counter-series-menu')).toBeVisible();
        await press('Rename Count 1');
        const field = page.getByRole('textbox', { name: 'Count name' });
        await expect(field).toBeFocused();
        await expect.poll(() => field.evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd))).toBe('Count 1');
        await page.keyboard.type('Lighting');
        await page.keyboard.press('Enter');
        await expect(button('Rename Lighting')).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(field).toBeFocused();
        await field.fill('Discard me');
        await page.keyboard.press('Escape');
        await expect(button('Rename Lighting')).toBeFocused();
        await press('Continue Lighting, 1 pin');
        await expect(button('Counter')).toHaveAttribute('aria-pressed', 'true');
        await press('Undo');
        await press('Counter series');
        await expect(button('Continue Count 1, 1 pin')).toBeVisible();
      });
    }
  });
}
