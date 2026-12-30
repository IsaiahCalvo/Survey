// accounts.kalvoe.com/auth/callback: Google or Microsoft sent the person back.
// It finishes the sign-in and opens the page they started from.
import { useEffect, useRef } from 'react';
import { supabase } from '../supabaseClient';
import { kalvoeSignInStart } from '../utils/signInStart.js';
import { Waiting } from './AccountsApp.jsx';
import { finishProviderSignIn } from './providerSignIn.js';

async function finish() {
  const next = await finishProviderSignIn({
    location: window.location, storage: window.sessionStorage, auth: supabase.auth,
  });
  if (next.goTo) return next.goTo;
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: next.retry,
    options: {
      redirectTo: next.back,
      skipBrowserRedirect: true,
      ...(next.retry === 'azure' ? { scopes: 'email' } : {}),
    },
  });
  if (error || !data?.url) throw error || new Error('No sign-in address');
  return kalvoeSignInStart(data.url);
}

export default function ProviderReturn() {
  const started = useRef(false);
  useEffect(() => {
    // The provider's code works once.
    if (started.current) return;
    started.current = true;
    finish().catch(() => '/sign-in?error=server_error').then((address) => window.location.replace(address));
  }, []);
  return <Waiting words="Signing you in…" />;
}
