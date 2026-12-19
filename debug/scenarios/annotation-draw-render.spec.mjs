/**
 * Annotation draw → render → survive-zoom safety net.
 *
 * This is the first end-to-end guard for the most dangerous regression class on
 * the fragile annotation files (PageAnnotationLayer, SVGAnnotationLayer, the
 * pen, and the container-aware canvas sizing): a user draws a
 * mark and it silently fails to render, or vanishes when the page resizes on zoom.
 *
 * It drives the real running app (pdf.js engine) through the dev `?testPdf=`
 * route — no backend, no auth pollution — and asserts purely on what renders:
 *
 *   1. The page has a visible SVG ink layer with the pen armed.
 *   2. A real mouse-drag stroke becomes a rendered annotation on the page.
 *   3. The rendered annotation survives a ctrl+wheel zoom (the zoomGeneration /
 *      container-aware sizing invariant holds — the mark is not dropped).
 *   4. No console errors fire during draw or zoom.
 *
 * NOTE on persistence: the `?testPdf=` fixture route is a transient preview and
 * does NOT persist a drawn mark across reload (real persistence is the cloud sync
 * path, which is already covered by the headless agent-cli proofs:
 * survey-roundtrip.mjs, proof-snapshot-invariant.mjs). So this spec deliberately
 * asserts render + zoom-survival, not reload-survival.
 */

import { test, expect } from '@playwright/test';

const TEST_PDF = '/?testPdf=Package%202%20-%20Rev%204%20--%20IC.pdf';

function pageInk(page) {
  return page.locator('[data-svg-annotation-layer="1"] g[data-anno-id]');
}

/** Collect non-benign console errors. Must be called before page.goto(). */
function collectConsoleErrors(page) {
  const errors = [];
  const benign = [/Syncfusion/i, /license/i, /DevTools/i, /favicon/i, /React does not recognize/i];
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      if (!benign.some((p) => p.test(text))) errors.push(text);
    }
  });
  return errors;
}

test.describe('annotation-draw-render', () => {
  test('a drawn pen stroke renders and survives a zoom', async ({ page }) => {
    const errors = collectConsoleErrors(page);
    // Auto-dismiss the "unsaved changes" beforeunload guard if a nav fires.
    page.on('dialog', (d) => d.accept().catch(() => {}));

    // ── Load the test PDF on the pdf.js engine ──
    await page.goto(TEST_PDF);
    await page.getByRole('button', { name: 'Draw', exact: true }).waitFor({ state: 'visible', timeout: 60_000 });
    // Let pdf.js + overlay hosts finish first paint.
    await page.waitForTimeout(6000);

    const page1 = page.locator('.survey-pdfjs-page-div[data-page-number="1"]');
    await expect(page1).toBeVisible({ timeout: 15_000 });
    await page1.scrollIntoViewIfNeeded();

    const before = await pageInk(page).count();
    expect(before, 'Fixture should load with no annotations on page 1').toBe(0);

    // ── Arm the pen ──
    await page.getByRole('button', { name: 'Draw', exact: true }).click();
    await page.waitForTimeout(1500);
    await expect(page.getByRole('button', { name: 'Pen', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-svg-annotation-layer="1"]')).toBeVisible();

    // ── Draw a real multi-point stroke in the center of page 1 ──
    const box = await page1.boundingBox();
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    await page.mouse.move(cx - 60, cy - 20);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) {
      await page.mouse.move(cx - 60 + i * 15, cy - 20 + Math.sin(i) * 12);
    }
    await page.mouse.up();

    // ── Core assertion: the stroke became a drawn mark (poll — commit can lag) ──
    await expect(pageInk(page)).toHaveCount(1);
    await expect(pageInk(page)).toBeVisible();
    const strokeId = await pageInk(page).getAttribute('data-anno-id');

    // ── Zoom in and confirm the mark is not dropped on resize ──
    await page.mouse.move(cx, cy);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -300);
    await page.keyboard.up('Control');
    await page.waitForTimeout(2500);

    await expect.poll(async () => (await page1.boundingBox()).width).toBeGreaterThan(box.width);
    await expect(pageInk(page)).toHaveAttribute('data-anno-id', strokeId);
    await expect(pageInk(page)).toBeVisible();

    // ── No console errors during the whole draw + zoom sequence ──
    expect(errors.length, `Console errors during draw/zoom: ${errors.join(' | ')}`).toBe(0);
  });
});
