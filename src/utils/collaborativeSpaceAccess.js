import { templateForDocumentMarkers } from './surveyLastTemplate.js';

/**
 * Advanced Survey entitlement is always required to manage Spaces and Regions.
 * On shared documents, the collaborator must also hold an editing role.
 *
 * A paid plan never upgrades a shared document's viewer role, and an editor
 * role never bypasses the user's personal plan.
 */
export function canManageCollaborativeSpaces({
  hasAdvancedSurvey,
  documentId,
  documentOwnerId,
  viewerId,
  documentRole,
}) {
  if (!hasAdvancedSurvey) return false;
  if (!documentId) return true;
  if (!viewerId) return false;
  if (documentOwnerId && documentOwnerId === viewerId) return true;
  return documentRole === 'editor' || documentRole === 'owner';
}

/**
 * May someone without Pro open Survey on this document? Yes when another
 * person owns it, asked them in to edit, and a walk is already on it (its
 * markers belong to a template they can see). Also yes on a walk they added
 * to a Project themselves, when its devices use the Project lead's template
 * (KAL-1005).
 */
export function canOpenSharedWalk({ documentOwnerId, viewerId, documentRole, markers, templates, inProject = false }) {
  if (!documentOwnerId || !viewerId) return false;
  if (documentOwnerId === viewerId) return Boolean(inProject && templateForDocumentMarkers(markers, templates)?.sharedFrom);
  if (documentRole !== 'editor') return false;
  return Boolean(templateForDocumentMarkers(markers, templates));
}
