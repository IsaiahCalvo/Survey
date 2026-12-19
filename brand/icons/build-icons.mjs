#!/usr/bin/env node
// Writes every copy of the suite app icons from brand/icons/icons.mjs.
// Run: npm run brand:icons   (check only: npm run brand:icons -- --check)
//
// 1. The hosted set, public/kal-voe/brand/icons/<app>/, served at
//    https://kalvoe.com/kal-voe/brand/icons/<app>/. Walkthru and Plot pull their
//    icons from here before each build, and emails link the PNGs directly.
// 2. Survey's own copies: favicons, install icons, the Kal Voe site's app
//    icons, and the desktop, iOS, Android, Expo and Teams icons.
// The store apps and Teams only change on their next build and release.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { APPS, THEMES, iconSvg, faviconSvg, markBody, tierFor } from './icons.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const HOSTED = 'public/kal-voe/brand/icons';
export const HOSTED_URL = 'https://kalvoe.com/kal-voe/brand/icons';
const CHECK = process.argv.includes('--check');

// Android adaptive icons show the middle 72 of a 108 layer; the tile's drawing
// is scaled to fill that 72 so the launcher's mask lands where the tile's
// corners were.
const ADAPTIVE_SCALE = 72 / 108;
// Splash: the mark at about 30% of the screen's short side, as before.
const SPLASH_MARK = 0.3 / 0.625;
const DARK_GROUND = THEMES.dark.tile;

const out = new Map(); // relative path -> Buffer

const png = async (svg, px, { flatten = null } = {}) => {
  let img = sharp(Buffer.from(svg), { density: 72 * Math.max(1, px / 1024) * 4 }).resize(px, px);
  if (flatten) img = img.flatten({ background: flatten });
  return img.png({ compressionLevel: 9 }).toBuffer();
};

const svgFor = (app, theme, px, opts = {}) => iconSvg(app, theme, tierFor(px), opts);

function ico(pngs) {
  const head = 6, entry = 16;
  let offset = head + pngs.length * entry;
  const buf = Buffer.alloc(offset + pngs.reduce((s, p) => s + p.buf.length, 0));
  buf.writeUInt16LE(0, 0); buf.writeUInt16LE(1, 2); buf.writeUInt16LE(pngs.length, 4);
  pngs.forEach(({ px, buf: p }, i) => {
    const e = head + i * entry;
    buf.writeUInt8(px >= 256 ? 0 : px, e); buf.writeUInt8(px >= 256 ? 0 : px, e + 1);
    buf.writeUInt16LE(1, e + 4); buf.writeUInt16LE(32, e + 6);
    buf.writeUInt32LE(p.length, e + 8); buf.writeUInt32LE(offset, e + 12);
    p.copy(buf, offset); offset += p.length;
  });
  return buf;
}

// macOS .icns made of PNG entries.
function icns(entries) {
  const parts = entries.map(({ type, buf }) => {
    const h = Buffer.alloc(8); h.write(type, 0, 'ascii'); h.writeUInt32BE(buf.length + 8, 4);
    return Buffer.concat([h, buf]);
  });
  const body = Buffer.concat(parts);
  const h = Buffer.alloc(8); h.write('icns', 0, 'ascii'); h.writeUInt32BE(body.length + 8, 4);
  return Buffer.concat([h, body]);
}

// The mark alone, centred on a dark screen.
async function splash(app, w, h) {
  const markPx = Math.round(Math.min(w, h) * SPLASH_MARK);
  const mark = await png(iconSvg(app, 'dark', tierFor(markPx), { tile: 'none' }), markPx);
  return sharp({ create: { width: w, height: h, channels: 3, background: DARK_GROUND } })
    .composite([{ input: mark, gravity: 'center' }]).png({ compressionLevel: 9 }).toBuffer();
}

// Teams' outline icon and Android's themed icon: the mark in one colour.
const monoSvg = (app, tier, colour, scale = 1) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">`
  + `<g transform="translate(512 512) scale(${scale}) translate(-512 -512)">${markBody(app, 'dark', tier, { mono: colour })}</g></svg>`;

// BIMI wants SVG Tiny PS: a square with its own ground, no styles or scripts.
const bimiSvg = (app) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" version="1.2" baseProfile="tiny-ps" viewBox="0 0 1024 1024">`
  + `<title>${app[0].toUpperCase()}${app.slice(1)}</title>`
  + `<rect width="1024" height="1024" fill="${THEMES.light.tile}"/>${markBody(app, 'light', 'full')}</svg>\n`;

async function hostedSet(app) {
  const dir = `${HOSTED}/${app}`;
  const put = (name, buf) => out.set(`${dir}/${name}`, buf);
  put('favicon.svg', Buffer.from(faviconSvg(app)));
  put('light.svg', Buffer.from(iconSvg(app, 'light', 'full')));
  put('dark.svg', Buffer.from(iconSvg(app, 'dark', 'full')));
  const fav = [];
  for (const px of [16, 32, 48]) {
    const buf = await png(svgFor(app, 'dark', px), px);
    fav.push({ px, buf });
    put(`favicon-${px}.png`, buf);
  }
  put('favicon.ico', ico(fav));
  for (const px of [64, 192, 512]) {
    put(`icon-${px}.png`, await png(svgFor(app, 'dark', px), px));
    put(`icon-${px}-light.png`, await png(svgFor(app, 'light', px), px));
  }
  put('apple-touch-icon.png', await png(svgFor(app, 'dark', 180, { tile: 'bleed' }), 180, { flatten: DARK_GROUND }));
  put('maskable-512.png', await png(svgFor(app, 'dark', 512, { tile: 'bleed', scale: 0.8 }), 512));
  put('store-1024.png', await png(svgFor(app, 'dark', 1024, { tile: 'bleed' }), 1024, { flatten: DARK_GROUND }));
  put('adaptive-foreground-1024.png', await png(svgFor(app, 'dark', 1024, { tile: 'none', scale: ADAPTIVE_SCALE }), 1024));
  put('adaptive-monochrome-1024.png', await png(monoSvg(app, 'full', '#ffffff', ADAPTIVE_SCALE), 1024));
}

async function surveyCopies() {
  const H = `${HOSTED}/survey`;
  const copy = (from, to) => out.set(to, out.get(from));
  // Web app and its marketing pages.
  copy(`${H}/favicon.svg`, 'public/favicon.svg');
  copy(`${H}/favicon.ico`, 'public/favicon.ico');
  copy(`${H}/favicon-16.png`, 'public/favicon-16x16.png');
  copy(`${H}/favicon-32.png`, 'public/favicon.png');
  copy(`${H}/icon-64.png`, 'public/favicon-64x64.png');
  copy(`${H}/icon-192.png`, 'public/logo192.png');
  copy(`${H}/icon-512.png`, 'public/logo512.png');
  copy(`${H}/apple-touch-icon.png`, 'public/apple-touch-icon.png');
  copy(`${H}/maskable-512.png`, 'public/maskable-512.png');
  // Kal Voe site: the three app tiles shown on every page (appIcon()).
  for (const app of APPS) copy(`${HOSTED}/${app}/dark.svg`, `public/kal-voe/static/${app}.svg`);

  // Desktop (Electron): a macOS-style tile with margins, used on every OS.
  const desk = (px) => png(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><g transform="translate(100 100) scale(0.8046875)">${iconSvg('survey', 'dark', tierFor(px * 0.8)).replace(/^<svg[^>]*>|<\/svg>$/g, '')}</g></svg>`, px);
  out.set('build/icon.png', await desk(1024));
  out.set('build/icon.icns', icns([
    { type: 'ic07', buf: await desk(128) }, { type: 'ic08', buf: await desk(256) },
    { type: 'ic09', buf: await desk(512) }, { type: 'ic10', buf: await desk(1024) },
    { type: 'ic11', buf: await desk(32) }, { type: 'ic12', buf: await desk(64) },
    { type: 'ic13', buf: await desk(256) }, { type: 'ic14', buf: await desk(512) },
  ]));

  // iOS (Capacitor): one 1024 icon with no transparency; iOS cuts the corners.
  copy(`${H}/store-1024.png`, 'ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png');
  for (const n of ['', '-1', '-2']) {
    out.set(`ios/App/App/Assets.xcassets/Splash.imageset/splash-2732x2732${n}.png`, await splash('survey', 2732, 2732));
  }

  // Android (Capacitor).
  const res = 'android/app/src/main/res';
  const dens = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
  for (const [d, k] of Object.entries(dens)) {
    const px = 48 * k;
    out.set(`${res}/mipmap-${d}/ic_launcher.png`, await png(svgFor('survey', 'dark', px, { tile: 'bleed' }), px, { flatten: DARK_GROUND }));
    const round = await png(svgFor('survey', 'dark', px, { tile: 'bleed' }), px);
    const circle = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}"><circle cx="${px / 2}" cy="${px / 2}" r="${px / 2}"/></svg>`);
    out.set(`${res}/mipmap-${d}/ic_launcher_round.png`, await sharp(round).composite([{ input: circle, blend: 'dest-in' }]).png({ compressionLevel: 9 }).toBuffer());
    const fg = 108 * k;
    out.set(`${res}/mipmap-${d}/ic_launcher_foreground.png`, await png(iconSvg('survey', 'dark', 'full', { tile: 'none', scale: ADAPTIVE_SCALE }), fg));
  }
  const splashes = {
    drawable: [480, 320],
    'drawable-land-mdpi': [480, 320], 'drawable-land-hdpi': [800, 480], 'drawable-land-xhdpi': [1280, 720],
    'drawable-land-xxhdpi': [1600, 960], 'drawable-land-xxxhdpi': [1920, 1280],
    'drawable-port-mdpi': [320, 480], 'drawable-port-hdpi': [480, 800], 'drawable-port-xhdpi': [720, 1280],
    'drawable-port-xxhdpi': [960, 1600], 'drawable-port-xxxhdpi': [1280, 1920],
  };
  for (const [d, [w, h]] of Object.entries(splashes)) out.set(`${res}/${d}/splash.png`, await splash('survey', w, h));

  // Expo phone app (mobile-expo).
  copy(`${H}/store-1024.png`, 'mobile-expo/assets/icon.png');
  out.set('mobile-expo/assets/android-icon-foreground.png', await png(iconSvg('survey', 'dark', 'full', { tile: 'none', scale: ADAPTIVE_SCALE }), 512));
  out.set('mobile-expo/assets/android-icon-background.png',
    await sharp({ create: { width: 512, height: 512, channels: 4, background: DARK_GROUND } }).png().toBuffer());
  out.set('mobile-expo/assets/android-icon-monochrome.png', await png(monoSvg('survey', 'full', '#ffffff', ADAPTIVE_SCALE), 432));
  out.set('mobile-expo/assets/favicon.png', await png(svgFor('survey', 'dark', 48, { tile: 'bleed' }), 48, { flatten: DARK_GROUND }));
  out.set('mobile-expo/assets/splash-icon.png', await png(iconSvg('survey', 'dark', 'full', { tile: 'none' }), 1024));

  // Microsoft Teams tab: a full-colour square and a white outline mark.
  out.set('teams-app/color.png', await png(svgFor('survey', 'dark', 192, { tile: 'bleed' }), 192, { flatten: DARK_GROUND }));
  out.set('teams-app/outline.png', await png(monoSvg('survey', 'mid', '#ffffff'), 32));

  // The Kal Voe share image (og.png) shows the three app tiles in a row; draw
  // the current ones over their spots, on the picture's own ground.
  out.set('public/kal-voe/static/og.png', await ogImage());

  // Mail sender avatars (BIMI and Apple Branded Mail): the light tile.
  out.set('docs/brand/bimi-logo.svg', Buffer.from(bimiSvg('survey')));
  out.set('docs/brand/apple-branded-mail-1024.png',
    await png(iconSvg('survey', 'light', 'full', { tile: 'bleed' }), 1024, { flatten: THEMES.light.tile }));
}

const OG = 'public/kal-voe/static/og.png';
const OG_TILES = { walkthru: [84, 506], plot: [327, 506], survey: [504, 506] };
const OG_SIZE = 52;
async function ogImage() {
  const base = sharp(fs.readFileSync(path.join(ROOT, OG)));
  const { data, info } = await base.clone().raw().toBuffer({ resolveWithObject: true });
  const layers = [];
  for (const [app, [x, y]] of Object.entries(OG_TILES)) {
    const at = ((y + OG_SIZE / 2) * info.width + (x - 4)) * info.channels;
    const [r, g, b] = data.subarray(at, at + 3);
    const pad = 2;
    layers.push({ input: { create: { width: OG_SIZE + 2 * pad, height: OG_SIZE + 2 * pad, channels: 3, background: { r, g, b } } }, left: x - pad, top: y - pad });
    layers.push({ input: await png(svgFor(app, 'dark', OG_SIZE), OG_SIZE), left: x, top: y });
  }
  return base.composite(layers).png({ compressionLevel: 9 }).toBuffer();
}

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

export function sourceHash() {
  return sha(fs.readFileSync(path.join(HERE, 'icons.mjs')));
}

async function main() {
  for (const app of APPS) await hostedSet(app);
  // One index per app: what Walkthru and Plot read to pull their icons.
  for (const app of APPS) {
    const prefix = `${HOSTED}/${app}/`;
    const files = {};
    for (const [p, b] of out) if (p.startsWith(prefix)) files[p.slice(prefix.length)] = sha(b);
    out.set(`${prefix}index.json`, Buffer.from(JSON.stringify({
      app, source: 'IsaiahCalvo/Survey brand/icons/icons.mjs', sourceSha256: sourceHash(),
      baseUrl: `${HOSTED_URL}/${app}/`, files,
    }, null, 2) + '\n'));
  }
  await surveyCopies();

  const stale = [];
  for (const [rel, buf] of out) {
    const abs = path.join(ROOT, rel);
    const same = fs.existsSync(abs) && fs.readFileSync(abs).equals(buf);
    if (same) continue;
    if (CHECK) { stale.push(rel); continue; }
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, buf);
    console.log('wrote', rel);
  }
  if (CHECK && stale.length) {
    console.error(`${stale.length} icon files are out of date. Run npm run brand:icons.\n${stale.join('\n')}`);
    process.exit(1);
  }
  console.log(`${out.size} icon files ${CHECK ? 'checked' : 'up to date'}.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
