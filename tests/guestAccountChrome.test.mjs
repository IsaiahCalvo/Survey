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
  assert.match(ACCOUNT_SETTINGS, /const guest = !user;/);
  assert.match(ACCOUNT_SETTINGS, /\{!guest && <button\s+onClick=\{\(\) => setActiveTab\('subscription'\)\}/);
  assert.match(ACCOUNT_SETTINGS, /\{companyOn && !guest && \(/);
  assert.match(ACCOUNT_SETTINGS, /\{!guest && <ConnectedAgentsPanel/);
  // Your data, Sign out and Delete account.
  assert.match(ACCOUNT_SETTINGS, /\{!guest && <section className="account-section" aria-labelledby="account-actions-heading">/);
});

test('authenticated account menu consumes the first outside click before content can activate', () => {
  const profileMenu = HUB_SHELL.slice(
    HUB_SHELL.indexOf('const ProfileMenu'),
    HUB_SHELL.indexOf('const MobileRailNav'),
  );

  assert.doesNotMatch(profileMenu, /addEventListener\(['"]mousedown['"]/);
  assert.match(profileMenu, /className="profile-menu-scrim"/);
  assert.match(profileMenu, /event\.preventDefault\(\);\s*event\.stopPropagation\(\);/s);
  assert.match(profileMenu, /setOpen\(false\);\s*setConfirmSignOut\(false\);/s);
  assert.match(
    HUB_CSS,
    /\.survey-hub \.profile-menu-scrim\s*\{[^}]*position:\s*fixed;[^}]*inset:\s*0;[^}]*z-index:\s*49;/s,
  );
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
  assert.match(shell, /onConnectedStorage: \(\) => dashboardRef\.current\?\.openConnectedStorage\(\)/);
  assert.match(shell, /docSettingsOpen && !authLoading && !user\?\.is_anonymous/);
  assert.match(rail, /accountChrome\.user \|\| \(accountChrome\.guest \? GUEST_FACE : null\)/);
});
