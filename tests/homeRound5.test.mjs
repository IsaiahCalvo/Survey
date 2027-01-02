// KAL-907 round 5 (Dec 16): Survey's own audit items (S), fixed in the
// standard so Walkthru and Plot copy the right values. Audits and decisions:
// the round-5 task notes (audit-visual S1-S13, audit-interaction S1-S6,
// audit-phone-features S1-S2, audit-decisions 1, 4, 7, 13).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  clearDocumentsViewRequest, currentDocumentsRail, fallbackDocumentsRail, peekDocumentsViewRequest, publishDocumentsRail,
  readDocumentsRail, requestDocumentsView, resetDocumentsRail, subscribeDocumentsRail,
} from '../src/home/documentsRail.js';
import { accountDisplayName } from '../src/home/accountName.js';
import { menuIconFor } from '../src/utils/menuItems.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const SHELL = read('../src/home/HubShell.jsx');
const HUB = read('../src/home/SurveyHub.jsx');
const LEDGER = read('../src/home/DocumentsLedger.jsx');
const LOADING = read('../src/home/HubLoading.jsx');
const BITS = read('../src/home/HomeLibraryBits.jsx');
const RAIL_NAV = read('../src/home/DocumentsRailNav.jsx');
const HUB_CSS = read('../src/home/hub.css');
const LIB_CSS = read('../src/home/homeLibrary.css');
const SETTINGS_CSS = read('../src/components/AccountSettings.css');
const ICONS = read('../src/Icons.jsx');
const TAB_BAR = read('../src/TabBar.jsx');

const rule = (css, selector) => {
  const at = css.indexOf(`${selector} {`);
  assert.ok(at >= 0, `missing ${selector}`);
  return css.slice(at, css.indexOf('}', at));
};

/* ---- S1: the rail's Documents row is the same on every Home page ---- */

test('S1: Documents publishes its fold; a copy that did not change wakes nobody', () => {
  resetDocumentsRail();
  let calls = 0;
  const off = subscribeDocumentsRail(() => { calls += 1; });
  const rail = {
    userId: 'u1',
    views: ['all', 'shared-by-me', 'shared-with-me'],
    counts: { all: 4, 'shared-by-me': 1, 'shared-with-me': 2 },
    tags: [{ tag: 'Level 2', count: 3 }],
    tagsKnown: true,
  };
  publishDocumentsRail(rail);
  assert.equal(calls, 1);
  assert.deepEqual(readDocumentsRail(), rail);
  publishDocumentsRail({ ...rail, counts: { ...rail.counts }, tags: [{ tag: 'Level 2', count: 3 }] });
  assert.equal(calls, 1, 'the same rail again is not news');
  publishDocumentsRail({ ...rail, counts: { ...rail.counts, all: 5 } });
  assert.equal(calls, 2);
  publishDocumentsRail({ ...rail, tags: [{ tag: 'Level 2', count: 4 }] });
  assert.equal(calls, 3);
  off();
  resetDocumentsRail();
  assert.equal(readDocumentsRail(), null);
});

test('S1: before Documents has shown, the rail counts the hub\'s list and the labels kept on the device', () => {
  const documents = [
    { id: 'a', user_id: 'me' },
    { id: 'b', user_id: 'me' },
    { id: 'c', user_id: 'them' },
  ];
  const extras = { tagsKnown: true, tags: new Map([['a', ['Level 2']], ['c', ['Level 2', 'MEP']]]), sharedByMe: new Set(['b']) };
  const rail = fallbackDocumentsRail({ documents, userId: 'me', views: ['all', 'shared-by-me', 'shared-with-me'], tagsOn: true, extras });
  assert.deepEqual(rail.counts, { all: 3, 'shared-by-me': 1, 'shared-with-me': 1 });
  assert.deepEqual(rail.tags, [{ tag: 'Level 2', count: 2 }, { tag: 'MEP', count: 1 }]);
  assert.equal(rail.tagsKnown, true);
  // Nothing kept yet: Shared by me is unknown (a grey digit, never a 0),
  // and the labels are still loading.
  const bare = fallbackDocumentsRail({ documents, userId: 'me', views: ['all'], tagsOn: true, extras: null });
  assert.equal(bare.counts['shared-by-me'], null);
  assert.deepEqual(bare.tags, []);
  assert.equal(bare.tagsKnown, false);
  // While the list loads, every count is the grey digit.
  const loading = fallbackDocumentsRail({ documents: [], userId: 'me', views: ['all'], loading: true });
  assert.deepEqual(loading.counts, { all: null, 'shared-by-me': null, 'shared-with-me': null });
  // Labels off: no Labels group.
  assert.equal(fallbackDocumentsRail({ documents, userId: 'me' }).tags, null);
});

test('S1: on another page the count follows files made or deleted since Documents was shown', () => {
  const doc = (id, user_id = 'me') => ({ id, user_id });
  // Documents showed five: four of the hub's and one it lists by itself.
  const shown = {
    userId: 'me', views: ['all'], tags: null, tagsKnown: true,
    counts: { all: 5, 'shared-by-me': 1, 'shared-with-me': 1 },
    hubCounts: { all: 4, 'shared-by-me': null, 'shared-with-me': 1 },
  };
  const eight = [...'abcdefg'].map((id) => doc(id)).concat(doc('h', 'them'), doc('i', 'them'));
  assert.deepEqual(currentDocumentsRail(shown, { documents: eight }).counts, { all: 10, 'shared-by-me': 1, 'shared-with-me': 2 });
  assert.deepEqual(currentDocumentsRail(shown, { documents: [doc('a')] }).counts, { all: 2, 'shared-by-me': 1, 'shared-with-me': 0 });
  assert.equal(currentDocumentsRail(shown, { documents: [], loading: true }), shown, 'a list that is loading changes nothing');
  assert.equal(currentDocumentsRail(null, { documents: eight }), null);
});

test('S1: a view or label picked on another page opens Documents on it, once', () => {
  resetDocumentsRail();
  requestDocumentsView({ view: 'shared-with-me' });
  const asked = peekDocumentsViewRequest();
  assert.deepEqual(asked, { view: 'shared-with-me', tag: null });
  clearDocumentsViewRequest({ view: 'other' });
  assert.equal(peekDocumentsViewRequest(), asked, 'only the ask that was read is cleared');
  clearDocumentsViewRequest(asked);
  assert.equal(peekDocumentsViewRequest(), null);
  requestDocumentsView({ tag: 'MEP' });
  assert.deepEqual(peekDocumentsViewRequest(), { view: 'all', tag: 'MEP' });
  requestDocumentsView(null);
  assert.equal(peekDocumentsViewRequest(), null);
  // Documents reads the ask when it mounts and clears it after.
  assert.match(LEDGER, /const \[viewRequest\] = useState\(\(\) => peekDocumentsViewRequest\(\)\);/);
  assert.match(LEDGER, /useEffect\(\(\) => \{ clearDocumentsViewRequest\(viewRequest\); \}, \[viewRequest\]\);/);
  assert.match(LEDGER, /useState\(\(\) => \(sharedViewsOn && viewRequest\?\.view\) \|\| 'all'\)/);
  assert.match(LEDGER, /useState\(\(\) => \(tagsReady && viewRequest\?\.tag \? \[viewRequest\.tag\] : \[\]\)\)/);
  // A label asked for before the labels load is not dropped as unknown.
  assert.match(LEDGER, /if \(!tagFilters\.length \|\| !homeExtras\.tagsKnown\) return;/);
});

test('S1: every Home page draws the Documents fold; only Documents (and its loading frame) draws its own', () => {
  assert.match(LEDGER, /publishDocumentsRail\(\{\s*userId: user\?\.id \|\| null,/);
  // HubShell borrows the hub's copy when a page passes none (undefined).
  assert.match(SHELL, /documentsNav: ownDocumentsNav = undefined/);
  assert.match(SHELL, /const \{ documentsRail = null \} = useContext\(HubChromeContext\);/);
  assert.match(SHELL, /const borrowed = ownDocumentsNav === undefined;/);
  assert.match(SHELL, /const documentsNavActive = borrowed \? false : ownDocumentsNavActive;/);
  assert.match(HUB, /const documentsRail = useRailDocumentsNav\(\{ user, documents, loading: documentsUnknown, onNav: navigateToTab \}\);/);
  assert.match(LOADING, /const documentsNav = tab === 'documents' \? loadingDocumentsNav\(user, view, pickView\) : undefined;/);
  // A view picked while the list loads shows as picked, and the list opens on it (KAL-1053).
  assert.match(LOADING, /const pickView = \(key\) => \{ requestDocumentsView\(\{ view: key \}\); setView\(key\); \};/);
  assert.match(LOADING, /view=\{view\}[\s\S]*onView=\{onView\}/);
  // Projects, Templates, Archive and Library pass no fold of their own.
  for (const path of ['../src/home/ProjectsFolderTree.jsx', '../src/home/TemplatesEditor.jsx', '../src/home/ArchiveScreen.jsx', '../src/library/LibraryScreen.jsx']) {
    assert.doesNotMatch(read(path), /documentsNav=/, `${path} must borrow the hub's fold`);
  }
  // Nothing under the fold is picked away from Documents; a pick goes there.
  assert.match(RAIL_NAV, /view=\{null\}/);
  assert.match(RAIL_NAV, /tag=\{null\}/);
  assert.match(RAIL_NAV, /requestDocumentsView\(request\);\s*onNav\?\.\('documents'\);/);
  // Another account's copy is never shown.
  assert.match(RAIL_NAV, /published && published\.userId === userId \? published : null/);
});

/* ---- S2: the account name ---- */

test('S2: the chip and menu name is the profile name, else the email\'s local part, never the email', () => {
  assert.equal(accountDisplayName({ name: 'Isaiah Calvo', email: 'ic@example.com' }), 'Isaiah Calvo');
  assert.equal(accountDisplayName({ name: 'kalvoe-claude@agentmail.to', email: 'kalvoe-claude@agentmail.to' }), 'kalvoe-claude');
  assert.equal(accountDisplayName({ name: '', email: 'Field.Tech@example.com' }), 'Field.Tech');
  assert.equal(accountDisplayName({ name: '  ', email: 'a@b.co' }), 'a');
  assert.equal(accountDisplayName({ name: 'other@x.io', email: 'me@x.io' }), 'other');
  assert.equal(accountDisplayName(null, 'Guest'), 'Guest');
  assert.equal(accountDisplayName({}, 'You'), 'You');
  assert.match(SHELL, /const name = guest \? 'Guest' : accountDisplayName\(user, userName\);/);
  assert.doesNotMatch(SHELL, /const name = user\?\.name \|\| user\?\.email/);
});

test('S2: the chip\'s name and meta are one line each, cut with an ellipsis', () => {
  for (const selector of ['.survey-hub .who .name', '.survey-hub .who .who-meta']) {
    const css = rule(HUB_CSS, selector);
    assert.match(css, /white-space: nowrap; overflow: hidden; text-overflow: ellipsis;/, selector);
  }
});

/* ---- Account menu card (interaction S4) and Connected services (S3 / S10, decision 4) ---- */

test('account menu: the shared menu card (surface-2, 1px border, radius 8, popover shadow), 14 px glyphs', () => {
  const menu = SHELL.slice(SHELL.indexOf('className="profile-menu-popup"'));
  const style = menu.slice(0, menu.indexOf('}}>') + 3);
  assert.match(style, /width: 270, background: 'var\(--surface-2\)', border: '1px solid var\(--border\)', borderRadius: 'var\(--radius-md\)', boxShadow: 'var\(--shadow-popover\)'/);
  assert.doesNotMatch(style, /0 16px 40px|borderRadius: 10/);
  const actions = SHELL.slice(SHELL.indexOf('className="profile-menu-actions"'), SHELL.indexOf('profile-menu-build-footer'));
  assert.doesNotMatch(actions, /size=\{15\}/);
  assert.match(actions, /<Icon name="settings" size=\{14\}/);
});

test('Connected services: the plug Settings shows it by, 1.5 stroke, no brand mark', () => {
  assert.match(SHELL, /<Icon name="plug" size=\{14\} color="var\(--ink-200\)" \/>Connected services/);
  assert.doesNotMatch(SHELL, /name="oneDrive"/);
  const plug = ICONS.slice(ICONS.indexOf('    plug: (size, color'), ICONS.indexOf('    ),', ICONS.indexOf('    plug: (size, color')));
  assert.match(plug, /viewBox="0 0 24 24"/);
  assert.match(plug, /strokeWidth="1\.5"/);
  assert.doesNotMatch(plug, /<img/);
});

/* ---- S3: tab strip font ---- */

test('S3: the tab strip draws in the suite font', () => {
  assert.match(TAB_BAR, /const FONT_FAMILY = 'var\(--font-ui\)';/);
  assert.doesNotMatch(TAB_BAR, /SF Pro Display/);
});

/* ---- S4: the count row's two glyphs agree ---- */

test('S4: Filter and Select draw a 16 px glyph in --text-2', () => {
  assert.match(BITS, /<Icon name="filter" size=\{16\} color="currentColor" \/>/);
  const btn = rule(LIB_CSS, '.survey-hub .home-filter .home-filter-btn.home-filter-btn');
  assert.match(btn, /color: var\(--text-2\)/);
  assert.match(LIB_CSS, /\.home-filter-btn\.home-filter-btn > svg \{ flex: none; width: 16px; height: 16px; \}/);
  assert.match(HUB_CSS, /\.section-icon-btn\.mobile-header-select-button > svg \{\s*width: 16px;\s*height: 16px;/);
  assert.match(read('../src/components/SectionIconButton.css'), /\.section-icon-btn \{[^}]*color: var\(--text-2\);/);
});

/* ---- S5: the label field's focus ---- */

test('S5: the label popover field shows the grey focus ring, not a gold edge', () => {
  const css = rule(LIB_CSS, '.home-tag-popover__field:focus-within');
  assert.match(css, /outline: 2px solid var\(--focus\); outline-offset: 1px;/);
  assert.doesNotMatch(css, /--accent/);
  assert.match(rule(HUB_CSS, '.survey-hub .hub-search:focus-within'), /outline: 2px solid var\(--focus\);/);
});

/* ---- S6: the column head is 32.4 px ---- */

test('S6: the List view button pulls back 5 px so the column head is its labels\' height', () => {
  assert.match(LIB_CSS, /\.survey-hub \.documents-desktop-card \.home-view-button \{ margin-block: -5px; \}/);
  // 8 + 15.4 (11 px x 1.4) + 8 + 1 px line = 32.4, Walkthru's head.
  assert.match(LEDGER, /padding: '8px 0',/);
  assert.match(LEDGER, /fontSize: 11, letterSpacing: 0,/);
  // The 24 px button leaves 24 - 2 x 5 = 14 px of row, under the 15.4 px label.
  assert.ok(24 - 2 * 5 < 11 * 1.4);
  // The select-all box still pulls back to the labels' line.
  assert.match(HUB_CSS, /\.documents-ledger-head-check \.documents-row-check \{\s*margin-block: -8px;/);
});

/* ---- S7: List view has its own glyph ---- */

test('S7: List view draws listRows; Select keeps listChecks', () => {
  assert.match(BITS, /<Icon name=\{density === 'tiles' \? 'pages' : 'listRows'\} size=\{14\} color="currentColor" \/>/);
  assert.match(read('../src/components/SectionIconButton.jsx'), /select: 'listChecks'/);
  const glyph = ICONS.slice(ICONS.indexOf('    listRows: (size'), ICONS.indexOf('    ),', ICONS.indexOf('    listRows: (size')));
  assert.match(glyph, /strokeWidth="1\.5"/);
  assert.doesNotMatch(glyph, /M3 7L5 9L9 5/, 'not the checklist ticks');
});

/* ---- S8 / S9: search placeholders and the Ctrl K hint ---- */

test('S8: Home search placeholders read "Search …" with no ellipsis', () => {
  assert.match(read('../src/home/ProjectsFolderTree.jsx'), /<Search placeholder="Search projects" /);
  assert.match(read('../src/home/TemplatesEditor.jsx'), /<Search placeholder="Search templates" /);
  assert.match(read('../src/home/ArchiveScreen.jsx'), /<Search placeholder="Search archive" /);
  assert.match(LEDGER, /placeholder="Search documents"/);
  assert.match(SHELL, /export const Search = \(\{ placeholder = 'Search',/);
});

test('S9: the Ctrl K hint draws in the suite mono (Geist Mono), not an unshipped face', () => {
  const kbd = rule(HUB_CSS, '.survey-hub .kbd');
  assert.match(kbd, /font-family: var\(--font-mono, ui-monospace, Menlo, monospace\);/);
  assert.doesNotMatch(kbd, /JetBrains/);
  assert.match(read('../src/styles/tokens.css'), /--font-mono: "Geist Mono"/);
});

/* ---- S12: every 14 px tick box on Home is rounded 3 px ---- */

test('S12: every 14 px tick box on Home reads one 3 px corner, --radius-check', () => {
  assert.match(read('../src/styles/tokens.css'), /--radius-check: 3px;/);
  assert.match(rule(HUB_CSS, '.survey-hub .documents-row-check__box'), /border-radius: var\(--radius-check, 3px\);/);
  for (const path of ['../src/home/ProjectsFolderTree.jsx', '../src/home/TemplatesEditor.jsx', '../src/home/ArchiveScreen.jsx']) {
    const src = read(path);
    const boxes = src.split('\n').filter((line) => /width: 14, height: 14/.test(line) && /1\.4px solid/.test(line) && /borderRadius:/.test(line));
    for (const line of boxes) assert.match(line, /borderRadius: 'var\(--radius-check\)'/, `${path}: ${line.trim().slice(0, 80)}`);
  }
  assert.match(read('../src/home/ArchiveScreen.jsx'), /borderRadius: 'var\(--radius-check\)', display: 'flex', alignItems: 'center', justifyContent: 'center',/);
});

/* ---- Interaction S1: exits ---- */

test('exits: Settings, the Filter popover and the List view menu leave with a fade', () => {
  assert.match(HUB, /<MotionPresence open=\{settingsOpen\} kind="dialog">/);
  assert.match(HUB, /<div className="account-settings-presence" data-account-settings-presence="" style=\{\{ display: 'contents' \}\}>/);
  assert.match(SETTINGS_CSS, /\[data-motion-state="closing"\] > \.account-settings-overlay \{\s*animation: sv-fade-out var\(--motion-dialog-exit\) var\(--ease-in\) forwards;/);
  // The card itself takes motion.css's dialog exit (fade to 0.98).
  assert.match(read('../src/styles/motion.css'), /\[data-motion-state="closing"\] :is\(\[role="dialog"\], \[role="alertdialog"\]\)\[aria-modal="true"\]/);
  assert.match(BITS, /<MotionPresence open=\{open\} kind="menu" closingProps=\{\{ 'data-home-filter-popover': undefined \}\}>/);
  const view = BITS.slice(BITS.indexOf('export function ListViewButton'), BITS.indexOf('export function HomeTiles'));
  assert.match(view, /<MotionPresence open=\{open\} kind="menu">/);
  assert.doesNotMatch(view, /\{open && \(/);
});

/* ---- Interaction S5 / S6: row menu ---- */

test('interaction S5: a device file\'s Open and Save to my account rows have icons', () => {
  assert.equal(menuIconFor('Open'), 'document');
  assert.equal(menuIconFor('Save to my account'), 'upload');
  assert.equal(menuIconFor('Sign in to save to your account'), 'upload');
  // Longer phrases still win.
  assert.equal(menuIconFor('Open link'), 'document');
  assert.equal(menuIconFor('Upload files'), 'upload');
});

test('interaction S6: the row menu\'s dead grow rule is gone', () => {
  assert.doesNotMatch(HUB_CSS, /\.hub-menu\.documents-row-menu \{\s*animation: sv-menu-grow/);
  assert.match(HUB_CSS, /html\[data-look="suite"\] \.hub-menu \{\s*animation: sv-menu-in var\(--motion-menu\) var\(--ease-out\);/);
});

/* ---- Phone S1 / S2 ---- */

test('phone S1: the section (☰) menu rows are 44 px', () => {
  const css = rule(HUB_CSS, '  .survey-hub .hub-section-menu > button');
  assert.match(css, /height: var\(--sheet-menu-item-h, 44px\);/);
  assert.match(read('../src/styles/tokens.css'), /--sheet-menu-item-h: 44px;/);
});

test('phone S2: the Show / Sort menu has the Filter\'s Project and Edited choices', () => {
  const menu = LEDGER.slice(LEDGER.indexOf('const mobileSortControl'), LEDGER.indexOf('const uploadButtonBody'));
  const show = menu.indexOf('>Show</div>');
  const project = menu.indexOf('data-home-phone-filter="project"');
  const edited = menu.indexOf('data-home-phone-filter="edited"');
  const sort = menu.indexOf('>Sort</div>');
  assert.ok(show > 0 && project > show && edited > project && sort > edited, 'Show, Project, Edited, Sort');
  assert.match(menu, /role="menuitemcheckbox"[\s\S]*?onClick=\{\(\) => setProjectFilter\(\(cur\) => toggleInList\(cur, p\.key\)\)\}/);
  assert.match(menu, /\{EDITED_RANGES\.map\(\(\[key, text\]\) => \{/);
  assert.match(menu, /onClick=\{\(\) => \{ setEditedFilter\(key\); setMobileSortOpen\(false\); \}\}/);
  // The button says which filter is on.
  assert.match(LEDGER, /\|\| pickedProjectLabel\s*\|\| \(editedFilter !== 'any' \?/);
});

test("Android's Back on Archive goes back to the tab it was opened from (KAL-1018)", () => {
  const hub = readFileSync(new URL('../src/home/SurveyHub.jsx', import.meta.url), 'utf8');
  assert.match(hub, /if \(tab !== 'archive'\) tabUnderArchiveRef\.current = tab;/);
  assert.match(hub, /usePhoneBackLayer\(tab === 'archive', \(\) => navigateToTab\(tabUnderArchiveRef\.current\)\);/);
});
