// What went wrong with a OneDrive or SharePoint file, in plain words. The
// Graph SDK's own messages ("Failed to fetch", "The resource could not be
// found.") say nothing a person can act on.

import { isOwnSentence } from '../utils/failureWords.js';

const NETWORK = /failed to fetch|networkerror|load failed|network request failed|network connection/i;

/** True when Microsoft was never reached (offline, a dropped connection). */
export function isMicrosoftUnreachable(err) {
  // The Graph SDK reports a fetch that never got an answer as status -1.
  return err?.offline === true || Number(err?.statusCode) === -1 || NETWORK.test(String(err?.message || ''));
}

/** The file changed, or one with this name appeared, since Survey last looked. */
export const isMicrosoftConflict = (err) => [409, 412].includes(Number(err?.statusCode));

/**
 * Words for `err`. Survey's own messages (no Graph status) pass through;
 * anything unknown says `fallback`.
 */
export function microsoftProblem(err, fallback = 'Microsoft could not finish that. Try again.') {
  if (isMicrosoftUnreachable(err)) return 'Could not reach Microsoft. Check your connection and try again.';
  const status = Number(err?.statusCode);
  if (err?.code === 'quotaLimitReached' || status === 507) return 'There is no room left in that OneDrive. Free up space or pick another folder.';
  if (status === 401) return 'Your Microsoft sign-in has ended. Connect Microsoft again.';
  if (status === 403) return 'Your Microsoft account does not have access to that file or folder.';
  if (status === 404 || status === 410) return 'That file or folder was moved or deleted.';
  if (isMicrosoftConflict(err)) return 'Someone changed this file just now. Choose again.';
  if (status === 413) return 'That file is too big for OneDrive to take in one go.';
  if (status === 423) return 'That file is open or locked in OneDrive. Close it there, then try again.';
  if (status === 429 || status === 503) return 'Microsoft is busy. Try again in a moment.';
  if (Number.isFinite(status) && status > 0) return fallback;
  return isOwnSentence(err?.message) ? err.message : fallback;
}
