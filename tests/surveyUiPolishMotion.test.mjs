import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { transformWithOxc } from 'vite';
import { MOTION_MS } from '../src/utils/motion.js';

const require = createRequire(import.meta.url);
const importUrl = (specifier) => JSON.stringify(pathToFileURL(require.resolve(specifier)).href);

async function compileJsx(dir, name, rewrite) {
  const source = await readFile(new URL(`../src/components/${name}.jsx`, import.meta.url), 'utf8');
  const jsx = rewrite(source).replace("'react'", importUrl('react'));
  const { code } = await transformWithOxc(jsx, `${name}.jsx`, { lang: 'jsx' });
  const file = join(dir, `${name}.mjs`);
  await writeFile(file, code.replace('"react/jsx-runtime"', importUrl('react/jsx-runtime')));
  return pathToFileURL(file).href;
}

test('Report retains an inert menu for the exit on Escape and format pick', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'survey-report-motion-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const presence = await compileJsx(dir, 'MotionPresence', (s) => s.replace(
    "'../utils/motion.js'", JSON.stringify(new URL('../src/utils/motion.js', import.meta.url).href),
  ).replace("'../utils/safariFirstFrames.js'", JSON.stringify(new URL('../src/utils/safariFirstFrames.js', import.meta.url).href)));
  const { default: SurveyReportMenu } = await import(await compileJsx(dir, 'SurveyReportMenu', (s) => s
    .replace("import Icon from '../Icons';", 'const Icon = () => null;')
    .replace("import Spinner from './Spinner';", 'const Spinner = () => null;')
    .replace("import { useTooltip } from './Tooltip';", 'const useTooltip = () => () => ({});')
    .replace("import './SurveyReportMenu.css';", '')
    .replace("'../utils/backNavigation.js'", JSON.stringify(new URL('../src/utils/backNavigation.js', import.meta.url).href))
    .replace("'./dismissRules.js'", JSON.stringify(new URL('../src/components/dismissRules.js', import.meta.url).href))
    .replace("import MenuGlide from './MenuGlide.jsx';", 'const MenuGlide = () => null;')
    .replace("'./MotionPresence.jsx'", JSON.stringify(presence))));

  const dom = new JSDOM('<div id="root"></div>', { pretendToBeVisual: true });
  let reduced = false;
  dom.window.matchMedia = () => ({ matches: reduced });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot(document.getElementById('root'));
  t.after(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    delete globalThis.window;
    delete globalThis.document;
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });

  const picked = [];
  function Fixture() {
    const [busy, setBusy] = useState(false);
    return React.createElement(SurveyReportMenu, {
      busy,
      onPick: (format) => { picked.push(format); setBusy(true); },
    });
  }
  const menu = () => document.querySelector('[role="menu"]');
  const trigger = () => document.querySelector('[aria-haspopup="menu"]');
  const escape = () => document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  const assertClosing = () => {
    assert.equal(trigger().getAttribute('aria-expanded'), 'false');
    assert.equal(menu().dataset.motionState, 'closing');
    assert.equal(menu().dataset.motionKind, 'menu');
    assert.equal(menu().getAttribute('aria-hidden'), 'true');
    assert.equal(menu().hasAttribute('inert'), true);
  };

  await act(async () => root.render(React.createElement(Fixture)));
  await act(async () => trigger().click());
  assert.equal(document.activeElement.textContent, 'PowerPoint (.pptx)');
  await act(async () => escape());
  assertClosing();
  assert.equal(document.activeElement, trigger());
  assert.deepEqual(picked, []);

  // Reopening during exit must cancel removal of the newly opened menu.
  await act(async () => trigger().click());
  await act(async () => { await delay(MOTION_MS.menuExit + 25); });
  assert.ok(menu());
  assert.equal(menu().hasAttribute('inert'), false);
  await act(async () => menu().querySelectorAll('[role="menuitem"]')[3].click());
  assertClosing();
  assert.equal(trigger().disabled, true);
  assert.deepEqual(picked, ['csv']);
  await act(async () => { await delay(MOTION_MS.menuExit + 25); });
  assert.equal(menu(), null);

  reduced = true;
  await act(async () => root.render(React.createElement(Fixture, { key: 'reduced' })));
  await act(async () => trigger().click());
  await act(async () => escape());
  assert.equal(menu(), null);
});
