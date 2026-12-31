// The app beside another app on an iPad (half or a third of the screen), or in
// a narrow window on a computer: Home keeps the desktop layout, and all of it
// can be reached.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

function blockWith(css, widthQuery, selector) {
  for (const part of css.split('@media ').slice(1)) {
    const head = part.slice(0, part.indexOf('{'));
    if (!head.includes(widthQuery) || !head.includes('min-device-width: 600px')) continue;
    if (part.includes(selector)) return part;
  }
  return '';
}

test('Templates stacks its three parts under 768px, so the open template has room', () => {
  const block = blockWith(read('src/home/TemplatesEditor.css'), '(max-width: 767px)', '.templates-editor-grid {');
  assert.match(block, /grid-template-columns: minmax\(0, 1fr\) !important/);
  assert.match(block, /overflow-y: auto/);
});

test('the side menu is as wide as a document\'s rail in a third of an iPad\'s screen', () => {
  const block = blockWith(read('src/home/hub.css'), '(max-width: 480px)', '.survey-hub .shell {');
  assert.match(block, /grid-template-columns: 48px minmax\(0, 1fr\)/);
  // The words go by size, not display: a screen reader still reads them.
  assert.match(block, /font-size: 0/);
});

test('a third of an iPad: an open project shows its file names, all its tabs and whole buttons', () => {
  const hub = readFileSync(new URL('../src/home/hub.css', import.meta.url), 'utf8');
  assert.match(hub, /@container \(max-width: 330px\) \{\s*\.projects-file-grid \{ grid-template-columns: 24px 32px minmax\(0, 1fr\) 28px; \}\s*\.projects-file-grid > :is\(:nth-child\(4\), :nth-child\(5\)\) \{ display: none !important; \}/);
  assert.match(hub, /@container \(max-width: 380px\) \{\s*\.projects-open-tabs > \.project-items-tabs \{ max-width: 100%; overflow-x: auto;/);
  const apps = readFileSync(new URL('../src/home/suiteImport.css', import.meta.url), 'utf8');
  assert.match(apps, /@container \(max-width: 300px\) \{\s*\.project-app-files__actions \{ padding-left: 0; \}/);
});

test('a third of an iPad: the Toolbars card and the Survey panel stay between the edges', () => {
  const bars = readFileSync(new URL('../src/styles/toolBarVisibility.css', import.meta.url), 'utf8');
  assert.match(bars, /@media \(max-width: 380px\) \{\s*\.toolbars-menu \.rail-flyout\.toolbars-card \{ left: calc\(100% \+ 8px\); width: calc\(100vw - 112px\); \}/);
  const rail = readFileSync(new URL('../src/SurveySpacesRail.jsx', import.meta.url), 'utf8');
  assert.match(rail, /width: mobileMode \? '100%' : 'min\(320px, calc\(100vw - 48px\)\)'/);
});
