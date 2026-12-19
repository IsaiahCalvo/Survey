// #2291: after Survey is turned on, the seeded "Door Agent Template" is either
// already open (Survey restores a drawing's template from its marks, #1588),
// or listed in the picker. A bare /Door Agent Template/ button match finds
// two buttons when it is open (the template menus), so pick its picker row,
// or check it is the active template.
import { expect } from '@playwright/test';
import { AI_NOTICE_VERSION } from '../../src/legal/legalVersions.js';

// The dev PDF route has no real account or profile writes. These scenarios
// exercise the agent after consent. First use has its own unseeded test.
export async function seedAgentConsent({ page }) {
  await page.addInitScript(version => {
    window.__devTestUser = {
      id: 'dev-test-user',
      user_metadata: { ai_assistant_consent: { version, at: new Date().toISOString() } },
    };
  }, AI_NOTICE_VERSION);
}

export async function useDoorAgentTemplate(page) {
  const row = page.locator('.survey-rail__template-row, .mobile-survey-template-row')
    .filter({ hasText: 'Door Agent Template' }).filter({ visible: true }).first();
  const active = page.getByRole('button', { name: /^(Survey template|Template): Door Agent Template\. Switch template$/ })
    .filter({ visible: true }).first();
  await expect(row.or(active).first()).toBeVisible();
  if (await row.isVisible()) await row.click();
  await expect(active).toBeVisible();
}
