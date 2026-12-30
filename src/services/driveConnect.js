// The Microsoft or Google sign-in behind "Connect" in the OneDrive and Google
// Drive dialogs (driveFilesClient.js connectForDrive).
import { forgetClaim, readClaim, readClaimResult, tellClaimResult } from './sheetSyncClaim.js';
import { desktopWayOut } from '../utils/desktopSignIn.js';
import { openConsentTab, sendConsentTab } from './consentTab.js';

const CONNECT_POLL_MS = 2000;
const CONNECT_FOR_MS = 5 * 60 * 1000;

const REFUSED = {
  cancelled: (who) => `${who} was not connected: you stopped before saying yes.`,
  no_access: (who) => `${who} was not connected: Survey needs permission to open and save your files.`,
};

/**
 * Microsoft or Google sign-in, the same one live Excel / Sheets sync uses:
 * opens the consent page (the person's own browser on a computer and a
 * phone), claims the code it hands back, and resolves { ok } once the server
 * has the sign-in. Call it straight from the click: the web opens its tab
 * before anything is awaited.
 *
 * `call` is sheetSyncCall and `kind` 'web' | 'desktop' | 'phone'.
 * `onPage({ url, blocked })` gives the sign-in page's address once it is
 * known, for a link when the browser blocked the tab or the person closed it.
 * `signal` ends the wait (the dialog closed, or a typed code finished it).
 */
export async function runDriveConnect(provider, { call, kind, onPage, signal, openTab = openConsentTab, wait = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const company = provider === 'google' ? 'Google' : 'Microsoft';
  const isConnected = (status) => Boolean((provider === 'google' ? status?.google : status?.microsoft)?.connected);
  const stopped = { ok: false, cancelled: true, error: `${company} was not connected.` };
  const tab = kind === 'web' ? openTab(company) : null;
  const closeTab = () => { try { tab?.close(); } catch { /* already closed */ } };
  // "Connected" only proves this sign-in worked when the account was not
  // connected before it: an old sign-in that has ended can still be listed.
  const out = kind === 'desktop' ? await desktopWayOut() : null;
  const [res, before] = await Promise.all([
    call('connect', { appOrigin: window.location.origin, provider, client: kind, ...(out ? { back: out.back } : {}) }),
    call('status', {}),
  ]);
  if (res?.error || !res?.url) { closeTab(); out?.close(); return { ok: false, error: res?.error || `Could not start ${company} sign-in.` }; }
  if (signal?.aborted) { closeTab(); out?.close(); return stopped; }
  const wasOff = Boolean(before) && !before.error && !isConnected(before);
  const started = Date.now();
  if (kind === 'web') onPage?.({ url: res.url, blocked: !sendConsentTab(tab, res.url) });
  else if (!(await out?.openConsent(res.url))) window.open(res.url, '_blank', 'noopener');
  let refused = null;
  const stopListening = window.electronAPI?.onSheetSyncConsent?.((finish) => {
    if (finish?.provider === provider && finish.result && finish.result !== 'finish' && finish.result !== 'connected') refused = finish.result;
  });
  try {
    while (Date.now() < started + CONNECT_FOR_MS) {
      await wait(CONNECT_POLL_MS);
      if (signal?.aborted) return stopped;
      const code = readClaim(provider, started);
      if (code) {
        const claimed = await call('claim', { provider, code });
        // Another Survey tab may have used the code first: connected is connected.
        const ok = !claimed?.error || (wasOff && Boolean(claimed.code) && isConnected(await call('status', {})));
        // The code goes only once the server has answered, and the consent
        // tab's last page is told how it ended.
        if (ok || claimed?.code) { tellClaimResult(provider, ok); forgetClaim(); }
        if (ok) return { ok: true };
        if (claimed?.code) return { ok: false, error: claimed.error };
        continue; // could not reach the server: the code stays, try again
      }
      const ended = refused || readClaimResult(provider, started);
      if (ended === 'connected') return { ok: true };
      if (ended) return { ok: false, error: REFUSED[ended]?.(company) || `${company} did not finish connecting. Try again.` };
      if (wasOff && isConnected(await call('status', {}))) return { ok: true };
    }
    return { ok: false, error: `${company} sign-in did not finish. Try again.` };
  } finally {
    out?.close();
    stopListening?.();
  }
}
