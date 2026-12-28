// Settings > Connected services (KAL-917, Isaiah 2026-12-08): one row per
// account, and each row shows ONE state with ONE button. Microsoft used to
// show twice, once for OneDrive ("Reconnect") and once as a sign-in method
// ("Unlink"), so it read as linked and not linked at the same time.
//
// States, in the order they win:
//   reconnect  the OneDrive sign-in ran out; the one thing to do is Reconnect
//   linked     linked for sign-in, OneDrive or both; the button is Unlink
//   checking   still being read; no button yet
//   unknown    whether OneDrive is linked could not be read; the button is Try again
//   none       not linked; the button is Link
// The Kal Voe account row is the account itself: it has no button.

const identityEmail = (identity) => identity?.identity_data?.email || '';

export function linkedAccountRows({ user, identities = [], ms = {}, showGoogle = true }) {
  const rows = [];
  rows.push({
    key: 'kalvoe',
    label: 'Kal Voe account',
    state: 'signed-in',
    status: user?.email ? `Signed in as ${user.email}` : 'Signed in',
    action: null,
  });

  const azure = identities.filter((identity) => identity.provider === 'azure');
  const msEmail = ms.account?.username || ms.account?.email || ms.account?.name || '';
  const onlySignIn = identities.length <= 1;
  if (ms.needsReconnect) {
    rows.push({
      key: 'microsoft',
      label: 'Microsoft',
      state: 'reconnect',
      status: 'Sign-in ran out. Reconnect to keep OneDrive syncing.',
      action: 'reconnect',
    });
  } else if (ms.isAuthenticated || (azure.length && !ms.linkUnknown && !ms.checking)) {
    const uses = [azure.length ? 'sign-in' : null, ms.isAuthenticated ? 'OneDrive' : null].filter(Boolean).join(' and ');
    rows.push({
      key: 'microsoft',
      label: 'Microsoft',
      state: 'linked',
      status: `Linked as ${msEmail || identityEmail(azure[0]) || 'your Microsoft account'} · ${uses}`,
      action: 'unlink',
      // The only way this person signs in, and no OneDrive to let go of:
      // unlinking it would leave no way back in.
      unlinkBlocked: !ms.isAuthenticated && azure.length > 0 && onlySignIn,
      identities: azure,
      usesOneDrive: Boolean(ms.isAuthenticated),
      usedToSignIn: azure.length > 0 && !onlySignIn,
    });
  } else if (ms.checking) {
    rows.push({ key: 'microsoft', label: 'Microsoft', state: 'checking', status: 'Checking\u2026', action: null });
  } else if (ms.linkUnknown) {
    rows.push({ key: 'microsoft', label: 'Microsoft', state: 'unknown', status: 'We couldn\u2019t check this link. Check your connection.', action: 'retry' });
  } else {
    rows.push({ key: 'microsoft', label: 'Microsoft', state: 'none', status: 'Not linked', action: 'link' });
  }

  const google = identities.filter((identity) => identity.provider === 'google');
  if (showGoogle || google.length) {
    rows.push(google.length
      ? {
        key: 'google',
        label: 'Google',
        state: 'linked',
        status: `Linked as ${identityEmail(google[0]) || 'your Google account'} · sign-in`,
        action: 'unlink',
        unlinkBlocked: onlySignIn,
        identities: google,
      }
      : { key: 'google', label: 'Google', state: 'none', status: 'Not linked', action: 'link' });
  }
  return rows;
}

// Unlink asks first (#2564): one stray click used to drop the account at once.
export function unlinkConfirmWords(row) {
  const lost = row.key === 'microsoft'
    ? [row.usesOneDrive ? 'open your OneDrive files' : null, row.usedToSignIn ? 'sign in with Microsoft' : null]
    : [`sign in with ${row.label}`];
  return {
    title: `Unlink ${row.label}?`,
    message: `You won\u2019t be able to ${lost.filter(Boolean).join(' or ')} until you link it again.`,
    confirmLabel: 'Unlink',
  };
}
