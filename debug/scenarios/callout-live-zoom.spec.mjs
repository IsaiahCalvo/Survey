import { expect, test } from '@playwright/test';
import { expectSurveyGold, useSurveyReleaseDefaults } from './surveyReleaseLook.mjs';

// Exercise the real page overlay during the viewer's CSS zoom preview. A check
// after zoom alone misses a bug because the idle render corrects the sizes.
for (const [width, height, touch, gripEnabled] of [
  [390, 844, true, false], [390, 844, true, true], [430, 932, true, true],
  [1024, 1366, true, true], [1440, 900, false, false], [1440, 900, false, true],
]) {
  test.describe(`callout controls at ${width}×${height} with ${gripEnabled ? 'move enabled' : 'release defaults'}`, () => {
    const viewport = { width, height };
    test.use({ viewport, screen: viewport, hasTouch: touch, isMobile: touch });
    test('pinch preview keeps the tip, bend and Move attached and sized', async ({ page }) => {
      await useSurveyReleaseDefaults(page);
      if (gripEnabled) await page.addInitScript(() => localStorage.setItem('survey.flag.box-drag-move', '1'));
      await page.goto('/?testPdf=e2e/prog-10-all-subtypes.pdf');
      await expectSurveyGold(page);
      const box = page.locator('[data-callout-part="textBox"]').first();
      await expect(box).toBeVisible();
      await page.keyboard.press('v');
      const overlay = page.locator('[data-callout-handle-overlay]');
      await expect(async () => {
        if (await overlay.count()) return;
        const rect = await box.boundingBox();
        const pointer = touch ? page.touchscreen : page.mouse;
        await pointer[touch ? 'tap' : 'click'](rect.x + rect.width / 2, rect.y + rect.height / 2);
        await expect(overlay).toBeVisible({ timeout: 750 });
      }).toPass({ timeout: 8000 });
      if (touch && gripEnabled) await expect(page.locator('[data-box-move-grip]')).toBeVisible();

      const measures = await overlay.evaluate(async root => {
        const svg = root.closest('svg[data-svg-annotation-layer]');
        const parent = svg.parentElement;
        const original = parent.style.transform;
        const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
        const result = [];
        const rect = el => el.getBoundingClientRect();
        const center = r => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });
        try {
          for (const zoom of [1, 4, 0.25, 2, 1]) {
            parent.style.transform = `scale(${zoom})`;
            await frame();
            await frame();
            const pads = [...root.querySelectorAll('[data-callout-part="arrowTip"], [data-callout-part="knee"]')].map(rect);
            const dots = [...root.querySelectorAll('[data-callout-grabber]')].map(rect);
            const grip = svg.querySelector('[data-box-move-grip] circle');
            const lowest = Math.max(...pads.map(p => center(p).y));
            result.push({
              zoom, pageWidth: rect(svg).width, viewBoxWidth: svg.viewBox.baseVal.width,
              corner: rect(root.querySelector('[data-resize-handle="tl"]')).width,
              dots: dots.map(d => d.width), pads: pads.map(p => p.width),
              aligned: dots.every(d => pads.some(p => Math.hypot(center(d).x - center(p).x, center(d).y - center(p).y) < 0.5)),
              grip: grip && rect(grip).width, gap: grip && rect(grip).top - lowest,
            });
          }
        } finally {
          parent.style.transform = original;
        }
        return result;
      });
      for (const m of measures) {
        expect(m.pageWidth / measures[0].pageWidth).toBeCloseTo(m.zoom, 2);
        expect(m.dots).toHaveLength(2);
        expect(m.pads).toHaveLength(2);
        expect(m.aligned).toBe(true);
        // Below one third of the page's intrinsic size, crowded handles
        // shrink together. During zoom-in, the dots may never exceed 11 px.
        const scale = Math.min(1, 3 * m.pageWidth / m.viewBoxWidth);
        expect(m.corner).toBeCloseTo(11 * scale, 1);
        for (const dot of m.dots) expect(dot).toBeCloseTo(m.corner, 1);
        for (const pad of m.pads) expect(pad).toBeCloseTo(m.corner * (touch ? 44 : 20) / 11, 1);
        if (touch && gripEnabled) {
          expect(m.grip).toBeCloseTo(36, 1);
          expect(m.gap).toBeCloseTo(28, 1);
        } else expect(m.grip).toBeNull();
      }
    });
  });
}

test('desktop zoom buttons, shortcuts, typed zoom and Fit width resize the PDF', async ({ page }) => {
  await page.setViewportSize({width:1440, height:900});
  await useSurveyReleaseDefaults(page);
  await page.goto('/?testPdf=clickable-link-test.pdf');
  await expectSurveyGold(page);
  const pdf = page.locator('.survey-pdfjs-page-div').first();
  const width = () => pdf.evaluate(el => el.getBoundingClientRect().width);
  const value = page.locator('[data-rail-zoom-button]:visible').first();
  const zoom = async () => parseInt((await value.getAttribute('aria-label')).match(/\d+/)[0],10);
  const button = name => page.getByRole('button',{name,exact:true}).filter({visible:true}).first();
  await expect(pdf).toBeVisible();
  await expect(value).toBeVisible();
  await value.click();
  const field = page.getByRole('textbox',{name:'Zoom percentage'});
  await field.fill('125');
  await field.press('Enter');
  await expect.poll(zoom).toBe(125);
  const key = await page.evaluate(() => navigator.platform.includes('Mac') ? 'Meta' : 'Control');
  for (const [larger,action] of [
    [true, () => button('Zoom in').click()],
    [false, () => button('Zoom out').click()],
    [true, () => page.keyboard.press(key + '+Equal')],
    [false, () => page.keyboard.press(key + '+Minus')],
  ]) {
    const before = await zoom();
    const pixels = await width();
    const sign = larger ? 1 : -1;
    await action();
    await expect.poll(async () => ((await zoom()) - before) * sign).toBeGreaterThan(0);
    await expect.poll(async () => ((await width()) - pixels) * sign).toBeGreaterThan(0);
  }
  // The release View strip and the older Fit options menu expose the
  // same command, with radio and menuitemradio roles respectively.
  const view = button('View');
  const strip = await view.isVisible();
  await (strip ? view : button('Fit options')).click();
  const beforeFit = await width();
  const fitWidth = page.getByRole(strip ? 'radio' : 'menuitemradio', {name:'Fit width',exact:true});
  await fitWidth.click();
  await expect.poll(width).not.toBe(beforeFit);
});
