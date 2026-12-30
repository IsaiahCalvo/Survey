// Where a Google or Microsoft sign-in starts (KAL-1059). supabase-js makes the
// address on the sign-in server; a person must only ever see Kal Voe's own, so
// it is opened on accounts.kalvoe.com, which answers for the server
// (functions/_lib/accountsAuth.js). No imports: the site's functions use it too.

export const SIGN_IN_SERVER = 'https://cvamwtpsuvxvjdnotbeg.supabase.co';
const ACCOUNTS_ORIGIN = 'https://accounts.kalvoe.com';

/** The same sign-in address on accounts.kalvoe.com. Any other address, a local stack's too, comes back as it was. */
export function kalvoeSignInStart(address) {
  let url;
  try { url = new URL(address); } catch { return address; }
  if (url.origin !== SIGN_IN_SERVER || url.pathname !== '/auth/v1/authorize') return address;
  return `${ACCOUNTS_ORIGIN}${url.pathname}${url.search}`;
}
