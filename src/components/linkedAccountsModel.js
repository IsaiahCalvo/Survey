// Settings > Connected services (KAL-917, Isaiah 2026-12-08): one row per
// account, and each row shows ONE state with ONE button. Microsoft used to
// show twice, once for OneDrive ("Reconnect") and once as a sign-in method
// ("Unlink"), so it read as linked and not linked at the same time.
//
// States, in the order they win:
//   reconnect  the OneDrive sign-in ran out; the one thing to do is Reconnect.
//              Only when the server has no OneDrive sign-in for this account:
//              a browser's own Microsoft sign-in ends after a day, and syncing
//              goes on without it (KAL-1088)
//   linked     linked for sign-in, OneDrive or both; the button is Unlink
//   checking   still being read; no button yet
//   unknown    whether OneDrive is linked could not be read; the button is Try again
//   none       not linked; the button is Link
// The Kal Voe account row is the account itself: it has no button.
//
// `drives` is what the server keeps for the account (sheet-sync `status`): the
// OneDrive or Google Drive a person connected in New / Import, Save to
// OneDrive…, a live sheet, or in Walkthru or Plot. Settings used to leave it
// out and said "Not linked" while OneDrive worked (KAL-1053).
//   { checking } still being read, { failed } could not be read, or
//   { microsoft: { connected, email }, google: { connected, email } }

const identityEmail = (identity) => identity?.identity_data?.email || '';

const CHECKING = { state: 'checking', status: 'Checking\u2026', action: null };
const UNKNOWN = { state: 'unknown', status: 'We couldn\u2019t check this link. Check your connection.', action: 'retry' };

export function linkedAccountRows({ user, identities = [], ms = {}, drives = {}, showGoogle = true }) {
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
  const oneDrive = Boolean(ms.isAuthenticated || drives.microsoft?.connected);
  if (ms.needsReconnect && drives.checking) {
    rows.push({ key: 'microsoft', label: 'Microsoft', ...CHECKING });
  } else if (ms.needsReconnect && drives.failed) {
    rows.push({ key: 'microsoft', label: 'Microsoft', ...UNKNOWN });
  } else if (ms.needsReconnect && !drives.microsoft?.connected) {
    rows.push({
      key: 'microsoft',
      label: 'Microsoft',
      state: 'reconnect',
      status: 'Sign-in ran out. Reconnect to keep OneDrive syncing.',
      action: 'reconnect',
    });
  } else if (oneDrive || (azure.length && !ms.linkUnknown && !ms.checking && !drives.checking && !drives.failed)) {
    const uses = [azure.length ? 'sign-in' : null, oneDrive ? 'OneDrive' : null].filter(Boolean).join(' and ');
    rows.push({
      key: 'microsoft',
      label: 'Microsoft',
      state: 'linked',
      status: `Linked as ${msEmail || drives.microsoft?.email || identityEmail(azure[0]) || 'your Microsoft account'} · ${uses}`,
      action: 'unlink',
      // The only way this person signs in, and no OneDrive to let go of:
      // unlinking it would leave no way back in.
      unlinkBlocked: !oneDrive && azure.length > 0 && onlySignIn,
      identities: azure,
      driveName: oneDrive ? 'OneDrive' : null,
      usedToSignIn: azure.length > 0 && !onlySignIn,
    });
  } else if (ms.checking || drives.checking) {
    rows.push({ key: 'microsoft', label: 'Microsoft', ...CHECKING });
  } else if (ms.linkUnknown || drives.failed) {
    rows.push({ key: 'microsoft', label: 'Microsoft', ...UNKNOWN });
  } else {
    rows.push({ key: 'microsoft', label: 'Microsoft', state: 'none', status: 'Not linked', action: 'link' });
  }

  const google = identities.filter((identity) => identity.provider === 'google');
  const googleDrive = Boolean(drives.google?.connected);
  if (showGoogle || google.length || googleDrive) {
    const row = { key: 'google', label: 'Google' };
    if (googleDrive || (google.length && !drives.checking && !drives.failed)) {
      const uses = [google.length ? 'sign-in' : null, googleDrive ? 'Google Drive' : null].filter(Boolean).join(' and ');
      rows.push({
        ...row,
        state: 'linked',
        status: `Linked as ${drives.google?.email || identityEmail(google[0]) || 'your Google account'} \u00b7 ${uses}`,
        action: 'unlink',
        unlinkBlocked: !googleDrive && onlySignIn,
        identities: google,
        driveName: googleDrive ? 'Google Drive' : null,
        usedToSignIn: google.length > 0 && !onlySignIn,
      });
    } else if (drives.checking) rows.push({ ...row, ...CHECKING });
    else if (drives.failed) rows.push({ ...row, ...UNKNOWN });
    else rows.push({ ...row, state: 'none', status: 'Not linked', action: 'link' });
  }
  return rows;
}

// Unlink asks first (#2564): one stray click used to drop the account at once.
export function unlinkConfirmWords(row) {
  const lost = [
    row.driveName ? `open your ${row.driveName} files` : null,
    row.usedToSignIn ? `sign in with ${row.label}` : null,
  ];
  return {
    title: `Unlink ${row.label}?`,
    message: `You won\u2019t be able to ${lost.filter(Boolean).join(' or ')} until you link it again.`,
    confirmLabel: 'Unlink',
  };
}
