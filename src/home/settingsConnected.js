// Settings > Connected services, for all three apps (KAL-1088): one row per
// drive. Logins with Google and Microsoft are in Sign-in and security
// (settingsSecurity.js). Survey holds the one copy; Walkthru and Plot carry it
// byte for byte. It imports nothing.
//
// They used to be one "Microsoft" and one "Google" row that did both, so "Link
// Google" added a login in one app and a drive in another. Each row shows ONE
// state with ONE button. The states, in the order they win:
//   checking   still being read; no button yet
//   unknown    could not be read; the button is Try again
//   on         connected; the button is Disconnect
//   reconnect  the OneDrive sign-in ran out, and the server has none of its
//              own; the button is Reconnect
//   none       the button is Connect
//
// `drives` is what the server keeps for the account (sheet-sync `status`):
//   { checking }, { failed }, or
//   { microsoft: { connected, email }, google: { connected, email } }.
// `ms` is this browser's own Microsoft sign-in, which older links still use.

const DRIVES = [
  { key: 'onedrive', service: 'microsoft', provider: 'msgraph', icon: 'oneDrive', name: 'OneDrive' },
  { key: 'google-drive', service: 'google', provider: 'google', icon: 'googleDrive', name: 'Google Drive' },
];

export function driveRows({ drives = {}, ms = {} }) {
  return DRIVES.map((drive) => {
    const kept = drives[drive.service];
    const here = drive.service === 'microsoft' ? ms : {};
    const row = (state, line, action, more = {}) => ({ ...drive, state, line, action, on: state === 'on', kept: Boolean(kept?.connected), bad: false, ...more });
    if (kept?.connected || here.linked) return row('on', kept?.email || here.email || 'Connected', 'disconnect');
    if (drives.checking || here.checking) return row('checking', 'Checking\u2026', null);
    if (drives.failed || here.unknown) return row('unknown', 'We couldn\u2019t check this. Check your connection.', 'retry', { bad: true });
    if (here.ranOut) return row('reconnect', 'The sign-in ran out. Reconnect to keep your files in step.', 'reconnect', { bad: true });
    return row('none', 'Not connected', 'connect');
  });
}

// Disconnect asks first (#2564): one stray click used to drop it at once.
// `savesBack`: false in Plot, whose jobs save back to no file.
export const disconnectWords = ({ name }, { savesBack = true } = {}) => ({
  title: `Disconnect ${name}?`,
  message: `You won\u2019t be able to open your ${name} files${savesBack ? ', and files that save back there stop,' : ''} until you connect it again. Nothing in ${name} is deleted.`,
  confirmLabel: 'Disconnect',
});
