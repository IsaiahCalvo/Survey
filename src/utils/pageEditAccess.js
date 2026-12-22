// Why this person can't change the open document's pages right now, in words,
// or null when they can. The Pages panel, the page menu and Undo / Redo of a
// page step all ask here (KAL-975): marks on a locked document are turned
// down by the server, but a page change rewrites the PDF itself, so it would
// stay and leave every mark on the wrong sheet.

const BLOCKED_TEXT = {
  locked: 'This document is locked. Unlock it to change its pages.',
  archived: 'This document is in Archive. Restore it to change its pages.',
  'view-only': 'You can view this document but not change its pages.',
};

/**
 * @param {object} o
 * @param {boolean} [o.documentLocked]  the document is signed off
 * @param {boolean} [o.accessRevoked]   this person was removed from it
 * @param {boolean} [o.canEdit]         owner or editor (false for a Viewer or
 *                                      Commenter)
 * @param {string|null} [o.blockedReason] why the server refused the last edit
 *                                      (PDFViewer's editBlockedReason)
 * @returns {string|null}
 */
export function pageEditRefusal({ documentLocked = false, accessRevoked = false, canEdit = true, blockedReason = null } = {}) {
  if (documentLocked) return BLOCKED_TEXT.locked;
  if (accessRevoked) return 'You can no longer edit this document.';
  if (blockedReason) return BLOCKED_TEXT[blockedReason] || 'You can no longer edit this document.';
  if (!canEdit) return BLOCKED_TEXT['view-only'];
  return null;
}
