import { goToAccounts } from './kalvoeAccounts.js';
import { nativeShellAuth, openNativeOAuthSession, signedAnswerToLink } from './nativeOAuthSession.js';

/**
 * With two-step sign-in on, the server adds or takes off Google or Microsoft
 * only after the finished sign-in says so (KAL-1086). It decides, not this page.
 */
export async function askToChangeSignIns(supabase) {
  try { await supabase.rpc('begin_auth_change', { p_action: 'identity' }); } catch { /* the change itself says what is wrong */ }
}

export function createLinkedIdentityActions(auth, redirectTo, {
  shellAuth = nativeShellAuth,
  openSession = openNativeOAuthSession,
  // The desktop app's own browser (desktopSignIn.js): true once it has linked.
  linkOutside = async () => false,
  // On an app's kalvoe.com address, accounts.kalvoe.com does it (KAL-1075).
  linkOnAccountsPage = (provider) => goToAccounts('link', { provider }),
  askSheet = async () => null,
  askToChange = async () => {},
} = {}) {
  async function getLinkedIdentities() {
    const { data, error } = await auth.getUserIdentities();
    if (error) throw error;
    return data?.identities || [];
  }

  // Null once it is linked; the page's address when this page is leaving for it.
  async function link(provider) {
    await askToChange();
    const scopes = provider === 'azure' ? 'email' : 'openid email profile';
    const queryParams = { prompt: 'select_account' };
    if (await linkOutside({ provider, scopes, queryParams })) return null;
    if (linkOnAccountsPage(provider)) return { provider };
    // The Expo phone app: Google refuses to sign anyone in inside its web
    // view, so the phone's sign-in sheet opens the page and brings back the
    // new session.
    const shell = shellAuth();
    const inSheet = Boolean(shell?.oauthSession && shell.consentPages);
    if (inSheet) {
      const answer = await askSheet({ provider, redirectTo: shell.oauthRedirectTo, scopes, queryParams });
      if (answer?.cancelled) return null;
      if (answer) {
        const linked = await auth.linkIdentity({ provider, token: answer.token, nonce: answer.nonce });
        if (!linked.error) return null;
        if (linked.error.code === 'identity_already_exists') throw linked.error;
        console.warn('[sign-in] The server refused the signed answer:', linked.error.code || linked.error.message);
      }
    }
    const { data, error } = await auth.linkIdentity({
      provider,
      options: {
        redirectTo: inSheet ? shell.oauthRedirectTo : redirectTo(),
        ...(inSheet ? { skipBrowserRedirect: true } : {}),
        scopes,
        queryParams,
      },
    });
    if (error) throw error;
    if (!inSheet) return data;
    await finishInSheet(data?.url);
    return null;
  }

  async function finishInSheet(url) {
    if (!url) throw new Error('Could not open the sign-in page. Try again.');
    const opened = await openSession(url);
    if (opened.cancelled) return;
    const back = new URL(opened.url);
    const answer = new URLSearchParams(`${back.search.slice(1)}&${back.hash.slice(1)}`);
    const refused = answer.get('error_description') || answer.get('error');
    if (refused) throw new Error(refused);
    const code = answer.get('code');
    const access_token = answer.get('access_token');
    const refresh_token = answer.get('refresh_token');
    const done = code
      ? await auth.exchangeCodeForSession(code)
      : access_token && refresh_token ? await auth.setSession({ access_token, refresh_token }) : null;
    if (!done) throw new Error('Sign-in did not come back to Survey. Try again.');
    if (done.error) throw done.error;
  }

  return {
    getLinkedIdentities,
    linkGoogleAccount: () => link('google'),
    linkMicrosoftAccount: () => link('azure'),
    async unlinkIdentityAccount(identity) {
      const identities = await getLinkedIdentities();
      const current = identities.find((item) => item.identity_id === identity?.identity_id);
      if (!current) throw new Error('This sign-in method is no longer linked.');
      if (identities.length <= 1) throw new Error('Link another sign-in method before unlinking this one.');
      await askToChange();
      const { error } = await auth.unlinkIdentity(current);
      if (error) throw error;
      return getLinkedIdentities();
    },
  };
}
