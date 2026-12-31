// The tab a Microsoft or Google sign-in opens in. On the web it must open
// during the click itself: opened after the server answers, Safari always and
// Chrome after about 5 s blocks it, and the app waited minutes for a tab that
// never opened. The desktop and phone apps send window.open to their own
// window or the system browser, so they open it once the address is known.

import { openWaitingTab } from '../utils/waitingTab.js';

/** A tab saying what comes next, or null when the browser blocked it. */
export const openConsentTab = (who) => openWaitingTab(who, `Opening ${who} sign-in…`);

/** Send that tab to the sign-in page. False when there is no tab to send. */
export function sendConsentTab(tab, url) {
  try {
    if (!tab || tab.closed) return false;
    tab.location.replace(url);
    return true;
  } catch { return false; }
}
