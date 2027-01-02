// Settings > Sign-in and security, for all three apps (KAL-1088): what the
// account has (a password, passkeys, two-step sign-in, Google, Microsoft), the
// rows that say so, and "Sign out everywhere else". Survey holds the one copy;
// Walkthru and Plot carry it byte for byte. It must import nothing.
//
// Passwords, passkeys and two-step sign-in change on the accounts page
// (accounts.kalvoe.com/password and /security), never in an app.

/** What a page needs to ask the sign-in server: { url, publicKey, token, fetchImpl }. */
async function ask(server, path, method = 'GET') {
  const answer = await (server.fetchImpl || fetch)(`${server.url}/auth/v1${path}`, {
    method,
    headers: { apikey: server.publicKey, ...(path === '/settings' ? {} : { Authorization: `Bearer ${server.token}` }) },
  });
  if (!answer.ok) throw Object.assign(new Error(`The sign-in server answered ${answer.status}.`), { status: answer.status });
  return answer.status === 204 ? null : answer.json();
}

/**
 * How this account signs in, as the sign-in server has it now. Throws when it
 * can't be read, so "none" is never a guess.
 *   password    it has one
 *   twoStep     two-step sign-in is on
 *   passkeys    their names, or null where the account can't have any
 *   identities  the sign-in server's own rows, one for each way in
 *   company     it signs in through its company, which looks after the rest
 */
export async function readSignInSecurity(server) {
  const [user, settings] = await Promise.all([ask(server, '/user'), ask(server, '/settings')]);
  const providers = (user.identities || []).map((row) => String(row.provider));
  const company = providers.some((name) => name.startsWith('sso:'));
  const keys = settings?.passkeys_enabled === true && !company ? await ask(server, '/passkeys') : null;
  return {
    password: providers.includes('email'),
    twoStep: (user.factors || []).some((factor) => factor?.status === 'verified'),
    passkeys: keys && (Array.isArray(keys) ? keys : keys.passkeys || []).map((key) => key.friendly_name || 'Passkey'),
    identities: user.identities || [],
    company,
  };
}

/** Ends every other sign-in of this account; this one stays. */
export const signOutEverywhereElse = (server) => ask(server, '/logout?scope=others', 'POST');

const listed = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

/**
 * The rows, top to bottom: { key, line, state, button, page }. `key` is the
 * setting's id in settingsSections.js, which has its name; `state` is a word
 * such as On; `page` is the accounts page the button opens. Before the answer
 * (`now` null) each row stands with its button, so nothing moves when it comes.
 */
export function signInSecurityRows(now) {
  if (now?.company) {
    return [{ key: 'company', name: 'Your company', line: 'You sign in through your company, which looks after passwords and two-step sign-in.', state: null, button: '', page: '' }];
  }
  const names = now?.passkeys || [];
  const shown = names.length > 3 ? [...names.slice(0, 2), `${names.length - 2} more`] : names;
  return [
    {
      key: 'password',
      line: now && !now.password ? 'Add one to sign in without Google or Microsoft.' : 'One password for all three apps.',
      state: null,
      button: now && !now.password ? 'Add' : 'Change',
      page: 'password',
    },
    ...(now && !now.passkeys ? [] : [{
      key: 'passkeys',
      line: names.length ? listed(shown) : 'Your face, your finger or your screen lock instead of a password.',
      state: now ? String(names.length || 'None') : '',
      button: now && !names.length ? 'Add' : 'Manage',
      page: 'security',
    }]),
    {
      key: 'two-step',
      line: 'A code from your phone after your password.',
      state: now ? (now.twoStep ? 'On' : 'Off') : '',
      button: now && !now.twoStep ? 'Turn on' : 'Manage',
      page: 'security',
    },
  ];
}

const LOGINS = [
  { key: 'sign-in-google', provider: 'google', icon: 'google', name: 'Google' },
  { key: 'sign-in-microsoft', provider: 'azure', icon: 'microsoft', name: 'Microsoft' },
];

/**
 * The logins with another company's account: { key, provider, icon, name, on, line, action, identities, why }.
 * `identities` null: still being read. `hidden` names the ones this device
 * can't add (Google in the phone apps); one that is there still shows.
 */
export function signInRows({ identities, hidden = [] }) {
  return LOGINS.flatMap((login) => {
    const mine = (identities || []).filter((one) => one.provider === login.provider);
    if (!mine.length && hidden.includes(login.provider)) return [];
    if (!identities) return [{ ...login, on: false, line: null, action: null, identities: [], why: '' }];
    if (!mine.length) return [{ ...login, on: false, line: 'Not added', action: 'add', identities: [], why: '' }];
    const only = identities.length <= mine.length;
    return [{
      ...login, on: true, line: mine[0].identity_data?.email || 'On', action: 'remove', identities: mine,
      why: only ? 'This is the only way you sign in. Add a password or another login first.' : '',
    }];
  });
}

export const removeLoginWords = ({ name }) => ({
  title: `Stop signing in with ${name}?`,
  message: `You sign in another way from now on. Your ${name} files stay connected.`,
  confirmLabel: 'Remove',
  danger: true,
});

export const SIGN_OUT_ELSEWHERE = Object.freeze({
  title: 'Sign out everywhere else?',
  line: 'Every other browser, phone and computer. This one stays signed in.',
  button: 'Sign out',
  confirm: 'Sign out others',
  ask: 'Every other browser, phone and computer signs out of Survey, Walkthru and Plot within the hour. Work one of them has not sent online yet is lost, so open it first if you were working there offline.',
  done: 'Signed out everywhere else. It can take up to an hour to reach every device.',
  failed: 'Could not sign out your other devices.',
});
export const SECURITY_UNREAD = 'We couldn\u2019t check how you sign in. The buttons still work.';
