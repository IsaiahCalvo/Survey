// Settings > Sign-in and security, for all three apps (KAL-1088): what the
// account has (a password, passkeys, two-step sign-in, Google, Microsoft), the
// rows that say so, and "Sign out everywhere else". Survey holds the one copy;
// Walkthru and Plot carry it byte for byte. It must import nothing.
//
// It only reads. A way in is added, changed or removed on the accounts page
// (accounts.kalvoe.com/password and /security), never in an app.

const COMPANIES = [['google', 'Google'], ['azure', 'Microsoft']];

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
 *   linked      'google' and 'azure', the ones it can sign in with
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
    linked: COMPANIES.map(([id]) => id).filter((id) => providers.includes(id)),
    company,
  };
}

/** Ends every other sign-in of this account; this one stays. */
export const signOutEverywhereElse = (server) => ask(server, '/logout?scope=others', 'POST');

const listed = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

/**
 * The rows, top to bottom: { key, title, hint, state, button, page }. `state`
 * is a word such as On; `page` is the accounts page the button opens. Before
 * the answer (`now` null) each row stands with its plain words and its button,
 * so nothing moves when the answer comes.
 */
export function signInSecurityRows(now) {
  if (now?.company) {
    return [{ key: 'company', title: 'Your company', hint: 'You sign in through your company, which looks after passwords and two-step sign-in.', state: '', button: '', page: '' }];
  }
  const names = now?.passkeys || [];
  const shown = names.length > 3 ? [...names.slice(0, 2), `${names.length - 2} more`] : names;
  const linked = COMPANIES.filter(([id]) => now?.linked.includes(id)).map(([, name]) => name);
  return [
    {
      key: 'password',
      title: 'Password',
      hint: now && !now.password ? 'You have none: you sign in another way. You can add one.' : 'One password for Survey, Walkthru and Plot.',
      state: '',
      button: now && !now.password ? 'Add password' : 'Change password',
      page: 'password',
    },
    ...(now && !now.passkeys ? [] : [{
      key: 'passkeys',
      title: 'Passkeys',
      hint: names.length ? `${listed(shown)}.` : 'Sign in with your face, your finger or your screen lock.',
      state: now ? String(names.length || 'None') : '',
      button: now && !names.length ? 'Add passkey' : 'Manage',
      page: 'security',
    }]),
    {
      key: 'two-step',
      title: 'Two-step sign-in',
      hint: now?.twoStep ? 'We ask for a code from your phone after your password.' : 'Ask for a code from your phone after your password.',
      state: now ? (now.twoStep ? 'On' : 'Off') : '',
      button: now && !now.twoStep ? 'Turn on' : 'Manage',
      page: 'security',
    },
    {
      key: 'companies',
      title: 'Google and Microsoft',
      hint: linked.length ? `You can sign in with ${listed(linked)}.` : 'Link one to sign in with it.',
      state: '',
      button: 'Manage',
      page: '',
    },
  ];
}

export const SIGN_OUT_ELSEWHERE = Object.freeze({
  title: 'Sign out everywhere else',
  hint: 'Every other browser, phone and computer, in all three apps. This one stays signed in.',
  button: 'Sign out others',
  ask: 'Every other browser, phone and computer signs out of Survey, Walkthru and Plot within the hour. Work one of them has not sent online yet is lost, so open it first if you were working there offline.',
  done: 'Signed out everywhere else. It can take up to an hour to reach every device.',
  failed: 'Could not sign out your other devices.',
});
export const SECURITY_UNREAD = 'We could not check how you sign in. The buttons still work.';
