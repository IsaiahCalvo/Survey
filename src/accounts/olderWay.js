// Google and Microsoft through the sign-in server's own return address, for
// when providerSignIn.js can't finish.
import { supabase } from '../supabaseClient';
import { kalvoeSignInStart } from '../utils/signInStart.js';

/** The provider's page. `link` adds the sign-in to the account that is signed in. */
export async function olderWayAddress({ retry, back, link = false }) {
  const options = {
    redirectTo: back,
    skipBrowserRedirect: true,
    ...(retry === 'azure' ? { scopes: 'email' } : {}),
    ...(link ? { queryParams: { prompt: 'select_account' } } : {}),
  };
  const { data, error } = link
    ? await supabase.auth.linkIdentity({ provider: retry, options })
    : await supabase.auth.signInWithOAuth({ provider: retry, options });
  if (error || !data?.url) throw error || new Error('No sign-in address');
  return kalvoeSignInStart(data.url);
}
