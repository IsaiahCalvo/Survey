// "Help & support" (Nightly flag 'help-menu', Drawboard Projects parity spec
// AE-12 / 17 / 19 / 20): the account menu's way to a short start guide, a
// fix for a stuck page, and links to the docs, questions, our email, the status
// page, What's new and the legal pages. Our own words. Pure.
import { SURVEY_SUPPORT_EMAIL } from '../services/supportContact.js';

// The marketing site (scripts/build-marketing.mjs ORIGIN and its pages), and
// the suite's own site, which holds the docs and the legal pages.
export const SITE_ORIGIN = 'https://survey.kalvoe.com';
export const SUITE_ORIGIN = 'https://kalvoe.com';

// The same rows, words and order in Survey, Walkthru and Plot (KAL-1001).
export const HELP_LINKS = Object.freeze([
  Object.freeze({ id: 'docs', label: 'Docs', note: 'How each part of Survey works', url: `${SUITE_ORIGIN}/docs/survey` }),
  Object.freeze({ id: 'faq', label: 'Questions and answers', note: 'Answers to common questions', url: `${SITE_ORIGIN}/faq/` }),
  Object.freeze({ id: 'email', label: 'Email us', note: SURVEY_SUPPORT_EMAIL, url: `mailto:${SURVEY_SUPPORT_EMAIL}` }),
  Object.freeze({ id: 'status', label: 'Service status', note: 'Is everything up right now?', url: `${SITE_ORIGIN}/status/` }),
  Object.freeze({ id: 'whats-new', label: "What's new", note: 'Recent changes', url: `${SITE_ORIGIN}/whats-new/` }),
  Object.freeze({ id: 'privacy', label: 'Privacy', note: 'What we keep and why', url: `${SUITE_ORIGIN}/privacy` }),
  Object.freeze({ id: 'terms', label: 'Terms', note: 'The terms of use', url: `${SUITE_ORIGIN}/terms` }),
]);

export const START_STEPS = Object.freeze([
  Object.freeze({ title: 'Add a drawing', text: 'Upload a PDF, or bring one in from OneDrive, SharePoint or Google Drive.' }),
  Object.freeze({ title: 'Mark it up', text: 'Pick a tool on the top bar. Esc puts you back on Select.' }),
  Object.freeze({ title: 'Survey it', text: 'Drop survey markers and fill in their answers on site.' }),
  Object.freeze({ title: 'Link a sheet', text: 'Connect Excel or Google Sheets, and answers flow both ways with your field team.' }),
  Object.freeze({ title: 'Bring in your team', text: 'Invite people to a project so everyone works on the same drawings.' }),
]);

export const TROUBLE_TIPS = Object.freeze([
  'If a page looks stuck, reload Survey.',
  "Can't sign in? Close other Survey tabs, then sign in again.",
]);

/** The version line shown at the foot of the dialog. */
export function versionLine({ version, build } = {}) {
  const v = String(version || '').trim();
  const b = String(build || '').trim();
  return [v && v !== 'unknown' ? `Survey ${v}` : 'Survey', b && b !== 'unknown' ? `build ${b}` : null].filter(Boolean).join(', ');
}
