// Settings, Notifications: which emails a person wants. The choice is on the
// account, in user_metadata.email_off: a list that may hold 'mentions' (someone
// mentions me) and 'assigned' (something is assigned to me). No list, or
// anything else there, means every email is on. The app writes it; the server
// reads it from the recipient's own account, never from a request. Imports
// nothing. Walkthru's mention emails ask the same in SQL
// (walkthru.claim_annotation_comment_mentions).

/** Whether this auth user wants emails of this kind: 'mentions' or 'assigned'. */
export function wantsEmail(user, kind) {
  const meta = user?.user_metadata ?? user?.raw_user_meta_data;
  const off = meta?.email_off;
  return !(Array.isArray(off) && off.includes(kind));
}
