// #2332: a Free user who opens Survey gets one message with one way forward.
// Survey stays shut (its empty picker offered New template, which Free can't
// keep, and a second toast stacked on this one). The toast keeps one id so a
// second press replaces it, and offers See plans (Settings > Subscription)
// where store rules allow it.
import { withUpgradeHint, isPurchaseUiHidden } from './accountPlatform.js';
import { OPEN_SETTINGS_EVENT } from '../home/openSettings.js';
import { showToast } from './toast.js';

export const SURVEY_NEEDS_PRO_TOAST_ID = 'survey-needs-pro';

/** The See plans button for words that tell a Free user to upgrade, or null
 * where store rules don't allow it. */
export function seePlansAction(win = typeof window === 'undefined' ? null : window) {
  if (isPurchaseUiHidden(win)) return null;
  return {
    label: 'See plans',
    onClick: () => win?.dispatchEvent(new CustomEvent(OPEN_SETTINGS_EVENT, { detail: { tab: 'subscription' } })),
  };
}

export function surveyNeedsProToast(win = typeof window === 'undefined' ? null : window) {
  const message = withUpgradeHint('Survey templates are part of Pro.', 'Upgrade to use them.', win);
  const options = { id: SURVEY_NEEDS_PRO_TOAST_ID };
  const action = seePlansAction(win);
  if (action) options.action = action;
  return { message, options };
}

/** Any other tool that is part of Pro: its words, with See plans beside them (KAL-1046). */
export function showNeedsPro(message, win = typeof window === 'undefined' ? null : window) {
  const action = seePlansAction(win);
  showToast(message, 'warn', action ? { action } : {});
}

export function showSurveyNeedsPro(win) {
  const { message, options } = surveyNeedsProToast(win);
  showToast(message, 'warn', options);
}
