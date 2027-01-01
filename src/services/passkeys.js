// Passkeys (KAL-1086): whether this window can offer one, and the one way in
// for each place. A passkey belongs to kalvoe.com, so only the accounts page
// asks for it itself; the desktop and phone apps go there and come back
// (../utils/passkeyHandOver.js).
import { desktopWayOut } from '../utils/desktopSignIn.js';
import { nativeShellAuth, openNativeOAuthSession } from '../utils/nativeOAuthSession.js';
import { isAccountsHost } from '../utils/kalvoeAccounts.js';
import { askForPasskey } from '../utils/passkeyHandOver.js';

const defaultWindow = () => (typeof window === 'undefined' ? null : window);

/** 'here', 'outside' or '' (this window has no way to a passkey). */
export function passkeyWay(win = defaultWindow()) {
  if (!win) return '';
  const localPage = win.location?.hostname === 'localhost' && /^\/accounts(?:\/|$)/.test(win.location.pathname);
  if (isAccountsHost(win) || localPage) return win.PublicKeyCredential && win.navigator?.credentials ? 'here' : '';
  if (win.electronAPI?.browserSignIn) return 'outside';
  return nativeShellAuth(win)?.passkeys ? 'outside' : '';
}

let asked = null;
/** Whether the sign-in server takes passkeys. No answer reads as no. */
export function passkeysAreOn({ url, publicKey, fetchImpl = fetch } = {}) {
  if (!url || !publicKey) return Promise.resolve(false);
  asked ||= fetchImpl(`${url}/auth/v1/settings`, { headers: { apikey: publicKey } })
    .then((answer) => answer.json())
    .then((settings) => settings?.passkeys_enabled === true)
    .catch(() => { asked = null; return false; });
  return asked;
}

/** The person closed the device's own window, or it ran out: nothing went wrong. */
export function isPasskeyCancel(error) {
  const names = [error?.name, error?.cause?.name, error?.originalError?.name, error?.originalError?.cause?.name];
  return names.some((name) => name === 'NotAllowedError' || name === 'AbortError') || error?.code === 'ERROR_CEREMONY_ABORTED';
}

export function passkeyErrorMessage(error) {
  if (error?.code === 'human_check_failed') return error.message;
  if (error?.code === 'webauthn_credential_not_found' || /credential not found|passkey not found/i.test(error?.message || '')) {
    return 'That passkey is not on a Kal Voe account any more. Sign in another way, or make an account first.';
  }
  return "That passkey didn't work. Try again, or sign in another way.";
}

/** From a desktop or phone app: over the person's browser and back. */
export async function signInWithPasskeyOutside({ supabase, win = defaultWindow() }) {
  const finish = async (ask, opened) => {
    if (opened.cancelled) return { cancelled: true };
    if (opened.timedOut) throw new Error('Sign-in timed out. Try again.');
    const answer = ask.read(opened.url);
    if (answer.cancelled) return answer;
    const { data, error } = await supabase.auth.refreshSession({ refresh_token: answer.refreshToken });
    if (error) throw error;
    return data;
  };
  const shell = nativeShellAuth(win);
  if (shell?.passkeys) {
    const ask = askForPasskey({ app: 'survey', back: shell.oauthRedirectTo });
    return finish(ask, await openNativeOAuthSession(ask.url, { win }));
  }
  const out = await desktopWayOut(win);
  if (!out) throw new Error('Could not open your browser. Try again.');
  try {
    const ask = askForPasskey({ app: 'survey', back: out.returnTo });
    return await finish(ask, await out.open(ask.url));
  } finally {
    out.close();
  }
}
