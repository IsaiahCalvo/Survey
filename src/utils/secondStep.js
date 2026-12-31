// Is this sign-in finished? (KAL-1086)
//
// With a second step on the account, a password (or Google, or Microsoft) alone
// gives a token that opens nothing until the code from the authenticator app
// is in. Supabase marks it only with "aal1". A passkey is a whole sign-in by
// itself: the device already asked for a face, a finger or its PIN.
//
// The database holds the same rule: public.second_step_done()
// (supabase/migrations/20261231120000_kal_1086_second_step_and_passkeys.sql).
//
// One copy for the suite, byte for byte: supabase/functions/_shared/, Walkthru
// and Plot carry it too. It must import nothing.

export function tokenClaims(accessToken) {
  const part = String(accessToken || '').replace(/^Bearer\s+/i, '').split('.')[1];
  if (!part) return null;
  try {
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const bytes = Uint8Array.from(atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4)), (letter) => letter.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}

/** The authenticator apps on an account that count: set up and proven. */
export function provenFactors(user) {
  return (Array.isArray(user?.factors) ? user.factors : []).filter((factor) => factor?.status === 'verified');
}

/** True while the account still waits for the code. */
export function needsSecondStep(accessToken, user) {
  if (!provenFactors(user).length) return false;
  const claims = tokenClaims(accessToken);
  if (!claims) return false; // not one of our tokens: whoever reads it says so
  if (claims.aal === 'aal2' || claims.client_id) return false;
  return !(Array.isArray(claims.amr) && claims.amr.some((way) => way?.method === 'passkey'));
}

/** The same for a saved session: { access_token, user }. */
export const sessionNeedsSecondStep = (session) => Boolean(session?.access_token) && needsSecondStep(session.access_token, session.user);

export const SECOND_STEP_REFUSED_MESSAGE = 'Finish signing in first: enter the code from your authenticator app.';
