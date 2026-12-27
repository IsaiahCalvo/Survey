#!/usr/bin/env node
// KAL-1023: one icon file for the three suite apps.
//
// Draws every icon in src/Icons.jsx (and the files it takes from
// src/assets/icons) once, and writes them as plain markup to
// src/utils/suiteIcons.js. Walkthru and Plot keep byte-for-byte copies (their
// nightly Survey sync jobs) and draw their shared icons from it, so nobody
// types a path over by hand and an icon changed here changes in all three.
//
//   node scripts/build-suite-icons.mjs           write the file
//   node scripts/build-suite-icons.mjs --check   fail if it is out of date

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const SUITE_ICONS_PATH = join(root, 'src/utils/suiteIcons.js');

/** Other makers' logos keep their own colours and stay out. */
const BRANDS = new Set(['google', 'microsoft', 'apple', 'oneDrive', 'googleDrive']);

/** Every name in the icon file, aliases included, in the order it lists them. */
export function iconNames(source) {
  const section = (from) => {
    const start = source.indexOf(from);
    if (start < 0) throw new Error(`Icons.jsx has no "${from}"`);
    return source.slice(start, source.indexOf('\n};', start));
  };
  const names = [
    ...section('const ICON_RENDERERS = {').matchAll(/^ {2,4}'?([A-Za-z][\w-]*)'?: \(size/gm),
    ...section('const ICON_ALIASES = {').matchAll(/^ {2}(\w+): '/gm),
  ].map((m) => m[1]);
  return [...new Set(names)].filter((name) => !BRANDS.has(name));
}

/** The export an icon is read by: pan is iconPan. */
export const exportName = (name) => `icon${name[0].toUpperCase()}${name.slice(1)}`;

async function assetText(url) {
  // Vite puts a small file in the address itself, with its quotes turned single.
  if (url.startsWith('data:')) return (await (await fetch(url)).text()).replaceAll("'", '"');
  return readFileSync(join(root, url.replace(/^\//, '').replace(/\?.*$/, '')), 'utf8');
}

/**
 * The root's own CSS turn or flip as an SVG one about the icon's middle, so a
 * copy points the same way (Undo is Redo's arrow turned over).
 */
function turnOf(root, box) {
  const css = /transform:([^;"]+)/.exec(root)?.[1].trim();
  if (!css) return '';
  const [x, y, w, h] = box.split(/[ ,]+/).map(Number);
  const steps = css.replace(/rotate\((-?[\d.]+)deg\)/g, 'rotate($1)').replace(/scaleX\((-?[\d.]+)\)/g, 'scale($1 1)').replace(/scaleY\((-?[\d.]+)\)/g, 'scale(1 $1)');
  if (!/^(?:(?:rotate|scale)\([-\d. ]+\) ?)+$/.test(steps)) throw new Error(`An icon is turned by "${css}"; teach build-suite-icons.mjs that step`);
  const [cx, cy] = [x + w / 2, y + h / 2];
  return ` transform="translate(${cx} ${cy}) ${steps} translate(${-cx} ${-cy})"`;
}

/** An <svg> as { box, body }: its viewBox, and its inside with the root's own paint kept on a <g>. */
export function toGlyph(svg, name) {
  const clean = svg
    .replace(/<\?xml[^]*?\?>/g, '')
    .replace(/<!--[^]*?-->/g, '')
    .replace(/<(title|desc)\b[^>]*>[^]*?<\/\1>/g, '')
    .replace(/\s+/g, ' ')
    .replace(/ ?(\/?>) ?/g, '$1')
    .trim();
  const parts = /^<svg\b([^>]*)>([^]*)<\/svg>$/.exec(clean);
  if (!parts) throw new Error(`${name} is not one <svg>`);
  const box = /viewBox="([^"]+)"/.exec(parts[1])?.[1];
  if (!box) throw new Error(`${name} has no viewBox`);
  const paint = [...parts[1].matchAll(/ ((?:fill|stroke)[\w-]*)="([^"]*)"/g)].map((m) => ` ${m[1]}="${m[2]}"`).join('');
  const turn = turnOf(parts[1], box);
  // An asset is used as a mask, so its own ink never shows: any ink is the
  // icon's. A <mask> inside it keeps its black and white, which cut the shape.
  const ink = (text) => text
    .split(/(<mask\b[^]*?<\/mask>)/)
    .map((part, i) => (i % 2 ? part : part.replace(/\b(fill|stroke)="(?!none|currentColor|url)[^"]*"/g, '$1="currentColor"')))
    .join('');
  return { box, body: ink(`<g${turn}${paint}>${parts[2].trim()}</g>`) };
}

export async function buildSuiteIcons() {
  const vite = await createServer({
    root,
    configFile: false,
    appType: 'custom',
    logLevel: 'error',
    server: { middlewareMode: true, hmr: false, ws: false },
    optimizeDeps: { noDiscovery: true },
  });
  const glyphs = {};
  try {
    const { default: Icon } = await vite.ssrLoadModule('/src/Icons.jsx');
    for (const name of iconNames(readFileSync(join(root, 'src/Icons.jsx'), 'utf8'))) {
      const drawn = Icon({ name, size: 24, color: 'currentColor' });
      if (!drawn) throw new Error(`Icons.jsx draws nothing for ${name}`);
      const mask = /^url\("([^]*)"\)$/.exec(drawn.props.style?.maskImage ?? '')?.[1];
      const svg = mask ? await assetText(mask) : renderToStaticMarkup(drawn);
      glyphs[name] = toGlyph(svg, name);
    }
  } finally {
    await vite.close();
  }
  const rows = Object.entries(glyphs).map(([name, { box, body }]) => {
    if (/['\\]/.test(name + box + body)) throw new Error(`${name} needs quoting`);
    return `export const ${exportName(name)} = { box: '${box}', body: '${body}' };`;
  });
  return [
    '// The suite\'s icons (KAL-1023): one file for Survey, Walkthru and Plot.',
    '// Made by scripts/build-suite-icons.mjs from src/Icons.jsx. Do not edit by',
    '// hand: change Icons.jsx, then run the script. Walkthru and Plot keep',
    '// byte-for-byte copies.',
    '//',
    '// box is the viewBox. body goes inside an <svg> or a <symbol> and draws in',
    '// currentColor at the house 1.5 line. One export each, so an app ships only',
    '// the icons it names.',
    ...rows,
    '',
  ].join('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const next = await buildSuiteIcons();
  if (process.argv.includes('--check')) {
    let now = '';
    try { now = readFileSync(SUITE_ICONS_PATH, 'utf8'); } catch { /* missing */ }
    if (now !== next) {
      console.error('src/utils/suiteIcons.js is out of date: run node scripts/build-suite-icons.mjs');
      process.exit(1);
    }
    console.log('suiteIcons.js matches Icons.jsx.');
  } else {
    writeFileSync(SUITE_ICONS_PATH, next);
    console.log(`Wrote ${SUITE_ICONS_PATH}`);
  }
}
