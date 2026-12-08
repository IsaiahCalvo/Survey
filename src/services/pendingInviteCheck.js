/* One live invite per address (the Share dialogs of Walkthru and Plot refuse
 * a second one too). A second invite to someone who already has a pending,
 * unexpired one is refused with the same words Plot uses; Resend invite is
 * the way to email them again. Document invites have a database index for
 * this (KAL-284); project and template invites check here first. An expired
 * invite does not count: inviting again is how its owner starts over. */

export const ALREADY_INVITED_WORDS = "They're already invited. Press Resend invite to email them again";

/**
 * True when `email` has a live pending invite on this item.
 * A failed read answers false: the insert then decides, as before.
 */
export async function hasPendingInvite(client, { table, column, id, email, now = Date.now() }) {
  if (!email || !id) return false;
  try {
    const { data, error } = await client
      .from(table)
      .select('id')
      .eq(column, id)
      .eq('target_email', email)
      .is('revoked_at', null)
      .is('accepted_at', null)
      .gt('expires_at', new Date(now).toISOString())
      .limit(1);
    if (error) return false;
    return Array.isArray(data) && data.length > 0;
  } catch (_e) {
    return false;
  }
}
