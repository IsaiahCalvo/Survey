/* Invite emails for Walkthru and Plot, sent through Survey's one mail sender.
 *
 * Survey is the suite's sign-in server and holds the only verified sender
 * (no-reply@surveytool.app). Walkthru's server and Plot reach these through
 * send-email:
 *   - Walkthru's server calls as the signed-in person; policy.js binds the
 *     recipient to a live Walkthru invite that person manages and pins the
 *     button to a Walkthru origin.
 *   - Plot's project invite goes through send-invite-email, which loads the
 *     invite row under the caller's own rights first.
 * Every value reaching these templates is already HTML-escaped by
 * send-email (URLs must be http(s)). Erasable TS only, so Node tests can
 * import this file directly.
 */
import {
  renderEmailLayout,
  emailButton,
  emailFileCard,
  emailQuote,
  EMAIL_P_STYLE as P,
  EMAIL_MUTED_STYLE as MUTED,
  EMAIL_FINE_STYLE as FINE,
  EMAIL_ICON_BASE,
  emailDate,
  type EmailAccent,
} from '../_shared/emailLayout.ts';

// Each app's accent from the SUITE-RULES accents table: light tone with white
// words on the card, bright tone with dark words in dark mode (#2362).
export const WALKTHRU_EMAIL_ACCENT: EmailAccent = {
  light: '#ba4f2c', onLight: '#ffffff', dark: '#e07a5e', onDark: '#131315',
};
export const PLOT_EMAIL_ACCENT: EmailAccent = {
  light: '#0062e6', onLight: '#ffffff', dark: '#5b9cff', onDark: '#131315',
};

export const WALKTHRU_BRAND = {
  name: 'Walkthru',
  logoUrl: `${EMAIL_ICON_BASE}/walkthru/icon-192.png`,
  link: { href: 'https://walkthru.kalvoe.com', label: 'walkthru.kalvoe.com' },
  accent: WALKTHRU_EMAIL_ACCENT,
};

export const PLOT_BRAND = {
  name: 'Plot',
  logoUrl: `${EMAIL_ICON_BASE}/plot/icon-192.png`,
  link: { href: 'https://plot.kalvoe.com', label: 'plot.kalvoe.com' },
  accent: PLOT_EMAIL_ACCENT,
};

/** The From name for a template: each app's own invites come from that app. */
export function senderNameFor(template: string, app?: string): string {
  if (template.startsWith('walkthru-') || app === 'walkthru') return 'Kal Voe — Walkthru';
  if (template.startsWith('plot-')) return 'Kal Voe — Plot';
  return 'Kal Voe — Survey';
}

export function emailSenderFor(template: string, from?: string, app?: string) {
  return { name: senderNameFor(template, app), email: from?.trim() || 'no-reply@surveytool.app' };
}

type Data = Record<string, any>;

function who(data: Data, fallback: string): string {
  return data.inviterName || fallback;
}

export const SUITE_TEMPLATES: Record<string, (data: Data) => string> = {
  // A walk shared by email. The walk opens once the person signs in (or
  // makes an account) with the invited email; there is nothing to accept.
  'walkthru-invite': (data) => renderEmailLayout({
    brand: WALKTHRU_BRAND,
    heading: `${who(data, 'Someone')} shared a walk with you`,
    preheader: `Open ${data.walkthroughName || 'the walk'} in Walkthru.`,
    footerReason: `You're receiving this because ${who(data, 'a Walkthru user')} shared a walk with this address.`,
    bodyHtml:
      `<p style="${P}"><strong>${who(data, 'Someone')}</strong> shared <strong>${data.walkthroughName || 'a walk'}</strong> with you on Walkthru. You can <strong>${data.role === 'Editor' ? 'view and edit' : 'view'}</strong> it.</p>` +
      emailQuote(who(data, 'Someone'), data.message) +
      emailFileCard(data.walkthroughName || 'Shared walk', `Shared by ${who(data, 'a Walkthru user')}`, 'WALK', WALKTHRU_EMAIL_ACCENT) +
      emailButton('Open walk', data.inviteUrl, true, WALKTHRU_EMAIL_ACCENT) +
      `<p style="${MUTED}" class="em-mut">Sign in or make a free account with this email address to open it.${emailDate(data.expiresAt) ? ` This invite expires on ${emailDate(data.expiresAt)}.` : ''}</p>` +
      `<p style="${FINE}" class="em-mut">If you weren't expecting this, you can safely ignore this email.</p>`,
  }),

  // A Walkthru Company invite (Settings, Company, Invite).
  'walkthru-company-invite': (data) => renderEmailLayout({
    brand: WALKTHRU_BRAND,
    heading: `Join ${data.companyName || 'a Company'} on Walkthru`,
    preheader: `${who(data, 'Someone')} invited you to their Company.`,
    footerReason: `You're receiving this because ${who(data, 'a Walkthru user')} invited this address to a Company on Walkthru.`,
    bodyHtml:
      `<p style="${P}"><strong>${who(data, 'Someone')}</strong> invited you to join <strong>${data.companyName || 'their Company'}</strong> on Walkthru as ${data.role || 'a member'}.</p>` +
      emailButton('Accept invite', data.inviteUrl, true, WALKTHRU_EMAIL_ACCENT) +
      `<p style="${MUTED}" class="em-mut">Sign in or make a free account with this email address to accept.${emailDate(data.expiresAt) ? ` The invite ends on ${emailDate(data.expiresAt)}.` : ''}</p>` +
      `<p style="${FINE}" class="em-mut">If you weren't expecting this invite, you can safely ignore this email.</p>`,
  }),

  // A Project shared from Walkthru. Accepted on Survey's invite page, as
  // Plot's is; that page then opens the project in Walkthru.
  'walkthru-project-invite': (data) => renderEmailLayout({
    brand: WALKTHRU_BRAND,
    heading: `${who(data, 'Someone')} shared a project with you`,
    preheader: `Accept to open ${data.projectName || 'the project'} in Walkthru.`,
    footerReason: `You're receiving this because ${who(data, 'a Walkthru user')} invited this address to a project.`,
    bodyHtml:
      `<p style="${P}"><strong>${who(data, 'Someone')}</strong> invited you to <strong>${data.projectName || 'a project'}</strong> on Walkthru as <strong>${data.role || 'Viewer'}</strong>.</p>` +
      emailQuote(who(data, 'Someone'), data.message) +
      emailButton('Accept invite', data.inviteUrl, true, WALKTHRU_EMAIL_ACCENT) +
      `<p style="${MUTED}" class="em-mut">Sign in or make a free account with this email address to accept.${emailDate(data.expiresAt) ? ` This invite expires on ${emailDate(data.expiresAt)}.` : ''}</p>` +
      `<p style="${FINE}" class="em-mut">If you weren't expecting this invite, you can safely ignore this email.</p>`,
  }),

  // A Plot job's Project shared by email. Accepting happens on Survey's
  // invite page (the suite's sign-in server); Plot then lists the job.
  'plot-invite': (data) => renderEmailLayout({
    brand: PLOT_BRAND,
    heading: `${who(data, 'Someone')} shared a Plot job with you`,
    preheader: `Accept to see ${data.projectName || 'the job'} in Plot.`,
    footerReason: `You're receiving this because ${who(data, 'a Plot user')} invited this address to a Plot job.`,
    bodyHtml:
      `<p style="${P}"><strong>${who(data, 'Someone')}</strong> invited you to <strong>${data.projectName || 'a Plot job'}</strong> as <strong>${data.role || 'Viewer'}</strong>.</p>` +
      emailQuote(who(data, 'Someone'), data.message) +
      emailFileCard(data.projectName || 'Plot job', `Shared by ${who(data, 'a Plot user')}`, 'PLT', PLOT_EMAIL_ACCENT) +
      emailButton('Accept invite', data.inviteUrl, true, PLOT_EMAIL_ACCENT) +
      `<p style="${MUTED}" class="em-mut">Accept with this email address, then sign in to Plot with it to open the job.${emailDate(data.expiresAt) ? ` This invite expires on ${emailDate(data.expiresAt)}.` : ''}</p>` +
      `<p style="${FINE}" class="em-mut">If you weren't expecting this invite, you can safely ignore this email.</p>`,
  }),
};
