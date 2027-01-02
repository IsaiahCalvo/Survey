import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

const HUB_SHELL = read('../src/home/HubShell.jsx');
const SURVEY_HUB = read('../src/home/SurveyHub.jsx');
const DASHBOARD = read('../src/Dashboard.jsx');
const ACCOUNT_SETTINGS = read('../src/components/AccountSettings.jsx');
const HUB_CSS = read('../src/home/hub.css');

// KAL-1001 (E4): with no account Home shows Plot's Guest face, and its menu
// opens Settings (Appearance), the shortcuts, help and the desktop app.
test('signed-out hub chrome is the Guest face with the full menu and Sign in at its foot', () => {
  const profileMenu = HUB_SHELL.slice(
    HUB_SHELL.indexOf('const ProfileMenu'),
    HUB_SHELL.indexOf('const MobileRailNav'),
  );

  assert.match(profileMenu, /const guest = !user;/);
  assert.match(profileMenu, /const name = guest \? 'Guest' : accountDisplayName\(user, userName\);/);
  assert.match(profileMenu, /email \|\| 'Not signed in'/);
  assert.match(profileMenu, /guest \? 'On this device' : resolvedMeta/);
  // Sign in takes the Sign out row's place, last in the menu.
  assert.match(profileMenu, /\{guest \? \(\s*<button type="button" role="menuitem"[^\n]*onSignIn && onSignIn\(\); \}\}>\s*<Icon name="login"[^\n]*Sign in\s*<\/button>\s*\) : confirmSignOut/);
});

test('the shared Dashboard-to-Hub path opens authentication for guests', () => {
  assert.match(DASHBOARD, /onSignIn=\{onShowAuthModal\}/);
  assert.match(SURVEY_HUB, /onSignIn,/);
  assert.match(SURVEY_HUB, /HubChromeContext\.Provider\s+value=\{\{[^}]*,\s*onSignIn\s*[,}]/);
});

test('with no account Settings opens on what this device keeps, never on account parts', () => {
  assert.match(SURVEY_HUB, /const openSettings = \(\) => \{\s*setSettingsOpen\(true\);/);
  assert.match(SURVEY_HUB, /onSignIn=\{onSignIn\}/);
  // Which sections a guest has: tests/settingsSections1088.test.mjs.
  assert.match(ACCOUNT_SETTINGS, /const signedIn = Boolean\(user\);\s*const sections = useMemo\(\(\) => settingsSections\('survey', \{ signedIn \}\)/);
  // Account is the Sign in card alone: no name, Sign out or Delete account.
  const page = ACCOUNT_SETTINGS.slice(ACCOUNT_SETTINGS.indexOf('function AccountPage'));
  assert.ok(page.indexOf('if (!user) {') < page.indexOf('<Row id="sign-out"'));
  assert.match(page, /if \(!user\) \{\s*return \(\s*<Part>\s*<Row name="Not signed in"[^]*?onClick=\{signIn\}>Sign in<\/Button><\/Row>\s*<\/Part>\s*\);/);
  // Connected services too, and Privacy leaves out what the account keeps.
  assert.match(read('../src/components/SettingsConnected.jsx'), /if \(!user\) \{\s*return \([^]*?Sign in<\/Button>/);
  const pages = read('../src/components/SettingsPages.jsx');
  for (const kept of [/\{user && <ChoiceRow id="start"/, /\{user && isFeatureOn\('guest-links'\) && <GuestLinks/, /\{user && <SwitchRow id="improve"/, /\{user && \(\s*<Part title="Your data">/]) assert.match(pages, kept);
});

test('one press outside the account menu closes it and still does its own job (R1, KAL-1065)', () => {
  const profileMenu = HUB_SHELL.slice(
    HUB_SHELL.indexOf('const ProfileMenu'),
    HUB_SHELL.indexOf('const MobileRailNav'),
  );

  assert.match(profileMenu, /<DismissBarrier\s+active=\{open\}\s+insideRefs=\{\[ref, menuRef\]\}/);
  assert.match(profileMenu, /setOpen\(false\);\s*setConfirmSignOut\(false\);/s);
  // No cover over the window: it would eat the press.
  assert.doesNotMatch(profileMenu, /scrim/);
  assert.doesNotMatch(HUB_CSS, /profile-menu-scrim/);
});

test('authenticated account menu identifies the exact app build without a global overlay', () => {
  const profileMenu = HUB_SHELL.slice(
    HUB_SHELL.indexOf('const ProfileMenu'),
    HUB_SHELL.indexOf('const MobileRailNav'),
  );

  assert.match(profileMenu, /HUB_APP_VERSION \? `Survey \$\{HUB_APP_VERSION\}`/);
  assert.match(HUB_SHELL, /typeof __APP_VERSION__ !== 'undefined'/);
  assert.match(profileMenu, /Build \{HUB_BUILD_STAMP\}/);
  assert.match(HUB_SHELL, /typeof __BUILD_STAMP__ !== 'undefined'/);
  assert.match(HUB_CSS, /\.survey-hub \.profile-menu-build-footer\s*\{[^}]*justify-content:\s*space-between;/s);
});

test('an open document shows the Guest face and its menu too, not a bare dot', () => {
  const shell = read('../src/AppShell.jsx');
  const rail = read('../src/PDFSidebar.jsx');
  assert.match(shell, /guest: !user && !authLoading/);
  assert.match(shell, /onConnectedServices: \(\) => \{ setDocSettingsTab\('connected-services'\); setDocSettingsOpen\(true\); \}/);
  assert.match(shell, /docSettingsOpen && !authLoading && !user\?\.is_anonymous/);
  assert.match(rail, /accountChrome\.user \|\| \(accountChrome\.guest \? GUEST_FACE : null\)/);
});
