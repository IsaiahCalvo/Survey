// Rename, delete and share are owner-only on the server (RLS). The UI greys
// them out for a shared viewer/editor instead of failing with a raw error.
export function canManageDocument(raw, userId) {
  return Boolean(raw && ((userId && raw.user_id === userId) || raw.my_role === 'owner'));
}

// A locked document keeps its name and its project, and can't be deleted,
// until its owner unlocks it. The same rule and words in all three apps
// (KAL-1001). It can still be opened, copied, downloaded and shared.
export function lockedBlock(raws, verb) {
  if (!['rename', 'move', 'delete'].includes(verb)) return null;
  const list = Array.isArray(raws) ? raws : [];
  if (!list.some((raw) => raw?.locked_at != null)) return null;
  return list.length > 1
    ? `Some of these are locked. Unlock them to ${verb} them.`
    : `This document is locked. Unlock it to ${verb} it.`;
}

// For a multi-selection: null when every selected document can be managed
// (null, not false: SelectModeButtons reads `can: false` as "off"),
// otherwise the reason (used as the disabled tooltip).
export function manageSelectionBlock(raws, userId, verb) {
  const list = Array.isArray(raws) ? raws : [];
  if (list.every((raw) => canManageDocument(raw, userId))) return lockedBlock(list, verb);
  return `Only the owner can ${verb} ${list.length > 1 ? 'some of these' : 'this'}`;
}

// Send to Walkthru or Plot stays with the people who can edit (SUITE-RULES, The
// Share menu): why it is off for someone who may only look or comment, or null.
export function sendBlockReason(raw, userId) {
  if (canManageDocument(raw, userId)) return null;
  return looksOnly(raw?.my_role) ? 'View only. Ask the owner if you need to edit.' : null;
}

const looksOnly = (role) => role === 'viewer' || role === 'commenter';

// The project a document is in, when this person may only look at it: a copy
// can't go there, the database refuses it.
export const cannotAddBeside = (raw) => looksOnly(raw?.project_role);

// Copying a file out of a project is refused to its viewers, as on the
// project's own page (projectFilePermissions.js): the copy would be theirs to
// edit. A document shared on its own can be copied.
export function copyBlock(raws, userId) {
  const list = Array.isArray(raws) ? raws : [];
  if (!list.some((raw) => cannotAddBeside(raw) && looksOnly(raw.my_role) && !canManageDocument(raw, userId))) return null;
  return list.length > 1
    ? 'Some of these are in a project you can only view, so you can’t copy them.'
    : 'You can only view this project, so you can’t copy its documents.';
}

// Share on one document: why it is off, or null. A file kept only on this
// device can't be shared at all, owner or not, so it says that instead of
// "Only the owner can share this" (round 4 audit, r4d #5).
export function shareBlockReason(raw, userId) {
  if (raw?.device_file) {
    return userId
      ? 'Files on this device can’t be shared. Save it to your account first.'
      : 'Files on this device can’t be shared. Sign in and save it to your account first.';
  }
  return manageSelectionBlock([raw], userId, 'share');
}
