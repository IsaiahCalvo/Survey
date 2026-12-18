/**
 * KAL-954 (Survey #2652) probe: the viewer fell over with React #185
 * ("Maximum update depth exceeded") while text boxes were added and the
 * Annotations panel was opened mid-edit. This drives that sequence many times
 * on the dev build (full React warnings and component stacks) and records
 * every update-depth / flushSync-in-lifecycle warning with its JS stack.
 */
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const TEST_PDF = '/?testPdf=Package%202%20-%20Rev%204%20--%20IC.pdf';
const OUT = path.resolve('test-results', 'kal954-log.json');
const CYCLES = Number(process.env.KAL954_CYCLES || 18);

test.use({ viewport: { width: 1440, height: 900 } });

test('text boxes + Annotations panel toggles never hit the update-depth limit', async ({ page }) => {
  test.setTimeout(600_000);
  const flags = JSON.parse(process.env.KAL954_FLAGS || '[]');
  await page.addInitScript((keys) => {
    try { for (const key of keys) localStorage.setItem(`survey.flag.${key}`, '1'); } catch { /* ignore */ }
    window.__kal954 = [];
    const watch = /Maximum update depth|flushSync was called|Cannot update a component|getSnapshot should be cached/;
    for (const level of ['error', 'warn']) {
      const original = console[level].bind(console);
      console[level] = (...args) => {
        try {
          const text = args.map((a) => (a instanceof Error ? `${a.message}\n${a.stack}` : String(a))).join(' ');
          if (watch.test(text)) window.__kal954.push({ level, t: Math.round(performance.now()), text: text.slice(0, 4000), stack: new Error().stack.slice(0, 4000) });
        } catch { /* ignore */ }
        original(...args);
      };
    }
    window.addEventListener('error', (event) => {
      window.__kal954.push({ level: 'uncaught', t: Math.round(performance.now()), text: String(event.message), stack: String(event.error?.stack || '').slice(0, 4000) });
    });
  }, flags);
  const consoleLines = [];
  page.on('console', (msg) => {
    const text = msg.text();
    if (/Maximum update depth|#185|flushSync was called|Cannot update a component|Something went wrong/.test(text)) consoleLines.push(`[${msg.type()}] ${text.slice(0, 3000)}`);
  });
  page.on('dialog', (d) => d.accept().catch(() => {}));

  await page.goto(TEST_PDF);
  await page.getByRole('button', { name: 'Draw', exact: true }).waitFor({ state: 'visible', timeout: 90_000 });
  await page.waitForTimeout(6000);
  const page1 = page.locator('.survey-pdfjs-page-div[data-page-number="1"]');
  await expect(page1).toBeVisible({ timeout: 30_000 });

  const crashes = [];
  const annotationsButton = page.getByRole('button', { name: 'Annotations', exact: true });
  const hasPanel = await annotationsButton.count();
  const checkCrash = async (step) => {
    const oops = page.getByText('Something went wrong');
    if (await oops.count()) {
      const details = await page.locator('pre, details').allInnerTexts().catch(() => []);
      crashes.push({ step, details: details.join('\n').slice(0, 4000) });
      const again = page.getByRole('button', { name: 'Try again' });
      if (await again.count()) await again.click().catch(() => {});
      await page.waitForTimeout(1500);
      return true;
    }
    return false;
  };

  for (let i = 0; i < CYCLES; i += 1) {
    const box = await page1.boundingBox();
    if (!box) break;
    const fx = 0.15 + ((i * 0.07) % 0.6);
    const fy = 0.15 + ((i * 0.11) % 0.6);
    // Text box, typed into, then the Annotations panel toggled mid-edit.
    await page.getByRole('button', { name: 'Text', exact: true }).first().click().catch(() => {});
    await page.waitForTimeout(150);
    await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
    await page.waitForTimeout(250);
    await page.keyboard.type(`Cycle ${i} panel text`, { delay: 15 });
    if (hasPanel) await annotationsButton.click().catch(() => {});
    await page.waitForTimeout(120 + (i % 4) * 90);
    if (await checkCrash(`cycle ${i}: panel toggle while typing`)) continue;
    // A second toggle while the panel glide may still run.
    if (hasPanel && i % 2 === 0) {
      await annotationsButton.click().catch(() => {});
      await page.waitForTimeout(60);
      await annotationsButton.click().catch(() => {});
      await page.waitForTimeout(300);
      if (await checkCrash(`cycle ${i}: double toggle`)) continue;
    }
    // A rectangle and a pen stroke between text boxes ("markup sequence").
    if (i % 3 === 1) {
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Shapes', exact: true }).click().catch(() => {});
      const rect = page.getByRole('button', { name: 'Rectangle', exact: true });
      if (await rect.count()) await rect.first().click().catch(() => {});
      await page.mouse.move(box.x + box.width * (fx + 0.05), box.y + box.height * (fy + 0.05));
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * (fx + 0.12), box.y + box.height * (fy + 0.1), { steps: 6 });
      await page.mouse.up();
      await page.waitForTimeout(200);
      if (hasPanel) await annotationsButton.click().catch(() => {});
      await page.waitForTimeout(300);
      if (await checkCrash(`cycle ${i}: rectangle then panel`)) continue;
    }
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
  }

  const warnings = await page.evaluate(() => window.__kal954 || []).catch(() => []);
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify({ hasPanel, crashes, warnings, consoleLines }, null, 2));
  console.log(`KAL954 hasPanel=${hasPanel} crashes=${crashes.length} warnings=${warnings.length} console=${consoleLines.length}`);
  expect(crashes, JSON.stringify(crashes).slice(0, 2000)).toHaveLength(0);
});
