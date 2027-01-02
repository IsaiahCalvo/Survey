// Settings' sections, for all three apps (KAL-1088): one list, so the same
// thing has the same name, icon and place in Survey, Walkthru and Plot. Each
// app leaves out what it has no use for and never moves one (SUITE-RULES,
// "Settings"). Survey holds the one copy; Walkthru and Plot carry it byte for
// byte. The look is settingsRail.css. `icon` is a name in Survey's Icons.jsx
// (suiteIcons.js: shieldCheck is iconShieldCheck); Walkthru draws its own Node.
//
//   apps     only these apps have it
//   account  only with somebody signed in
//   company  only where the app has a company to show

const SECTIONS = [
  { id: 'general', label: 'General', icon: 'settings' },
  { id: 'security', label: 'Sign-in and security', icon: 'shieldCheck', account: true },
  { id: 'annotations', label: 'Annotations', icon: 'annotations' },
  { id: 'nodes', label: 'Nodes', icon: 'node', apps: ['walkthru'], account: true },
  { id: 'capture', label: 'Capture & Audio', icon: 'mic', apps: ['walkthru'], account: true },
  { id: 'connected-services', label: 'Connected services', icon: 'formatHyperlink' },
  { id: 'sync', label: 'Sync', icon: 'sync', account: true },
  { id: 'subscription', label: 'Subscription', icon: 'creditCard', apps: ['survey', 'walkthru'], account: true },
  { id: 'company', label: 'Company', icon: 'users', account: true, company: true },
  { id: 'privacy', label: 'Privacy', icon: 'lock' },
];

// Where a section went, for a link or a button that still names the old one.
const MOVED = { connected: 'connected-services', 'crash-reports': 'privacy' };

/** The sections `app` shows, in order, each { id, label, icon }. */
export function settingsSections(app, { signedIn = false, company = false } = {}) {
  return SECTIONS
    .filter((one) => (!one.apps || one.apps.includes(app)) && (!one.account || signedIn) && (!one.company || company))
    .map(({ id, label, icon }) => ({ id, label, icon }));
}

/** The section to open: the one asked for when it is in `sections`, else General. */
export function settingsSectionAsked(asked, sections) {
  const id = MOVED[asked] || asked;
  return sections.some((one) => one.id === id) ? id : 'general';
}

/** The section an arrow key, Home or End goes to from `id`; null for any other key. */
export function settingsSectionByKey(key, id, sections) {
  const at = sections.findIndex((one) => one.id === id);
  const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: sections.length - 1 }[key];
  return to === undefined ? null : sections[(to + sections.length) % sections.length].id;
}
