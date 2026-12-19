// KAL-954 probe 2 (temporary). Every flag on, a vector-heavy sheet, text boxes
// typed then picked (the format row with its popovers), the Annotations panel
// toggled mid-edit, a rectangle, a pen stroke, and Page comment. Records
// React #185 and, during long commit streaks, which components hold the
// pending updates.
import fs from 'node:fs';
import { FEATURE_FLAGS } from '../../src/featureFlags.js';
import { E2E_ACCOUNTS } from './accounts.mjs';
import { seedSheet } from './seedSheet.mjs';
import { expect, signIn, test } from './helpers.mjs';

const CYCLES = Number(process.env.KAL954_CYCLES || 20);
const FLAG_KEYS = Object.entries(FEATURE_FLAGS).filter(([, d]) => !d.hidden).map(([k]) => k);

function lines(n) {
  const out = [];
  for (let i = 0; i < n; i += 1) {
    const x = 40 + ((i * 37) % 2360);
    const y = 40 + ((i * 53) % 1500);
    out.push(i % 2 ? { x1: x, y1: y, x2: x + 60, y2: y } : { x1: x, y1: y, x2: x, y2: y + 40 });
  }
  return out;
}

test('KAL-954 probe 2', async ({ page }) => {
  test.setTimeout(1_500_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  page.setDefaultTimeout(8000);
  const progress = [];
  await page.addInitScript((flags) => {
    for (const key of flags) {
      try { localStorage.setItem(`survey.flag.${key}`, '1'); } catch { /* ignore */ }
    }
    window.__kal954 = [];
    const nameOf = (f) => {
      const t = f.type;
      if (typeof t === 'string') return t;
      if (typeof t === 'function') return t.displayName || t.name || 'fn';
      if (t && typeof t === 'object') return t.displayName || t.render?.displayName || t.render?.name || t.type?.name || `tag${f.tag}`;
      return `tag${f.tag}`;
    };
    const pendingNames = (root) => {
      const counts = {};
      const stack = [root.current];
      let seen = 0;
      while (stack.length && seen < 300000) {
        const f = stack.pop();
        seen += 1;
        if ((f.lanes & 42) || (f.alternate && (f.alternate.lanes & 42))) {
          const path = [];
          let p = f;
          for (let i = 0; p && i < 6; i += 1, p = p.return) path.push(nameOf(p));
          const key = path.join(' < ');
          counts[key] = (counts[key] || 0) + 1;
        }
        if (f.sibling) stack.push(f.sibling);
        if (f.child) stack.push(f.child);
      }
      return counts;
    };
    const stats = { streak: 0, max: 0, maxStep: null, commits: 0, peaks: [], who: {} };
    window.__kal954Stats = stats;
    window.__kal954Step = 'load';
    // React counts a commit as nested when, after it and (for a sync
    // commit) after its passive effects ran, Sync/Continuous/Default work is
    // still pending. Decide at the post-commit hook when it comes in the same
    // tick, else at a microtask.
    let open = null;
    const decide = (root) => {
      const pending = root.pendingLanes & 42;
      if (pending) {
        stats.streak += 1;
        if (stats.streak >= 8) {
          const counts = pendingNames(root);
          for (const [k, v] of Object.entries(counts)) stats.who[k] = (stats.who[k] || 0) + v;
        }
        if (stats.streak > stats.max) {
          stats.max = stats.streak;
          stats.maxStep = window.__kal954Step;
        }
      } else {
        if (stats.streak >= 8) stats.peaks.push({ n: stats.streak, step: window.__kal954Step, at: Math.round(performance.now()) });
        stats.streak = 0;
      }
    };
    window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
      isDisabled: false, supportsFiber: true, renderers: new Map(),
      inject() { return 1; }, checkDCE() {}, onCommitFiberUnmount() {},
      onCommitFiberRoot(_id, root) {
        stats.commits += 1;
        if (open) { decide(open); open = null; }
        open = root;
        queueMicrotask(() => { if (open === root) { decide(root); open = null; } });
      },
      onPostCommitFiberRoot(_id, root) {
        if (open === root) { decide(root); open = null; }
      },
    };
    const watch = /Maximum update depth|#185|flushSync was called|Cannot update a component|getSnapshot should be cached/;
    for (const level of ['error', 'warn']) {
      const original = console[level].bind(console);
      console[level] = (...args) => {
        try {
          const text = args.map((a) => (a instanceof Error ? `${a.message}\n${a.stack}` : String(a))).join(' ');
          if (watch.test(text)) window.__kal954.push({ level, step: window.__kal954Step, text: text.slice(0, 5000) });
        } catch { /* ignore */ }
        original(...args);
      };
    }
  }, FLAG_KEYS);
  const sheet = await seedSheet('KAL954 probe2', { pages: 12, size: [2448, 1584], lines: lines(4000) });
  await signIn(page, E2E_ACCOUNTS.owner);
  await page.getByText(sheet.name, { exact: true }).filter({ visible: true }).first().click();
  await page.getByRole('button', { name: 'Open file' }).click();
  const page1 = page.locator('.survey-pdfjs-page-div[data-page-number="1"]').filter({ visible: true }).first();
  await expect(page1.locator('canvas').first()).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(2000);

  const crashes = [];
  const mark = (step) => page.evaluate((v) => { window.__kal954Step = v; }, step).catch(() => {});
  const checkCrash = async (step) => {
    progress.push(step);
    fs.mkdirSync('test-results', { recursive: true });
    fs.writeFileSync('test-results/kal954-progress.txt', progress.join('\n'));
    if (!(await page.getByText('Something went wrong').count())) return false;
    const summary = page.locator('summary', { hasText: 'Error details' });
    if (await summary.count()) await summary.first().click().catch(() => {});
    const details = await page.locator('details').allInnerTexts({ timeout: 3000 }).catch(() => []);
    const stats = await page.evaluate(() => window.__kal954Stats).catch(() => null);
    crashes.push({ step, details: details.join('\n').slice(0, 6000), who: stats?.who, maxStack: stats?.maxStack });
    fs.writeFileSync(`test-results/kal954-crash-${crashes.length}.json`, JSON.stringify(crashes.at(-1), null, 2));
    const again = page.getByRole('button', { name: 'Try again' });
    if (await again.count()) await again.click().catch(() => {});
    await page.waitForTimeout(2000);
    return true;
  };
  const railButton = (name) => page.getByRole('button', { name, exact: true }).filter({ visible: true }).first();

  for (let i = 0; i < CYCLES; i += 1) {
    const box = await page1.boundingBox();
    if (!box) break;
    const fx = 0.12 + ((i * 0.07) % 0.6);
    const fy = 0.15 + ((i * 0.11) % 0.6);
    const tx = box.x + box.width * fx;
    const ty = box.y + box.height * fy;
    await mark(`cycle ${i} text`);
    await railButton('Text').click().catch(() => {});
    await page.waitForTimeout(120);
    await page.mouse.click(tx, ty);
    await page.waitForTimeout(200);
    await page.keyboard.type(`Cycle ${i} panel text`, { delay: 10 });
    await mark(`cycle ${i} annotations-while-typing`);
    await railButton('Annotations').click().catch(() => {});
    await page.waitForTimeout(60 + (i % 4) * 90);
    if (await checkCrash(`cycle ${i}: Annotations while typing`)) continue;
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    // Pick the text box just made: the format row with its popovers shows.
    await mark(`cycle ${i} pick text`);
    await railButton('Select').click().catch(() => {});
    await page.mouse.click(tx + 12, ty + 8);
    await page.waitForTimeout(200);
    await mark(`cycle ${i} annotations-with-pick`);
    await railButton('Annotations').click().catch(() => {});
    await page.waitForTimeout(250);
    if (await checkCrash(`cycle ${i}: Annotations with a text box picked`)) continue;
    await railButton('Annotations').click().catch(() => {});
    await page.waitForTimeout(250);
    if (await checkCrash(`cycle ${i}: Annotations closed with a text box picked`)) continue;
    if (i % 2 === 0) {
      await mark(`cycle ${i} comments+page-comment`);
      await railButton('Comments').click().catch(() => {});
      await page.waitForTimeout(250);
      const pageComment = page.getByRole('button', { name: 'Page comment', exact: true }).filter({ visible: true });
      if (await pageComment.count()) await pageComment.first().click().catch(() => {});
      await page.waitForTimeout(250);
      if (await checkCrash(`cycle ${i}: Page comment`)) continue;
      await page.keyboard.press('Escape');
    }
    if (i % 3 === 1) {
      await page.keyboard.press('Escape');
      await mark(`cycle ${i} rectangle+pen`);
      await railButton('Shapes').click().catch(() => {});
      const rect = page.getByRole('button', { name: 'Rectangle', exact: true });
      if (await rect.count()) await rect.first().click().catch(() => {});
      await page.mouse.move(tx + 40, ty + 40);
      await page.mouse.down();
      await page.mouse.move(tx + 140, ty + 110, { steps: 6 });
      await page.mouse.up();
      await page.waitForTimeout(150);
      await railButton('Draw').click().catch(() => {});
      await page.mouse.move(tx - 60, ty + 60);
      await page.mouse.down();
      await page.mouse.move(tx + 20, ty + 140, { steps: 8 });
      await page.mouse.up();
      await page.waitForTimeout(150);
      await railButton('Annotations').click().catch(() => {});
      await page.waitForTimeout(300);
      if (await checkCrash(`cycle ${i}: marks then Annotations`)) continue;
    }
    await page.keyboard.press('Escape');
    await page.waitForTimeout(120);
  }

  const warnings = await page.evaluate(() => window.__kal954 || []).catch(() => []);
  const stats = await page.evaluate(() => window.__kal954Stats).catch((e) => ({ error: String(e) }));
  if (stats?.who) stats.who = Object.fromEntries(Object.entries(stats.who).sort((a, b) => b[1] - a[1]).slice(0, 40));
  console.log(`KAL954 stats ${JSON.stringify(stats)}`);
  fs.mkdirSync('test-results', { recursive: true });
  fs.writeFileSync(`test-results/kal954-signed-in-${process.env.E2E_SERVE || 'dev'}.json`, JSON.stringify({ crashes, warnings: warnings.slice(0, 30), stats }, null, 2));
  console.log(`KAL954 serve=${process.env.E2E_SERVE || 'dev'} crashes=${crashes.length} warnings=${warnings.length}`);
});
