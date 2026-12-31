/* Documents preview "Team": the document's owner (uploader) first, then its
 * active collaborators, one row per person. Rows come from
 * getDocumentCollaborators (document_collaborators, which carries `email`);
 * the owner's name comes from get_document_owner_profile (ownerProfile).
 * Tests: tests/documentTeam.test.mjs.
 */

/* An account with no name typed in carries its email as its name: show the part
 * before the @, as the picture's menu and Walkthru's Team do. */
const nameOf = (person) => {
  const named = person?.name === person?.email ? '' : person?.name;
  return named || person?.user_metadata?.full_name
    || (person?.email ? String(person.email).split('@')[0] : '');
};

export function documentTeamRows(doc, collaborators, currentUser, ownerProfile = null) {
  const rows = [];
  const seen = new Set();
  const list = Array.isArray(collaborators) ? collaborators : [];
  const ownerId = doc?.user_id || null;
  if (ownerId) {
    const ownerRow = list.find((c) => c?.user_id === ownerId);
    const isMe = currentUser?.id && currentUser.id === ownerId;
    const name = (isMe ? nameOf(currentUser) : '') || nameOf(ownerRow?.user || ownerRow)
      || (ownerProfile?.user_id === ownerId ? nameOf(ownerProfile) : '') || 'Owner';
    rows.push({ id: ownerId, name, role: 'owner', isMe: Boolean(isMe) });
    seen.add(ownerId);
  }
  for (const c of list) {
    const id = c?.user_id;
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const isMe = currentUser?.id && currentUser.id === id;
    const name = (isMe ? nameOf(currentUser) : '') || nameOf(c.user || c) || 'Collaborator';
    rows.push({ id, name, role: String(c.role || 'viewer').toLowerCase(), isMe: Boolean(isMe) });
  }
  return rows;
}
