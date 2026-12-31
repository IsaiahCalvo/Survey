// Home labels (Nightly flag home-tags), before they leave Nightly:
// - #2395: a label added offline is kept, said, and saved once back online;
// - #2396: the label popover opens and fades out like a menu, and hands
//   focus back to the Labels cell that opened it;
// - #2397: a picked label chip presses to the darker gold, never a fill that
//   matches its words;
// - #2398: the Labels list folds with motion; on a phone's first visit the
//   cards wait for the labels instead of growing when they arrive;
// - #2400: finger-size targets in the phone popover;
// - #2416 and the 2404 follow-up: while Shared by me and the labels load,
//   grey placeholders show (list rows, the file count, the Labels list),
//   never a blank list, "0 files" or "No labels yet".
import crypto from 'node:crypto';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { E2E_ACCOUNTS } from './accounts.mjs';
import { RUN, must } from './accountFixtures.mjs';
import { adminClient, expect, test } from './helpers.mjs';

const FLAGS = ['home-tags', 'home-shared-views'];

async function userIdOf(admin, account) {
  const { data } = await admin.auth.admin.listUsers({ perPage: 1000 });
  return data.users.find((u) => u.email === account.email).id;
}

async function addDoc(admin, ownerId, name) {
  const id = crypto.randomUUID();
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  pdf.addPage([612, 792]).drawText(name, { x: 72, y: 700, size: 20, font });
  const bytes = Buffer.from(await pdf.save());
  await must('upload', admin.storage.from('documents').upload(`${ownerId}/${id}.pdf`, new Blob([bytes], { type: 'application/pdf' }), { contentType: 'application/pdf' }));
  await must('row', admin.from('documents').insert({
    id, user_id: ownerId, project_id: null, name, file_path: `${ownerId}/${id}.pdf`, file_size: bytes.length, page_count: 1,
  }));
  return id;
}

async function signIn(page, account) {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const dialog = page.getByRole('dialog', { name: 'Welcome back' });
  await expect(dialog).toBeVisible({ timeout: 60_000 });
  await dialog.getByLabel('Email').fill(account.email);
  await dialog.getByLabel('Password').fill(account.password);
  await dialog.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(dialog).toBeHidden();
}

const visible = (locator) => locator.filter({ visible: true }).first();

test.describe('Home labels, desktop', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('offline label is kept and saved later; popover motion and focus; pressed chip; Labels fold (#2395-#2398)', async ({ page, context }) => {
    test.setTimeout(240_000);
    const admin = adminClient();
    const ownerId = await userIdOf(admin, E2E_ACCOUNTS.owner);
    const name = `HLP desk ${RUN}.pdf`;
    const docId = await addDoc(admin, ownerId, name);
    const label = `offline-${RUN}`.slice(0, 30);
    // KAL-907 round 3: the views and labels fold under Documents, shut by default.
    await page.addInitScript(() => { localStorage.setItem('kalvoe.home.docsNavOpen', '1'); });
    await page.addInitScript((flags) => { for (const f of flags) localStorage.setItem(`survey.flag.${f}`, '1'); }, FLAGS);
    try {
      await signIn(page, E2E_ACCOUNTS.owner);
      const row = visible(page.locator('.documents-ledger-row', { hasText: name }));
      await expect(row).toBeVisible({ timeout: 45_000 });
      const cell = row.locator('[data-home-tag-cell]');
      const popover = page.locator('[data-home-tag-popover]');

      // #2396: open (it slides in), Escape (it fades out), focus back on the cell.
      await row.hover();
      await cell.click();
      await expect(popover).toBeVisible();
      expect(await popover.evaluate((el) => getComputedStyle(el).animationName)).toBe('sv-menu-in');
      // The fade lasts 80ms, so the page itself notes it: a slow machine that
      // asks from outside finds the popover already gone.
      await page.evaluate(() => {
        window.sawLabelsFade = false;
        new MutationObserver(() => {
          if (document.querySelector('[data-home-tag-popover][data-motion-state="closing"]')) window.sawLabelsFade = true;
        }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-motion-state'] });
      });
      await page.keyboard.press('Escape');
      await expect(popover).toHaveCount(0);
      expect(await page.evaluate(() => window.sawLabelsFade)).toBe(true);
      await expect(cell).toBeFocused();
      // By keyboard too: Enter on the focused cell, Escape, focus back.
      await page.keyboard.press('Enter');
      await expect(popover).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(popover).toHaveCount(0);
      await expect(cell).toBeFocused();

      // #2395: offline, a new label is kept and said; back online it is saved.
      await context.setOffline(true);
      await cell.click();
      await popover.getByLabel('New labels').fill(label);
      await popover.getByLabel('New labels').press('Enter');
      await expect(popover.getByRole('button', { name: label, exact: true })).toHaveAttribute('aria-pressed', 'true');
      await expect(visible(page.getByText(/kept on this device and syncs when you are back online/))).toBeVisible();

      // #2397: the picked chip presses to accent-press with its words readable.
      const chip = popover.getByRole('button', { name: label, exact: true });
      const box = await chip.boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      const pressed = await chip.evaluate((el) => {
        // --accent-press as this look paints it (gold under the suite look).
        const probe = document.createElement('span');
        probe.style.backgroundColor = 'var(--accent-press)';
        el.parentElement.appendChild(probe);
        const want = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return { bg: getComputedStyle(el).backgroundColor, ink: getComputedStyle(el).color, want };
      });
      expect(pressed.want).not.toBe('rgba(0, 0, 0, 0)');
      expect(pressed.bg).toBe(pressed.want);
      expect(pressed.ink).not.toBe(pressed.bg);
      await page.mouse.move(box.x + box.width / 2, box.y - 40);
      await page.mouse.up();
      await expect(chip).toHaveAttribute('aria-pressed', 'true');

      await page.keyboard.press('Escape');
      await expect(popover).toHaveCount(0);
      await expect(row.locator('.home-tag-chip', { hasText: label })).toBeVisible();
      const saved = async () => (await admin.from('document_tags').select('tag').eq('user_id', ownerId).eq('document_id', docId)).data?.map((r) => r.tag) || [];
      expect(await saved()).toEqual([]);
      await context.setOffline(false);
      await expect.poll(saved, { timeout: 30_000 }).toEqual([label]);
      await page.reload();
      await expect(visible(page.locator('.documents-ledger-row', { hasText: name })).locator('.home-tag-chip', { hasText: label })).toBeVisible({ timeout: 45_000 });

      // #2398: the Labels list folds with --motion-collapse, not in one frame.
      const group = visible(page.locator('[data-home-nav] .home-nav-group'));
      const tagItem = visible(page.locator('[data-home-nav] .home-nav-item.is-tag', { hasText: label }));
      await expect(tagItem).toBeVisible();
      const folding = visible(page.locator('[data-home-nav] .expander'));
      await expect(folding).toHaveAttribute('data-open', /.*/);
      const fold = await folding.evaluate((el) => {
        const cs = getComputedStyle(el);
        return { property: cs.transitionProperty, duration: cs.transitionDuration };
      });
      expect(fold.property).toContain('grid-template-rows');
      expect(fold.duration).toMatch(/0\.3s/);
      await group.click();
      await expect(group).toHaveAttribute('aria-expanded', 'false');
      await expect(page.locator('[data-home-nav] .home-nav-item.is-tag', { hasText: label })).toHaveCount(0, { timeout: 2_000 });
      await group.click();
      await expect(tagItem).toBeVisible();
    } finally {
      await context.setOffline(false).catch(() => {});
      await admin.from('document_tags').delete().eq('document_id', docId);
      await admin.from('documents').delete().eq('id', docId);
    }
  });
});

test.describe('Home labels, loading', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('while Shared by me and the labels load: placeholder rows, count and labels, never "0 files" or "No labels yet" (#2416)', async ({ page }) => {
    test.setTimeout(180_000);
    const admin = adminClient();
    const ownerId = await userIdOf(admin, E2E_ACCOUNTS.owner);
    const editorId = await userIdOf(admin, E2E_ACCOUNTS.editor);
    const name = `HLP load ${RUN}.pdf`;
    const docId = await addDoc(admin, ownerId, name);
    const label = `load-${RUN}`.slice(0, 30);
    await must('share out', admin.from('document_collaborators').insert({ document_id: docId, user_id: editorId, role: 'viewer', status: 'active' }));
    await must('label', admin.from('document_tags').insert({ user_id: ownerId, document_id: docId, tag: label }));
    // A new device, with the shared list and the labels held back.
    // KAL-907 round 3: the views and labels fold under Documents, shut by default.
    await page.addInitScript(() => { localStorage.setItem('kalvoe.home.docsNavOpen', '1'); });
    await page.addInitScript((flags) => {
      for (const f of flags) localStorage.setItem(`survey.flag.${f}`, '1');
      for (const key of Object.keys(localStorage)) if (key.startsWith('survey.home.extras.')) localStorage.removeItem(key);
    }, FLAGS);
    let releaseShared;
    let releaseTags;
    const heldShared = new Promise((resolve) => { releaseShared = resolve; });
    const heldTags = new Promise((resolve) => { releaseTags = resolve; });
    await page.route('**/rest/v1/rpc/my_shared_document_ids*', async (route) => { await heldShared; await route.continue().catch(() => {}); });
    await page.route('**/rest/v1/document_tags*', async (route) => { if (route.request().method() === 'GET') await heldTags; await route.continue().catch(() => {}); });
    try {
      await signIn(page, E2E_ACCOUNTS.owner);
      const nav = visible(page.locator('[data-home-nav]'));
      await expect(nav).toBeVisible({ timeout: 45_000 });
      // The Labels list: grey rows, not "No labels yet".
      await expect(nav.locator('[data-home-nav-tags-pending]')).toBeVisible();
      await expect(nav.getByText('No labels yet')).toHaveCount(0);
      // The first-load rail (HubLoading) draws the same grey rows, then the
      // loaded rail takes its place; a box read in that swap is null. Read
      // it again until a row is on screen.
      let pendingRowHeight = 0;
      await expect.poll(async () => {
        pendingRowHeight = (await nav.locator('.home-nav-item.is-pending').first().boundingBox())?.height || 0;
        return pendingRowHeight;
      }).toBeGreaterThan(0);
      // Shared by me picked before its list loads: placeholder rows and a
      // grey count, never a blank list or "0 files".
      await nav.getByRole('button', { name: /Shared by me/ }).click();
      await expect(visible(page.locator('[data-skeleton="true"]', { hasText: 'Loading shared files' }))).toBeVisible();
      await expect(page.getByText(/No documents|Nothing has been shared/)).toHaveCount(0);
      const count = visible(page.locator('.documents-file-count'));
      await expect(count.locator('[data-count-pending]')).toBeVisible();
      await expect(count).not.toContainText(/\d/);

      releaseTags();
      await expect(nav.locator('[data-home-nav-tags-pending]')).toHaveCount(0, { timeout: 30_000 });
      await expect(nav.locator('.home-nav-item.is-tag', { hasText: label })).toBeVisible();
      // A grey row is a real row's height, so the list below never drops.
      expect(Math.abs((await nav.locator('.home-nav-item.is-tag', { hasText: label }).boundingBox()).height - pendingRowHeight)).toBeLessThan(0.5);
      releaseShared();
      await expect(visible(page.getByText(name, { exact: true }))).toBeVisible({ timeout: 30_000 });
      await expect(page.locator('[data-skeleton="true"]', { hasText: 'Loading shared files' })).toHaveCount(0);
      await expect(count).toContainText(/[1-9]\d* files?/);
    } finally {
      releaseShared();
      releaseTags();
      await page.unroute('**/rest/v1/rpc/my_shared_document_ids*').catch(() => {});
      await page.unroute('**/rest/v1/document_tags*').catch(() => {});
      await admin.from('document_tags').delete().eq('document_id', docId);
      await admin.from('document_collaborators').delete().eq('document_id', docId);
      await admin.from('documents').delete().eq('id', docId);
    }
  });
});

test.describe('Home labels, phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('first visit: cards wait for the labels and keep their size; popover targets are 44px (#2398, #2400)', async ({ page }) => {
    test.setTimeout(180_000);
    const admin = adminClient();
    const ownerId = await userIdOf(admin, E2E_ACCOUNTS.owner);
    const name = `HLP phone ${RUN}.pdf`;
    const docId = await addDoc(admin, ownerId, name);
    const label = `phone-${RUN}`.slice(0, 30);
    await must('label', admin.from('document_tags').insert({ user_id: ownerId, document_id: docId, tag: label }));
    // KAL-907 round 3: the views and labels fold under Documents, shut by default.
    await page.addInitScript(() => { localStorage.setItem('kalvoe.home.docsNavOpen', '1'); });
    await page.addInitScript((flags) => {
      for (const f of flags) localStorage.setItem(`survey.flag.${f}`, '1');
      for (const key of Object.keys(localStorage)) if (key.startsWith('survey.home.extras.')) localStorage.removeItem(key);
    }, FLAGS);
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    await page.route('**/rest/v1/document_tags*', async (route) => { if (route.request().method() === 'GET') await held; await route.continue(); });
    try {
      await signIn(page, E2E_ACCOUNTS.owner);
      // While the labels are out: loading rows, no cards to grow.
      await expect(visible(page.getByRole('status', { name: 'Loading labels…' }).or(page.locator('.sk-root')))).toBeVisible({ timeout: 45_000 });
      await expect(page.locator('.mobile-doc-card', { hasText: name }).filter({ visible: true })).toHaveCount(0);
      release();
      const card = visible(page.locator('.mobile-doc-card', { hasText: name }));
      await expect(card).toBeVisible({ timeout: 30_000 });
      await expect(card.locator('.home-tag-chip', { hasText: label })).toBeVisible();
      const h1 = (await card.boundingBox()).height;
      await page.waitForTimeout(1_000);
      expect((await card.boundingBox()).height).toBe(h1);

      // #2400: the popover's targets are finger size.
      await card.getByRole('button', { name: 'More' }).tap();
      await visible(page.getByRole('menuitem', { name: /labels?…/ })).tap();
      const popover = page.locator('[data-home-tag-popover]');
      await expect(popover).toBeVisible();
      // Measured once the popover's open motion has ended (it slides in).
      await popover.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
      const size = async (locator) => locator.evaluate((el) => { const r = el.getBoundingClientRect(); return { w: Math.round(r.width * 100) / 100, h: Math.round(r.height * 100) / 100 }; });
      expect((await size(popover.getByRole('button', { name: 'Add labels' }))).h).toBeGreaterThanOrEqual(44);
      expect((await size(popover.getByRole('button', { name: 'Add labels' }))).w).toBeGreaterThanOrEqual(44);
      expect((await size(popover.getByLabel('New labels'))).h).toBeGreaterThanOrEqual(40);
      expect((await size(popover.getByRole('button', { name: label, exact: true }))).h).toBeGreaterThanOrEqual(44);
    } finally {
      release();
      await page.unroute('**/rest/v1/document_tags*').catch(() => {});
      await admin.from('document_tags').delete().eq('document_id', docId);
      await admin.from('documents').delete().eq('id', docId);
    }
  });
});
