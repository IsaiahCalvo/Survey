#!/usr/bin/env node
// KAL-1072: one file of logos for the three suite apps.
//
// Writes src/utils/brandLogos.js from four places:
//   brand/logos/             other makers' logos, as their owners publish them
//                           (brand/logos/README.md says where from, and the rules)
//   brand/icons/icons.mjs   the Survey, Walkthru and Plot marks
//   public/kal-voe/logo.svg the Kal Voe company logo
//   FILES below             our own icons for a kind of file with no maker's logo
// Walkthru and Plot keep byte-for-byte copies (their nightly Survey sync jobs),
// so a logo changed here changes in all three.
//
//   node scripts/build-brand-logos.mjs           write the file
//   node scripts/build-brand-logos.mjs --check   fail if it is out of date

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { APPS, THEMES, markBody } from '../brand/icons/icons.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const BRAND_LOGOS_PATH = join(root, 'src/utils/brandLogos.js');

/** Export name: the maker's file in brand/logos. */
export const MAKERS = Object.freeze({
  logoOneDrive: 'onedrive.svg',
  logoSharePoint: 'sharepoint.svg',
  logoGoogleDrive: 'google-drive.svg',
  logoGoogleSheets: 'google-sheets.svg',
  logoExcel: 'excel.svg',
  logoPowerPoint: 'powerpoint.svg',
  logoVisio: 'visio.svg',
  logoMicrosoft: 'microsoft.svg',
  logoGoogle: 'google.png',
});

// A page with its kind on a band. The letters are strokes, so no font is needed.
const PAGE = '<path d="M5 10V4a2 2 0 0 1 2-2h7.5L19 6.5V10M5 20a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M14 2v5h5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>';
const band = (fill, letters) => `${PAGE}<rect x="1" y="10" width="22" height="10" rx="2" fill="${fill}"/><path d="${letters}" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`;
const P = 'M4.4 17.6V12.4H6a1.6 1.6 0 0 1 0 3.2H4.4';
const FILES = {
  logoPdf: band('#d92d20', `${P}M10.4 12.4V17.6H11.4a2.6 2.6 0 0 0 0-5.2ZM17 17.6V12.4H19.8M17 15.1H19.3`),
  logoCad: band('#5b5fc7', 'M7.4 13.1A2.4 2.4 0 1 0 7.4 16.9M10 17.6 12 12.4 14 17.6M10.7 16H13.3M16.6 12.4V17.6H17.4a2.6 2.6 0 0 0 0-5.2Z'),
  logoCsv: band('#1f7a4d', 'M7.4 13.1A2.4 2.4 0 1 0 7.4 16.9M13.4 12.9C12.6 12.2 10.6 12.2 10.6 13.6 10.6 15.2 13.5 14.7 13.5 16.3 13.5 17.8 11.2 17.8 10.4 17M16 12.4 18 17.6 20 12.4'),
};

/** The same drawing in fewer letters: no line breaks, and short ids. Nothing drawn changes. */
export function squeeze(svg) {
  let out = svg.replace(/<\?xml[^]*?\?>|<!--[^]*?-->/g, '').replace(/<title>[^]*?<\/title>/g, '').replace(/\s+/g, ' ').replace(/> </g, '><').trim();
  const ids = [...new Set([...out.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]))];
  ids.forEach((id, i) => {
    out = out.replaceAll(`id="${id}"`, `id="i${i}"`).replaceAll(`url(#${id})`, `url(#i${i})`).replaceAll(`href="#${id}"`, `href="#i${i}"`);
  });
  return out;
}

/** An address an <img> can show. Its own page, so its ids never meet another logo's. */
export function toAddress(file) {
  const bytes = readFileSync(join(root, 'brand/logos', file));
  if (file.endsWith('.png')) return `data:image/png;base64,${bytes.toString('base64')}`;
  const svg = bytes.toString('utf8');
  return `data:image/svg+xml,${squeeze(svg).replace(/[%#<>{}']/g, (c) => (c === "'" ? '%27' : encodeURIComponent(c))).replaceAll('"', "'")}`;
}

/** An app's mark with no tile, in the colours of the theme that is on. */
export function appMark(app) {
  const body = markBody(app, 'dark', 'small')
    .replaceAll(THEMES.dark[app], `var(--kv-logo-${app})`)
    .replaceAll(THEMES.dark.ink, 'var(--kv-text)');
  // A fill or stroke attribute takes no var(); a style does.
  return body.replace(/ (fill|stroke)="(var\([^"]+\))"/g, ' style="$1:$2"').replace(/ style="([^"]+)" style="([^"]+)"/g, ' style="$1;$2"');
}

const KALVOE_LOGO = join(root, 'public/kal-voe/logo.svg');
/** The logo's letters, on their own square: its tile is left out, as the app marks' are. */
export const KALVOE_BOX = [252.5, 252, 520, 520];

/**
 * The Kal Voe logo's outline as corner points, in the file's own units. The
 * file is a 23 KB tracing; every curve is read at 8 points and a point that
 * moves the edge by under `near` (of a 720 tile) is dropped.
 */
export function kalVoeOutline(svg = readFileSync(KALVOE_LOGO, 'utf8'), near = 0.5) {
  const [, tx, ty, d] = /<path transform="translate\(([-\d.]+),([-\d.]+)\)" d="([^"]+)"/.exec(svg);
  const shapes = [];
  for (const [, letter, numbers] of d.matchAll(/([A-Za-z])([^A-Za-z]*)/g)) {
    const n = (numbers.match(/-?[\d.]+/g) || []).map(Number);
    const shape = shapes.at(-1);
    if (letter === 'M') shapes.push([n]);
    else if (letter === 'L') for (let i = 0; i < n.length; i += 2) shape.push([n[i], n[i + 1]]);
    else if (letter === 'C') {
      for (let i = 0; i < n.length; i += 6) {
        const from = shape.at(-1);
        const at = (t, k) => (1 - t) ** 3 * from[k] + 3 * (1 - t) ** 2 * t * n[i + k] + 3 * (1 - t) * t * t * n[i + 2 + k] + t ** 3 * n[i + 4 + k];
        for (let step = 1; step <= 8; step += 1) shape.push([at(step / 8, 0), at(step / 8, 1)]);
      }
    } else if (letter !== 'Z') throw new Error(`kal-voe/logo.svg draws with "${letter}"; teach build-brand-logos.mjs that letter`);
  }
  const thin = (points) => {
    if (points.length < 3) return points;
    const [a, b] = [points[0], points.at(-1)];
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const off = ([x, y]) => (long ? Math.abs((b[0] - a[0]) * (a[1] - y) - (a[0] - x) * (b[1] - a[1])) / long : Math.hypot(x - a[0], y - a[1]));
    let far = 0;
    for (let i = 1; i < points.length - 1; i += 1) if (!far || off(points[i]) > off(points[far])) far = i;
    return off(points[far]) < near ? [a, b] : [...thin(points.slice(0, far + 1)).slice(0, -1), ...thin(points.slice(far))];
  };
  return shapes.map((points) => thin(points).map(([x, y]) => [x + Number(tx), y + Number(ty)]));
}

/** The Kal Voe logo in the theme's ink, steps written from the last point to keep it short. */
function kalVoeMark() {
  const d = kalVoeOutline().map((points) => {
    let [px, py] = [0, 0];
    return `${points.map(([x, y], i) => {
      const [nx, ny] = [Math.round(x), Math.round(y)];
      const step = i ? `${nx - px} ${ny - py}` : `M${nx} ${ny}l`;
      [px, py] = [nx, ny];
      return step === '0 0' ? '' : step;
    }).filter(Boolean).join(' ').replace('l ', 'l').replace(/ -/g, '-')}z`;
  }).join('');
  return `<path fill-rule="evenodd" style="fill:var(--kv-text)" d="${d}"/>`;
}

export function buildBrandLogos() {
  const rows = [
    `export const logoKalVoe = { box: '${KALVOE_BOX.join(' ')}', body: '${kalVoeMark()}' };`,
    ...APPS.map((app) => `export const logo${app[0].toUpperCase()}${app.slice(1)} = { box: '100 100 824 824', body: '${appMark(app)}' };`),
    ...Object.entries(FILES).map(([name, body]) => `export const ${name} = { box: '0 0 24 24', body: '${body}' };`),
    ...Object.entries(MAKERS).map(([name, file]) => `export const ${name} = { src: "${toAddress(file)}" };`),
  ];
  return [
    '// The logos of Kal Voe, the three suite apps, other makers, and kinds of file',
    '// (KAL-1072): one file for Survey, Walkthru and Plot. Made by',
    '// scripts/build-brand-logos.mjs. Do not edit by hand. Walkthru and Plot keep',
    '// byte-for-byte copies.',
    '//',
    '// box and body: draw it inline, in an <svg>, so it takes the theme that is on.',
    "// src: another maker's logo for an <img>, never recoloured or redrawn. Every one",
    '// is square. One export each, so an app ships only the logos it names.',
    ...rows,
    '',
  ].join('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const next = buildBrandLogos();
  if (process.argv.includes('--check')) {
    let now = '';
    try { now = readFileSync(BRAND_LOGOS_PATH, 'utf8'); } catch { /* missing */ }
    if (now !== next) {
      console.error('src/utils/brandLogos.js is out of date: run node scripts/build-brand-logos.mjs');
      process.exit(1);
    }
    console.log('brandLogos.js matches brand/logos and brand/icons.');
  } else {
    writeFileSync(BRAND_LOGOS_PATH, next);
    console.log(`Wrote ${BRAND_LOGOS_PATH}`);
  }
}
