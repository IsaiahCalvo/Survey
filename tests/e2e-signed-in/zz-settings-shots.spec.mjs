// TEMPORARY (KAL-1088): pictures of Settings, read back from the job's log.
import { E2E_ACCOUNTS, E2E_DOCUMENT } from './accounts.mjs';
import { adminClient, openSettings, signIn, test } from './helpers.mjs';

const shot = async (page, name) => {
  const data = (await page.screenshot({ type: 'jpeg', quality: 62, animations: 'disabled' })).toString('base64');
  const size = 30_000;
  const parts = Math.ceil(data.length / size);
  for (let i = 0; i < parts; i += 1) console.log(`SHOT|${name}|${i}|${parts}|${data.slice(i * size, (i + 1) * size)}`);
};
const SIZES = {
  phone: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
  web: { viewport: { width: 1280, height: 800 } },
  small: { viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true },
  side: { viewport: { width: 667, height: 375 }, hasTouch: true, isMobile: true },
  tablet: { viewport: { width: 820, height: 1180 }, hasTouch: true },
};
const ALL = ['account', 'security', 'notifications', 'plan', 'general', 'annotations', 'media', 'connected-services', 'sync', 'company', 'privacy', 'help'];
for (const [name, use] of Object.entries(SIZES)) {
  for (const theme of ['dark', 'light']) {
    if (theme === 'light' && !['phone', 'web'].includes(name)) continue;
    test.describe(`${name} ${theme}`, () => {
      test.use(use);
      test('shots', async ({ page }) => {
        test.setTimeout(240_000);
        const admin = adminClient();
        const { data: owner } = await admin.from('documents').select('user_id').eq('id', E2E_DOCUMENT.id).single();
        await admin.from('document_drive_links').upsert({ document_id: E2E_DOCUMENT.id, provider: 'msgraph', drive_id: 'e2e', item_id: 'e2e', name: 'Tower 5 Security Drawings.pdf', linked_by: owner.user_id, sync_minutes: 15, last_pushed_at: new Date(Date.now() - 120_000).toISOString() });
        await page.addInitScript((mode) => { localStorage.setItem('kalvoe.appearance', mode); localStorage.setItem('survey.flag.one-look', '1'); }, theme);
        page.on('pageerror', (error) => console.log(`PAGEERROR|${name}|${error.message}`));
        await signIn(page, E2E_ACCOUNTS.owner);
        const settings = await openSettings(page);
        await page.waitForTimeout(600);
        await shot(page, `${name}-${theme}-00-open`);
        const phone = ['phone', 'small', 'side'].includes(name);
        const wanted = ['phone', 'web'].includes(name) && theme === 'dark' ? ALL : ['security', 'connected-services', 'annotations'];
        for (const id of wanted) {
          await settings.locator(`.kvset-item[data-section="${id}"]`).click();
          await page.waitForTimeout(1100);
          const at = String(ALL.indexOf(id) + 1).padStart(2, '0');
          await shot(page, `${name}-${theme}-${at}-${id}`);
          const scroll = settings.locator('.kvset-scroll');
          const more = await scroll.evaluate((el) => el.scrollHeight - el.clientHeight);
          if (more > 40 && theme === 'dark' && ['phone', 'web'].includes(name)) {
            await scroll.evaluate((el) => { el.scrollTop = el.scrollHeight; });
            await page.waitForTimeout(150);
            await shot(page, `${name}-${theme}-${at}-${id}-end`);
          }
          if (phone) { await settings.getByRole('button', { name: 'Back to all settings' }).click(); await page.waitForTimeout(450); }
        }
        const find = settings.getByRole('combobox', { name: 'Search settings' });
        for (const words of ['link', 'password', 'emails are too much', 'zebra']) {
          await find.fill(words);
          await page.waitForTimeout(250);
          await shot(page, `${name}-${theme}-20-search-${words.replace(/\W+/g, '-')}`);
        }
        await find.fill('passkey');
        await find.press('Enter');
        await page.waitForTimeout(500);
        await shot(page, `${name}-${theme}-21-landed-passkey`);
      });
    });
  }
}
