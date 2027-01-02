// Settings' sections and every setting in them, for all three apps (KAL-1088):
// one list, so the same thing has the same name, icon and place in Survey,
// Walkthru and Plot, and the search (settingsSearch.js) knows all of them.
// Each app leaves out what it has no use for and never moves one (SUITE-RULES,
// "Settings"). Survey holds the one copy; Walkthru and Plot carry it byte for
// byte. It imports nothing.
//
// A section: { id, group, label, icon, line }. `icon` is a name in Survey's
// Icons.jsx (suiteIcons.js: shieldCheck is iconShieldCheck). `line` is the one
// plain sentence under the page's title. Groups are set apart by a gap alone.
// A setting: { id, section, label }, plus
//   words    other names for it, as people say them. Several words are one
//            name ("face id"); each is matched whole or from its start
//   apps     only these apps have it
//   account  only with somebody signed in
//   desk     not on a phone
// The app draws each one with data-setting="<id>" on its row.

const SECTIONS = [
  {
    id: 'account', group: 1, label: 'Account', icon: 'account',
    words: ['profile', 'my account', 'kal voe account', 'cuenta'],
  },
  {
    id: 'security', group: 1, label: 'Sign-in and security', icon: 'shieldCheck', account: true,
    line: 'One sign-in for Survey, Walkthru and Plot.',
    words: ['security', 'login', 'log in', 'signin', 'sign in', 'authentication', 'auth', 'credentials', 'credential', 'protect my account', 'hacked', 'seguridad'],
  },
  {
    id: 'notifications', group: 1, label: 'Notifications', icon: 'bell', account: true,
    line: 'The emails we send you.',
    words: ['spam', 'inbox', 'too many emails', 'emails are too much', 'too much email', 'notification settings', 'alerts', 'emails', 'email alerts', 'stop emailing me', 'unsubscribe', 'mute', 'turn off notifications', 'notify', 'notificaciones'],
  },
  {
    id: 'plan', group: 1, label: 'Plan and billing', icon: 'creditCard', account: true,
    words: ['subscription', 'billing', 'plan', 'plans', 'pricing', 'payment', 'pay', 'trial', 'suscripción'],
  },
  {
    id: 'general', group: 2, label: 'General', icon: 'settings',
    words: ['preferences', 'options', 'look', 'display'],
  },
  {
    id: 'annotations', group: 2, label: 'Annotations', icon: 'annotations',
    words: ['markup', 'markups', 'marks', 'drawing', 'tools', 'draw'],
  },
  {
    id: 'media', group: 2, label: 'Photos and audio', icon: 'camera', apps: ['survey', 'walkthru'], account: true,
    words: ['media', 'camera', 'capture', 'recording', 'microphone', 'mic', 'voice notes'],
  },
  {
    id: 'connected-services', group: 3, label: 'Connected services', icon: 'plug',
    line: 'Where your files come from, and what may use your account.',
    words: ['link', 'links', 'linked', 'linked accounts', 'link an account', 'link google or microsoft', 'connect', 'connections', 'connected', 'connected storage', 'integrations', 'integration', 'cloud', 'cloud storage', 'cloud drive', 'drives', 'accounts', 'dropbox', 'box', 'hook up', 'plugins', 'servicios conectados'],
  },
  {
    id: 'sync', group: 3, label: 'Sync and storage', icon: 'sync', account: true,
    words: ['sync', 'syncing', 'sincronizar', 'storage'],
  },
  {
    id: 'company', group: 3, label: 'Company', icon: 'company', account: true,
    line: 'Your coworkers, and who looks after them.',
    words: ['team', 'teams', 'organization', 'workspace', 'org', 'my company', 'coworkers', 'users', 'members', 'who is in my company', 'empresa'],
  },
  {
    id: 'privacy', group: 4, label: 'Privacy and data', icon: 'lock',
    words: ['privacy', 'data', 'tracking', 'gdpr', 'privacidad'],
  },
  {
    id: 'help', group: 4, label: 'Help and about', icon: 'help',
    words: ['help', 'about', 'support', 'ayuda'],
  },
];

const PHONE = ['survey', 'walkthru'];
const SETTINGS = [
  // Account
  { id: 'name', section: 'account', label: 'Your name', account: true, words: ['username', 'user name', 'name', 'first name', 'last name', 'profile name', 'change last name', 'display name', 'name is spelled wrong', 'nombre'] },
  { id: 'email', section: 'account', label: 'Email', account: true, words: ['email address', 'change my email', 'what email am i using', 'correo'] },
  { id: 'sign-out', section: 'account', label: 'Sign out', account: true, words: ['sing out', 'switch user', 'change account', 'other account', 'log out', 'logout', 'log off', 'signout', 'switch account', 'cerrar sesión'] },
  { id: 'delete-account', section: 'account', label: 'Delete account', account: true, words: ['close account', 'get rid of my account', 'close my account', 'close account', 'remove my account', 'erase my account', 'delete everything', 'delete my data', 'deactivate', 'cancel account', 'borrar cuenta'] },

  // Sign-in and security
  { id: 'password', section: 'security', label: 'Password', account: true, words: ['change password', 'change my password', 'forgot password', 'forgot my password', 'reset password', 'new password', 'contraseña'] },
  { id: 'passkeys', section: 'security', label: 'Passkeys', account: true, words: ['passkey', 'password', 'passwordless', 'face id', 'faceid', 'touch id', 'fingerprint', 'windows hello', 'biometrics', 'yubikey', 'security key', 'sign in without a password', 'security'] },
  { id: 'two-step', section: 'security', label: 'Two-step sign-in', account: true, words: ['backup codes', 'recovery code', 'recovery codes', 'cant get the code', 'code', 'turn off 2fa', 'sms code', '2fa', 'mfa', 'two factor', 'two step', '2 step', 'two step verification', 'authenticator', 'authenticator app', 'verification code', 'text me a code', 'one time code', 'password', 'security', 'otp'] },
  { id: 'sign-in-google', section: 'security', label: 'Sign in with Google', account: true, words: ['link', 'unlink google', 'remove google', 'google', 'google login', 'log in with google', 'log in with my gmail', 'gmail', 'google account', 'link google', 'ways to sign in'] },
  { id: 'sign-in-microsoft', section: 'security', label: 'Sign in with Microsoft', account: true, words: ['link', 'unlink microsoft', 'remove microsoft', 'microsoft', 'microsoft login', 'log in with microsoft', 'log in with my work microsoft account', 'outlook', 'office 365', 'microsoft account', 'link microsoft', 'ways to sign in'] },
  { id: 'sign-out-others', section: 'security', label: 'Sign out everywhere else', account: true, words: ['kick everyone off', 'kick them out', 'left my account open', 'open on another computer', 'somebody else is in my account', 'who is logged in', 'sign out of all devices', 'log out everywhere', 'log out other devices', 'log out my old phone', 'lost my phone', 'lost phone', 'stolen', 'left it logged in', 'someone else is using my account', 'devices', 'sessions', 'active sessions', 'hacked'] },

  // Notifications
  { id: 'email-mentions', section: 'notifications', label: 'When someone mentions me', account: true, words: ['mentions', 'mentioned', '@ mentions', 'tags me', 'tagged', 'comments', 'comment emails', 'email me when someone tags me', 'notify me', 'stop emails'] },
  { id: 'email-assigned', section: 'notifications', label: 'When something is assigned to me', account: true, words: ['assigned', 'assignments', 'assign', 'issues', 'tasks', 'get a task', 'notify me', 'stop emails'] },

  // Plan and billing
  { id: 'plan-current', section: 'plan', label: 'Your plan', account: true, words: ['how much am i paying', 'cancelar', 'cancel this', 'stop paying', 'cancel membership', 'billing date', 'unsubscribe', 'cancel subscription', 'cancel my plan', 'cancel', 'cancel my account', 'upgrade', 'downgrade', 'pro', 'enterprise', 'free', 'change plan', 'renew', 'price', 'cost'] },
  { id: 'plan-billing', section: 'plan', label: 'Cards and invoices', account: true, apps: PHONE, words: ['accounting', 'bookkeeper', 'factura', 'card declined', 'payment failed', 'charged twice', 'charge', 'invoice', 'invoices', 'receipt', 'receipts', 'credit card', 'update credit card', 'payment method', 'change card', 'refund'] },
  { id: 'plan-usage', section: 'plan', label: 'Usage', account: true, apps: PHONE, words: ['usage', 'limits', 'limit', 'allowance', 'how much have i used', 'quota', 'transcription minutes', 'minutes left', 'requests left', 'projects left'] },

  // General
  { id: 'appearance', section: 'general', label: 'Appearance', words: ['eyes hurt', 'hurts my eyes', 'color scheme', 'cant read it outside', 'screen too dark', 'bright', 'pantalla', 'dark mode', 'light mode', 'dark', 'light', 'theme', 'night mode', 'make it dark', 'too bright', 'black background', 'white background', 'colors', 'match system', 'modo oscuro'] },
  { id: 'units', section: 'general', label: 'Units', words: ['centimeters', 'cm', 'mm', 'ft', 'pies y pulgadas', 'metros', 'fractions', 'metric', 'imperial', 'feet', 'feet and inches', 'inches', 'meters', 'metres', 'millimeters', 'measurement', 'measurements', 'a4', 'letter', 'unidades'] },
  { id: 'start', section: 'general', label: 'When the app opens', words: ['where i left off', 'left off', 'homepage', 'home page', 'start page', 'open on', 'first screen', 'startup', 'start', 'start up', 'launch', 'reopen', 'open my last drawing', 'last document', 'restore tabs', 'home'] },
  { id: 'wheel', section: 'general', label: 'Mouse wheel', desk: true, words: ['scroll wheel', 'wheel', 'mouse', 'zoom with the wheel', 'scroll to zoom', 'zoom', 'trackpad', 'touchpad', 'navigation', 'pan and zoom', 'rueda del ratón'] },
  { id: 'guest-links', section: 'general', label: 'Guest links stop after', account: true, apps: PHONE, words: ['link stay good', 'link stops working', 'how long does the link last', 'link expiration', 'link expiry', 'default expiry', 'expire', 'expires', 'shared link', 'share link', 'share links', 'sharing', 'how long does a shared link last', 'guest links end after', 'guests'] },
  { id: 'shortcuts', section: 'general', label: 'Keyboard shortcuts', desk: true, words: ['atajos de teclado', 'what key is', 'key for', 'command aliases', 'aliases', 'commands', 'keyboard commands', 'custom keys', 'hotkeys', 'hotkey', 'keys', 'shortcut keys', 'key bindings', 'keyboard', 'atajos'] },
  { id: 'minimap', section: 'general', label: 'Minimap', apps: ['plot'], words: ['overview map', 'small map', 'mini map', 'navigator'] },

  // Annotations
  { id: 'snapping', section: 'annotations', label: 'Snap to other marks', words: ['snapping', 'turn off snapping', 'line keeps jumping', 'jumping', 'sticky', 'sticks', 'stop snapping', 'snap', 'snap to marks', 'line up', 'alignment guides', 'magnet', 'guides'] },
  { id: 'snap-drawing', section: 'annotations', label: 'Snap to the drawing', words: ['snap to walls', 'walls', 'snap to grid', 'line keeps jumping', 'sticks to lines', 'snap to content', 'snap to lines on the pdf', 'snap to lines', 'snap to pdf', 'osnap', 'object snap', 'corners'] },
  { id: 'shift-angle', section: 'annotations', label: 'Shift angle', desk: true, words: ['polar tracking', 'polar', 'ortho mode', 'angle snap', 'shift snap angle', 'ortho', 'angle', 'degrees', '45', '15 degrees', 'straight lines', 'angle lock'] },
  { id: 'pen-only', section: 'annotations', label: 'Draw with', apps: PHONE, words: ['apple pencil', 'pencil', 'stylus', 'pen', 'palm rejection', 'palm', 'finger', 'my hand keeps drawing', 's pen', 'touch drawing'] },
  { id: 'hold-to-shape', section: 'annotations', label: 'Hold to shape', words: ['squiggle', 'square', 'turns my drawing into a shape', 'neat circles', 'perfect shapes', 'straight line', 'draw a perfect circle', 'rough sketch', 'auto shape', 'shape recognition', 'perfect circle', 'crooked circles', 'clean up shapes', 'smart shapes', 'straighten'] },
  { id: 'text-fit', section: 'annotations', label: 'Fit text boxes to their text', apps: PHONE, words: ['autosize', 'autosize text', 'auto fit', 'text box size', 'text box too big', 'text boxes', 'shrink text box', 'resize text box'] },
  { id: 'node-categories', section: 'annotations', label: 'Categories on the Node tool', account: true, apps: ['walkthru'], words: ['node toolbar icons', 'door types', 'device types', 'camera types', 'node', 'nodes', 'node toolbar', 'node types', 'more node types on the bar', 'visible categories', 'categories', 'how many categories'] },
  { id: 'saved-tools', section: 'annotations', label: 'Saved tools', apps: ['plot'], words: ['typicals', 'toolchest', 'tool palettes', 'palettes', 'tool chest', 'tool sets', 'line weights', 'tool colors', 'presets', 'my tools'] },

  // Photos and audio
  { id: 'photo-size', section: 'media', label: 'Photo size', account: true, apps: PHONE, words: ['pictures too big', 'compress', 'compression', 'megapixels', 'original photos', 'file size', 'photos', 'photo quality', 'picture quality', 'image quality', 'image resolution', 'resolution', 'photos take too much space', 'smaller photos', 'camera', 'pictures', 'fotos'] },
  { id: 'photo-stamp', section: 'media', label: 'Date and time on photos', account: true, apps: PHONE, words: ['timestamp', 'date stamp', 'stamp photos', 'photo date', 'when was this photo taken', 'proof', 'fecha en fotos'] },
  { id: 'audio-quality', section: 'media', label: 'Audio quality', account: true, apps: PHONE, words: ['transcripts', 'voice memo', 'voice memos', 'sound quality', 'recording quality', 'voice note sounds bad', 'voice quality', 'sound', 'audio', 'recording', 'bitrate', 'microphone'] },
  { id: 'transcription', section: 'media', label: 'Transcription', account: true, apps: ['walkthru'], words: ['transcripts', 'voice to text', 'turn recording into text', 'speech', 'transcripción', 'transcript', 'transcribe', 'speech to text', 'transcribe offline', 'dictation', 'minutes left', 'cloud transcription', 'transcription minutes'] },

  // Connected services
  { id: 'onedrive', section: 'connected-services', label: 'OneDrive and SharePoint', account: PHONE, words: ['unlink microsoft', 'disconnect onedrive', 'microsoft', 'onedrive', 'one drive', 'sharepoint', 'share point', 'connect our company sharepoint site', 'microsoft files', 'office 365', 'link microsoft', 'link', 'teams files'] },
  { id: 'google-drive', section: 'connected-services', label: 'Google Drive', account: true, words: ['disconnect google drive', 'unlink google', 'google', 'gdrive', 'google files', 'link google', 'link', 'g drive'] },
  { id: 'save-back', section: 'connected-services', label: 'Files that save back', account: true, apps: PHONE, words: ['stop overwriting', 'overwrite', 'overwriting the file', 'changes to my file', 'save back', 'save to onedrive', 'save to google drive', 'stop saving to onedrive', 'stop saving back', 'stop syncing', 'auto save to drive', 'save back every hour', 'how often', 'save back to google drive every hour', 'file sync'] },
  { id: 'sheets', section: 'connected-services', label: 'Live Excel and Google Sheets', labels: { walkthru: 'Live Excel workbooks', plot: 'Live Excel workbooks' }, account: PHONE, words: ['excel', 'google sheets', 'spreadsheet', 'spreadsheets', 'workbook', 'workbooks', 'stop updating the spreadsheet', 'live list', 'sheet sync'] },
  { id: 'agents', section: 'connected-services', label: 'AI agents with access', account: true, words: ['ai agents', 'agents', 'agent', 'chatgpt', 'claude', 'codex', 'mcp', 'revoke agent', 'apps with access', 'what apps can get into my account', 'third party apps', 'api', 'bot', 'permissions'] },

  // Sync and storage
  { id: 'sync-now', section: 'sync', label: 'Your work', account: true, words: ['refresh', 'not showing on my other device', 'not on my other device', 'stuck', 'spinning', 'red dot', 'dot on my picture', 'sync now', 'is my work saved', 'saved', 'save', 'not uploading', 'not syncing', 'upload', 'uploading', 'save status', 'offline', 'waiting to upload'] },
  { id: 'online-storage', section: 'sync', label: 'Online storage', account: true, apps: PHONE, words: ['space', 'storage', 'cloud storage', 'storage full', 'how much space', 'out of space', 'full', 'storage left', 'how much storage do i have left', 'storage used', 'more storage'] },
  { id: 'kept-here', section: 'sync', label: 'Kept on this device', account: true, words: ['no signal on site', 'no service', 'no wifi', 'basement', 'sin internet', 'offline mode', 'space', 'storage', 'storage full', 'how much space', 'device full', 'what files are on this device', 'memory', 'cache', 'work offline', 'offline', 'offline files', 'available offline', 'no signal', 'no internet', 'free up space', 'free up space on my phone', 'clear cache', 'downloads', 'device storage', 'phone storage'] },

  // Company
  { id: 'company-people', section: 'company', label: 'People', account: true, words: ['quit', 'someone quit', 'permission', 'invite a sub', 'agregar usuario', 'subcontractor', 'permissions', 'access', 'give access', 'new person needs access', 'crew', 'seat', 'buy more seats', 'invite link', 'person', 'user', 'coworker', 'add a coworker', 'invite', 'invite people', 'invite a coworker', 'add someone', 'add user', 'add member', 'make someone an admin', 'make an admin', 'admin', 'admins', 'roles', 'remove someone', 'remove someone who quit', 'seats', 'employees'] },
  { id: 'company-details', section: 'company', label: 'Logo and address', account: true, words: ['logo', 'company logo', 'our logo', 'branding', 'brand', 'letterhead', 'company address', 'company phone', 'license number', 'company name on reports', 'logo on title block', 'logo on report'] },
  { id: 'company-sign-in', section: 'company', label: 'Company sign-in', account: true, words: ['sso', 'single sign on', 'okta', 'entra', 'azure ad', 'saml', 'active directory', 'sign in with our company', 'require sso', 'company login', 'domain'] },
  { id: 'company-start', section: 'company', label: 'Start or join a company', account: true, words: ['set up company', 'set up a company', 'open a company', 'make a company', 'create a company', 'new company', 'start a team', 'create a team', 'join my company', 'join a team', 'accept invite', 'invites'] },
  { id: 'company-leave', section: 'company', label: 'Leave or delete the company', account: true, words: ['dont work there anymore', 'changed jobs', 'leave', 'leave company', 'leave this team', 'quit company', 'delete company', 'shut down our company', 'close company'] },
  { id: 'company-activity', section: 'company', label: 'Activity', account: true, words: ['who deleted', 'who deleted the file', 'who moved', 'list of who did what', 'who did what', 'who changed', 'audit', 'audit log', 'activity log', 'who changed what', 'history of changes', 'log'] },

  // Privacy and data
  { id: 'usage-stats', section: 'privacy', label: 'Usage statistics', words: ['send usage statistics', 'help us improve', 'improve', 'spying', 'data collection', 'collect data', 'stop tracking me', 'tracking', 'telemetry', 'analytics', 'statistics', 'usage data', 'cookies'] },
  { id: 'improve', section: 'privacy', label: 'Let Survey learn from my work', account: true, apps: ['survey'], words: ['help us improve', 'improve', 'share my data', 'data sharing', 'train ai', 'dont train ai on my drawings', 'machine learning', 'training', 'opt out', 'learn'] },
  { id: 'ai-assistant', section: 'privacy', label: 'Survey’s AI assistant', account: true, apps: ['survey'], words: ['turn off ai', 'turn off the ai', 'ai', 'ai assistant', 'survey agent', 'chatbot', 'openai', 'disable ai'] },
  { id: 'download-data', section: 'privacy', label: 'Download my data', account: true, words: ['export all my data', 'export my data', 'export data', 'backup', 'back up', 'back up everything', 'zip', 'takeout', 'copy of my data'] },

  // Help and about
  { id: 'support', section: 'help', label: 'Help and support', words: ['how do i use this', 'instructions', 'manual', 'contact', 'contact us', 'talk to a person', 'customer service', 'guide', 'how to', 'tutorial', 'report a bug', 'report a problem', 'feedback', 'phone number'] },
  { id: 'whats-new', section: 'help', label: 'What’s new', words: ['what changed', 'last update', 'latest update', 'update', 'news', 'whats new', 'release notes', 'changelog', 'new features', 'updates'] },
  { id: 'version', section: 'help', label: 'Version', words: ['what version am i on', 'app version', 'build', 'update the app', 'latest version'] },
  { id: 'crash-reports', section: 'help', label: 'Crash reports', words: ['crash', 'crashes', 'crashing', 'app keeps crashing', 'error log', 'errors', 'bug', 'freezing', 'logs', 'broken'] },
];

// What people look for in Settings that stands somewhere else, and where.
// Last in the results, and a press does nothing but say it.
const ELSEWHERE = [
  { id: 'dark-pages', label: 'Dark pages', where: 'The View button at the right of an open document.', words: ['invert', 'black background', 'dark pdf', 'black pdf', 'black paper', 'white on black', 'dark mode', 'dark', 'invert colors', 'invert pdf', 'night mode'] },
  { id: 'page-view', label: 'Page fit, layout and scroll', where: 'The View button at the right of an open document.', words: ['side by side', 'two pages side by side', 'single page', 'dos páginas', 'zoom', 'fit page', 'fit width', 'two pages', 'continuous', 'scroll', 'page view', 'full screen'] },
  { id: 'toolbars', label: 'Toolbars', desk: true, where: 'The Toolbars button, low on the left of an open document.', words: ['where did my toolbar go', 'tool bar', 'toolbar', 'toolbar disappeared', 'hide toolbar', 'compact toolbar', 'make the toolbar smaller', 'workspaces', 'missing toolbar'] },
  { id: 'pinned-tools', label: 'Pinned tools', apps: PHONE, where: 'The pin at the top right of an open document.', words: ['toolchest', 'tool chest', 'presets', 'palette', 'pin', 'pins', 'favorite tools', 'favorites', 'pinned bar'] },
  { id: 'page-scale', label: 'Page scale', where: 'The Measure tools of an open document.', words: ['set the scale', '1 8 scale', 'drawing to scale', 'scale', 'set scale', 'calibrate', 'calibration', 'drawing scale'] },
  { id: 'tool-colors', label: 'Colors and line widths', where: 'The settings of each tool, beside the tool itself.', words: ['change pen color', 'line thickness', 'palette', 'default color', 'default pen color', 'pen colour', 'line color', 'highlighter color', 'fill', 'color', 'colours', 'line width', 'line weight', 'thickness', 'pen color', 'font', 'font size', 'opacity'] },
  { id: 'share', label: 'Share a document', where: 'The Share button at the top right of an open document.', words: ['share drawing', 'client link', 'send plans', 'email a plan', 'compartir', 'client', 'collaborate', 'studio', 'bluebeam studio', 'send to client', 'share', 'sharing', 'invite', 'send', 'permissions', 'who can see this', 'guest link', 'public link'] },
  { id: 'export', label: 'Export or print', where: 'The Share button at the top right of an open document.', words: ['save as pdf', 'save as pdf', 'save a copy', 'guardar', 'imprimir', 'export', 'print', 'printing', 'pdf', 'download', 'csv', 'save as'] },
  { id: 'project-team', label: 'A project’s team', where: 'The project’s menu on the Projects page.', words: ['add someone to this job', 'job', 'job team', 'project', 'project settings', 'project members', 'manage team'] },
  { id: 'archive', label: 'Archive and deleted files', where: 'Archive, low on the left of Home.', words: ['deleted a file by accident', 'where did my old jobs go', 'where did my files go', 'old jobs', 'old projects', 'lost project', 'deleted project', 'deleted document', 'lost file', 'missing file', 'undo delete', 'archive', 'trash', 'recycle bin', 'deleted', 'restore', 'recover', 'undelete'] },
  { id: 'templates', label: 'Templates', where: 'Templates on the left of Home.', words: ['title block', 'typicals', 'template', 'templates', 'modules', 'checklists', 'library', 'my library', 'company library'] },
];

// Where a section went, for a link or a button that still names the old one.
const MOVED = {
  connected: 'connected-services', subscription: 'plan', nodes: 'annotations', capture: 'media', 'crash-reports': 'help',
};

/** `account` is true, or the apps where the setting needs one. */
const needsAccount = (one, app) => (Array.isArray(one.account) ? one.account.includes(app) : Boolean(one.account));
const has = (app, { signedIn, phone }) => (one) => (!one.apps || one.apps.includes(app)) && (!needsAccount(one, app) || signedIn) && (!one.desk || !phone);

/** The sections `app` shows, in order, each { id, group, label, icon, line }. */
export function settingsSections(app, { signedIn = false } = {}) {
  return SECTIONS.filter(has(app, { signedIn })).map(({ id, group, label, icon, line = '' }) => ({ id, group, label, icon, line }));
}

/** One setting's name in `app`, as its row and the search both show it. */
export function settingLabel(id, app = 'survey') {
  const found = SETTINGS.find((one) => one.id === id);
  if (!found) throw new Error(`No setting is called ${id}.`);
  return found.labels?.[app] || found.label;
}

/** The icon of any section, shown here or not. */
export const settingsSectionIcon = (id) => SECTIONS.find((one) => one.id === id)?.icon;

/** Everything the search looks through for `app`: { kind, id, section, label, words, ... }. */
export function settingsEntries(app, { signedIn = false, phone = false } = {}) {
  const here = has(app, { signedIn, phone });
  // Somebody with no account who asks for "password" is told to sign in.
  const locked = (one) => needsAccount(one, app) && !signedIn && has(app, { signedIn: true, phone })(one);
  return [
    ...SECTIONS.filter((one) => here(one) || locked(one)).map((one) => ({ kind: 'section', id: one.id, section: one.id, label: one.label, words: one.words, locked: locked(one) })),
    ...SETTINGS.filter((one) => here(one) || locked(one)).map((one) => ({ kind: 'setting', id: one.id, section: one.section, label: one.labels?.[app] || one.label, words: one.words, locked: locked(one) })),
    ...ELSEWHERE.filter(here).map((one) => ({ kind: 'elsewhere', id: one.id, section: '', label: one.label, words: one.words, where: one.where })),
  ];
}

/** True for a section's id, old ones too. */
export const isSettingsSection = (id) => Object.hasOwn(MOVED, id) || SECTIONS.some((one) => one.id === id);

/** The section to open: the one asked for when it is in `sections`, else the first. */
export function settingsSectionAsked(asked, sections) {
  const id = MOVED[asked] || asked;
  return sections.some((one) => one.id === id) ? id : sections[0].id;
}

/** The section an arrow key, Home or End goes to from `id`; null for any other key. */
export function settingsSectionByKey(key, id, sections) {
  const at = sections.findIndex((one) => one.id === id);
  const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: sections.length - 1 }[key];
  return to === undefined ? null : sections[(to + sections.length) % sections.length].id;
}
