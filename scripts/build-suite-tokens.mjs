#!/usr/bin/env node
// KAL-966 step 3: one colour and motion file for the three suite apps.
//
// Writes src/styles/suite-tokens.css from the tables in
// docs/suite/SUITE-RULES.md ("The colours", "The accents", "Motion", "The
// sizes of the bars and rails"), so the
// rules and the file can't drift. Walkthru and Plot keep byte-for-byte
// copies of the file (their nightly Survey sync jobs) and point their own
// colour names at it.
//
// Names: --kv-dark-<name> and --kv-light-<name> hold one mode's value
// whatever mode is on, so an app's dark block can point at the dark value
// with no change in light mode. --kv-<name> follows data-theme. Accents
// carry the app: --kv-dark-walkthru-accent-hover. Motion: --kv-motion-<name>.
// Sizes: --kv-size-<name>. The app marks' own colours come from
// brand/icons/icons.mjs: --kv-logo-survey (Survey's icon gold is brighter in
// light mode than its accent).
//
//   node scripts/build-suite-tokens.mjs           write the file
//   node scripts/build-suite-tokens.mjs --check   fail if it is out of date

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { APPS, THEMES } from '../brand/icons/icons.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const RULES_PATH = join(root, 'docs/suite/SUITE-RULES.md');
export const TOKENS_PATH = join(root, 'src/styles/suite-tokens.css');

const HEX = /^`(#[0-9a-f]{6}(?:[0-9a-f]{2})?)`$/i;

function cells(line) {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
}

/** The table rows under a heading, header and rule rows dropped. */
function tableAfter(markdown, heading) {
  const lines = markdown.split('\n');
  const start = lines.findIndex((l) => l.trim() === heading);
  if (start < 0) throw new Error(`SUITE-RULES has no "${heading}"`);
  const rows = [];
  let inTable = false;
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith('|')) {
      inTable = true;
      rows.push(cells(line));
    } else if (inTable) {
      break;
    } else if (line.startsWith('#')) {
      break;
    }
  }
  return rows.slice(2);
}

export function readSuiteTokens(markdown) {
  const colours = tableAfter(markdown, '### The colours').map(([name, , dark, light]) => {
    const d = HEX.exec(dark);
    const l = HEX.exec(light);
    if (!d || !l) throw new Error(`colour row "${name}" has no hex values`);
    return { name, dark: d[1].toLowerCase(), light: l[1].toLowerCase() };
  });

  const accentNames = ['accent', 'accent-hover', 'accent-pressed', 'on-accent', 'accent-wash'];
  const accents = tableAfter(markdown, '### The accents').map(([app, mode, ...values]) => {
    const appKey = /^(\w+)/.exec(app)[1].toLowerCase();
    const modeKey = mode.toLowerCase();
    if (modeKey !== 'dark' && modeKey !== 'light') throw new Error(`accent row "${app}" has mode "${mode}"`);
    return {
      app: appKey,
      mode: modeKey,
      values: accentNames.map((name, i) => {
        const m = HEX.exec(values[i] ?? '');
        if (!m) throw new Error(`accent row "${app} ${mode}" has no ${name}`);
        return { name, value: m[1].toLowerCase() };
      }),
    };
  });

  const motion = [];
  for (const [names, , times] of tableAfter(markdown, '### Motion')) {
    const vars = [...names.matchAll(/`--motion-([a-z-]+)`/g)].map((m) => m[1]);
    if (!vars.length) continue; // "set in code" rows
    const ms = times.split(',').map((t) => t.trim());
    if (ms.length !== vars.length || ms.some((t) => !/^\d+ms$/.test(t))) {
      throw new Error(`motion row "${names}" has times "${times}"`);
    }
    vars.forEach((name, i) => motion.push({ name, value: ms[i] }));
  }

  const sizes = tableAfter(markdown, '### The sizes of the bars and rails').map(([cell, , size]) => {
    const name = /^`([a-z-]+)`$/.exec(cell)?.[1];
    if (!name || !/^\d+px$/.test(size)) throw new Error(`size row "${cell}" has size "${size}"`);
    return { name, value: size };
  });

  const easeOut = /Ease out is `(cubic-bezier\([^`]+\))`/.exec(markdown)?.[1];
  const easeIn = /Ease in is `(cubic-bezier\([^`]+\))`/.exec(markdown)?.[1];
  if (!easeOut || !easeIn) throw new Error('SUITE-RULES names no ease out or ease in curve');

  return { colours, accents, motion, sizes, easeOut, easeIn };
}

export function renderSuiteTokens({ colours, accents, motion, sizes, easeOut, easeIn }) {
  const out = [];
  out.push(
    '/* Kal Voe suite colours, motion and sizes: one file for Survey, Walkthru and Plot',
    '   (KAL-966). Made by scripts/build-suite-tokens.mjs from the tables in',
    '   docs/suite/SUITE-RULES.md. Do not edit by hand: change the rules, then',
    '   run the script. Walkthru and Plot keep byte-for-byte copies.',
    '',
    '   --kv-dark-*, --kv-light-*: one mode\'s value, whatever mode is on.',
    '   --kv-*: the value for the mode on <html data-theme>. */',
    '',
    ':root {',
  );
  for (const mode of ['dark', 'light']) {
    for (const c of colours) out.push(`  --kv-${mode}-${c.name}: ${c[mode]};`);
    for (const a of accents.filter((x) => x.mode === mode)) {
      for (const v of a.values) out.push(`  --kv-${mode}-${a.app}-${v.name}: ${v.value};`);
    }
    for (const app of APPS) out.push(`  --kv-${mode}-logo-${app}: ${THEMES[mode][app]};`);
  }
  for (const m of motion) out.push(`  --kv-motion-${m.name}: ${m.value};`);
  for (const z of sizes) out.push(`  --kv-size-${z.name}: ${z.value};`);
  out.push(`  --kv-ease-out: ${easeOut};`, `  --kv-ease-in: ${easeIn};`);
  out.push('');
  const followMode = (mode) => {
    for (const c of colours) out.push(`  --kv-${c.name}: var(--kv-${mode}-${c.name});`);
    const apps = [...new Set(accents.map((a) => a.app))];
    for (const app of apps) {
      for (const v of accents.find((a) => a.app === app && a.mode === mode).values) {
        out.push(`  --kv-${app}-${v.name}: var(--kv-${mode}-${app}-${v.name});`);
      }
    }
    for (const app of APPS) out.push(`  --kv-logo-${app}: var(--kv-${mode}-logo-${app});`);
  };
  followMode('dark');
  out.push('}', '', 'html[data-theme="light"] {');
  followMode('light');
  out.push('}', '');
  return out.join('\n');
}

export function buildSuiteTokens() {
  return renderSuiteTokens(readSuiteTokens(readFileSync(RULES_PATH, 'utf8')));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const next = buildSuiteTokens();
  if (process.argv.includes('--check')) {
    let now = '';
    try { now = readFileSync(TOKENS_PATH, 'utf8'); } catch { /* missing */ }
    if (now !== next) {
      console.error('src/styles/suite-tokens.css is out of date: run node scripts/build-suite-tokens.mjs');
      process.exit(1);
    }
    console.log('suite-tokens.css matches SUITE-RULES.');
  } else {
    writeFileSync(TOKENS_PATH, next);
    console.log(`Wrote ${TOKENS_PATH}`);
  }
}
