import { test, expect } from '@playwright/test';
import { PNG } from 'pngjs';

const scroller = '.survey-pdfjs-viewer[id^="pdfjs-pdf-viewer"]';
async function open(page, fixture = 'e2e/prog-02-text-markup.pdf') {
  await page.goto(`/?testPdf=${fixture}&eraserLifecycleE2E=1`);
  await page.locator('.survey-pdfjs-page-div[data-page-number="1"]').waitFor();
  await page.getByRole('button', { name: 'Draw', exact: true }).waitFor();
  await page.waitForTimeout(1200);
}
async function selectText(page) {
  await page.keyboard.press('Shift+v');
  const box = await page.locator('[data-pdf-annotation-id="9R"]').first().boundingBox();
  await page.mouse.move(box.x + 20, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 180, box.y + box.height / 2, { steps: 12 });
  await page.mouse.up();
  await expect(page.locator('[data-text-selection-action-bar]')).toBeVisible();
}

test('equal travel gives equal zoom within each trackpad and mouse-wheel regime', async ({ page }) => {
  // Walkthru parity: every event chooses its own rate, even inside an
  // existing pinch. Exercise both sides of the 50px boundary over 192px.
  for (const [chunks, rate] of [[[4, 8, 16, 24, 48, 49], 0.0125], [[50, 96, 192], 0.00145]]) {
    const ratios = [];
    for (const chunk of chunks) {
      await open(page, 'spike-120-pages.pdf');
      const surface = page.locator('.survey-pdfjs-page-div[data-page-number="1"]');
      const before = (await surface.boundingBox()).width;
      // Keep the last event in the wheel regime when testing 50px.
      const ticks = chunk === 50 ? [50, 50, 92] : Array.from(
        { length: Math.ceil(192 / chunk) }, (_, i) => Math.min(chunk, 192 - i * chunk),
      );
      const zoom = async direction => page.locator(scroller).evaluate((node, deltas) => {
        for (const deltaY of deltas) node.dispatchEvent(new WheelEvent('wheel', {
          deltaY, ctrlKey: true, clientX: 700, clientY: 400, bubbles: true, cancelable: true,
        }));
      }, [-4, 4, ...ticks.map(tick => direction * tick)]);
      await zoom(-1);
      await page.waitForTimeout(900);
      const ratio = (await surface.boundingBox()).width / before;
      expect(ratio, `zoom in, ${chunk}px`).toBeCloseTo(Math.exp(rate * 192), 2);
      ratios.push(ratio);
      await zoom(1);
      await page.waitForTimeout(900);
      expect((await surface.boundingBox()).width / before, `zoom out, ${chunk}px`).toBeCloseTo(1, 2);
    }
    expect(new Set(ratios).size).toBe(1);
  }
});

test('Text Select selects imported links and immediate Delete removes the clicked mark', async ({ page }) => {
  await open(page);
  await page.keyboard.press('Shift+v');
  const link = page.locator('[data-text-markup-link]').first();
  const box = await link.boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.locator('[data-text-range-handle-hit-target]')).toHaveCount(2);
  await page.keyboard.press('Escape');
  const mark = page.locator('[data-pdf-annotation-id="9R"]').first();
  const markBox = await mark.boundingBox();
  await page.mouse.click(markBox.x + markBox.width / 2, markBox.y + markBox.height / 2);
  // No sleep or wait-for-handles: the next key must work on the first click.
  await page.keyboard.press('Delete');
  await expect(mark).toHaveCount(0);
});

test('text toolbar matches the rail height and contains the full focus outline', async ({ page }) => {
  await open(page);
  await selectText(page);
  await page.getByRole('button', { name: 'Set Underline color', exact: true }).click();
  const geometry = await page.evaluate(() => {
    const toolbar = document.querySelector('.text-selection-action-bar__toolbar');
    const mark = toolbar.querySelector('[data-focused="true"]');
    const row = toolbar.getBoundingClientRect();
    const focus = mark.getBoundingClientRect();
    // The rail's control box (RAIL_CONTROL); the Expand Survey chevron that
    // used to be measured here is gone (owner 2026-10-07).
    const rail = document.querySelector('button[aria-label="Zoom in"]').getBoundingClientRect();
    return { row: row.height, rail: rail.height, top: focus.top - row.top, bottom: row.bottom - focus.bottom,
      border: parseFloat(getComputedStyle(toolbar).borderBottomWidth) };
  });
  expect(geometry.row).toBe(geometry.rail);
  expect(geometry.top).toBeGreaterThanOrEqual(0);
  expect(geometry.bottom).toBeGreaterThanOrEqual(geometry.border);
  // Toggle the palette itself. Escape dismisses the selection toolbar too.
  await page.getByRole('button', { name: 'Set Underline color', exact: true }).click();
  // Compare painted glyph bounds, not SVG/viewBox source strings.
  const heights = [];
  for (const name of ['Apply Underline', 'Apply Squiggle', 'Apply Strike Through', 'Apply Redact']) {
    const button = page.getByRole('button', { name, exact: true });
    const png = PNG.sync.read(await button.screenshot());
    let min = png.height, max = -1;
    for (let y = 2; y < png.height - 2; y++) for (let x = 3; x < png.width - 3; x++) {
      const i = (y * png.width + x) * 4;
      if (Math.min(...png.data.subarray(i, i + 3)) > 125) { min = Math.min(min, y); max = Math.max(max, y); }
    }
    expect(max, name).toBeGreaterThanOrEqual(min);
    heights.push(max - min + 1);
  }
  expect(heights[3]).toBeGreaterThanOrEqual(Math.max(...heights.slice(0, 3)) * 0.7);
});

for (const kind of ['underline', 'squiggly', 'highlight', 'strikeout']) {
  test(`resizing imported ${kind} holds the opposite authored edge`, async ({ page }) => {
    await open(page);
    await page.keyboard.press('v');
    const mark = page.locator(`[data-shape-kind="text-markup-${kind}"]`).first();
    const before = await mark.boundingBox();
    await page.mouse.click(before.x + before.width / 2, before.y + before.height / 2);
    const handle = page.locator('[data-text-range-handle="mr"]');
    await expect(handle).toBeVisible();
    const box = await handle.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 35, box.y + box.height / 2, { steps: 8 });
    await page.mouse.up();
    const after = await mark.boundingBox();
    expect(Math.abs(after.x - before.x)).toBeLessThan(0.2);
    expect(Math.abs(after.width - before.width)).toBeGreaterThan(1);
    expect(Math.abs(after.y - before.y)).toBeLessThan(0.2);
  });
}

test('an imported link can be resized, right-clicked and dragged across as native text', async ({ page }) => {
  await open(page);
  const link = page.locator('[data-text-markup-link="23R"]');
  const before = await link.boundingBox();
  const x = before.x + before.width / 2, y = before.y + before.height / 2;
  await page.keyboard.press('Shift+v');
  await page.mouse.click(x, y);
  await expect(page.getByRole('button', { name: 'Edit Hyperlink', exact: true })).toBeVisible();
  const handle = page.locator('[data-text-range-handle="mr"]');
  await expect(handle).toBeVisible();
  const rect = await handle.boundingBox();
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
  await page.mouse.down();
  await page.mouse.move(rect.x + rect.width / 2 - 32, rect.y + rect.height / 2, { steps: 10 });
  await page.mouse.up();
  await expect.poll(async () => (await link.boundingBox()).width).toBeLessThan(before.width - 15);
  expect(Math.abs((await link.boundingBox()).x - before.x)).toBeLessThan(0.2);
  await page.mouse.click(x, y, { button: 'right' });
  await expect(page.locator('[data-annotation-context-menu]')).toContainText('Arrange');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Shift+v');
  await page.mouse.move(x - 50, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y, { steps: 12 });
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => window.getSelection().toString())).toContain('example');
});

test('hiding a layer drops its picks and its link hit areas before Delete', async ({ page }) => {
  // Limit the Layers opt-in to this isolated test context.
  await page.addInitScript(() => localStorage.setItem('survey.flag.layers', '1'));
  await open(page);
  await page.getByRole('button', { name: 'Layers', exact: true }).first().click();
  const hide = page.getByRole('button', { name: /^Hide Default layer/ }).first();
  const show = page.getByRole('button', { name: /^Show Default layer/ }).first();
  const link = page.locator('[data-text-markup-link="23R"]');
  const mark = page.locator('[data-pdf-annotation-id="9R"]').first();
  const handles = page.locator('[data-text-range-handle-hit-target]');
  await expect(hide).toBeVisible();
  await page.keyboard.press('Shift+v');
  for (const target of [link, mark]) {
    const box = await target.boundingBox();
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.mouse.click(x, y);
    await expect(handles).toHaveCount(2);
    await hide.click();
    await expect(handles).toHaveCount(0);
    await expect(link).toHaveCount(0);
    await expect(mark).toHaveCount(0);
    // Check both a stale selection and a fresh click at the old position.
    await page.keyboard.press('Delete');
    await page.mouse.click(x, y);
    await page.keyboard.press('Delete');
    await show.click();
    await expect(link).toBeVisible();
    await expect(mark).toBeVisible();
    await expect(handles).toHaveCount(0);
  }
});

for (const [name, key] of [['Select', 'v'], ['Text Select', 'Shift+v']]) {
  test(`${name} picks a line over a link and the link on the uncovered text`, async ({ page }) => {
    await open(page);
    const link = page.locator('[data-text-markup-link="23R"]');
    const box = await link.boundingBox();
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.keyboard.press('l');
    await page.mouse.move(x - 50, y);
    await page.mouse.down();
    await page.mouse.move(x + 10, y, { steps: 9 });
    await page.mouse.up();
    await page.keyboard.press('Escape');
    await page.keyboard.press(key);
    const bend = page.locator('circle[data-handle="midpoint"]');
    const range = page.locator('[data-text-range-handle-hit-target]');
    await expect(bend).toHaveCount(0);
    await page.mouse.click(x - 20, y);
    await expect(bend).toBeVisible();
    await expect(range).toHaveCount(0);
    // The transparent link must not steal a drag on the visible grabber.
    const grip = await bend.boundingBox();
    await page.mouse.move(x - 20, y);
    await page.mouse.down();
    await page.mouse.move(x - 20, y + 28, { steps: 10 });
    await page.mouse.up();
    await expect.poll(async () => (await bend.boundingBox()).y - grip.y).toBeCloseTo(28, 0);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect.poll(async () => (await bend.boundingBox()).y).toBeCloseTo(grip.y, 0);
    await page.mouse.click(x + 54, y);
    await expect(range).toHaveCount(2);
    await expect(bend).toHaveCount(0);
    await page.mouse.click(x - 20, y);
    await expect(bend).toBeVisible();
    await page.keyboard.press('Delete');
    await expect(bend).toHaveCount(0);
    await expect(link).toBeVisible();
    await page.mouse.click(x - 20, y);
    await expect(range).toHaveCount(2);
  });
}
