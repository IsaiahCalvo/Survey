import { fileDidNotCome } from '../../supabase/functions/_shared/services/pdfCacheMetadata.js';

// A PDF that could not be fetched is not a broken file. These say what is
// wrong with the connection or the server, in failureWords.js's own words;
// '' when the file itself is at fault. Walkthru's pdf-open-failure.tsx says
// the same.
export const CANT_REACH_SERVER = 'We can’t reach the server. Check your connection and try again.';
export const SERVER_TROUBLE = 'The problem is on our side, not yours. Try again in a minute.';
// Something between the person and the server answered in its place.
export const FILE_BLOCKED = 'The file didn’t come through. Your network may be blocking it. Try again, or use another connection.';
export const SIGN_IN_ENDED = 'Your sign-in has ended. Sign in again, then try once more.';

// Safari says "Load failed" where Chrome says "Failed to fetch".
const UNREACHED = /failed to fetch|load failed|importing a module script|dynamically imported module|fake worker|network|offline|internet|connection may have dropped|server response \(0\)/i;
const OURS = /server response \(5\d\d\)|\bHTTP 5\d\d\b|internal server error|bad gateway|service (temporarily )?unavailable|gateway time-?out|statement timeout/i;

// The file store tells someone whose sign-in ran out that the private bucket
// isn't there.
const SIGNED_OUT = /jwt expired|"?exp\\?"? claim|bucket not found/i;

export function pdfServerTrouble(message) {
  const text = String(message ?? '');
  if (/web page answered in the server/.test(text)) return FILE_BLOCKED;
  if (UNREACHED.test(text)) return CANT_REACH_SERVER;
  if (SIGNED_OUT.test(text)) return SIGN_IN_ENDED;
  if (OURS.test(text)) return SERVER_TROUBLE;
  return fileDidNotCome({ message: text }) || /server response \(4\d\d\)/i.test(text) ? FILE_BLOCKED : '';
}
