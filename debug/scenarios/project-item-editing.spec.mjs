import { test, expect } from '@playwright/test';
import { expectSurveyGold, useSurveyReleaseDefaults } from './surveyReleaseLook.mjs';

test.use({ hasTouch: true });

// Use the real panel, paging and save handlers with an isolated local client.
async function openPanel(page, kind, phone, select) {
  await useSurveyReleaseDefaults(page);
  await page.setViewportSize(phone ? { width: 390, height: 844 } : { width: 1440, height: 900 });
  await page.route('**/src/projectItems/projectItemsData.js*', async route => {
    const response = await route.fetch();
    const source = await response.text();
    const stub = 'const defaultClient = { from: (...args) => window.itemClient.from(...args) }, isSupabaseAvailable = () => true;';
    const body = source.replace(/import \{ supabase as defaultClient, isSupabaseAvailable \} from [^;]+;/, stub);
    expect(body).toContain(stub);
    await route.fulfill({ response, body });
  });
  await page.addInitScript(() => localStorage.setItem('survey.flag.item-assign-email', '0'));
  await page.route('**/src/projectPhotos/projectPhotosData.js*', route => route.fulfill({
    contentType: 'text/javascript',
    body: `import React from '/@id/react';
      export const downloadPhotoBlob = () => {};
      export function useProjectPhotos() {
        const [links, setLinks] = React.useState([]);
        const [photos, setPhotos] = React.useState([{ id: 'p1', path: '1', caption: 'Lobby', marked_path: 'm1' }]);
        window.dropGalleryPhoto = () => setPhotos([]);
        const urls = new Map([['1','/favicon.ico'], ['m1','/favicon.ico']]);
        return { live: true, photos, urls, links, add: async file => {window.uploaded = file.name; return {}},
          link: async (ids, item) => {
            if (!window.triedPhoto) { window.triedPhoto = true; return {error:'Offline'}; }
            window.linked = ids; setLinks(ids.map(photo_id=>({photo_id,item_id:item}))); return {}; },
          unlink: async () => {setLinks([]);return {};}, clearMarkup: async () => { window.reverted = true; return {}; } };
      }`,
  }));
  await page.goto('/?hubPreview=1&workflowE2E=1&signedIn=1');
  await page.locator('.survey-hub').first().waitFor();
  await expectSurveyGold(page);
  await page.evaluate(async ({ kind, phone, select }) => {
    const project = { id: '00000000-0000-0000-0000-000000000001', name: 'Fixture' };
    const item = { id: 'one', project_id: project.id, title: 'Entry', description: 'Original', kind, number: 1, status: 'open', tags: [], links: [] };
    window.writes = [];
    let fail = true;
    let failList = false;
    window.itemClient = { from(table) {
      let patch;
      return {
        select() { return this; }, eq() { return this; }, order() { return this; },
        limit() { return { data: [] }; },
        range(start) {
          if (table === 'project_items' && failList) return { error: { message: 'offline' } };
          if (table === 'project_items') return { data: start ? [] : select ? [item, { ...item, id: "two", title: "Window", number: 2 }] : [item] };
          if (fail) { fail = false; return { error: { message: 'offline' } }; }
          return { data: start ? [] : [{ id: 'first', author_id: 'other', body: 'Previous' }] };
        },
        update(change) { window.writes.push(change); patch = change; return this; },
        insert(change) { patch = change; return this; },
        single() {
          if (table === 'project_items') return { data: Object.assign(item, patch) };
          return new Promise(resolve => { window.finishSend = () => resolve({ data: { id: 'posted', ...patch } }); });
        },
      };
    } };
    window.setOffline = (value) => { failList = value; document.dispatchEvent(new Event("visibilitychange")); };
    const [{ default: Panel }, { default: { createElement } }, { default: { createRoot } }] = await Promise.all([
      import('/src/projectItems/ProjectItemsPanel.jsx'),
      import('/@id/react'), import('/@id/react-dom/client'),
    ]);
    const host = document.body.appendChild(document.createElement('div'));
    host.className = 'survey-hub';
    host.style.cssText = 'position:fixed;inset:0;z-index:100;background:var(--surface-1)';
    createRoot(host).render(createElement(Panel, { project, phone, kind, role: 'owner', user: { id: 'self' },
      documents: [{ id: '00000000-0000-4000-8000-000000000013', name: 'Lobby plan' }],
      members: [{ id: '00000000-0000-4000-8000-000000000012', name: 'Casey' }], photosOn: true, openItemId: select ? null : item.id }));
  }, { kind, phone, select });
}

for (const phone of [false, true]) for (const kind of ['issue', 'task']) {
  test(`${kind} clearing search keeps hidden rows unselected on ${phone ? 'phone' : 'desktop'}`, async ({ page }) => {
    await openPanel(page, kind, phone, true);
    const panel = page.locator('[data-project-items]');
    await expect(panel.locator('[data-item-row]')).toHaveCount(2);
    await panel.getByRole('button', { name: 'Select', exact: true }).click({ timeout: 3000 });
    const bulk = panel.locator('[data-item-bulk]');
    const all = bulk.getByRole('checkbox', { name: 'Select all' });
    if (phone) await all.tap();
    else await all.click();
    await expect(bulk).toContainText('2 selected');
    await panel.getByTestId('item-search').fill('Window');
    await expect(bulk).toContainText('1 selected');
    await panel.getByTestId('item-search').fill('');
    await expect(panel.locator('[data-item-row]')).toHaveCount(2);
    await expect(bulk).toContainText('1 selected');
    await expect(panel.locator('[data-item-row="one"]')).not.toHaveClass(/is-selected/);
    await expect(panel.locator('[data-item-row="two"]')).toHaveClass(/is-selected/);
    await expect(all).toHaveAttribute('aria-checked', 'mixed');
    await all.press('Space');
    await expect(bulk).toContainText('2 selected');
    await all.press('Enter');
    await expect(bulk).toContainText('0 selected');
  });

  test(`${kind} cancel, save, retry and comment drafts on ${phone ? 'phone' : 'desktop'}`, async ({ page }) => {
    await openPanel(page, kind, phone, false);
    const detail = page.locator('[data-item-detail="one"]');
    await expect(detail).toBeVisible();
    await expect(detail.getByRole('alert')).toContainText('Could not load comments');
    await detail.getByRole('button', { name: 'Retry' }).click();
    await expect(detail.getByText('Previous')).toBeVisible();
    for (const [field, value] of [['title', 'Entry'], ['description', 'Original']]) {
      const editor = detail.getByTestId('item-' + field);
      if (field === 'description') {
        await editor.clear();
        await expect(editor).toHaveAttribute('placeholder', 'Add a description');
      }
      await editor.fill('Canceled');
      await editor.press('Escape');
      await expect(editor).toHaveValue(value);
    }
    expect(await page.evaluate(() => window.writes)).toEqual([]);
    const title = detail.getByTestId('item-title');
    await title.fill('Edited');
    await title.press('Enter');
    await expect.poll(() => page.evaluate(() => window.writes)).toEqual([{ title: 'Edited' }]);
    const draft = detail.getByTestId('item-comment-input');
    await draft.fill('First draft');
    await detail.getByTestId('item-comment-send').click();
    await draft.fill('Second draft');
    await page.evaluate(() => window.finishSend());
    await expect(detail.getByText('First draft')).toBeVisible();
    await expect(draft).toHaveValue('Second draft');
    await page.evaluate(() => window.setOffline(true));
    const error = page.locator('[data-project-items] [role="alert"]');
    await expect(error).toContainText('Showing the last loaded list');
    await expect(title).toHaveValue('Edited');
    await page.evaluate(() => window.setOffline(false));
    await expect(error).toHaveCount(0);
    await expect(draft).toHaveValue('Second draft');
  });
}

for (const phone of [false, true]) for (const kind of ['issue', 'task']) {
  test(`${kind} labels, dates, members, documents and photos on ${phone ? 'phone' : 'desktop'}`, async ({ page }) => {
    await openPanel(page, kind, phone, false);
    const panel = page.locator('[data-item-detail="one"]');
    const tags = panel.getByLabel('Add labels');
    await expect(tags).toHaveAttribute('placeholder', 'Separate labels with commas');
    await tags.fill('Entry, lobby, entry');
    await tags.press('Enter');
    await expect(tags).toHaveAttribute('placeholder', 'Add label');
    await expect(panel.getByLabel('Remove label Entry')).toHaveCount(1);
    await panel.getByLabel('Remove label lobby').click();
    await expect(panel.getByLabel('Remove label lobby')).toHaveCount(0);
    await panel.getByTestId('item-due').fill('2027-01-10');
    await panel.getByLabel('Clear due date').click();
    await expect(panel.getByTestId('item-due')).toHaveValue('');
    async function choose(testId, label) {
      const field = panel.getByTestId(testId);
      if (await field.evaluate(el => el.tagName === 'SELECT')) await field.selectOption({ label });
      else {
        await field.locator('button').first().click();
        await page.getByText(label, { exact: true }).filter({visible:true}).last().click();
      }
    }
    await choose('item-assignee-select', 'Casey');
    await expect.poll(() => page.evaluate(() => window.writes.at(-1).assignee_id)).toBe('00000000-0000-4000-8000-000000000012');
    await choose('item-assignee-select', 'Unassigned');
    await expect.poll(() => page.evaluate(() => window.writes.at(-1).assignee_id)).toBeNull();
    await choose('item-link-select', 'Lobby plan');
    await panel.getByLabel('Unlink Lobby plan').click();
    await expect(panel.getByLabel('Unlink Lobby plan')).toHaveCount(0);
    const add = panel.locator('[data-item-photo-add]');
    await add.click();
    const menu = page.locator('[data-item-photo-menu]');
    const rect = await menu.boundingBox();
    expect(rect.y + rect.height).toBeLessThanOrEqual(page.viewportSize().height);
    await menu.getByRole('menuitem',{name:'Browse project photos'}).click();
    const attach = page.locator('[data-photo-gallery-add]');
    await expect(attach).toBeDisabled();
    await page.locator('[data-photo-gallery-tile="p1"]').click();
    await attach.click();
    await expect(page.getByRole('alert').filter({hasText:'Could not attach photos'})).toContainText('Offline');
    await expect(page.getByRole('button', {name: 'Photo 1 of 1: Lobby'})).toHaveAttribute('aria-pressed','true');
    await attach.click();
    await expect.poll(() => page.evaluate(() => window.linked)).toEqual(['p1']);
    await panel.getByLabel('Open photo').click();
    await page.locator('[data-photo-original]').click();
    await expect.poll(() => page.evaluate(() => window.reverted)).toBe(true);
    await page.keyboard.press('Escape');
    await panel.getByLabel('Remove photo from this item').click();
    await expect(panel.getByLabel('Remove photo from this item')).toHaveCount(0);
    await add.click();
    const chooser = page.waitForEvent('filechooser');
    await menu.getByRole('menuitem',{name:'Upload photo'}).click();
    await (await chooser).setFiles({name:'lobby.png',mimeType:'image/png',buffer:Buffer.from('fixture')});
    await expect.poll(() => page.evaluate(() => window.uploaded)).toBe('lobby.png');
    await add.click();
    await menu.getByRole('menuitem',{name:'Browse project photos'}).click();
    await page.locator('[data-photo-gallery-tile="p1"]').click();
    await page.evaluate(() => window.dropGalleryPhoto());
    await expect(attach).toBeDisabled();
    await page.getByRole('dialog').getByText('Cancel', {exact:true}).click();
    await panel.getByLabel('Close details').click();
    await expect(panel).toHaveCount(0);
    await page.getByTestId('item-list-menu').click();
    await page.getByRole('menuitem', { name: /Show archived/ }).click();
    await page.locator('.item-archived-back').click();
    await expect(page.locator('[data-item-row="one"]')).toBeVisible();
    await page.evaluate(async () => {
      const [{ ProjectItemsTabs }, { default: { createElement } }, { default: { createRoot } }] = await Promise.all([
        import('/src/projectItems/ProjectItemsPanel.jsx'), import('/@id/react'), import('/@id/react-dom/client'),
      ]);
      const host = document.body.appendChild(document.createElement('div'));
      host.style.cssText = 'position:fixed;inset:0;z-index:110;background:var(--surface-1)';
      const root = createRoot(host);
      function show(value) {
        root.render(createElement(ProjectItemsTabs, {value, walkthru: true, onChange: show}));
      }
      show('files');
    });
    const walks = page.locator('[data-project-items-tabs]').getByRole('tab', { name: 'Walkthru' });
    await walks.click();
    await expect(walks).toHaveAttribute('aria-selected','true');
  });
}
