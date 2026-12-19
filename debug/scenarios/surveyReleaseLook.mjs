import { expect } from '@playwright/test';

// Dev servers deliberately suppress rollout defaults. Resolve each definition
// as a first visit to stable would, without forcing one-look or beta flags.
export async function useSurveyReleaseDefaults(page) {
  await page.route('**/__survey_flag_setup', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
  await page.goto('/__survey_flag_setup');
  await page.evaluate(async () => {
    const { FEATURE_FLAGS, FLAG_CACHE_KEY, isFeatureOn } = await import('/src/featureFlags.js');
    const env = { DEV: false, MODE: 'production', VITE_RELEASE_CHANNEL: 'stable' };
    const flags = Object.fromEntries(Object.keys(FEATURE_FLAGS).map(key => [
      key, isFeatureOn(key, { env, storage: null }),
    ]));
    localStorage.setItem(FLAG_CACHE_KEY, JSON.stringify(flags));
  });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, route => route.abort());
}

export async function expectSurveyGold(page) {
  await expect(page.locator('html')).toHaveAttribute('data-look', 'suite');
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement)
    .getPropertyValue('--accent').trim().toLowerCase())).toBe('#d8a84e');
}
