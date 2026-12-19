// Home's shared views (Nightly flag home-shared-views) with labels (home-tags):
// - #2399: while the Shared by me list is still loading, its count is a grey
//   placeholder, never a 0 that then turns into the real count;
// - #2394: picking a label shows every document with it, even when a shared
//   view was picked before, and only the label shows as picked.
import crypto from 'node:crypto';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { E2E_ACCOUNTS } from './accounts.mjs';
import { RUN, must } from './accountFixtures.mjs';
import { adminClient, expect, test } from './helpers.mjs';

const FLAGS = ['home-tags', 'home-shared-views'];
const LAYOUTS = [
  { name: 'desktop', use: { viewport: { width: 1400, height: 900 } }, phone: false },
  { name: 'phone', use: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, phone: true },
];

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

async function signIn(page, account, path) {
  await page.goto(path, { waitUntil: 'domcontentloaded' });
  const dialog = page.getByRole('dialog', { name: 'Welcome back' });
  await expect(dialog).toBeVisible({ timeout: 60_000 });
  await dialog.getByLabel('Email').fill(account.email);
  await dialog.getByLabel('Password').fill(account.password);
  await dialog.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(dialog).toBeHidden();
}

const visible = (locator) => locator.filter({ visible: true }).first();

for (const layout of LAYOUTS) {
  test.describe(`Home shared views and labels, ${layout.name}`, () => {
    test.use(layout.use);

    test('Shared by me shows a placeholder until its count is known, never 0 (#2399)', async ({ page }) => {
      test.setTimeout(180_000);
      const admin = adminClient();
      const ownerId = await userIdOf(admin, E2E_ACCOUNTS.owner);
      const editorId = await userIdOf(admin, E2E_ACCOUNTS.editor);
      const name = `SV shared ${layout.name} ${RUN}.pdf`;
      const docId = await addDoc(admin, ownerId, name);
      await must('share out', admin.from('document_collaborators').insert({ document_id: docId, user_id: editorId, role: 'viewer', status: 'active' }));
      // A new device: no saved Home extras, and the shared list held back.
      // KAL-907 round 3: the views and labels fold under Documents, shut by default.
      await page.addInitScript(() => { localStorage.setItem('kalvoe.home.docsNavOpen', '1'); });
      await page.addInitScript((flags) => {
        for (const f of flags) localStorage.setItem(`survey.flag.${f}`, '1');
        for (const key of Object.keys(localStorage)) if (key.startsWith('survey.home.extras.')) localStorage.removeItem(key);
      }, FLAGS);
      let release;
      const held = new Promise((resolve) => { release = resolve; });
      await page.route('**/rest/v1/rpc/my_shared_document_ids*', async (route) => { await held; await route.continue(); });
      try {
        await signIn(page, E2E_ACCOUNTS.owner, '/');
        await expect(visible(page.getByText(name, { exact: true }))).toBeVisible({ timeout: 45_000 });
        // KAL-926: the phone keeps the views in its Show menu, as the desktop
        // keeps them in the side list.
        if (layout.phone) await visible(page.locator('[data-home-show-button]')).tap();
        const view = layout.phone
          ? visible(page.locator('[role="menu"] [data-home-view="shared-by-me"]'))
          : visible(page.locator('[data-home-nav] button', { hasText: 'Shared by me' }));
        const pending = view.locator('[data-count-pending]');
        await expect(pending).toBeVisible();
        await expect(view).not.toContainText(/\d/);
        const box = await pending.boundingBox();
        expect(box.width).toBeGreaterThan(3);
        release();
        await expect(pending).toHaveCount(0, { timeout: 30_000 });
        await expect(view).toContainText(/[1-9]\d*/);
      } finally {
        release();
        await page.unroute('**/rest/v1/rpc/my_shared_document_ids*').catch(() => {});
        await admin.from('document_collaborators').delete().eq('document_id', docId);
        await admin.from('documents').delete().eq('id', docId);
      }
    });

    test('picking a label after a shared view shows every document with it (#2394)', async ({ page }) => {
      test.setTimeout(180_000);
      const admin = adminClient();
      const ownerId = await userIdOf(admin, E2E_ACCOUNTS.owner);
      const label = `batch-${layout.name}-${RUN}`.slice(0, 30);
      const names = [`SV label one ${layout.name} ${RUN}.pdf`, `SV label two ${layout.name} ${RUN}.pdf`];
      const ids = [];
      for (const n of names) ids.push(await addDoc(admin, ownerId, n));
      await must('labels', admin.from('document_tags').insert(ids.map((id) => ({ user_id: ownerId, document_id: id, tag: label }))));
      // KAL-907 round 3: the views and labels fold under Documents, shut by default.
      await page.addInitScript(() => { localStorage.setItem('kalvoe.home.docsNavOpen', '1'); });
      await page.addInitScript((flags) => { for (const f of flags) localStorage.setItem(`survey.flag.${f}`, '1'); }, FLAGS);
      // KAL-926: on the phone the views and labels head the Show menu (it
      // closes on a pick), on the desktop they are the side list.
      const showMenu = () => page.locator('[role="menu"]').filter({ has: page.locator('[data-home-view]') });
      // Tracked here, not read off the page: a menu that just closed stays
      // on screen for its exit motion, so "visible" can mean "closing".
      let showOpen = false;
      const openShow = async () => {
        if (showOpen) return;
        await expect(showMenu()).toBeHidden();
        await visible(page.locator('[data-home-show-button]')).tap();
        await expect(showMenu()).toBeVisible();
        showOpen = true;
      };
      const closeShow = async () => {
        if (showOpen) await visible(page.locator('[data-home-show-button]')).tap();
        showOpen = false;
        await expect(showMenu()).toBeHidden();
      };
      const button = (text) => (layout.phone
        ? showMenu().getByRole('menuitemradio').filter({ hasText: text })
        : visible(page.locator('[data-home-nav] button', { hasText: text })));
      const press = async (text) => {
        if (!layout.phone) return button(text).click();
        await openShow();
        await button(text).tap();
        // A pick closes the menu.
        showOpen = false;
        return expect(showMenu()).toBeHidden();
      };
      // The phone menu says picked with aria-checked, the side list with aria-current.
      const picked = async (text, on) => {
        if (layout.phone) {
          await openShow();
          await expect(button(text)).toHaveAttribute('aria-checked', on ? 'true' : 'false');
        } else if (on) await expect(button(text)).toHaveAttribute('aria-current', 'true');
        else await expect(button(text)).not.toHaveAttribute('aria-current', /.*/);
      };
      try {
        await signIn(page, E2E_ACCOUNTS.owner, '/');
        await expect(visible(page.getByText(names[0], { exact: true }))).toBeVisible({ timeout: 45_000 });
        // Shared with me holds neither (the owner made both).
        await press('Shared with me');
        await expect(page.getByText(names[0], { exact: true }).filter({ visible: true })).toHaveCount(0);
        // The label shows both, and is the one picked thing.
        await press(label);
        for (const n of names) await expect(visible(page.getByText(n, { exact: true }))).toBeVisible();
        await picked(label, true);
        for (const v of ['Shared with me', 'Shared by me']) await picked(v, false);
        if (layout.phone) await closeShow();
        // Picking it again clears it: back on All, nothing filters.
        await press(label);
        await picked(label, false);
        await picked('All files', true);
        if (layout.phone) await closeShow();
        for (const n of names) await expect(visible(page.getByText(n, { exact: true }))).toBeVisible();
      } finally {
        await admin.from('document_tags').delete().in('document_id', ids);
        await admin.from('documents').delete().in('id', ids);
      }
    });
  });
}
