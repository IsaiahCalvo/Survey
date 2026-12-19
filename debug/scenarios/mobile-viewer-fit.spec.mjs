import { test, expect } from '@playwright/test';

test.use({ viewport: {width: 375, height: 812}, hasTouch: true, isMobile: true,
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1' });

async function openViewer(page, combined) {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, route => route.abort());
  await page.addInitScript(enabled => localStorage.setItem('survey.flag.share-export-one', enabled ? '1' : '0'), combined);
  await page.goto('/mobile?testPdf=clickable-link-test.pdf&mobileNav=tabs&nativeShell=expo');
  await expect(page.locator('.survey-pdfjs-page-div').first()).toBeVisible();
}

test('history stays next to document controls when page navigation wraps', async ({page}) => {
  await openViewer(page, false);
  const header = page.locator('[data-mobile-pdf-header]').filter({visible: true}).first();
  await expect(header.getByRole('button',{name:'Export',exact:true})).toBeVisible();
  for (const width of [375, 390, 320, 430, 361]) {
    await page.setViewportSize({width, height: 812});
    await expect.poll(() => header.evaluate(el => {
      const rect = name => el.querySelector('.mobile-pdf-header__' + name).getBoundingClientRect();
      const doc = rect('document'), pages = rect('pages'), history = rect('history');
      return [Math.abs(doc.y - history.y) <= 1, history.right <= innerWidth, pages.y >= doc.bottom];
    })).toEqual([true, true, width < 376]);
  }
});

for (const [label, kind] of [['Share or export', 'share'], ['More document options', 'more']]) {
  test(label + ' starts and ends within reach in landscape', async ({page}) => {
    await openViewer(page, true);
    const trigger = page.getByRole('button', {name:label,exact:true}).filter({visible:true}).first();
    await page.setViewportSize({width:740,height:320});
    await trigger.tap();
    const menu = page.locator('.mobile-pdf-tools__popover.is-' + kind);
    await expect(menu).toBeVisible();
    for (const height of [320,360,320]) {
      await page.setViewportSize({width:740,height});
      for (const button of [menu.locator('button').first(), menu.locator('button').last()]) {
        await button.scrollIntoViewIfNeeded();
        await expect.poll(() => button.evaluate(el => {
          const box = el.getBoundingClientRect();
          const hit = document.elementFromPoint(box.left + box.width/2, box.top + box.height/2);
          return el.contains(hit) && box.top >= 0 && box.bottom <= innerHeight;
        })).toBe(true);
      }
    }
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
  });
}

test('More keeps keyboard focus visible through the final action and restores it', async ({page}) => {
  await openViewer(page, true);
  await page.setViewportSize({width:740,height:320});
  const trigger = page.getByRole('button', {name:'More document options',exact:true});
  await trigger.focus();
  await page.keyboard.press('Enter');
  const menu = page.getByRole('menu', {name:'More document options'});
  const items = menu.locator('button:enabled');
  await expect(items.first()).toBeFocused();
  await page.keyboard.press('End');
  await expect(items.last()).toBeFocused();
  await expect(items.last()).toBeInViewport({ratio:0.99});
  await page.keyboard.press('ArrowDown');
  await expect(items.first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(trigger).toBeFocused();
});
