// The tab a Microsoft or Google sign-in opens in. On the web it must open
// during the click itself: opened after the server answers, Safari always and
// Chrome after about 5 s blocks it, and the app waited minutes for a tab that
// never opened. The desktop and phone apps send window.open to their own
// window or the system browser, so they open it once the address is known.

/** A blank tab saying what comes next, or null when the browser blocked it. */
export function openConsentTab(who) {
  let tab = null;
  try { tab = window.open('', '_blank'); } catch { tab = null; }
  if (!tab) return null;
  try {
    tab.opener = null;
    tab.document.title = `${who} | Survey`;
    tab.document.body.style.cssText = 'margin:0;background:#0d0f14;color:#b7bec9;font:14px -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh';
    tab.document.body.textContent = `Opening ${who} sign-in…`;
  } catch { /* a blank tab still works */ }
  return tab;
}

/** Send that tab to the sign-in page. False when there is no tab to send. */
export function sendConsentTab(tab, url) {
  try {
    if (!tab || tab.closed) return false;
    tab.location.replace(url);
    return true;
  } catch { return false; }
}
