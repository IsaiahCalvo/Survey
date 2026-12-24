// Survey Nightly: the copy of the app built with VITE_RELEASE_CHANNEL=nightly
// (every beta feature on, see src/featureFlags.js). It shares the production
// database, so it must never pass for surveytool.app: its own name in the tab,
// a violet icon, and a thin violet line with a "Nightly" tag on every screen.
import { PHONE_LAYOUT_MEDIA } from './utils/layoutMode.js';

export const NIGHTLY_NAME = 'Survey Nightly';
// Walkthru Nightly's violet too: white words on it pass 4.5:1.
export const NIGHTLY_COLOR = '#7c3aed';

export function nightlyTitle(title) {
  const t = String(title || '').trim();
  if (t.includes(NIGHTLY_NAME)) return t;
  if (/\bSurvey\b/.test(t)) return t.replace(/\bSurvey\b/, NIGHTLY_NAME);
  return t ? `${t} · ${NIGHTLY_NAME}` : NIGHTLY_NAME;
}

export function applyNightlyBrand(doc = typeof document !== 'undefined' ? document : null) {
  if (!doc?.head || !doc.body) return false;
  if (doc.getElementById('survey-nightly-tag')) return true;
  doc.title = nightlyTitle(doc.title);
  for (const link of doc.head.querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"]')) link.remove();
  const icons = [
    ['icon', 'image/svg+xml', '/nightly/favicon.svg'],
    ['icon', 'image/png', '/nightly/logo192.png'],
    ['apple-touch-icon', null, '/nightly/logo192.png'],
  ];
  for (const [rel, type, href] of icons) {
    const link = doc.createElement('link');
    link.rel = rel;
    if (type) link.type = type;
    link.href = href;
    doc.head.appendChild(link);
  }
  // Never catches a click: the line and tag sit over the app, not in its way.
  const style = doc.createElement('style');
  style.textContent = `
    #survey-nightly-line { position: fixed; top: env(safe-area-inset-top, 0px); left: 0; right: 0; height: 3px; background: ${NIGHTLY_COLOR}; z-index: 2147483646; pointer-events: none; }
    #survey-nightly-tag { position: fixed; top: calc(env(safe-area-inset-top, 0px) + 3px); left: 50%; transform: translateX(-50%); z-index: 2147483646; pointer-events: none;
      padding: 1px 8px 2px; border-radius: 0 0 6px 6px; background: ${NIGHTLY_COLOR}; color: #fff;
      font: 600 10px/14px system-ui, -apple-system, "Segoe UI", sans-serif; letter-spacing: 0.04em; text-transform: uppercase;
      -webkit-user-select: none; user-select: none; }
    /* With tabs open the tag has its own slot at the end of the tab row
       (TabBar.jsx), so the floating one steps aside (#2754). */
    html:has([data-nightly-tab-badge]) #survey-nightly-tag { display: none; }
    [data-nightly-tab-badge] { flex: none; align-self: center; margin: 0 8px; padding: 2px 6px; border-radius: 4px; color: #fff;
      font: 600 10px/14px system-ui, -apple-system, "Segoe UI", sans-serif; letter-spacing: 0.04em; text-transform: uppercase;
      pointer-events: none; -webkit-user-select: none; user-select: none; }
    /* Phone layout (src/utils/layoutMode.js): the top bar is full of controls.
       On the home pages the tag shrinks to fit in the strip above them. An open
       document has the page number in the middle of that strip, so there the
       line alone marks Nightly. */
    @media ${PHONE_LAYOUT_MEDIA} {
      #survey-nightly-tag { padding: 0 6px 1px; border-radius: 0 0 5px 5px; font-size: 8px; line-height: 9px; }
      html.survey-viewer-open #survey-nightly-tag { display: none; }
    }
    @media print { #survey-nightly-line, #survey-nightly-tag, [data-nightly-tab-badge] { display: none; } }
  `;
  doc.head.appendChild(style);
  const line = doc.createElement('div');
  line.id = 'survey-nightly-line';
  line.setAttribute('aria-hidden', 'true');
  const tag = doc.createElement('div');
  tag.id = 'survey-nightly-tag';
  tag.textContent = 'Nightly';
  tag.setAttribute('role', 'note');
  tag.setAttribute('aria-label', 'Survey Nightly: test copy with beta features');
  doc.body.append(line, tag);
  return true;
}
