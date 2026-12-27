// src/services/excelReviewMessages.js
//
// Turns an import-review reason code (the `reason` on a pendingImportReview entry — see
// PDFViewer's executeExcelImport / executeAutoExcelImport) into a short plain-English
// sentence for the red review icon's hover tooltip in the Survey panel. Keep these in
// PLAIN ENGLISH: the surveyor reads them, not a developer. No codenames, no jargon.

const MESSAGES = Object.freeze({
  // Tracking-identity problems on a row that already maps to a Survey Marker.
  'duplicate-rowid': 'Two Excel rows share this item’s tracking ID. Choose which one is the original.',
  duplicate: 'Two Excel rows share this item’s tracking ID. Choose which one is the original.',
  'unknown-rowid': 'This row’s tracking ID isn’t one this survey handed out. To clear it, delete the row in Excel and save, then push to Excel to put it back.',
  unknown: 'This row’s tracking ID isn’t one this survey handed out. To clear it, delete the row in Excel and save, then push to Excel to put it back.',
  foreign: 'This row looks like it came from a different survey. To clear it, delete the row in Excel and save, then push to Excel to put it back.',
  'wrong-scope': 'In Excel this item is filed under a different category. To clear it, delete the row in Excel and save, then push to Excel to put it back.',
  malformed: 'This row’s tracking ID is damaged and can’t be read. To clear it, delete the row in Excel and save, then push to Excel to put it back.',
  ambiguous: 'This row could match more than one item. Choose which one it belongs to.',
  // The same, by the names the matcher gives them (rowImportMatcher.js).
  'foreign-rowid': 'This row looks like it came from a different survey. To clear it, delete the row in Excel and save, then push to Excel to put it back.',
  'wrong-scope-rowid': 'In Excel this item is filed under a different category. To clear it, delete the row in Excel and save, then push to Excel to put it back.',
  'malformed-rowid': 'This row’s tracking ID is damaged and can’t be read. To clear it, delete the row in Excel and save, then push to Excel to put it back.',
  'ambiguous-identity': 'This row could match more than one item. Choose which one it belongs to.',
  'paste-above': 'Two Excel rows share this item’s tracking ID. Choose which one is the original.',
  // A Survey Marker the sheet no longer lists (flag only — never auto-deleted).
  'candidate-delete': 'This item is no longer in the linked Excel sheet. Delete it here too, or push to Excel to put its row back.',
  // The server holds the whole row when its entity is not one of the template's (KAL-971).
  'unknown-entity': 'This row’s entity isn’t in the template, so the row wasn’t imported. Add it here or fix it in Excel.',
  // The same item was edited in both places before syncing (Amendment #6).
  conflict: 'This item was changed in both Excel and the app. Choose which version to keep.'
});

const DEFAULT_MESSAGE = 'This row needs your review before it can sync.';

/**
 * @param {string} reason  the review reason code
 * @returns {string} a plain-English explanation suitable for a hover tooltip
 */
export const reviewReasonMessage = (reason) => {
  if (typeof reason === 'string' && Object.prototype.hasOwnProperty.call(MESSAGES, reason)) {
    return MESSAGES[reason];
  }
  return DEFAULT_MESSAGE;
};

/**
 * The reason behind a server outcome. The server answers 'review' for every row it
 * holds; why is in the opId it echoes: `del#...` for a row gone from the sheet, else
 * `<scope>#<row>#<decision>`.
 * @param {{outcome?: string, opId?: string}} result
 * @returns {string}
 */
export const serverOutcomeReason = ({ outcome, opId } = {}) => {
  if (outcome !== 'review' || typeof opId !== 'string') return outcome;
  if (opId.startsWith('del#')) return 'candidate-delete';
  const decision = opId.slice(opId.lastIndexOf('#') + 1);
  return Object.prototype.hasOwnProperty.call(MESSAGES, decision) ? decision : outcome;
};

/**
 * Names the one hold the server gives no reason for that the sheet itself explains: the
 * row's entity was changed to one the template does not have (exact id or name, as the
 * server checks it). Any other reason stays as it was.
 * @returns {string}
 */
export const heldRowReason = (reason, { excelEntity, appEntity, entities } = {}) => {
  const typed = String(excelEntity ?? '');
  if (reason !== 'review' || !typed.trim() || typed === String(appEntity ?? '')) return reason;
  return (entities || []).some((e) => e?.id === typed || e?.name === typed) ? reason : 'unknown-entity';
};

export const REVIEW_REASON_MESSAGES = MESSAGES;
export const DEFAULT_REVIEW_MESSAGE = DEFAULT_MESSAGE;

/** "1 row needs your choice." / "2 rows need your choice." for the sync toast. */
export const rowsNeedYourChoice = (count) => (count === 1 ? '1 row needs your choice.' : `${count} rows need your choice.`);
