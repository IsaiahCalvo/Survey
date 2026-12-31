// accounts.kalvoe.com/auth/callback: Google or Microsoft sent the person back.
// It finishes the sign-in and opens the page they started from.
import { useEffect, useRef } from 'react';
import { supabase } from '../supabaseClient';
import { Waiting } from './AccountsApp.jsx';
import { olderWayAddress } from './olderWay.js';
import { finishProviderSignIn, linkProblemAddress } from './providerSignIn.js';

async function finish() {
  const next = await finishProviderSignIn({
    location: window.location, storage: window.sessionStorage, auth: supabase.auth,
  });
  if (next.goTo) return next.goTo;
  return olderWayAddress(next).catch((error) => {
    if (next.link) return linkProblemAddress(next.retry, next.back, 'failed');
    throw error;
  });
}

export default function ProviderReturn() {
  const started = useRef(false);
  useEffect(() => {
    // The provider's code works once.
    if (started.current) return;
    started.current = true;
    finish().catch(() => '/sign-in?error=server_error').then((address) => window.location.replace(address));
  }, []);
  return <Waiting words="Checking your sign-in…" />;
}
