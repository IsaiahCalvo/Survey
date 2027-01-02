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
for (const [name, use] of Object.entries(SIZES)) {
  for (const theme of ['dark', 'light']) {
    if (theme === 'light' && !['phone', 'web'].includes(name)) continue;
    test.describe(`${name} ${theme}`, () => {
      test.use(use);
      test('shots', async ({ page }) => {
        test.setTimeout(180_000);
        const admin = adminClient();
        const { data: owner } = await admin.from('documents').select('user_id').eq('id', E2E_DOCUMENT.id).single();
        await admin.from('document_drive_links').upsert({ document_id: E2E_DOCUMENT.id, provider: 'msgraph', drive_id: 'e2e', item_id: 'e2e', name: 'Tower 5 Security Drawings.pdf', linked_by: owner.user_id, sync_minutes: 15, last_pushed_at: new Date(Date.now() - 120_000).toISOString() });
        await page.addInitScript((mode) => { localStorage.setItem('kalvoe.appearance', mode); localStorage.setItem('survey.flag.one-look', '1'); }, theme);
        await signIn(page, E2E_ACCOUNTS.owner);
        const settings = await openSettings(page);
        const wanted = ['phone', 'web'].includes(name) && theme === 'dark' ? null : ['General', 'Sign-in and security', 'Connected services', 'Sync'];
        for (const tab of await settings.getByRole('tab').all()) {
          const label = (await tab.innerText()).trim();
          if (wanted && !wanted.includes(label)) continue;
          await tab.click();
          await page.waitForTimeout(900);
          await shot(page, `${name}-${theme}-${label.toLowerCase().replace(/\W+/g, '-')}`);
        }
      });
    });
  }
}
