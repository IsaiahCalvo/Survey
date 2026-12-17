/* KAL-907 round 5 (audit S2): the name the account chip and the account
   menu show. The profile's display name, unless it is empty or is an email
   (an account made with no name stores its email there); then the part of
   the email before the @, as typed. So the menu head never prints the
   email twice and the chip never wraps an address onto two lines. Walkthru
   and Plot use the same rule. */
const EMAIL_LIKE = /^[^\s@]+@[^\s@]+$/;

export function accountDisplayName(user, fallback = 'You') {
  const email = String(user?.email || '').trim();
  const name = String(user?.name || '').trim();
  if (name && !EMAIL_LIKE.test(name)) return name;
  const local = (name || email).split('@')[0];
  return local || fallback;
}
