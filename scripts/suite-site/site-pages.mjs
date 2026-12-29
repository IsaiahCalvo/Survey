// kalvoe.com pages beyond the apps and pricing: security, changelog and
// support. Facts come from the three app repos and their privacy policies as
// of December 12, 2026. Keep claims to what the apps do today.
import { APPS, MAIL, ORDER, appIcon } from './site-shell.mjs';
import { esc } from './docs-layout.mjs';

const prose = (id, title, body) => `<section class="prose-sec" aria-labelledby="${id}"><h2 id="${id}">${esc(title)}</h2>${body}</section>`;
const ul = (items) => `<ul>${items.map((t) => `<li>${t}</li>`).join('')}</ul>`;
const hero = (title, lede) => `<section class="hero center" style="padding-bottom:16px"><div class="wrap"><h1>${esc(title)}</h1><p class="lede">${lede}</p></div></section>`;

export function securityPage() {
  const body = `${hero('Security and privacy', 'How Survey, Walkthru and Plot keep your drawings, recordings and site data safe, and what we don’t offer yet.')}
<section class="sec" style="padding-top:24px"><div class="wrap prose">
${prose('where', 'Where your data lives', `<p>The apps run on Cloudflare, and your account data lives in Supabase: the database, sign-in and stored files. Survey’s privacy policy says this data is encrypted in transit and at rest, and stored mainly in the United States. Survey and Walkthru also serve copies of plans from Cloudflare R2, and check your access before each copy is handed out.</p>
<p>Payments run on Stripe’s checkout page, so your card number goes to Stripe, not to us. The <a href="/privacy.html">privacy policy</a> lists every service provider.</p>`)}
${prose('device', 'Work that stays on your device', ul([
    'The <a href="/tools">free PDF tools</a> work in your browser. Your files aren’t uploaded.',
    'Survey’s <strong>Continue without an account</strong> and Walkthru’s try page keep the PDF and your marks in your browser.',
    'Plot keeps jobs in your browser until you sign in and share a Project.',
  ]))}
${prose('sign-in', 'Signing in', ul([
    'One Kal Voe account works across the suite. Sign in with email and password, Google, or your company’s single sign-on.',
    'Passwords need at least 12 characters, with mixed case, a number and a symbol.',
    'The Kal Voe sign-in form uses Cloudflare Turnstile to stop automated attempts.',
    'Two-factor sign-in isn’t available yet.',
  ]))}
${prose('access', 'Who can see your work', ul([
    'The database uses row-level security, so each request is checked against your account before any data comes back.',
    'You choose who to invite to a document or walkthrough, and with what access.',
    'Walkthru’s public share links are long random links. We store only a fingerprint of each link, every link expires within 30 days, and you can turn a link off at any time.',
  ]))}
${prose('web', 'Protection in the browser', `<p>Every app is served over HTTPS with HSTS. Each one sends a strict Content Security Policy, blocks other sites from framing it (apart from the Microsoft Teams tabs), and stops browsers from guessing file types.</p>`)}
${prose('ai', 'AI features', ul([
    'Walkthru sends a recording to a transcription service (OpenAI, Deepgram or AssemblyAI) when you transcribe it, and the transcript to Google Gemini or OpenAI for the summary. Walkthru’s privacy policy says these providers don’t train on your data.',
    'AI agents connect to Survey only after you sign in and approve them, and you can remove one at any time. No agent can pay, change your plan, delete your account, or change your email or password.',
  ]))}
${prose('retention', 'Keeping and deleting data', ul([
    'A deleted Survey document stays in the Archive for 30 days. A deleted Walkthru recording can be restored for 30 days.',
    'When you delete your account, your data leaves live storage right away. Backups are kept for up to 7 days for the database and 6 weeks for files.',
    'You can download your Survey data as one ZIP file at any time. <a href="/docs/account#export-data">See how to export from each app</a>.',
  ]))}
${prose('compliance', 'Certifications', `<p>Kal Voe doesn’t have a SOC 2 or ISO 27001 report yet. If your company needs a security questionnaire filled in, <a href="${MAIL}?subject=Kal%20Voe%20security%20questionnaire">email us</a>.</p>`)}
${prose('report', 'Report a security problem', `<p>If you find a security problem in any Kal Voe app, <a href="${MAIL}?subject=Kal%20Voe%20security%20report">email us</a> with the steps to reproduce it. Please don’t access other people’s data while testing.</p>`)}
</div></section>`;
  return {
    path: '/security',
    title: 'Security and privacy | Kal Voe',
    desc: 'How the Kal Voe Suite stores your data, signs you in, controls sharing and handles AI features, and what it doesn’t offer yet.',
    body,
  };
}

// Notable changes, newest first. Each line comes from a merged change in the
// app's repository. Add new entries at the top.
export const CHANGELOG = [
  ['2026-12-29', [
    ['suite', 'PDFs open in older browsers.'],
    ['survey', 'Highlights tint the words on the page instead of fading them. Visio drawings and Excel sheets come in the way their own programs show them.'],
    ['walkthru', 'Highlights tint the words here too, and form answers can be typed in any language.'],
    ['plot', 'Plot says it is offline at once, and is back by itself seconds after the signal returns.'],
  ]],
  ['2026-12-27', [
    ['suite', 'One text alignment button in all three apps: left, center or right, and top, middle or bottom.'],
    ['plot', 'Ctrl+0 inside a Viewport fits and centers the plan.'],
  ]],
  ['2026-12-24', [
    ['suite', 'The Share menu is the same in all three apps: share, send to the next app, export, save to a drive or download the job file. Every keyboard shortcut can be changed.'],
    ['walkthru', 'Fill in a PDF’s form fields, add lined, grid or dotted pages, sign a page, and put a password on a guest link. PowerPoint and PDF exports hold every photo.'],
    ['survey', 'Add a PDF that has a password: Survey asks for it once.'],
  ]],
  ['2026-12-23', [
    ['suite', 'Survey, Walkthru and Plot have apps for Mac and Windows. They open and keep your work with no internet, then send it when you’re back online.'],
  ]],
  ['2026-12-22', [
    ['suite', 'Send a job from Walkthru to Plot to Survey and back, now for everyone. Each device keeps its Tag, Building, Wing, Floor and Location.'],
  ]],
  ['2026-12-17', [
    ['suite', 'Light mode in all three apps. Choose Light, Dark or Match system in Settings.'],
  ]],
  ['2026-12-08', [
    ['survey', 'The desktop app asks you to save before closing with unsaved marks. Measuring tools are tidied, with new Highlight and Redact icons.'],
    ['walkthru', 'Save a PDF straight to Google Drive. iPhone HEIC photos are saved as JPEG. Walkthru checks for a suite plan as soon as it opens.'],
    ['plot', 'Open and save jobs in Google Drive. The save status is now a small dot.'],
  ]],
  ['2026-12-07', [
    ['survey', 'Import Office files and export to OneDrive. Smoother stylus drawing, with preset bars you can move.'],
    ['walkthru', 'Record from more than one device, see sync status, and save to OneDrive or SharePoint, now in the stable app. Better palm rejection for a stylus.'],
    ['plot', 'Import from and export to Microsoft 365, sync an Excel workbook, export to Visio, and a new Plot Home.'],
  ]],
  ['2026-12-06', [
    ['survey', 'survey.kalvoe.com is now Survey’s main address. surveytool.app still forwards there.'],
    ['plot', 'Plot now lives at plot.kalvoe.com. Sign in with your Kal Voe account to share Projects.'],
  ]],
  ['2026-12-04', [
    ['plot', 'One import for floor plans and schedules. Import Visio stencils and plans, and make custom symbols from CAD files or images.'],
    ['walkthru', 'Drawn marks now travel with the .kvjob package.'],
    ['survey', 'Plot redlines open in Survey as marks you can edit. The free PDF tools moved to kalvoe.com/tools.'],
  ]],
  ['2026-12-03', [
    ['suite', 'Buy Walkthru Pro or the Kal Voe Suite on kalvoe.com, with a 7-day free trial. The documentation and comparison pages went live.'],
    ['survey', 'A photo taken offline on a Survey Marker waits on the device and uploads when you reconnect. Redaction also removes PDF comments under the box.'],
    ['walkthru', 'Invite people by email, edit Nodes offline with Undo, and connect AI agents through WebMCP and the HTTP API.'],
    ['plot', 'Connect AI agents through WebMCP or a local MCP server. Plot shows when it saved offline, and you can invite people to a shared Project.'],
  ]],
  ['2026-12-01', [
    ['walkthru', 'Transcripts label each speaker. Recording starts the moment you press the button, and the web app has a Transcribe button.'],
    ['survey', 'History shows changes that come in from a linked Excel workbook.'],
  ]],
  ['2026-11-29', [
    ['plot', 'Set closet slack, device slack, ceiling height, floor height and extra for waste for each job. Cable lengths and the bill of materials use them.'],
    ['survey', 'The mark library and review stamps are live. Text boxes and signatures turn with the page.'],
  ]],
  ['2026-11-27', [
    ['walkthru', 'A new toolbar with five groups.'],
    ['plot', 'Plot’s look now matches Survey.'],
  ]],
  ['2026-11-17', [
    ['survey', '34 smaller fixes from Nightly reached the stable app.'],
    ['plot', 'Menus and dialogs restyled to match the rest of the suite.'],
  ]],
];

export function changelogPage() {
  const date = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  const appTag = (k) => k === 'suite'
    ? `<span class="log-app">${appIcon('kalvoe', 20)}Suite</span>`
    : `<span class="log-app app-${APPS[k].color}">${appIcon(k, 20)}${APPS[k].name}</span>`;
  const entries = CHANGELOG.map(([iso, items]) => `<article class="log-entry" id="d${iso}">
  <h2><time datetime="${iso}">${date(iso)}</time></h2>
  <ul>${items.map(([k, text]) => `<li>${appTag(k)}<span>${esc(text)}</span></li>`).join('')}</ul>
</article>`).join('\n');
  const body = `${hero('Changelog', 'What’s new in Survey, Walkthru and Plot.')}
<section class="sec" style="padding-top:24px"><div class="wrap prose">
${entries}
<p class="fine">Older Survey changes are on <a href="${APPS.survey.url}/whats-new">Survey’s What’s New page</a>.</p>
</div></section>`;
  return {
    path: '/changelog',
    title: 'Changelog: what’s new in the Kal Voe Suite',
    desc: 'Dated release notes for Survey, Walkthru and Plot.',
    body,
  };
}

export function supportPage() {
  const cards = [
    ['/docs', 'Read the docs', 'Guides for each app, account help and keyboard shortcuts.'],
    ['/docs/troubleshooting', 'Fix a problem', 'Find the message you see and what to do about it.'],
    [`${APPS.survey.url}/status`, 'Check status', 'Survey and sign-in are checked every 15 minutes.'],
    ['/changelog', 'See what changed', 'Recent changes across the three apps.'],
  ].map(([href, title, text]) => `<a class="support-card" href="${href}"><b>${esc(title)}</b><span>${esc(text)}</span></a>`).join('');
  const body = `${hero('Support', 'Get help with Survey, Walkthru, Plot or your Kal Voe plan.')}
<section class="sec" style="padding-top:24px"><div class="wrap prose">
<div class="support-cards">${cards}</div>
${prose('contact', 'Email us', `<p><a class="btn primary" href="${MAIL}?subject=Kal%20Voe%20support">Email support</a></p>
<p>To help us answer in one reply, include:</p>${ul([
    'which app you were using, and whether it was the web, phone or desktop app',
    'the exact message you saw, or a screenshot',
    'what you did just before it happened',
    'the email on your account, if the question is about billing',
  ])}`)}
${prose('common', 'Common requests', ul([
    `<a href="/docs/account#manage">Change your card or cancel a plan</a>`,
    `<a href="/docs/account#export-data">Download your data</a>`,
    `<a href="/docs/account#delete-account">Delete your account</a>`,
    `<a href="/docs/requirements">Check devices, browsers and file limits</a>`,
    `<a href="/security#report">Report a security problem</a>`,
  ]))}
${prose('teams', 'Buying for a team', `<p>The suite is priced per person, so each person has their own plan, bought with the email they sign in with. For one bill with seat management, shared storage and an audit log, <a href="${MAIL}?subject=Kal%20Voe%20Enterprise">ask about Enterprise</a>.</p>`)}
<div class="support-apps">${ORDER.map((k) => `<a class="btn ghost" href="${APPS[k].url}">${appIcon(k, 22)}${APPS[k].open}</a>`).join('')}</div>
</div></section>`;
  return {
    path: '/support',
    title: 'Support | Kal Voe',
    desc: 'Get help with Survey, Walkthru, Plot or your Kal Voe plan: docs, troubleshooting, status and email support.',
    body,
  };
}

export const SITE_PAGES = { '/security': securityPage, '/changelog': changelogPage, '/support': supportPage };
