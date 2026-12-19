// Send to Walkthru and Send to Plot keep Survey open (#2484). The send used to
// replace the Survey tab with the other app once the upload finished, which
// threw away whatever was open here. Now the other app opens in a new tab.
//
// On the web the tab is opened at the click, while the click still counts:
// the upload takes seconds, and a tab opened after it is blocked as a popup
// (Safari always, Chrome after about 5 s). It shows a short line until the
// transfer is ready, then goes to the other app. If the browser blocked it,
// the caller offers the link in a toast instead. The desktop and phone apps
// send window.open to the system browser, so they open the address once it
// is known (the same split as SheetSyncButton's sign-in tab).

export function openSuiteTransferTab({ browser, kind = 'web', appName = '' } = {}) {
  let tab = null;
  if (kind === 'web') {
    try { tab = browser.open('', '_blank'); } catch { tab = null; }
    if (tab) {
      try {
        tab.opener = null;
        tab.document.title = `${appName} | Survey`;
        tab.document.body.style.cssText = 'margin:0;background:#0d0f14;color:#b7bec9;font:14px -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh';
        tab.document.body.textContent = `Sending to ${appName}…`;
      } catch { /* a blank tab still works */ }
    }
  }
  return {
    // Opens the other app at url. False means nothing opened (the browser
    // blocked the tab, or the user closed it): offer the link instead.
    open(url) {
      if (kind !== 'web') {
        try { browser.open(url, '_blank', 'noopener'); } catch { return false; }
        return true;
      }
      if (!tab || tab.closed) return false;
      try {
        tab.location.replace(url);
        return true;
      } catch {
        return false;
      }
    },
    // The send failed: close the waiting tab.
    cancel() {
      try { tab?.close(); } catch { /* already closed */ }
    },
  };
}

// One send: open the tab at the click, run the upload (which returns the
// other app's address for the transfer), then open the app there. Survey
// itself never navigates. A failed upload closes the waiting tab and throws.
export async function sendToSuiteApp({ browser, kind = 'web', appName, upload, notify }) {
  const tab = openSuiteTransferTab({ browser, kind, appName });
  let url;
  try {
    url = await upload();
  } catch (error) {
    tab.cancel();
    throw error;
  }
  if (tab.open(url)) {
    notify(`Sent to ${appName}. It opened in a new tab.`);
  } else {
    notify(`Sent to ${appName}. The new tab didn’t open.`, {
      duration: 20000,
      action: { label: `Open ${appName}`, onClick: () => browser.open(url, '_blank', 'noopener,noreferrer') },
    });
  }
  return url;
}
