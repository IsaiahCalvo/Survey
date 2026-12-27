// KAL-966 step 3: one colour and motion file for the three suite apps.
// src/styles/suite-tokens.css is made from SUITE-RULES; Walkthru and Plot
// keep byte-for-byte copies. Survey's own names must hold the same values.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildSuiteTokens, readSuiteTokens, RULES_PATH, TOKENS_PATH } from '../scripts/build-suite-tokens.mjs';

const tokensCss = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8');
const suite = readSuiteTokens(readFileSync(RULES_PATH, 'utf8'));

// Survey's names for the suite colours (SUITE-RULES "Where each app keeps
// the colours").
const SURVEY_NAMES = {
  ground: ['--surface-0', '--surface-1'],
  panel: ['--surface-2'],
  raised: ['--hover'],
  'raised-2': ['--surface-3'],
  'pressed-2': ['--pressed-2'],
  'ground-hover': ['--hover-ground'],
  'ground-pressed': ['--pressed-ground'],
  line: ['--border'],
  edge: ['--border-strong'],
  text: ['--text-1'],
  'text-2': ['--text-2'],
  'text-3': ['--text-3'],
  'text-off': ['--text-disabled'],
  danger: ['--danger'],
  'danger-text': ['--danger-text'],
  ok: ['--success'],
  warn: ['--warning'],
};
const SURVEY_ACCENT_NAMES = {
  accent: '--accent',
  'accent-hover': '--accent-light',
  'accent-pressed': '--accent-press',
  'on-accent': '--accent-text',
};

function block(selector) {
  const start = tokensCss.indexOf(`\n${selector} {`);
  assert.ok(start >= 0, `tokens.css has a ${selector} block`);
  const end = tokensCss.indexOf('\n}', start);
  const values = new Map();
  for (const m of tokensCss.slice(start, end).matchAll(/^\s*(--[\w-]+):\s*([^;]+);/gm)) {
    values.set(m[1], m[2].trim().toLowerCase());
  }
  return values;
}

test('suite-tokens.css is made from SUITE-RULES and is up to date', () => {
  assert.equal(readFileSync(TOKENS_PATH, 'utf8'), buildSuiteTokens());
});

test('Survey loads the suite file before its own colours', () => {
  assert.match(tokensCss, /^@import '\.\/suite-tokens\.css';/);
});

for (const [mode, selector] of [['dark', 'html[data-look="suite"]'], ['light', 'html[data-theme="light"]']]) {
  test(`Survey's ${mode} colours are the suite's`, () => {
    const survey = block(selector);
    for (const colour of suite.colours) {
      for (const name of SURVEY_NAMES[colour.name] ?? []) {
        if (!survey.has(name)) continue;
        assert.equal(survey.get(name), colour[mode], `${selector} ${name} (${colour.name})`);
      }
    }
    const gold = suite.accents.find((a) => a.app === 'survey' && a.mode === mode);
    for (const { name, value } of gold.values) {
      const own = SURVEY_ACCENT_NAMES[name];
      if (!own || !survey.has(own)) continue;
      assert.equal(survey.get(own), value, `${selector} ${own} (${name})`);
    }
  });
}

test("Survey's motion times are the suite's", () => {
  const root = new Map();
  const start = tokensCss.indexOf('--motion-menu: ');
  const end = tokensCss.indexOf('\n}', start);
  for (const m of tokensCss.slice(tokensCss.lastIndexOf(':root {', start), end).matchAll(/^\s*(--motion-[\w-]+):\s*([^;]+);/gm)) {
    root.set(m[1].slice('--motion-'.length), m[2].trim());
  }
  for (const { name, value } of suite.motion) {
    if (!root.has(name)) continue;
    assert.equal(root.get(name), value, `--motion-${name}`);
  }
});

// The bars and rails (SUITE-RULES "The sizes of the bars and rails", KAL-1023).
// Survey keeps its own names; Walkthru and Plot read the --kv-size-* ones.
test("Survey's bar and rail sizes are the suite's", () => {
  const size = Object.fromEntries(suite.sizes.map(({ name, value }) => [name, parseInt(value, 10)]));
  const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
  const css = read('styles.css');
  const shared = read('viewerShared.js');
  const sidebar = read('PDFSidebar.jsx');
  const shell = read('AppShell.jsx');
  const px = (text, name) => Number(new RegExp(`^\\s*${name}: (\\d+)px;`, 'm').exec(text)?.[1]);
  const constant = (text, name) => Number(new RegExp(`const ${name} = (\\d+);`).exec(text)?.[1]);

  assert.equal(px(css, '--chrome-bar-h'), size['tool-bar']);
  assert.equal(px(css, '--chrome-control-h'), size['tool-button']);
  assert.equal(px(css, '--chrome-control-w'), size['tool-button']);
  assert.equal(px(css, '--chrome-tool-gap'), size['tool-gap']);
  assert.equal(constant(shared, 'CHROME_GLYPH'), size['tool-icon']);
  assert.equal(constant(shared, 'RAIL_GLYPH'), size['rail-icon']);
  assert.equal(constant(shared, 'RAIL_CONTROL'), size['rail-small']);
  assert.equal(constant(shared, 'RAIL_FOOT_BUTTON'), size['rail-foot-button']);
  assert.equal(constant(sidebar, 'LEFT_RAIL_W'), size.rail);
  assert.equal(constant(read('TabBar.jsx'), 'TAB_HEIGHT'), size['tab-strip']);
  assert.match(read('TabBar.jsx'), new RegExp(`fontSize: '${size['tab-text']}px'`));
  assert.ok(shell.includes(`padding: '0 ${size['tool-bar-pad']}px'`));

  // With a panel open the band is a line, the picture and its pad twice over;
  // the rail keeps what the taller stack took, so no icon moves.
  const pad = size['rail-foot-pad'];
  const gap = size['rail-foot-gap'];
  const face = size['rail-picture'];
  const band = 1 + pad + face + pad;
  assert.ok(sidebar.includes(`padding: '${gap}px 6px ${pad}px'`));
  assert.equal(constant(sidebar, 'RAIL_FOOT_KEEPS'), 1 + gap + size['rail-foot-button'] + gap + face + pad - band);
  assert.equal(constant(sidebar, 'RAIL_FOOT_KEEPS_NO_HISTORY'), 1 + gap + face + pad - band);
});
