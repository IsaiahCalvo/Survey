// Did the person press Sign out (or delete the account) on this page? Any
// other end of the sign-in came by itself, and the sign-in card then says so.
let asked = false;

export const noteSignOutAsked = () => { asked = true; };

/** The words accounts.kalvoe.com (src/accounts/accountsRequest.js) and Walkthru use too (lib/web-runtime/action-client.ts). */
export const SIGN_IN_ENDED_WORDS = 'Your sign-in expired. Sign in again to keep saving.';

/** Why the sign-in card opens: words when the sign-in ended by itself, else ''. */
export const signInEndedReason = ({ wasSignedIn, isAuthenticated, signOutAsked = asked }) => (
  wasSignedIn && !isAuthenticated && !signOutAsked ? SIGN_IN_ENDED_WORDS : ''
);
