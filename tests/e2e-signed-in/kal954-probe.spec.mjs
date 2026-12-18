// KAL-954 (Survey #2652) probe, signed in on a cloud document: text boxes,
// the Annotations panel toggled mid-edit, rectangles, and Page comment in the
// Comments panel, over and over. Records React's update-depth crash and any
// flushSync-in-lifecycle warning, with their stacks.
import fs from 'node:fs';
import { E2E_ACCOUNTS } from './accounts.mjs';
import { seedSheet } from './seedSheet.mjs';
import { expect, signIn, test } from './helpers.mjs';

const CYCLES = Number(process.env.KAL954_CYCLES || 20);

test('KAL-954 probe: text + panels + Page comment', async ({ page }) => {
  test.setTimeout(900_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  page.setDefaultTimeout(8000);
  const progress = [];
  await page.addInitScript(() => {
    for (const key of ['markup-list', 'comment-pins', 'page-comments-one', 'properties-panel']) {
      try { localStorage.setItem(`survey.flag.${key}`, '1'); } catch { /* ignore */ }
    }
    window.__kal954 = [];

    // Count React commits and which components' state changed in each, so
    // a near-loop (a burst of nested commits) shows even when it stops short
    // of the limit.
    const commits = [];
    window.__kal954Commits = commits;
    const nameOf = (f) => (f.type && (f.type.displayName || f.type.name)) || (f.elementType && f.elementType.displayName) || '?';
    const changedIn = (root) => {
      const out = [];
      const stack = [root.current];
      let n = 0;
      while (stack.length && n < 200000) {
        const f = stack.pop(); n += 1;
        if ((f.tag === 0 || f.tag === 11 || f.tag === 15) && f.alternate && f.memoizedState !== f.alternate.memoizedState) {
          let a = f.memoizedState; let b = f.alternate.memoizedState; let i = 0; const idx = [];
          while (a && b && i < 2000) { if (a.memoizedState !== b.memoizedState && !(a.queue === null)) idx.push(i); a = a.next; b = b.next; i += 1; }
          out.push(`${nameOf(f)}[${idx.slice(0, 4).join(',')}]`);
        }
        if (f.sibling) stack.push(f.sibling);
        if (f.child) stack.push(f.child);
      }
      return out;
    };
    window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
      isDisabled: false, supportsFiber: true, renderers: new Map(),
      inject() { return 1; }, checkDCE() {}, onCommitFiberUnmount() {}, onPostCommitFiberRoot() {},
      onCommitFiberRoot(_id, root) {
        const t = performance.now();
        const recent = commits.length ? commits[commits.length - 1].t : -1e9;
        const entry = { t };
        // Walk only when commits come close together (a possible chain).
        if (t - recent < 30) { try { entry.changed = changedIn(root); } catch { /* ignore */ } }
        commits.push(entry);
        if (commits.length > 20000) commits.splice(0, 5000);
      },
    };
    const watch = /Maximum update depth|#185|flushSync was called|Cannot update a component|getSnapshot should be cached/;
    for (const level of ['error', 'warn']) {
      const original = console[level].bind(console);
      console[level] = (...args) => {
        try {
          const text = args.map((a) => (a instanceof Error ? `${a.message}\n${a.stack}` : String(a))).join(' ');
          if (watch.test(text)) window.__kal954.push({ level, t: Math.round(performance.now()), text: text.slice(0, 6000), stack: new Error().stack.slice(0, 3000) });
        } catch { /* ignore */ }
        original(...args);
      };
    }
    window.addEventListener('error', (event) => {
      window.__kal954.push({ level: 'uncaught', t: Math.round(performance.now()), text: String(event.message), stack: String(event.error?.stack || '').slice(0, 4000) });
    });
  });
  const sheet = await seedSheet('KAL954 probe', { pages: 4, size: [1224, 792] });
  await signIn(page, E2E_ACCOUNTS.owner);
  await page.getByText(sheet.name, { exact: true }).filter({ visible: true }).first().click();
  await page.getByRole('button', { name: 'Open file' }).click();
  const page1 = page.locator('.survey-pdfjs-page-div[data-page-number="1"]').filter({ visible: true }).first();
  await expect(page1.locator('canvas').first()).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(2000);

  const crashes = [];
  const checkCrash = async (step) => {
    progress.push(step);
    fs.mkdirSync('test-results', { recursive: true });
    fs.writeFileSync('test-results/kal954-progress.txt', progress.join('\n'));
    if (!(await page.getByText('Something went wrong').count())) return false;
    await page.screenshot({ path: `test-results/kal954-crash-${crashes.length}.png` }).catch(() => {});
    const summary = page.locator('summary', { hasText: 'Error details' });
    if (await summary.count()) await summary.first().click().catch(() => {});
    const details = await page.locator('details').allInnerTexts({ timeout: 3000 }).catch(() => []);
    const warningsNow = await page.evaluate(() => window.__kal954 || []).catch(() => []);
    fs.writeFileSync(`test-results/kal954-crash-${crashes.length}.json`, JSON.stringify({ step, details, warningsNow }, null, 2));
    const log = await page.evaluate(() => {
      try { return localStorage.getItem('survey.crashReports.v1'); } catch { return null; }
    }).catch(() => null);
    crashes.push({ step, details: details.join('\n').slice(0, 6000), crashLog: String(log || '').slice(0, 8000) });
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
    await railButton('Text').click().catch(() => {});
    await page.waitForTimeout(120);
    await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
    await page.waitForTimeout(200);
    await page.keyboard.type(`Cycle ${i} panel text`, { delay: 12 });
    const editing = await page.locator('[contenteditable="plaintext-only"]').count();
    await railButton('Annotations').click().catch(() => {});
    await page.waitForTimeout(100 + (i % 4) * 80);
    const panelOpen = await page.getByRole('region', { name: 'Annotations' }).count();
    if (await checkCrash(`cycle ${i}: Annotations while typing (editing=${editing}, panel=${panelOpen})`)) continue;
    if (i % 2 === 0) {
      await railButton('Comments').click().catch(() => {});
      await page.waitForTimeout(250);
      const pageComment = page.getByRole('button', { name: 'Page comment', exact: true }).filter({ visible: true });
      if (await pageComment.count()) await pageComment.first().click().catch(() => {});
      await page.waitForTimeout(250);
      if (await checkCrash(`cycle ${i}: Page comment`)) continue;
      await page.keyboard.press('Escape');
      await railButton('Annotations').click().catch(() => {});
      await page.waitForTimeout(300);
      if (await checkCrash(`cycle ${i}: back to Annotations`)) continue;
    }
    if (i % 3 === 1) {
      await page.keyboard.press('Escape');
      await railButton('Shapes').click().catch(() => {});
      const rect = page.getByRole('button', { name: 'Rectangle', exact: true });
      if (await rect.count()) await rect.first().click().catch(() => {});
      await page.mouse.move(box.x + box.width * (fx + 0.05), box.y + box.height * (fy + 0.05));
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * (fx + 0.12), box.y + box.height * (fy + 0.1), { steps: 6 });
      await page.mouse.up();
      await page.waitForTimeout(150);
      await railButton('Annotations').click().catch(() => {});
      await page.waitForTimeout(300);
      if (await checkCrash(`cycle ${i}: rectangle then Annotations`)) continue;
    }
    await page.keyboard.press('Escape');
    await page.waitForTimeout(120);
  }

  const warnings = await page.evaluate(() => window.__kal954 || []).catch(() => []);
  const bursts = await page.evaluate(() => {
    const c = window.__kal954Commits || [];
    const out = [];
    let start = 0;
    for (let k = 1; k <= c.length; k += 1) {
      if (k === c.length || c[k].t - c[k - 1].t > 30) {
        const len = k - start;
        if (len >= 6) {
          const tally = {};
          for (let m = start; m < k; m += 1) for (const name of (c[m].changed || [])) tally[name] = (tally[name] || 0) + 1;
          out.push({ at: Math.round(c[start].t), commits: len, ms: Math.round(c[k - 1].t - c[start].t), top: Object.entries(tally).sort((a, b) => b[1] - a[1]).slice(0, 12) });
        }
        start = k;
      }
    }
    return { total: c.length, bursts: out.sort((a, b) => b.commits - a.commits).slice(0, 15) };
  }).catch((e) => ({ error: String(e) }));
  console.log(`KAL954 bursts ${JSON.stringify(bursts)}`);
  fs.mkdirSync('test-results', { recursive: true });
  fs.writeFileSync(`test-results/kal954-signed-in-${process.env.E2E_SERVE || 'dev'}.json`, JSON.stringify({ crashes, warnings }, null, 2));
  console.log(`KAL954 serve=${process.env.E2E_SERVE || 'dev'} crashes=${crashes.length} warnings=${warnings.length}`);
});
