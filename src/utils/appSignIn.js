// A sign-in with Google or Microsoft in an app, with no address but Kal Voe's
// on the way (KAL-1075). The app opens accounts.kalvoe.com with a one-time
// number of its own (hashed) and gets the provider's signed answer back. Only
// the app that holds the number can sign in with that answer.
// functions/_lib/appSignIn.js is the other half; Walkthru's phone app carries
// the same rule in apps/mobile/src/features/auth/oauthCallback.ts.

import { hex, secret, sha256 } from './signInSecrets.js';

/** `start` is a sign-in address on accounts.kalvoe.com. An answer with a code, the older way, can still come back, unless `only` is set. */
export async function askForSignedAnswer(start, { only = false } = {}) {
  const nonce = secret();
  const state = secret();
  const url = new URL(start);
  url.searchParams.set('app_state', state);
  url.searchParams.set('app_nonce', hex(await sha256(nonce)));
  if (only) url.searchParams.set('app_only', '1');
  return { url: url.toString(), state, nonce };
}
