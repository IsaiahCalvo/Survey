// src/featureFlags.js — one switch board for unfinished features.
//
// New work ships in the code but stays hidden until its flag is on. Each flag
// has a stage:
//   beta    - an unfinished feature. Only Survey Nightly shows it. The stable
//             app (surveytool.app) never does, whatever /flags says and even
//             for testers: Isaiah wants the app people pay for free of beta.
//   rollout - ready for stable. /flags turns it on for testers, then everyone.
// A flag is on for this browser when the first of these that answers says so:
//   0. a beta flag in a stable production build: always off
//   1. localStorage 'survey.flag.<key>' = '1' / '0' (or the flag's older key)
//   2. the nightly build (VITE_RELEASE_CHANNEL=nightly) turns every BETA flag
//      on, except one marked nightlyOn: false (kept hidden). A flag marked
//      hidden: true stops here, off (owner 2026-12-08). Rollout flags
//      go on to steps 3-5 there as on stable, so Survey Nightly is the live
//      app plus the beta features and nothing else
//      (owner 2026-10-27: nightly turned 'pro-lock' on, so Survey tools
//      were locked there and not on surveytool.app)
//   3. a build-wide env var, where the flag has one
//   4. the server's answer for this person, saved from the last load
//      (feature_flags table: off, testers only, or on for everyone)
//   5. default: off
//      (a rollout flag marked defaultOn: true counts as on while there is
//      no answer yet, so a first visit or blocked storage still shows it)
// Test builds skip step 0 so tests can still turn beta flags on: dev servers
// (vite dev) and `--mode e2e` builds (the e2e harness and the native-app walks,
// which run against a throwaway local database, never production). Moving a feature to stable = change its stage to
// 'rollout' (docs/RELEASE-CHANNELS.md).
// Features read their flag once at load, so a change made at /flags shows on
// the next reload. To add a flag: add it here and insert its row in a
// migration (see supabase/migrations/20261021030000_feature_flags.sql).

import { createBackoffState } from './utils/pollingBackoff.js';

export const FEATURE_FLAGS = Object.freeze({
  // 2026-11-09 (owner: "get this onto production"): counter-list,
  // grid-settings, spline-polyline, export-modes, pinned-tools, layers,
  // marker-tracking, document-versions, survey-report, guest-links,
  // microsoft-sign-in, custom-answers, own-excel-layouts (back to beta 2026-11-12) and mark-comments moved from beta to rollout after their /flags rows were turned on, so
  // surveytool.app follows /flags for them.
  // 2026-11-12 (owner): grid-settings and survey-report went back to beta
  // (Nightly only); the marker-tracking list chips got their own beta flag.
  // 2026-11-17 (KAL-609): 34 small fixes (keys, wrapping, undo, paste and
  // similar) moved to rollout, so surveytool.app follows /flags for them.
  // 2026-11-27 (owner: "build it, test it all, push it, merge it"): 43 of the
  // 45 new tools and panels from the KAL-609 picks moved to rollout. Held in
  // beta: mark-library (every document open would read the library and hold
  // a realtime channel while the database is being fixed) and review-stamps
  // (it lives in the library panel).
  // 2026-11-28 (KAL-853): mark-library and review-stamps moved to rollout,
  // after #1832 made the library read and listen only while its panel or the
  // Save to library card is open, and the database held through a morning.
  // 2026-12-02 (owner: finished Nightly pieces go stable once tested):
  // one-look (gold look), view-strip, page-comments-one and marker-tap-card
  // moved to rollout; their /flags rows were turned on.
  // 2026-12-03: Wave 2 and 2b move to rollout with their /flags rows on.
  // 2026-12-07: recheck batch 1 (home-tags, home-shared-views, home-columns,
  // share-extras, version-delete, tracking-filters, spotlight, area-redact,
  // commenter-role, phone-sign)
  // passed on main and moves to rollout with its /flags rows on.
  // 2026-12-08: recheck batch 2 (company-admin, sheet-revisions,
  // project-export, restrict-editing, upload-check, upload-review,
  // document-review, photo-upload) passed on main and moves to rollout with
  // its /flags rows on.
  // 2026-12-07: recheck batch 3 (project-issues, sheet-set-view,
  // sheet-register, project-activity, project-photos, project-access,
  // item-assign-email, offline-docs, page-op-sync, page-records) passed on
  // main and moves to rollout with its /flags rows on.
  // 2026-12-08: recheck batch 4 (survey-report, own-excel-layouts,
  // drive-sync-back, sheet-team-sync, survey-connector-writes, suite-match)
  // and team-plus passed on main and move to rollout with their /flags rows on.
  // 2026-12-29 (KAL-978): outside-edits and open-in-survey move to rollout with
  // their /flags rows on. Still beta: the Survey agent and its parts (with
  // testers, owner 2026-12-23), onedrive-file-handler (needs a Microsoft admin
  // step first), and what the owner asked to keep hidden.
  // On surveytool.app since 2026-11-09 (owner: "let's deploy it", with a
  // "Beta" tag under its tool icon).
  'smart-fill': Object.freeze({
    label: 'Smart fill',
    legacyKey: 'SMART_FILL_BETA',
    env: 'VITE_ENABLE_SMART_FILL',
    stage: 'rollout',
    defaultOn: true,
  }),
  'survey-agent': Object.freeze({
    label: 'Survey agent',
    legacyKey: 'SURVEY_AGENT_BETA',
    env: 'VITE_ENABLE_SURVEY_AGENT',
    stage: 'beta',
  }),
  'annotation-agent': Object.freeze({
    label: 'Agent annotation writes',
    env: 'VITE_ENABLE_ANNOTATION_AGENT',
    stage: 'beta',
  }),
  // KAL-529: the agent offers a new checklist line or category on a Yes / No
  // card, and a Notes setting (sentences or bullets) in its menu.
  // KAL-532: the agent answers a question about a photo (a model that can see).
  'agent-photo-questions': Object.freeze({
    label: 'Survey agent: answer questions about a photo on an item or one added in the chat',
    stage: 'beta',
  }),
  // KAL-703: "Open in Survey" on a PDF in OneDrive or SharePoint on the web
  // (Survey's Microsoft app file handler, api/onedrive-open.mjs).
  'onedrive-file-handler': Object.freeze({
    label: 'Open in Survey from OneDrive and SharePoint on the web',
    stage: 'beta',
  }),
  'agent-template-offers': Object.freeze({
    label: 'Survey agent: offer a new checklist line or category (Yes / No card), and a note style setting',
    stage: 'beta',
  }),
  // With no signal, the agent does the common things said (answers by line,
  // all lines, a note, show an item, undo) on the device by plain rules
  // (src/agent/offlineHelper.js), and hears with the device's offline speech
  // where the browser or phone has it. The rest still waits for the signal.
  'survey-agent-offline': Object.freeze({
    label: 'Survey agent: work with no signal (answers, notes and undo on the device)',
    stage: 'beta',
  }),
  'survey-agent-device-voice': Object.freeze({
    label: 'Survey agent: choose an on-device voice (Pocket TTS, downloads ~146 MB once)',
    stage: 'beta',
  }),
  'survey-agent-live': Object.freeze({
    label: 'Survey agent: live talk (OpenAI realtime voice, on the AI credit)',
    stage: 'beta',
  }),
  // Read by the survey-mcp edge function, not the app: Claude or ChatGPT
  // connectors write only for people this flag is on for at /flags.
  'survey-connector-writes': Object.freeze({
    label: 'Outside connector survey writes',
    stage: 'rollout',
    defaultOn: true,
  }),
  'pro-lock': Object.freeze({
    label: 'Lock Pro features for Free plan',
    stage: 'rollout',
  }),
  // Read by the database, not the app (migration 20261116180000_tester_pro):
  // the people this flag is on for get a Pro plan with no card. Paid plans are
  // never touched; taking someone off puts them back on Free.
  'tester-pro': Object.freeze({
    label: 'Pro free for testers',
    stage: 'rollout',
  }),
  'legacy-collab-retired': Object.freeze({
    label: 'Retire the legacy collab layer (step 1)',
    stage: 'rollout',
    defaultOn: true,
  }),
  'survey-marker-fields': Object.freeze({
    label: 'Survey markers merge concurrent field edits',
    stage: 'rollout',
    defaultOn: true,
  }),
  // Infrastructure, not a feature: opens read PDFs from their Cloudflare R2
  // copy (services/pdfR2Source.js, docs/PDF-R2.md). Needs R2 set up first.
  'pdf-r2': Object.freeze({
    label: 'Open PDFs from the Cloudflare R2 copy (saves Supabase download costs)',
    stage: 'rollout',
    defaultOn: true,
  }),
  'custom-answers': Object.freeze({
    label: 'Make-your-own checklist answers in templates',
    stage: 'rollout',
    defaultOn: true,
  }),
  // Owner 2026-11-12: back to Nightly only.
  'survey-report': Object.freeze({
    label: 'Survey report as a PowerPoint deck (cover, progress chart, issues)',
    stage: 'rollout',
    defaultOn: true,
  }),
  layers: Object.freeze({
    label: 'Layers panel (annotation layers + PDF content opacity)',
    stage: 'rollout',
    defaultOn: true,
  }),
  'pinned-tools': Object.freeze({
    label: 'Pinned tools dock (favourite tools with their own colour and width)',
    stage: 'rollout',
    defaultOn: true,
  }),
  'counter-list': Object.freeze({
    label: 'Counts list: rename, recolour and reorder counts in one place',
    stage: 'rollout',
    defaultOn: true,
  }),
  'company-admin': Object.freeze({
    label: 'Company workspace: people, roles, seats, shared storage and activity log (Enterprise)',
    stage: 'rollout',
    defaultOn: true,
  }),
  'microsoft-sign-in': Object.freeze({
    label: 'Sign in with Microsoft (work, school or personal account)',
    stage: 'rollout',
    // KAL-947: its /flags row is on for everyone, so a phone that has never
    // opened Survey shows the button from the first paint too.
    defaultOn: true,
  }),
  'export-modes': Object.freeze({
    label: 'Export PDF choices: annotated, flattened or plain, and which pages',
    stage: 'rollout',
    defaultOn: true,
  }),
  'grid-settings': Object.freeze({
    label: 'Page grid spacing: fine, normal, wide or custom (paper or drawing units)',
    stage: 'rollout',
    defaultOn: true,
  }),
  'spline-polyline': Object.freeze({
    label: 'Curved polyline: bend smoothly through the clicked corners',
    stage: 'rollout',
    defaultOn: true,
  }),
  // Back to Nightly only (owner 2026-11-12): it copies one row of column
  // names from the first sheet, not the customer's real workbook, so the live
  // app offers a custom layout built by our team instead.
  'own-excel-layouts': Object.freeze({
    label: 'Your own Excel layout: upload your sheet and match its columns',
    stage: 'rollout',
    defaultOn: true,
  }),
  // Owner 2026-10-27: wire it in but keep it hidden, so Nightly does not turn
  // it on by itself; /flags or 'survey.flag.conditional-lines' = '1' does.
  'conditional-lines': Object.freeze({
    label: 'Conditional checklist lines: show a line only after a certain answer',
    stage: 'beta',
    nightlyOn: false,
  }),
  'document-versions': Object.freeze({
    label: 'Version history: a new version keeps the old ones, with old-over-new compare',
    stage: 'rollout',
    defaultOn: true,
  }),
  // Drawboard Projects parity DL-28 / RV-22 (2026-11-12): delete one version
  // from the Versions list (Undo toast); the one before becomes current.
  'version-delete': Object.freeze({ label: 'Delete one version: take a single version out of the Versions list, with Undo', stage: 'rollout', defaultOn: true }),
  'mark-library': Object.freeze({
    label: 'Mark library: save marks to a personal or project library and drop them on any page',
    stage: 'rollout',
    defaultOn: true,
  }),
  'mark-comments': Object.freeze({
    label: 'Comments on marks: threads, replies and @mentions with an email link',
    stage: 'rollout',
    defaultOn: true,
  }),
  'marker-tracking': Object.freeze({
    label: 'Survey items: status, assigned to and due date',
    stage: 'rollout',
    defaultOn: true,
  }),
  // Owner 2026-11-12: the Assigned to me / Due soon / Late / Hide done chips
  // over the Survey list stay on Nightly until they look right.
  'tracking-filters': Object.freeze({
    label: 'Survey list chips: Assigned to me, Due soon, Late, Hide done',
    stage: 'rollout',
    defaultOn: true,
  }),
  'guest-links': Object.freeze({
    label: 'Guest links: open one document without an account, as viewer or editor, until a set time',
    stage: 'rollout',
    defaultOn: true,
  }),
  // The app's Google Sheets (and later Microsoft 365) live sync panel; the
  // sheet-sync function also lets flag admins and Nightly testers link.
  'sheet-team-sync': Object.freeze({
    label: 'Live team sync with Google Sheets: phones, web and desktop write to the sheet',
    stage: 'rollout',
    defaultOn: true,
  }),
  // Drawboard Projects trial audit (2026-11-09): more measure tools.
  'sheet-revisions': Object.freeze({
    label: 'Sheet revisions: read the sheet number from the title block on upload and offer it as a new version',
    stage: 'rollout',
    defaultOn: true,
  }),
  'layer-focus': Object.freeze({ label: 'Layers: Focus on selected layer fades the marks on other layers (10-80%), this sitting only', stage: 'rollout', defaultOn: true }),
  'thin-lines': Object.freeze({ label: 'Viewer: Thin PDF lines button (rail): Thin / Medium / Thick makes faint drawing lines easier to see on screen', stage: 'rollout', defaultOn: true }),
  // Owner 2026-11-23: the right rail is too tall below Page fit, and Share
  // and Export are one job. Both match Walkthru (SUITE-RULES, "Where things
  // sit").
  // Owner 2026-11-25: "the page spring-back is not 100% like Drawboard ...
  // This should be some native thing." Trackpad bounce at the page edges done
  // the way Safari and Chrome do it on a Mac (src/utils/elasticEdges.js).
  'native-bounce': Object.freeze({ label: 'Viewer: trackpad bounce at the page edges works like Safari and Chrome on a Mac (springs back the moment your fingers lift, never hits a wall)', stage: 'rollout', defaultOn: true }),
  'view-strip': Object.freeze({ label: 'Right rail: Page fit slides out the View drawer with Fit, Pages, Scroll and the view buttons (Paper, Thin PDF lines, Page grid and more)', stage: 'rollout', defaultOn: true }),
  // Owner 2026-11-26: regroup the top tool bar as Drawboard PDF does (Draw,
  // Shapes, Text, Measure, Insert) instead of a 19-button Text row.
  'tool-groups-five': Object.freeze({ label: 'Top bar: five tool groups as in Drawboard (Draw, Shapes, Text, Measure, Insert); Measure and Insert get their own rows', stage: 'rollout', defaultOn: true }),
  'page-comments-one': Object.freeze({ label: 'Comments: one way to comment on a page. The Comments panel\'s + places a Page comment pin, and pin threads in the panel say what they are and open their card', stage: 'rollout', defaultOn: true }),
  'share-export-one': Object.freeze({ label: 'Top bar: Share and Export are one Share button; its menu shares first, then every export', stage: 'rollout', defaultOn: true }),
  'paper-overlays': Object.freeze({ label: 'Viewer: Paper button (rail) lays notebook, graph, isometric, hex or music paper over every page; this sitting only', stage: 'rollout', defaultOn: true }),
  // Drawboard Projects parity spec SS-31 / MS-30 (2026-11-10): a subject on
  // any mark, shown in the Markups list and written as the PDF's /Subj.
  'author-chip': Object.freeze({ label: 'Selection bar: who made the picked marks, with a table by author (date, layer)', stage: 'rollout', defaultOn: true }),
  'toolbar-settings': Object.freeze({ label: 'Selection bar: Dock bar to bottom / Float bar by mark (mark menu), remembered', stage: 'rollout', defaultOn: true }),
  'help-menu': Object.freeze({ label: 'Account menu: Help & support (start guide, stuck-page fix, help pages, version)', stage: 'rollout', defaultOn: true }),
  'mark-subject': Object.freeze({
    label: 'Marks: give any mark its own subject (Properties panel); shows in Markups and in exported PDFs',
    stage: 'rollout',
    defaultOn: true,
  }),
  'measure-depth': Object.freeze({
    label: 'Measure: Polylength, Wall area and Volume (area or outline x a depth)',
    stage: 'rollout',
    defaultOn: true,
  }),
  // Drawboard Projects round 2 (2026-11-10): its twelve review stamps.
  'review-stamps': Object.freeze({
    label: 'Review stamps: Approved, Rejected, For construction and more, with your name and the date, in the Library panel',
    stage: 'rollout',
    defaultOn: true,
  }),
  // Drawboard Projects round 2 (2026-11-10): Export PDF keeps only chosen
  // people's marks and layers, and can add the comments as a CSV.
  'export-filters': Object.freeze({
    label: 'Export filters: only some people\'s marks or some layers, plus comments as a CSV',
    stage: 'rollout',
    defaultOn: true,
  }),
  // Drawboard Projects round 2 (2026-11-10): its "Review & Publish" step.
  'upload-check': Object.freeze({
    label: 'Upload check: fix each file\'s name, sheet number and revision before it uploads',
    stage: 'rollout',
    defaultOn: true,
  }),
  // Drawboard Projects parity EX-10/12/17 (2026-11-12): Export project, one
  // zip of every file (with marks, every revision if asked), comments and
  // the Issues and Tasks registers, built on the device.
  'project-export': Object.freeze({ label: 'Export project: one zip of every file with marks or originals, all revisions, comments and issues CSVs', stage: 'rollout', defaultOn: true }),
  // Drawboard Projects parity EX-09 (2026-11-12): "Restrict editing" on
  // export. The PDF opens without a password, but changes and new marks need
  // the password shown after the export (AES-256).
  'restrict-editing': Object.freeze({ label: 'Restrict editing: export a PDF that opens freely but needs a password to change or mark up', stage: 'rollout', defaultOn: true }),
  // Drawboard Projects parity UP-10..23 (2026-11-12): the upload check as a
  // review grid. On its own or with 'upload-check' (it replaces that step).
  'upload-review': Object.freeze({
    label: 'Upload review: title-block pictures, discipline, bulk revision and discipline, Remove, Show problems, one document per page',
    stage: 'rollout',
    defaultOn: true,
  }),
  // Drawboard Projects round 2 (2026-11-10): review status per drawing.
  'document-review': Object.freeze({
    label: 'Document review: status, owner and annotation count on each document, with filter chips',
    stage: 'rollout',
    defaultOn: true,
  }),
  // Drawboard phone apps (2026-11-10): PDFs opened from Files, Mail or Teams.
  'open-in-survey': Object.freeze({
    label: 'Open in Survey: PDFs opened from Files, Mail, Outlook or Teams on a phone upload and open',
    stage: 'rollout',
    defaultOn: true,
  }),
  // Drawboard phone apps (2026-11-10): a photo or camera shot becomes a PDF.
  'photo-upload': Object.freeze({
    label: 'Photo or camera: Upload takes photos too and turns each into a one-page PDF',
    stage: 'rollout',
    defaultOn: true,
  }),
  // Drawboard phone apps (2026-11-10): night / glare reading.
  'dark-pages': Object.freeze({
    label: 'Dark pages: show PDF pages light-on-dark (marks keep their colours)',
    stage: 'rollout',
    defaultOn: true,
  }),
  // Drawboard (2026-11-10): every mark in one list, with search, filters,
  // measurement totals and a CSV.
  'markup-list': Object.freeze({
    label: 'Annotations panel: every mark in one list with search, filters, measurement totals and a CSV',
    stage: 'rollout',
    defaultOn: true,
  }),
  'measure-scale-chip': Object.freeze({
    label: 'Measure: a "No scale on this page" chip with Set scale while a measure tool is armed',
    stage: 'rollout',
    defaultOn: true,
  }),
  'eraser-keeps-shapes': Object.freeze({
    label: 'Partial eraser only cuts ink and leaves shapes, text and callouts alone',
    stage: 'rollout',
    defaultOn: true,
  }),
  'tool-quick-colours': Object.freeze({
    label: 'Highlighter quick colours are highlighter colours (yellow, green, pink)',
    stage: 'rollout',
    // On for everyone in /flags since 2026-11-17. Before the server answers
    // (a try-out with no account, a first open on the phone) the highlighter
    // strip showed the pen's red, blue and black (KAL-965).
    defaultOn: true,
  }),
  'measure-keys': Object.freeze({
    label: 'Alt+Shift+L / P / A (and Q / V) pick a measure tool',
    stage: 'rollout',
    defaultOn: true,
  }),
  'calibrate-entry': Object.freeze({
    label: "Calibrate takes feet-inches (20' 6\", 20-6) and shows the traced paper length",
    stage: 'rollout',
    defaultOn: true,
  }),
  'measure-edit': Object.freeze({
    label: 'Measure: a Measurement button on a picked measurement sets its label, depth, caption lines and caption size',
    stage: 'rollout',
    defaultOn: true,
  }),
  'align-marks': Object.freeze({
    label: 'Align and space picked marks (mark menu)',
    stage: 'rollout',
    defaultOn: true,
  }),
  'word-wrap': Object.freeze({
    label: 'New text boxes and callouts wrap at spaces, not mid-word',
    stage: 'rollout',
    defaultOn: true,
  }),
  'paste-across-documents': Object.freeze({
    label: 'Copy marks in one document and paste them in another',
    stage: 'rollout',
    defaultOn: true,
  }),
  'shift-square': Object.freeze({
    label: 'Hold Shift while drawing a rectangle or ellipse for a square or circle',
    stage: 'rollout',
    defaultOn: true,
  }),
  // On for everyone at /flags since 2026-11-17; defaultOn so a first visit,
  // a visitor with no account or an offline open shows Drawboard's More too.
  'phone-mark-more': Object.freeze({
    label: 'Phone: a More button on the picked-mark bar opens the full mark menu',
    stage: 'rollout',
    defaultOn: true,
  }),
  'poly-back-step': Object.freeze({
    label: 'Backspace or Undo while placing a polygon or polyline takes the last point off',
    stage: 'rollout',
    defaultOn: true,
  }),
  'home-download': Object.freeze({
    label: 'Download a document, with its marks, from the Home list',
    stage: 'rollout',
    defaultOn: true,
  }),
  'new-document': Object.freeze({
    label: 'New blank document from Home (size, pages, lined, grid or dots)',
    stage: 'rollout',
    defaultOn: true,
  }),
  'default-units': Object.freeze({
    label: 'Default units setting: imperial or metric for page scale and new documents',
    stage: 'rollout',
    defaultOn: true,
  }),
  'menu-keys': Object.freeze({
    label: 'Keys shown on the mark right-click menu rows',
    stage: 'rollout',
    defaultOn: true,
  }),
  'zoom-to-area': Object.freeze({
    label: 'Zoom to an area: Ctrl+Shift+drag draws a box and the view fills with it',
    stage: 'rollout',
    defaultOn: true,
  }),
  // On for everyone since 2026-11-16 (owner: people must be able to try
  // Survey with no account). KAL-658.
  'guest-sample': Object.freeze({
    label: 'Try the sample drawing signed out, as a try-out that is not saved',
    stage: 'rollout',
    defaultOn: true,
  }),
  'viewer-share': Object.freeze({
    label: 'Share from inside a document: a Share button in the viewer top bar',
    stage: 'rollout',
    defaultOn: true,
  }),
  'focus-mode': Object.freeze({
    label: 'Full screen: hide the browser and system bars, keep tabs and rails (Ctrl/Cmd+Shift+F)',
    stage: 'rollout',
    defaultOn: true,
  }),
  'search-options': Object.freeze({
    label: 'Search: Match case and Whole word',
    stage: 'rollout',
    defaultOn: true,
  }),
  'hide-marks': Object.freeze({
    label: 'Hide all marks from the right rail, with a chip to bring them back',
    stage: 'rollout',
    defaultOn: true,
  }),
  'tab-keys': Object.freeze({
    label: 'Alt+Shift+] and Alt+Shift+[ step through the open documents',
    stage: 'rollout',
    defaultOn: true,
  }),
  'lazy-accepted-shadow': Object.freeze({
    label: 'Open: keep the second copy of the marks only in the background worker until something needs it here',
    stage: 'rollout',
    defaultOn: true,
  }),
  'open-visible-first': Object.freeze({
    label: 'Open: build the marks of the page on screen first, the pages around it after it has drawn',
    stage: 'rollout',
    defaultOn: true,
  }),
  'back-button': Object.freeze({
    label: 'Back (browser or Android) closes the open sheet, then the document, instead of leaving Survey',
    stage: 'rollout',
    defaultOn: true,
  }),
  // Drawboard Home parity (2026-11-10), one flag each so Isaiah can pick.
  'home-tags': Object.freeze({
    label: 'Home: your own labels on documents (row chips, Labels list, search by label)',
    stage: 'rollout',
    defaultOn: true,
  }),
  'home-shared-views': Object.freeze({
    label: 'Home: Shared by me and Shared with me filters',
    stage: 'rollout',
    defaultOn: true,
  }),
  'home-columns': Object.freeze({
    label: 'Home: Last opened and Created columns, more sorts, list sizes',
    stage: 'rollout',
    defaultOn: true,
  }),
  // Drawboard Projects parity (2026-11-10).
  'project-issues': Object.freeze({
    label: 'Projects: Issues and Tasks lists with IDs, statuses, filters, archive, CSV and activity',
    stage: 'rollout',
    defaultOn: true,
  }),
  'share-extras': Object.freeze({
    label: 'Share dialog: owner row with (you), sort by Role / Name / Activity, personal message on email invites',
    stage: 'rollout',
    defaultOn: true,
  }),
  'home-templates': Object.freeze({
    label: 'Home New menu: Notebook paper in one tap and Other templates (ruled, Cornell, grids, graph, isometric, hex, music)',
    stage: 'rollout',
    defaultOn: true,
  }),
  'sheet-set-view': Object.freeze({
    label: 'Project sheets as a set: previous / next sheet, sheet picker, Shift+Left / Right, List and Grid views, Open all',
    stage: 'rollout',
    defaultOn: true,
  }),
  'drawboard-keys': Object.freeze({
    label: 'Drawboard keys: Shift+Up / Down previous / next page; Alt+O / Alt+U next / previous version (with Versions on)',
    stage: 'rollout',
    defaultOn: true,
  }),
  'sheet-register': Object.freeze({
    label: 'Sheet register: sheet number, revision and discipline on Home, discipline and open-items filters, sheet number sort, bulk status and discipline, Edit details, list CSV',
    stage: 'rollout',
    defaultOn: true,
  }),
  'project-activity': Object.freeze({
    label: 'Projects: an Activity tab with what happened to the project (files, revisions, issues, people) in 15-minute groups',
    stage: 'rollout',
    defaultOn: true,
  }),
  'project-photos': Object.freeze({
    label: 'Projects: a Photos tab (add, group by day/week/month, filter, mark up with pen/text/arrow) and photos on issues and tasks',
    stage: 'rollout',
    defaultOn: true,
  }),
  'project-access': Object.freeze({
    label: 'Projects: project settings (cover picture, description, company-wide access), close and reopen a project, leave a project, role guide',
    stage: 'rollout',
    defaultOn: true,
  }),
  'team-plus': Object.freeze({
    label: 'Team page: a note in the invite email, invite many people from a CSV file (Email, Role), download the team list as a CSV',
    stage: 'rollout',
    defaultOn: true,
  }),
  'item-assign-email': Object.freeze({
    label: 'Issues and tasks: email the person an item is assigned to, with a link that opens the item in its project',
    stage: 'rollout',
    defaultOn: true,
  }),
  spotlight: Object.freeze({
    label: 'Spotlight: share your view from the people list; others follow your document, page and zoom (accent frame, N following)',
    stage: 'rollout',
    defaultOn: true,
  }),
  'page-op-sync': Object.freeze({
    label: 'Page changes in one window reload the PDF in the other windows that have it open',
    stage: 'rollout',
    defaultOn: true,
  }),
  // Drawboard PDF Pro trial (2026-11-10): "Snap to content" beside "Snap to annotations".
  'snap-content': Object.freeze({
    label: "Snap to the PDF's own drawing: line ends, midpoints and along straight lines (Snapping menu: Marks / Drawing)",
    stage: 'rollout',
    defaultOn: true,
  }),
  'box-drag-move': Object.freeze({
    label: 'Drag inside a picked mark to move it',
    stage: 'rollout',
    defaultOn: true,
  }),
  // Drawboard file model (2026-11-10, drawboard-trial/file-model.md): keep a
  // document on this device so it opens with no signal; marks sync later.
  'offline-docs': Object.freeze({
    label: 'Available offline: keep a document on this device so it opens with no signal',
    stage: 'rollout',
    defaultOn: true,
  }),
  // Open a PDF with no account; it stays on this device until saved to an
  // account (Drawboard's "Temporary" files, without their two-tab data loss).
  // On for everyone since 2026-11-16 (owner: a visitor uploads, marks up,
  // flattens and exports with no account). KAL-658.
  'device-files': Object.freeze({
    label: 'Open a PDF with no account (kept on this device)',
    stage: 'rollout',
    defaultOn: true,
  }),
  'line-dashes': Object.freeze({
    label: 'Line styles: Long dash and Dash-dot as well as Solid, Dashed and Dotted',
    stage: 'rollout',
    defaultOn: true,
  }),
  'eraser-look': Object.freeze({
    label: "Eraser look: Drawboard's cross-and-eraser cursor, a trail where it moves, hit marks lit orange until release, and icon mode buttons",
    stage: 'rollout',
    defaultOn: true,
  }),
  'mark-bar-by-kind': Object.freeze({
    label: "The bar over a picked mark goes by its kind, like Drawboard's: fill for shapes, start and end for lines, size, bold and align for text",
    stage: 'rollout',
    defaultOn: true,
  }),
  'properties-panel': Object.freeze({
    label: "Properties panel: Drawboard's Expand menu, a card with typed X Y W H R, stroke, border and fill for the picked marks",
    stage: 'rollout',
    defaultOn: true,
  }),
  'text-fit-height': Object.freeze({
    label: 'Text box height fits its words both ways: widening a text box from its side brings its height back down',
    stage: 'rollout',
    defaultOn: true,
  }),
  'poly-click-starts': Object.freeze({
    label: 'Polygon and Polyline: with a mark picked, the first click drops the pick and places the first point',
    stage: 'rollout',
    defaultOn: true,
  }),
  'commenter-role': Object.freeze({
    label: 'Commenter role: share a document or project so people can read, comment and reply, but not draw or answer',
    stage: 'rollout',
    defaultOn: true,
  }),
  'marker-tap-card': Object.freeze({
    label: 'Marker tap card: a tapped Survey Marker shows its Category, Tag and checklist items; Expand opens the Survey panel on it',
    stage: 'rollout',
    defaultOn: true,
  }),
  'stamp-tool': Object.freeze({
    label: "Stamp tool: Drawboard's twelve preset stamps in a Stamp card; pick one, then click the page to drop it",
    stage: 'rollout',
    defaultOn: true,
  }),
  'line-endings': Object.freeze({
    label: "Line endings: Drawboard's ten heads for the start and end of a Line or Arrow, at Drawboard's sizes",
    stage: 'rollout',
    defaultOn: true,
  }),
  'pen-types': Object.freeze({
    label: "Pen types: Drawboard's Basic (fixed), Pro (pressure or speed) and Calligraphy (direction) pens",
    stage: 'rollout',
    // On for everyone (live table); without this a first visit and the
    // try-out showed the Pen sheet with no pen types (KAL-965).
    defaultOn: true,
  }),
  'typing-undo': Object.freeze({
    label: 'Undo while typing steps back one word at a time, not the whole typing session',
    stage: 'rollout',
    defaultOn: true,
  }),
  'drag-auto-scroll': Object.freeze({
    label: 'Drawing a shape, moving a mark or box selecting near the edge of the view scrolls it',
    stage: 'rollout',
    defaultOn: true,
  }),
  'insert-image': Object.freeze({
    label: 'Image: put a picture from a file or the clipboard on the page as a mark you can move, resize and rotate',
    stage: 'rollout',
    defaultOn: true,
  }),
  // Owner 2026-12-08 ("I want to hide the tape tool and the laser tool"):
  // Tape and Laser pointer are off everywhere, Nightly too. Tape marks already
  // on a page still draw, export and pick as before; only the buttons go.
  // A test build can still turn them on with localStorage.
  'tape-tool': Object.freeze({
    label: 'Tape: an opaque band that covers part of the page; tap it under Pan to see what is under it',
    stage: 'beta',
    hidden: true,
  }),
  // Owner 2026-12-12 ("I don't want this stuff on any of the apps... we never
  // built that stuff out. Just hide it behind a flag"): the Home documents
  // filter chip rows (review status, Mine, marks; discipline, open items) are
  // off everywhere, Nightly too. Review status, sheet numbers and disciplines
  // stay on each document and in its details; only the chip rows go. A test
  // build can still turn them on with localStorage.
  'home-filter-chips': Object.freeze({
    label: 'Home filter chips: review status, discipline and open-items chip rows over the documents list',
    stage: 'beta',
    hidden: true,
  }),
  'turn-scale-keys': Object.freeze({
    label: 'Keys: Ctrl / Cmd + Left / Right turn the picked mark 1° (5° with Shift), Ctrl / Cmd + Up / Down scale it',
    stage: 'rollout',
    defaultOn: true,
  }),
  'link-tool': Object.freeze({
    label: 'Hyperlink tool (Shift+H): drag a box and link it to a page, a website or an area; "Go to" on the picked bar follows it',
    stage: 'rollout',
    defaultOn: true,
  }),
  // Drawboard Projects' page pins: drop a Comment, Issue or Task pin on the
  // page (N; M cycles the type), with the rail's "Show pins" filter.
  'comment-pins': Object.freeze({
    label: 'Page comments (N): drop a Comment, Issue or Task on the page, with an On the page filter on the rail',
    stage: 'rollout',
    defaultOn: true,
  }),
  'measure-plus': Object.freeze({
    label: 'Measure formats: feet-inches readings, precision, custom scales and a default scale',
    stage: 'rollout',
    defaultOn: true,
  }),
  // Drawboard PDF Pro push (2026-11-12, drawboard-trial/pdf-pro/apps-side-by-side.md).
  'page-menu-extras': Object.freeze({
    label: 'Page right-click: Move page up / down, Unlock all, Select all text',
    stage: 'rollout',
    defaultOn: true,
  }),
  'paste-in-place-key': Object.freeze({
    label: 'Ctrl+Shift+V pastes the copied marks at their original spot',
    stage: 'rollout',
    defaultOn: true,
  }),
  'selection-count': Object.freeze({
    label: 'Selection bar shows how many marks a multi-pick holds',
    stage: 'rollout',
    defaultOn: true,
  }),
  // Drawboard PDF Pro (2026-11-14): Ctrl+drag under Select is a lasso pick.
  'ctrl-lasso': Object.freeze({
    label: 'Select: Ctrl+drag (Cmd+drag on a Mac) on the page draws a lasso instead of a box',
    stage: 'rollout',
    defaultOn: true,
  }),
  'tool-style-preview': Object.freeze({
    label: 'Desktop colour popover: a live preview of what the tool will draw (colour, width, line style)',
    stage: 'rollout',
    defaultOn: true,
  }),
  'page-templates': Object.freeze({
    label: 'Page right-click: Template page below (notebook, Cornell, grids, isometric, music papers)',
    stage: 'rollout',
    defaultOn: true,
  }),
  'snapshot-tool': Object.freeze({
    label: 'Snapshot tool: drag an area of a page, it is copied as a picture',
    stage: 'rollout',
    defaultOn: true,
  }),
  'signature-tool': Object.freeze({
    label: 'Signature tool: draw or type a signature, save it, click the page to sign',
    stage: 'rollout',
    defaultOn: true,
  }),
  'text-highlight-tool': Object.freeze({
    label: 'Highlight text: the band follows the pointer as you drag over words, and letting go highlights them',
    stage: 'rollout',
    defaultOn: true,
  }),
  // Owner 2026-11-13 ("nothing can be missing" vs Drawboard PDF Pro): the
  // Review group's other text tools, each a drag over words.
  // Hidden with Tape (owner 2026-12-08), Nightly too.
  'laser-pointer': Object.freeze({
    label: 'Laser pointer: a glowing line that follows the pen or mouse and fades away; never saved',
    stage: 'beta',
    hidden: true,
  }),
  'measure-angle': Object.freeze({
    label: 'Angle measure (Drawboard protractor): click three points, the corner in the middle, to read the angle in degrees',
    stage: 'rollout',
    defaultOn: true,
  }),
  'text-markup-tools': Object.freeze({
    label: 'Underline, Squiggle, Strikethrough and Redact text tools: drag over words and letting go marks them',
    stage: 'rollout',
    defaultOn: true,
  }),
  'text-review-remove': Object.freeze({
    label: 'Remove text marks tool: drag over words and their highlight, underline, squiggle and strike-through come off',
    stage: 'rollout',
    defaultOn: true,
  }),
  'image-camera': Object.freeze({
    label: 'Camera on Image: take a photo with the camera and drop it on the page',
    stage: 'rollout',
    defaultOn: true,
  }),
  'ruler-tool': Object.freeze({
    label: 'Ruler: a straight edge you move and turn on the page; pen lines drawn along it come out straight',
    stage: 'rollout',
    defaultOn: true,
  }),
  'area-redact': Object.freeze({
    label: 'Redact area: drag a box over any part of a page and it is blacked out (Apply redactions makes the redacted copy)',
    stage: 'rollout',
    defaultOn: true,
  }),
  'hatch-fill': Object.freeze({
    label: 'Hatch fill: rectangles, ellipses, polygons and clouds can be filled with diagonal, cross, horizontal, vertical or grid lines',
    stage: 'rollout',
    defaultOn: true,
  }),
  'equation-tool': Object.freeze({
    label: 'Equation tool: type LaTeX and drop the drawn equation on the page; Equation on the picked bar changes it',
    stage: 'rollout',
    defaultOn: true,
  }),
  'audio-note': Object.freeze({
    label: 'Audio note: record a short voice note (or pick an audio file) and pin it to the page; Play on the picked bar plays it',
    stage: 'rollout',
    defaultOn: true,
  }),
  'note-tool': Object.freeze({
    label: 'Note tool: click the page to leave a sticky note with words; exports as a PDF note',
    stage: 'rollout',
    defaultOn: true,
  }),
  'page-turn-keys': Object.freeze({
    label: 'Keys: with nothing picked, Left / Right and Shift + Up / Down turn the page',
    stage: 'rollout',
    defaultOn: true,
  }),
  'page-spreads': Object.freeze({
    label: 'Page fit card: Single / Double / Cover page views (pages side by side, like an open book)',
    stage: 'rollout',
    defaultOn: true,
  }),
  // Drawboard's Horizontal for every view (KAL-716): pairs and Grid columns run left to right.
  'page-direction-all': Object.freeze({
    label: 'Page view: Horizontal for Double, Cover and Grid (pages stack in columns that run left to right)',
    stage: 'rollout',
    defaultOn: true,
  }),
  'phone-sign': Object.freeze({ label: 'Add signature: Phone tab (scan a QR code, sign on the phone, it lands on the Draw pad)', stage: 'rollout', defaultOn: true }),
  // Drawboard's More menu (KAL-718): one mark's look put on other marks.
  'copy-format': Object.freeze({
    label: 'Copy format / Paste format in the mark menu: give marks the line, fill, width, style and arrow heads of another',
    stage: 'rollout',
    defaultOn: true,
  }),
  // Drawboard's More menu (KAL-720): a copy of the picked marks on other pages.
  'apply-to-pages': Object.freeze({
    label: 'Apply to pages in the mark menu: a copy of the picked marks in the same spot on all pages or the pages typed',
    stage: 'rollout',
    defaultOn: true,
  }),
  // Drawboard's Edit Note (KAL-721): a written note on any mark.
  'mark-note': Object.freeze({
    label: 'A note on any mark: Edit note in the mark menu and the properties panel; shown in the Markups list and exported as the PDF comment',
    stage: 'rollout',
    defaultOn: true,
  }),
  'measure-draw-readout': Object.freeze({
    label: 'Measure: the length and angle beside the pointer while a Length is drawn',
    stage: 'rollout',
    defaultOn: true,
  }),
  'markup-group-by': Object.freeze({
    label: 'Group the Markups list by kind, page or person',
    stage: 'rollout',
    defaultOn: true,
  }),
  'flip-marks': Object.freeze({
    label: 'Flip horizontal / vertical in the mark menu: the pick mirrors as one piece, words stay readable',
    stage: 'rollout',
    defaultOn: true,
  }),
  'group-marks': Object.freeze({
    label: 'Group / Ungroup in the mark menu: a click on any member picks the whole group',
    stage: 'rollout',
    defaultOn: true,
  }),
  // Drawboard file model (2026-11-10, page-records-plan.md): page changes are
  // saved as a page list with the marks; the PDF is built only on the way out.
  'page-records': Object.freeze({
    label: 'Page changes never rewrite the PDF: other windows follow at once and it works offline',
    stage: 'rollout',
    defaultOn: true,
  }),
  // Drawboard file model (2026-11-10, drive-sync-back-plan.md): open a PDF
  // from OneDrive or SharePoint and save the marked-up PDF back to it.
  'drive-sync-back': Object.freeze({
    label: 'Open PDFs from OneDrive and save the marked-up PDF back to OneDrive',
    stage: 'rollout',
    defaultOn: true,
  }),
  // Adobe round trip (2026-11-14, pdfOutsideEdits.js): an exported PDF
  // changed in Acrobat and uploaded as a new version brings those changes.
  'outside-edits': Object.freeze({
    // Desktop too: Cmd/Ctrl+S saves back to the opened file only while no
    // other app changed it, and a change there is said at once.
    label: 'Edits made in Adobe (or any PDF app): new-version uploads bring them across; desktop saves back to the opened file and notices changes',
    stage: 'rollout',
    defaultOn: true,
  }),
  // Kal Voe suite groundwork (spec KAL-584): the shared library (KAL-585) and
  // the shared id and places on Survey Markers (KAL-588). On for
  // everyone since 2026-12-22 (KAL-978, KAL-977 checked it live).
  suite: Object.freeze({
    label: 'Kal Voe suite: My library / Company library, shared ids and places on Survey Markers',
    stage: 'rollout',
    defaultOn: true,
  }),
  // One look for Survey, Walkthru and Plot (KAL-663, owner 2026-11-16; one
  // accent per app since 2026-11-23): the suite's greys and Survey's gold in
  // place of the blue-grey and blue. Light or dark is the Appearance setting
  // (src/appearance.js, KAL-907 2026-12-17; dark until the user picks).
  // src/suiteLook.js. When it leaves
  // Nightly, follow docs/suite/survey-gold-flip.md.
  'one-look': Object.freeze({
    label: 'Suite look: dark grey and gold',
    stage: 'rollout',
    defaultOn: true,
  }),
  // Owner 2026-11-23: Survey mode gets its own tools in the pinned tools bar
  // (Rectangle / Freehand / Smart fill markers, entities, modules,
  // categories), and a "Survey" chip at the tool bar's left that says you are
  // in Survey mode and leaves it (Plot's Viewport strip is the model; it
  // replaces the survey bar's "Done").
  'survey-mode-tools': Object.freeze({
    label: 'Survey mode: survey tools in the pinned tools bar, and a Survey chip in the tool bar to see and leave Survey mode',
    stage: 'rollout',
    defaultOn: true,
  }),
  // Owner 2026-11-29: Survey and Walkthru belong together. Pen menu sized like
  // Walkthru's with no cut-off words, opacity menus for pen, highlighter and
  // shape border and fill, a calmer View card, draw tools in order and the
  // Ruler under Measure (Walkthru carries the same flag).
  'suite-match': Object.freeze({
    label: 'Match Walkthru: smaller pen menu with whole words, opacity menus for pen, highlighter and shapes, calmer View card, draw tools in order, Ruler under Measure',
    stage: 'rollout',
    defaultOn: true,
  }),
});

export const FLAG_OVERRIDE_PREFIX = 'survey.flag.';
export const FLAG_CACHE_KEY = 'survey.flags.server';
export const FLAGS_CHANGED_EVENT = 'survey:flags-changed';

function readEnv() {
  try {
    return import.meta.env || {};
  } catch {
    return {};
  }
}

function safeStorage() {
  try {
    return globalThis.localStorage || null;
  } catch {
    // Private browsing can throw on access.
    return null;
  }
}

function read(storage, key) {
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

// The server's last answer, kept in memory only when it could not be saved
// (blocked storage, private browsing), so this visit still follows it.
let unsavedAnswer = null;

// The viewer asks for flags on every redraw: parse the saved text only when it
// has changed.
let parsedCacheText = null;
let parsedCacheValue = null;
function parseCache(text) {
  if (text !== parsedCacheText) {
    parsedCacheValue = JSON.parse(text || 'null');
    parsedCacheText = text;
  }
  return parsedCacheValue;
}

function readCache(storage) {
  // A newer server answer that could not be saved beats an older saved one
  // (Codex, PR 1994: a stale cache kept a rolled-back flag on).
  if (unsavedAnswer) return unsavedAnswer;
  try {
    const parsed = parseCache(read(storage, FLAG_CACHE_KEY));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  } catch {
    // fall through to the unsaved answer
  }
  return unsavedAnswer;
}

export function releaseChannel(env = readEnv()) {
  return env?.VITE_RELEASE_CHANNEL === 'nightly' ? 'nightly' : 'stable';
}

function isTestBuild(env) {
  return env?.DEV === true || env?.MODE === 'e2e';
}

export function isBetaFlag(key) {
  return FEATURE_FLAGS[key]?.stage === 'beta';
}

export function isFeatureOn(key, { storage = safeStorage(), env = readEnv() } = {}) {
  const def = FEATURE_FLAGS[key];
  if (!def) return false;
  if (def.stage === 'beta' && releaseChannel(env) !== 'nightly' && !isTestBuild(env)) return false;
  let own = read(storage, FLAG_OVERRIDE_PREFIX + key);
  if (own !== '1' && own !== '0' && def.legacyKey) own = read(storage, def.legacyKey);
  if (own === '1') return true;
  if (own === '0') return false;
  // A hidden flag (owner 2026-12-08: Tape, Laser pointer) is off in every
  // build, whatever /flags says; only a localStorage override turns it on, in
  // Nightly or a test build (stable has already returned above).
  if (def.hidden) return false;
  if (def.stage === 'beta' && def.nightlyOn !== false && releaseChannel(env) === 'nightly') return true;
  if (def.env && env?.[def.env] === '1') return true;
  const cached = readCache(storage);
  if (cached && Object.prototype.hasOwnProperty.call(cached, key)) return cached[key] === true;
  // No answer yet (a first visit, blocked storage, a slow server): a rollout
  // flag that is on for everyone says so itself (defaultOn), so it shows from
  // the first paint. The server's answer, once saved, still decides. Test
  // builds keep the old default so seeded flags stay in charge.
  return def.stage === 'rollout' && def.defaultOn === true && !isTestBuild(env);
}

// Features read their flag once at load. A browser that has never been to
// Survey has no saved answers, so without a wait a feature turned on for
// everyone stayed hidden for a new person's whole first visit (audit
// 2026-11-10). main.jsx holds the first render on this: at once when answers
// are saved (or storage cannot be read), else until the server's first answer
// or maxMs, whichever comes first.
export function waitForFirstFlags(firstAnswer, { storage = safeStorage(), maxMs = 1500, setTimer = setTimeout } = {}) {
  if (!storage || read(storage, FLAG_CACHE_KEY) !== null) return Promise.resolve();
  return Promise.race([
    Promise.resolve(firstAnswer).catch(() => {}),
    new Promise((resolve) => setTimer(resolve, maxMs)),
  ]).then(() => {});
}

const flagRefreshStateByClient = new WeakMap();
const FLAG_ERROR_BACKOFF_BASE_MS = 15_000;
const FLAG_ERROR_BACKOFF_MAX_MS = 120_000;

function getFlagRefreshState(supabase, now) {
  let state = flagRefreshStateByClient.get(supabase);
  if (!state) {
    state = {
      inFlight: null,
      backoff: createBackoffState({
        baseMs: FLAG_ERROR_BACKOFF_BASE_MS,
        maxMs: FLAG_ERROR_BACKOFF_MAX_MS,
        now,
      }),
    };
    flagRefreshStateByClient.set(supabase, state);
  }
  return state;
}

// Ask the server which flags are on for whoever is signed in (or nobody) and
// save the answer for the next load. Returns true when the answer changed.
export async function refreshFeatureFlags(supabase, {
  storage = safeStorage(),
  force = false,
  now = () => Date.now(),
} = {}) {
  if (!supabase?.rpc) return false;
  const state = getFlagRefreshState(supabase, now);
  if (state.inFlight) return state.inFlight;
  if (!force && state.backoff.isBlocked()) return false;
  if (force) state.backoff.reset();
  const run = (async () => {
    try {
      const { data, error } = await supabase.rpc('get_my_feature_flags');
      if (error || !data || typeof data !== 'object') {
        state.backoff.recordFailure();
        return false;
      }
      state.backoff.recordSuccess();
      const next = {};
      for (const key of Object.keys(FEATURE_FLAGS)) next[key] = data[key] === true;
      const before = JSON.stringify(readCache(storage) || {});
      const after = JSON.stringify(next);
      if (before === after) {
        // Same answer, but it only lives in memory because an earlier save
        // failed: save it now that storage may take it, so the next visit
        // can't fall back to an older saved answer (Codex, PR 1994 retest 2).
        if (unsavedAnswer && storage) {
          try {
            storage.setItem(FLAG_CACHE_KEY, after);
            unsavedAnswer = null;
          } catch {
            // still blocked; keep following the answer in memory
          }
        }
        return false;
      }
      try {
        if (!storage) throw new Error('no storage');
        storage.setItem(FLAG_CACHE_KEY, after);
        unsavedAnswer = null;
      } catch {
        unsavedAnswer = next;
      }
      try {
        globalThis.dispatchEvent?.(new CustomEvent(FLAGS_CHANGED_EVENT, { detail: next }));
      } catch {
        // No DOM events here (tests, workers).
      }
      return true;
    } catch {
      state.backoff.recordFailure();
      return false;
    } finally {
      if (state.inFlight === run) state.inFlight = null;
    }
  })();
  state.inFlight = run;
  return run;
}

export function normalizeTesterEmails(text) {
  const list = String(text || '')
    .split(/[\s,;]+/)
    .map((e) => e.trim().toLowerCase())
    .filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
  return [...new Set(list)].sort();
}
