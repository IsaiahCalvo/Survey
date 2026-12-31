// A PDF that could not be fetched is not a broken file. These say what is
// wrong with the connection or the server, in failureWords.js's own words;
// '' when the file itself is at fault. Walkthru's pdf-open-failure.tsx says
// the same.
export const CANT_REACH_SERVER = 'We can’t reach the server. Check your connection and try again.';
export const SERVER_TROUBLE = 'The problem is on our side, not yours. Try again in a minute.';
export const SIGN_IN_ENDED = 'Your sign-in has ended. Sign in again, then try once more.';

// Safari says "Load failed" where Chrome says "Failed to fetch".
const UNREACHED = /failed to fetch|load failed|importing a module script|dynamically imported module|fake worker|network|offline|internet|connection may have dropped|server response \(0\)/i;
const OURS = /server response \(5\d\d\)|internal server error|bad gateway|service (temporarily )?unavailable|gateway time-?out|statement timeout/i;

// The file store tells someone whose sign-in ran out that the private bucket
// isn't there.
const SIGNED_OUT = /jwt expired|"?exp\\?"? claim|bucket not found/i;

export function pdfServerTrouble(message) {
  const text = String(message ?? '');
  if (UNREACHED.test(text)) return CANT_REACH_SERVER;
  if (SIGNED_OUT.test(text)) return SIGN_IN_ENDED;
  return OURS.test(text) ? SERVER_TROUBLE : '';
}
