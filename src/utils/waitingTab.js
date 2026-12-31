// A new tab for a page whose address isn't known yet: the other app while a job
// goes up, or a Microsoft or Google sign-in. It opens during the click itself:
// opened after the server answers, Safari always blocks it and Chrome does
// after about 5 s. It says what it waits for, in the app's own colours.
const LEFT_ALONE = 'This stopped, because Survey was closed or loaded again. Go back to Survey and try again.';
const FONT = '14px Geist,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif';

/** Null when the browser blocked it. */
export function openWaitingTab(name, words, browser = window) {
  let tab = null;
  try { tab = browser.open('', '_blank'); } catch { tab = null; }
  if (!tab) return null;
  try {
    tab.opener = null;
    const { document: page } = tab;
    page.title = `${name} | Survey`;
    const look = browser.document?.documentElement ? browser.getComputedStyle(browser.document.documentElement) : null;
    const colour = (token, fallback) => look?.getPropertyValue(token).trim() || fallback;
    page.body.style.cssText = `margin:0;font:${FONT};display:flex;align-items:center;justify-content:center;height:100vh;padding:0 24px;box-sizing:border-box;text-align:center;background:${colour('--surface-0', '#131315')};color:${colour('--text-2', '#d2d1cc')}`;
    page.body.textContent = words;
    // The page that fills this tab may go first (KAL-1053).
    browser.addEventListener?.('pagehide', () => {
      try {
        if (!tab.closed && tab.location.href === 'about:blank') page.body.textContent = LEFT_ALONE;
      } catch { /* on another site by now */ }
    });
  } catch { /* a blank tab still works */ }
  return tab;
}
