import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { APPS } from '../brand/icons/icons.mjs';
import { BRAND_LOGOS_PATH, MAKERS, buildBrandLogos } from '../scripts/build-brand-logos.mjs';
import * as logos from '../src/utils/brandLogos.js';
import { shareMenuRows } from '../src/utils/shareMenuRows.js';

const icons = readFileSync(new URL('../src/Icons.jsx', import.meta.url), 'utf8');

test('brandLogos.js matches the logo files it is made from', () => {
  assert.equal(readFileSync(BRAND_LOGOS_PATH, 'utf8'), buildBrandLogos());
});

test('every file in brand/logos is used, and every maker has one', () => {
  const files = readdirSync(new URL('../brand/logos', import.meta.url)).filter((name) => name !== 'README.md').sort();
  assert.deepEqual(files, Object.values(MAKERS).sort());
});

test("another maker's logo comes as a picture, never as a drawing the theme can paint", () => {
  for (const name of Object.keys(MAKERS)) {
    assert.match(logos[name].src, /^data:image\/(svg\+xml|png)/, name);
    assert.doesNotMatch(decodeURIComponent(logos[name].src), /currentColor|var\(--/, name);
  }
});

test('an app mark takes its colours from the theme', () => {
  const tokens = readFileSync(new URL('../src/styles/suite-tokens.css', import.meta.url), 'utf8');
  for (const app of APPS) {
    const mark = logos[`logo${app[0].toUpperCase()}${app.slice(1)}`];
    assert.match(mark.body, new RegExp(`var\\(--kv-logo-${app}\\)`));
    assert.match(tokens, new RegExp(`--kv-logo-${app}:`));
    // The mark is ink and accent only: a hex here would be wrong in one theme.
    assert.doesNotMatch(mark.body, /#[0-9a-f]{3,8}/i);
  }
});

test('the Share menu wears logos for the apps, the drives and the Office files', () => {
  const ids = ['sendWalkthru', 'sendPlot', 'exportPdf', 'exportPptx', 'exportXlsx', 'saveOneDrive', 'saveGoogle'];
  const rows = shareMenuRows(Object.fromEntries(ids.map((id) => [id, () => {}])));
  assert.deepEqual(rows.map((row) => row.icon), ['walkthruApp', 'plotApp', 'filePdf', 'powerPoint', 'excel', 'oneDrive', 'googleDrive']);
  for (const row of rows) assert.match(icons, new RegExp(`\\n {6}${row.icon}: logo`), row.icon);
});
