/* The web address on every invite link Survey hands out.
 *
 * Invite emails always use https://surveytool.app (send-invite-email's
 * CANONICAL_ORIGIN). A copied link used to take the page's own origin, which
 * is "null" in the desktop app (file://), capacitor://localhost on phones,
 * and fell back to https://survey.app, a different site. Copied links now
 * match the email, except on Nightly and a local dev server, which keep
 * their own address so testers stay where they are.
 */
export const INVITE_LINK_ORIGIN = 'https://surveytool.app';

const KEEP_OWN_ORIGIN = new Set([
  INVITE_LINK_ORIGIN,
  'https://surveytool-nightly.vercel.app',
]);

export function inviteLinkOrigin(locationOrigin) {
  const origin = typeof locationOrigin === 'string' ? locationOrigin : '';
  if (KEEP_OWN_ORIGIN.has(origin)) return origin;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin;
  return INVITE_LINK_ORIGIN;
}

export function currentInviteLinkOrigin() {
  const origin = typeof window !== 'undefined' && window.location ? window.location.origin : '';
  return inviteLinkOrigin(origin);
}
