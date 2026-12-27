import { test, expect } from '@playwright/test';

// KAL-1022: a trackpad swipe that is still running out when Zoom to Fit is
// pressed must not drag the page off its fit, or zoom it with Cmd still down.
test('Zoom to Fit holds against the end of a trackpad swipe', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/?testPdf=spike-120-pages.pdf');
  const surface = page.locator('.survey-pdfjs-page-div[data-page-number="1"]');
  await surface.waitFor({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Draw', exact: true }).waitFor();
  await page.waitForTimeout(1200);

  const place = async () => {
    const box = await surface.boundingBox();
    return [box.x, box.y, box.width].map(Math.round);
  };
  const viewer = await page.locator('.survey-pdfjs-viewer[id^="pdfjs-pdf-viewer"]').boundingBox();
  const at = [viewer.x + viewer.width / 2, viewer.y + viewer.height / 2];
  const zoomIn = async () => {
    await page.mouse.move(...at);
    await page.keyboard.down('Control');
    for (let i = 0; i < 5; i += 1) {
      await page.mouse.wheel(0, -100);
      await page.waitForTimeout(40);
    }
    await page.keyboard.up('Control');
    await page.waitForTimeout(900);
  };
  await page.mouse.move(...at);
  await page.keyboard.press('ControlOrMeta+0');
  await page.waitForTimeout(700);
  const fit = await place();

  for (const [dx, dy] of [[14, 40], [0, -40]]) for (const held of [false, true]) {
    await zoomIn();
    expect((await place())[2]).toBeGreaterThan(fit[2] * 1.3);
    // 60 events of a swipe that runs out, the press on the ninth.
    await page.evaluate(async ([x, y, dxPx, dyPx, zooms]) => {
      const send = (share, ctrlKey) => {
        const event = new WheelEvent('wheel', { deltaX: dxPx * share, deltaY: dyPx * share, ctrlKey, clientX: x, clientY: y, bubbles: true, cancelable: true });
        document.elementFromPoint(x, y).dispatchEvent(event);
      };
      const mac = /Mac/.test(navigator.platform);
      for (let i = 0, share = 1; i < 60; i += 1, share *= 0.94) {
        if (i === 8) document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '0', code: 'Digit0', ctrlKey: !mac, metaKey: mac, bubbles: true, cancelable: true }));
        send(share, zooms && i >= 8);
        await new Promise((resolve) => setTimeout(resolve, 12));
      }
    }, [...at, dx, dy, held]);
    await page.waitForTimeout(900);
    const after = await place();
    fit.forEach((n, i) => expect(Math.abs(after[i] - n), `${after} against the fit ${fit}`).toBeLessThanOrEqual(2));
  }

  // The next zoom works at once, and the viewer scrolls again.
  await zoomIn();
  const zoomed = await place();
  expect(zoomed[2]).toBeGreaterThan(fit[2] * 1.3);
  await page.mouse.wheel(0, 60);
  await expect.poll(async () => (await place())[1]).not.toBe(zoomed[1]);
});
