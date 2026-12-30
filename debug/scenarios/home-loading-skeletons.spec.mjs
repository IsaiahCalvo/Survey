import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page, baseURL }) => {
  await page.route(url => url.origin !== new URL(baseURL).origin, route => route.abort());
  await page.routeWebSocket(url => url.host !== new URL(baseURL).host, socket => socket.close());
});

const closeTo = (actual, expected, tolerance = 0.75, label = 'geometry') => {
  expect(Math.abs(actual - expected), `${label}: ${actual} vs ${expected}`).toBeLessThanOrEqual(tolerance);
};

const openHub = async (page, tab, loading = false, mobile = false) => {
  const query = new URLSearchParams({ hubPreview: '1', tab });
  if (mobile) {
    query.set('mobileNav', 'tabs');
    query.set('nativeShell', 'expo');
  }
  if (loading) query.set('hubLoading', tab);
  await page.goto(`/?${query}`);
  await page.locator('.survey-hub').waitFor();
};

const box = async (locator) => locator.evaluate((element) => {
  const rect = element.getBoundingClientRect();
  return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
});

// Owner 2026-10-20 (Drawboard study; supersedes the 2026-10-04 quiet line):
// the list area shows skeleton rows shaped like the real tab, and neither the
// header nor the card/pane frames move when the data lands.
test('first load keeps the desktop Home header still and shows tab-shaped skeletons', async ({ page }) => {
  // Compare the same set of controls on both visits, even if the first
  // flag refresh arrives between them. The register adds Export list.
  await page.addInitScript(() => localStorage.setItem('survey.flag.sheet-register', '1'));
  for (const viewport of [{ width: 1440, height: 900 }, { width: 820, height: 1180 }, { width: 744, height: 1133 }]) {
    await page.setViewportSize(viewport);
    for (const tab of ['documents', 'projects', 'templates']) {
      await openHub(page, tab);
      await page.evaluate(() => document.fonts.ready);
      const real = await box(page.locator('.actions'));
      await openHub(page, tab, true);
      await page.locator('.hub-loading-region [data-skeleton]').waitFor();
      await page.evaluate(() => document.fonts.ready);
      const loading = await box(page.locator('.actions'));
      for (const dimension of ['x', 'y', 'width', 'height']) {
        closeTo(loading[dimension], real[dimension], 0.75, `${tab}.actions.${dimension}`);
      }
      await expect(page.locator('.hub-loading-region [data-skeleton]')).toHaveAttribute('role', 'status');
      await expect(page.locator('.hub-loading-region .sk-visually-hidden')).toHaveText(new RegExp(`^Loading ${tab}…$`));
      // The skeleton panes fill the list area with the real 8px gutters.
      const region = await box(page.locator('.hub-loading-region'));
      const skCards = await page.locator('.hub-loading-region .sk-card').evaluateAll((els) => els
        .map((el) => el.getBoundingClientRect()).map((r) => ({ x: r.x, right: r.right })));
      expect(skCards.length, `${tab} panes`).toBeGreaterThan(0);
      closeTo(skCards[0].x, region.x + 8, 1, `${tab}@${viewport.width}.first-pane.x`);
      closeTo(skCards.at(-1).right, region.x + region.width - 8, 1, `${tab}@${viewport.width}.last-pane.right`);
    }
  }
});

test('first load keeps the mobile Home header still', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });

  const selectors = {
    documents: { row: '.mobile-doc-card' },
    projects: { row: '.projects-mobile-folder-row.drill.reorderable' },
    templates: { row: '.templates-mobile-row.reorderable' },
  };

  for (const [tab, selector] of Object.entries(selectors)) {
    await openHub(page, tab, false, true);
    await page.locator(selector.row).first().waitFor();
    const real = {
      actions: await box(page.locator('.actions')),
      select: await box(page.locator('.mobile-header-select-row')),
    };

    await openHub(page, tab, true, true);
    await page.locator('.hub-loading-region').waitFor();
    const skeleton = {
      actions: await box(page.locator('.actions')),
      select: await box(page.locator('.mobile-header-select-row')),
    };

    for (const area of Object.keys(real)) {
      for (const dimension of ['x', 'y', 'width', 'height']) {
        closeTo(skeleton[area][dimension], real[area][dimension], 0.75, `${tab}.${area}.${dimension}`);
      }
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  }
});

test('mobile account menu consumes the first outside document tap', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openHub(page, 'documents', false, true);

  const firstDocument = page.locator('.mobile-doc-card').first();
  await firstDocument.waitFor();
  await page.getByRole('button', { name: 'Open account menu' }).click();
  await expect(page.getByRole('menu', { name: 'Account menu' })).toBeVisible();

  await page.locator('.profile-menu-scrim').click({ position: { x: 40, y: 300 } });
  await expect(page.getByRole('menu', { name: 'Account menu' })).toHaveCount(0);
  await expect(page).toHaveURL(/hubPreview=1/);
  await expect(firstDocument).toBeVisible();

  await firstDocument.click();
  await expect(page).toHaveURL(/testPdf=/);
});

test('focused mobile search consumes the first outside document tap', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openHub(page, 'documents', false, true);

  const search = page.getByRole('textbox', { name: 'Search documents', exact: true });
  const firstDocument = page.locator('.mobile-doc-card').first();
  await search.focus();
  await expect(search).toBeFocused();

  await firstDocument.click();
  await expect(search).not.toBeFocused();
  await expect(page).toHaveURL(/hubPreview=1/);
  await expect(firstDocument).toBeVisible();

  await firstDocument.click();
  await expect(page).toHaveURL(/testPdf=/);
});

// docs/DISMISS-RULES.md R1. Unlike typing or a blocking scrim, a More menu
// dismisses and activates the uncovered row on the same press.
test('mobile document More menu dismisses and passes through the first outside document tap', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openHub(page, 'documents', false, true);

  const rows = page.locator('.mobile-doc-card');
  const target = rows.nth(1);
  await rows.first().getByLabel('More', { exact: true }).click();
  await expect(page.locator('body > [role="menu"]')).toBeVisible();

  // The menu covers the row center but leaves its right side exposed.
  const { width, height } = await box(target);
  await target.click({ position: { x: width * 0.75, y: height / 2 } });
  await expect(page.locator('body > [role="menu"]')).toHaveCount(0);
  await expect(page).toHaveURL(/testPdf=/);
});

test('mobile project More menu dismisses and passes through the first outside project tap', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openHub(page, 'projects', false, true);

  const rows = page.locator('.projects-mobile-folder-row.drill.reorderable');
  const initialCount = await rows.count();
  const target = rows.first();
  await rows.last().getByLabel('More', { exact: true }).click();
  await expect(page.locator('body > [role="menu"]')).toBeVisible();

  expect(initialCount).toBeGreaterThan(1);
  await expect(target).toBeVisible();
  await target.click();
  await expect(page.locator('body > [role="menu"]')).toHaveCount(0);
  await expect(rows).toHaveCount(0);
});

test('mobile template More menu dismisses and passes through the first outside template tap', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openHub(page, 'templates', false, true);

  const rows = page.locator('.templates-mobile-row.reorderable');
  const initialCount = await rows.count();
  const target = rows.first();
  await rows.last().getByLabel('More', { exact: true }).click();
  await expect(page.locator('body > [role="menu"]')).toBeVisible();

  expect(initialCount).toBeGreaterThan(1);
  await expect(target).toBeVisible();
  await target.click();
  await expect(page.locator('body > [role="menu"]')).toHaveCount(0);
  await expect(rows).toHaveCount(0);
  await expect(page.locator('.templates-mobile-detail')).toBeVisible();
});

test('mobile Add category remains actionable while template search is focused', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openHub(page, 'templates', false, true);

  await page.locator('.templates-mobile-row.reorderable').first().click();
  await expect(page.locator('.templates-mobile-detail')).toBeVisible();

  const search = page.locator('input[placeholder="Search template..."]').first();
  const categories = page.locator('.templates-mobile-categories-section .templates-mobile-category-row');
  const initialCount = await categories.count();

  await search.fill('no matching category');
  await expect(search).toBeFocused();
  await expect(categories).toHaveCount(0);

  await page.locator('.templates-mobile-categories-section').getByRole('button', { name: 'Add category' }).click();

  await expect(search).toHaveValue('');
  await expect(categories).toHaveCount(initialCount + 1);
  const createdName = categories.last().locator('input');
  await expect(createdName).toHaveValue('Category 1');
  await expect(createdName).toBeFocused();
});

test('mobile Add category seeds the first module in an empty template', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?hubPreview=1&tab=templates&mobileNav=tabs&nativeShell=expo&workflowE2E=1');
  await page.locator('.templates-mobile-row.reorderable').first().waitFor();

  const templates = page.locator('.templates-mobile-row.reorderable');
  const initialTemplateCount = await templates.count();
  await page.getByRole('button', { name: 'New template' }).first().click();
  // New template now opens its own editor immediately.
  await expect(page.locator('.templates-mobile-detail')).toBeVisible();
  await expect(page.locator('.templates-mobile-detail input[data-template-title]')).toHaveValue(`Template ${initialTemplateCount + 1}`);

  await page.locator('.templates-mobile-categories-section').getByRole('button', { name: 'Add category' }).click();

  await expect(page.locator('.templates-mobile-module-tabs')).toContainText('Module 1');
  const createdName = page.locator('.templates-mobile-categories-section input[data-mobile-category-id]').last();
  await expect(createdName).toHaveValue('Category 1');
  await expect(createdName).toBeFocused();
  await createdName.fill('New category on phone');
  await createdName.press('Enter');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.locator('.templates-mobile-back-button').click();
  await expect(templates).toHaveCount(initialTemplateCount + 1);
  await page.reload();
  await expect(templates).toHaveCount(initialTemplateCount + 1);
  await templates.filter({ hasText: `Template ${initialTemplateCount + 1}` }).click();
  await expect(createdName).toHaveValue('New category on phone');
});

test('mobile document details trap focus, close on Escape, and restore More', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openHub(page, 'documents', false, true);

  const opener = page.locator('.mobile-doc-card').first().getByLabel('More', { exact: true });
  await opener.click();
  await page.getByRole('menuitem', { name: 'Details', exact: true }).click();

  const dialog = page.getByRole('dialog', { name: /details$/ });
  const close = dialog.getByLabel('Close details', { exact: true });
  await expect(dialog).toBeVisible();
  await expect(close).toBeFocused();

  // Share and, when available, Download now follow Open file.
  await expect(dialog.getByRole('button', { name: 'Open file' })).toBeVisible();
  await dialog.evaluate(async el => Promise.allSettled(el.getAnimations({subtree:true})
    .filter(a => Number.isFinite(a.effect?.getTiming().iterations)).map(a => a.finished)));
  const last = dialog.getByRole('button').last();
  await page.keyboard.press('Shift+Tab');
  await expect(last).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(close).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test('mobile Entities traps focus, closes on Escape, and restores its opener', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openHub(page, 'templates', false, true);
  await page.locator('.templates-mobile-row.reorderable').first().click();

  const opener = page.getByRole('button', { name: 'Entities' });
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'Entities' });
  const close = dialog.getByRole('button', { name: 'Close' });
  await expect(close).toBeFocused();

  await dialog.locator('button').last().focus();
  await page.keyboard.press('Tab');
  await expect(close).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test('Entities yields focus and Escape to real Share, Move/Copy, and color layers', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openHub(page, 'templates', false, true);
  await page.locator('.templates-mobile-row.reorderable').first().click();
  await page.getByRole('button', { name: 'Entities' }).click();

  const entities = page.getByRole('dialog', { name: 'Entities' });
  await entities.getByRole('button', { name: 'Select' }).click();
  await entities.getByRole('button', { name: 'Select all', exact: true }).click();

  const shareOpener = entities.getByLabel('Share', { exact: true });
  await shareOpener.click();
  const share = page.getByRole('dialog', { name: 'Share template' });
  await expect(share.getByLabel('Close', { exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(share).toHaveCount(0);
  await expect(entities).toBeVisible();
  await expect(shareOpener).toBeFocused();

  // Since 2026-10-02 both actions open the destination dialog in their own mode.
  for (const action of ['Move', 'Copy']) {
    const opener = entities.getByRole('button', { name: action, exact: true });
    await opener.click();
    const move = page.getByRole('dialog', { name: `${action} items` });
    await expect(move.getByLabel('Close', { exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(move).toHaveCount(0);
    await expect(entities).toBeVisible();
    await expect(opener).toBeFocused();
  }

  await entities.getByRole('button', { name: 'Done' }).click();
  await entities.getByLabel('Edit color', { exact: true }).first().click();
  const visibleColorPicker = page.locator('[data-testid="compact-color-picker"]:visible');
  await expect(visibleColorPicker).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(visibleColorPicker).toHaveCount(0);
  await expect(entities).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(entities).toHaveCount(0);
});

test('named mobile controls provide at least 44px hit geometry', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });

  const effectiveHitBox = (locator) => locator.evaluate(async (element) => {
    await document.fonts.ready;
    for (let node = element; node; node = node.parentElement) {
      await Promise.allSettled(node.getAnimations().filter(a => Number.isFinite(a.effect?.getTiming().iterations)).map(a => a.finished));
    }
    const rect = element.getBoundingClientRect();
    const pseudo = getComputedStyle(element, '::after');
    const hasHitPseudo = pseudo.display !== 'none' && pseudo.content !== 'none';
    const top = hasHitPseudo ? (Number.parseFloat(pseudo.top) || 0) : 0;
    const bottom = hasHitPseudo ? (Number.parseFloat(pseudo.bottom) || 0) : 0;
    const left = hasHitPseudo ? (Number.parseFloat(pseudo.left) || 0) : 0;
    const right = hasHitPseudo ? (Number.parseFloat(pseudo.right) || 0) : 0;
    const hit = {
      left: rect.left + left,
      right: rect.right - right,
      top: rect.top + top,
      bottom: rect.bottom - bottom,
    };
    for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) {
      const style = getComputedStyle(ancestor);
      const clip = ancestor.getBoundingClientRect();
      if (style.overflowX !== 'visible') {
        hit.left = Math.max(hit.left, clip.left);
        hit.right = Math.min(hit.right, clip.right);
      }
      if (style.overflowY !== 'visible') {
        hit.top = Math.max(hit.top, clip.top);
        hit.bottom = Math.min(hit.bottom, clip.bottom);
      }
    }
    const sampleX = (hit.left + hit.right) / 2;
    // A pseudo-element can be decorative, or padded under a neighbour.
    // Check a real contiguous tap target, including its first and last pixel.
    const owns = (x, y) => element.contains(document.elementFromPoint(x, y));
    // Walk whole pixels relative to the control. A centred sheet can
    // start on a fractional pixel, including inside the first row.
    let hitTop = rect.y + Math.floor(rect.height / 2);
    let hitBottom = hitTop;
    while (hitTop > 0 && owns(sampleX, hitTop - 1)) hitTop--;
    while (hitBottom < innerHeight && owns(sampleX, hitBottom)) hitBottom++;
    const topTarget = document.elementFromPoint(sampleX, hitTop);
    const bottomTarget = document.elementFromPoint(sampleX, hitBottom - 1);
    return {
      width: Math.max(0, hit.right - hit.left),
      height: Math.min(hit.bottom - hit.top, hitBottom - hitTop),
      topHittable: topTarget === element || element.contains(topTarget),
      bottomHittable: bottomTarget === element || element.contains(bottomTarget),
    };
  });

  const expectLeadControlAligned = async (row, control) => {
    const rowBox = await row.boundingBox();
    const controlBox = await control.boundingBox();
    expect(rowBox).not.toBeNull();
    expect(controlBox).not.toBeNull();
    const grip = await control.evaluate((el) => el.hasAttribute('data-drag-rearrange-handle'));
    // The 24px grip and the 44px More button have different visible
    // offsets. Both need 44 usable pixels before the next column.
    expect(controlBox.x - rowBox.x).toBeCloseTo(grip ? 12 : 4, 0);
    const targets = await control.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const y = box.y + box.height / 2;
      const owns = (x) => el.contains(document.elementFromPoint(x, y));
      let left = Math.floor(box.x + box.width / 2);
      let end = left;
      while (left > 0 && owns(left - 1)) left--;
      while (end < innerWidth && owns(end)) end++;
      return { width: end - left, end, next: el.nextElementSibling?.getBoundingClientRect().left };
    });
    expect(targets.width).toBeGreaterThanOrEqual(44);
    if (grip) expect(targets.end).toBeLessThanOrEqual(targets.next);
  };

  await openHub(page, 'documents', false, true);
  for (const control of [
    page.locator('.documents-mobile-search-actions .hub-mobile-primary-action'),
    page.locator('.mobile-header-select-button'),
    page.locator('.documents-mobile-filter'),
    page.getByRole('button', { name: 'Open account menu' }),
    page.locator('.mobile-doc-card').first().getByLabel('More', { exact: true }),
  ]) {
    const hit = await effectiveHitBox(control);
    expect(hit.width).toBeGreaterThanOrEqual(44);
    expect(hit.height).toBeGreaterThanOrEqual(44);
    expect(hit.topHittable).toBe(true);
    expect(hit.bottomHittable).toBe(true);
  }
  await expectLeadControlAligned(
    page.locator('.mobile-doc-card').first(),
    page.locator('.mobile-doc-card').first().getByLabel('More', { exact: true }),
  );

  await openHub(page, 'projects', false, true);
  for (const control of [
    page.getByRole('button', { name: 'New project' }),
    page.locator('.mobile-header-select-button'),
    page.locator('.projects-mobile-folder-row.drill.reorderable').first().getByLabel('More', { exact: true }),
  ]) {
    const hit = await effectiveHitBox(control);
    expect(hit.width).toBeGreaterThanOrEqual(44);
    expect(hit.height).toBeGreaterThanOrEqual(44);
    expect(hit.topHittable).toBe(true);
    expect(hit.bottomHittable).toBe(true);
  }
  await expectLeadControlAligned(
    page.locator('.projects-mobile-folder-row.drill.reorderable').first(),
    page.locator('.projects-mobile-folder-row.drill.reorderable').first().locator('[data-drag-rearrange-handle]'),
  );

  await openHub(page, 'templates', false, true);
  for (const control of [
    page.getByRole('button', { name: 'New template' }),
    page.locator('.mobile-header-select-button'),
    page.locator('.templates-mobile-row.reorderable').first().getByLabel('More', { exact: true }),
  ]) {
    const listHit = await effectiveHitBox(control);
    expect(listHit.width).toBeGreaterThanOrEqual(44);
    expect(listHit.height).toBeGreaterThanOrEqual(44);
    expect(listHit.topHittable).toBe(true);
    expect(listHit.bottomHittable).toBe(true);
  }
  await expectLeadControlAligned(
    page.locator('.templates-mobile-row.reorderable').first(),
    page.locator('.templates-mobile-row.reorderable').first().locator('[data-drag-rearrange-handle]'),
  );
  await page.locator('.templates-mobile-row.reorderable').first().click();
  for (const control of [
    page.locator('.templates-mobile-back-button:visible'),
    page.getByRole('button', { name: 'Entities' }),
    page.locator('[data-drag-rearrange-handle]:visible').first(),
    // The whole category row expands, including the name when closed.
    page.locator('.templates-mobile-category-row:visible').first(),
  ]) {
    const detailHit = await effectiveHitBox(control);
    expect(detailHit.width).toBeGreaterThanOrEqual(44);
    expect(detailHit.height, String(control)).toBeGreaterThanOrEqual(44);
  }

  const category = page.locator('.templates-mobile-category-row:visible').first();
  const before = await category.getAttribute('aria-expanded');
  await category.locator('.templates-mobile-category-toggle').click();
  await expect(category).toHaveAttribute('aria-expanded', before === 'true' ? 'false' : 'true');
  await page.getByRole('button', { name: 'Entities' }).click();
  const entitiesDialog = page.getByRole('dialog', { name: 'Entities' });
  for (const control of [
    entitiesDialog.locator('[data-drag-rearrange-handle]').first(),
    entitiesDialog.getByLabel('Edit color', { exact: true }).first(),
    entitiesDialog.locator('.templates-mobile-more').first(),
  ]) {
    const entityHit = await effectiveHitBox(control);
    expect(entityHit.width).toBeGreaterThanOrEqual(44);
    expect(entityHit.height, String(control)).toBeGreaterThanOrEqual(44);
  }
});

test('edge swipe exposes the already-rendered template list under the moving detail', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openHub(page, 'templates', false, true);
  await page.locator('.templates-mobile-row.reorderable').first().click();
  await expect(page.locator('.templates-mobile-detail')).toBeVisible();

  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 4, y: 280 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 150, y: 282 }] });
  await page.evaluate(() => new Promise(requestAnimationFrame));

  const underlay = page.locator('[data-mobile-swipe-underlay="true"]');
  await expect(underlay).toHaveCount(1);
  await expect(underlay.locator('.templates-mobile-row.reorderable').first()).toBeVisible();
  expect(await page.locator('.main.mobile-edge-swipe-active').evaluate((element) => getComputedStyle(element).transform)).not.toBe('none');

  await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
  await expect(underlay).toHaveCount(0);
  await expect(page.locator('.templates-mobile-detail')).toBeVisible();
});

test('completed edge swipe navigates once while a second gesture is ignored during settle', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openHub(page, 'projects', false, true);
  await page.locator('.projects-mobile-folder-row.drill.reorderable').first().click();
  await expect(page.locator('.projects-mobile-drill-view')).toBeVisible();

  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 3, y: 290 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 260, y: 292 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.locator('.main.mobile-edge-swipe-settling')).toHaveCount(1);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 3, y: 310 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 180, y: 312 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

  await expect(page.locator('[data-mobile-swipe-underlay="true"]')).toHaveCount(0);
  await expect(page.locator('.projects-mobile-folder-row.drill.reorderable').first()).toBeVisible();
  await expect(page.locator('.survey-hub')).toHaveClass(/hub-tab-projects/);
});

test('desktop and mobile document Share controls preserve document semantics', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openHub(page, 'documents');
  // SurveyHub opens Document access for owners, then Invite opens Share.
  const checkDocumentInvite = async (name) => {
    const access = page.getByRole('dialog', { name: `Document access: ${name}`, exact: true });
    await expect(access.getByText(name, { exact: true })).toBeVisible();
    await access.getByRole('button', { name: 'Invite', exact: true }).click();
    const share = page.getByRole('dialog', { name: 'Share document', exact: true });
    await expect(share.getByText(name, { exact: true })).toBeVisible();
    await share.getByRole('button', { name: 'Close', exact: true }).click();
    await access.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(access).toHaveCount(0);
  };
  const ownerName = 'Package 2 — Rev 4 — IC.pdf';
  const viewerName = 'RFI-014 Lobby Camera Coverage.pdf';
  const previewAside = page.locator('aside').filter({ has: page.getByLabel('Share', { exact: true }) });
  const desktopRow = name => page.locator('.documents-desktop-card [data-document-id]', { hasText: name });
  await desktopRow(viewerName).click();
  await expect(previewAside.getByLabel('Share', { exact: true })).toBeDisabled();
  await desktopRow(ownerName).click();
  await expect(previewAside.getByText(ownerName, { exact: true })).toBeVisible();
  await previewAside.getByLabel('Share', { exact: true }).click();
  await checkDocumentInvite(ownerName);

  await page.setViewportSize({ width: 390, height: 844 });
  await openHub(page, 'documents', false, true);
  await page.locator('.mobile-doc-card', { hasText: viewerName }).getByLabel('More', { exact: true }).click();
  await expect(page.getByRole('menuitem', { name: 'Invite people or copy link…' })).toBeDisabled();
  await page.keyboard.press('Escape');
  const mobileRow = page.locator('.mobile-doc-card', { hasText: ownerName });
  const mobileName = await mobileRow.locator('.mobile-card-title').textContent();
  await mobileRow.getByLabel('More', { exact: true }).click();
  await page.getByRole('menuitem', { name: 'Invite people or copy link…' }).click();
  expect(mobileName).toBe(ownerName);
  await checkDocumentInvite(mobileName);
});

test('Documents search stays readable beside Sort and New / Import', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.addInitScript(() => {
    localStorage.setItem("survey:look", "1");
    for (const flag of ['one-look', 'home-tags', 'sheet-register']) localStorage.setItem('survey.flag.' + flag, '1');
  });
  await page.goto('/?hubPreview=1&tab=documents&mobileNav=tabs&nativeShell=expo&suiteImport=1');
  await page.locator(".survey-hub").waitFor({ timeout: 30000 });
  await expect(page.locator('html')).toHaveAttribute('data-look', 'suite');
  await expect(page.locator('[data-home-new="phone"]')).toHaveText('New / Import');
  const field = page.getByRole('textbox', { name: /^Search documents/ });
  await expect(field).toHaveAttribute('placeholder', 'Search');
  await page.evaluate(() => document.fonts.ready);
  for (const width of [320, 360, 390, 430]) {
    await page.setViewportSize({ width, height: 720 });
    await expect.poll(() => field.evaluate(input => {
      const style = getComputedStyle(input, '::placeholder');
      const ctx = document.createElement('canvas').getContext('2d');
      ctx.font = style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily;
      const css = getComputedStyle(input);
      return input.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight)
        - ctx.measureText(input.placeholder).width;
    })).toBeGreaterThanOrEqual(0);
  }
});

for (const mobile of [false, true]) {
  test(`Documents creates only cloud copies in a mixed selection (${mobile ? 'phone' : 'desktop'})`, async ({ page }) => {
    await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 });
    await page.addInitScript(() => {
      const doc = { user_id: 'u1', pages: 1, file_size: 1024, updated_at: new Date().toISOString() };
      localStorage.setItem('mobileWorkflowDocuments', JSON.stringify([
        { ...doc, id: 'device-one', name: 'Local.pdf', device_file: true },
        { ...doc, id: 'cloud', name: 'Cloud.pdf' },
      ]));
    });
    await page.goto('/?hubPreview=1&tab=documents&workflowE2E=1' + (mobile ? '&mobileNav=tabs&nativeShell=expo' : ''));
    const button = name => page.getByRole('button', { name, exact: true }).filter({ visible: true }).first();
    if (mobile) await button('Select').click();
    for (const name of ['Local.pdf', 'Cloud.pdf']) {
      await page.getByText(name, { exact: true }).filter({ visible: true }).first().click({ modifiers: mobile ? [] : ['ControlOrMeta'] });
      if (mobile && name === 'Local.pdf') await expect(button('Duplicate')).toBeDisabled();
    }
    await button('Duplicate').click();
    await expect(page.getByText('Cloud-copy.pdf', { exact: true }).filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText('Local-copy.pdf', { exact: true })).toHaveCount(0);
  });
}
