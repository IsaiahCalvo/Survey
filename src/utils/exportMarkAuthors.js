// Who made each mark, for the Author (/T) of an exported PDF, XFDF or zip.
import { getAnnotationAuthorId } from '../lib/collab/permissionScope.js';

const markMaker = (obj) => getAnnotationAuthorId(obj) || getAnnotationAuthorId(obj?.data?.legacyCallout) || getAnnotationAuthorId(obj?.originalCallout);

/** In a project's export: the project's member first, then whoever else the document knows. */
export const memberMarkAuthor = (lookupMember, documentPeople) => (obj) => {
  const id = markMaker(obj);
  return (id && lookupMember?.(id)?.name) || documentPeople(obj);
};

/**
 * -> (mark) => name or null. The person's own marks carry their own name;
 * others' marks the name the document knows them by; an unknown maker none,
 * never the exporter's.
 */
export function markAuthorNamer(user, people = [], labelOf = (person) => person?.name || null) {
  const own = user?.user_metadata?.full_name || user?.name || user?.email || null;
  const names = new Map(people.map((person) => [String(person.id), labelOf(person)]));
  return (obj) => {
    const id = markMaker(obj);
    if (!id) return null;
    if (user?.id && String(id) === String(user.id)) return own;
    return names.get(String(id)) || null;
  };
}

/** The same, with the document's people read first. Offline, only the person's own name is known. */
export async function loadMarkAuthorNamer(client, documentId, user) {
  const { listCommentPeople, personLabel } = await import('../services/markComments.js');
  const people = client && documentId ? await listCommentPeople(client, documentId).catch(() => []) : [];
  return markAuthorNamer(user, people, personLabel);
}
