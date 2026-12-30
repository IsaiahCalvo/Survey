// The runner has no accounts, so its page shows no Google button. When a flow
// asked for it (switches.mjs, /ask-sign-in), coming back to the app starts a
// Google sign-in with the app's own code and the address the live app makes.
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible') return;
  const asked = await fetch('http://127.0.0.1:4174/sign-in-asked').then((r) => r.text()).catch(() => '');
  if (asked !== 'yes') return;
  const { nativeShellAuth, signInThroughNativeSession } = await import('/src/utils/nativeOAuthSession.js');
  const { SIGN_IN_SERVER } = await import('/src/utils/signInStart.js');
  const redirectTo = nativeShellAuth().oauthRedirectTo;
  const url = `${SIGN_IN_SERVER}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(redirectTo)}`;
  const createSignInClient = () => ({ auth: { signInWithOAuth: async () => ({ data: { url }, error: null }) } });
  await signInThroughNativeSession({ createSignInClient, provider: 'google', redirectTo });
});
