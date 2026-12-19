// #2339: the desktop app trusts files picked in its Open/Save dialogs for
// reading and writing. It keeps that list per Survey account, so it needs to
// know who is signed in: this tells it on every sign-in change (null when no
// one is). On the web and the phones there is no desktop API and it does nothing.
export function bindDesktopFileAccount(client, { desktopApi = () => globalThis.window?.electronAPI } = {}) {
  if (!client?.auth?.onAuthStateChange) return;
  client.auth.onAuthStateChange((_event, session) => {
    const setFileAccount = desktopApi()?.setFileAccount;
    if (typeof setFileAccount !== 'function') return;
    try {
      Promise.resolve(setFileAccount(session?.user?.id ?? null)).catch(() => {});
    } catch { /* an older desktop app without the call */ }
  });
}
