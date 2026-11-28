// Regression tests for Survey #1845 (390px project file list shared-prefix
// truncation) and #1847 (Create project dialog overflow on long PDF names).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { splitFileNameMiddle } from '../src/home/fileNameDisplay.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

test('#1845: splitFileNameMiddle preserves sheet suffixes across shared job prefixes', () => {
  const sheets = [
    'Pass254 Alpine Learning export QA - A01 Cover Page',
    'Pass254 Alpine Learning export QA - A02 Legend',
    'Pass254 Alpine Learning export QA - A03 Drawing List',
    'Pass254 Alpine Learning export QA - B01 First Floor Plan',
    'Pass254 Alpine Learning export QA - C01 Video System Diagram',
    'Pass254 Alpine Learning export QA - G01 Schedules',
    'Pass254 Alpine Learning export QA - O01 Camera Details',
  ];
  const tails = new Set();
  for (const name of sheets) {
    const { head, tail } = splitFileNameMiddle(name);
    assert.equal(head + tail, name, 'exact partition preserves textContent');
    assert.equal(head, 'Pass254 Alpine Learning export QA');
    assert.ok(tail.startsWith(' - '), `tail keeps separator for ${name}`);
    tails.add(tail);
  }
  assert.equal(tails.size, sheets.length, 'every sheet suffix is distinct');
});

test('#1845: splitFileNameMiddle handles short, multi-dash, and underscore names cleanly', () => {
  assert.deepEqual(splitFileNameMiddle('B01 Floor.pdf'), { head: 'B01 Floor.pdf', tail: '' });

  const multiDash = 'SE - Columbia - Site 0 - B01 First Floor Plan';
  const r1 = splitFileNameMiddle(multiDash);
  assert.equal(r1.head + r1.tail, multiDash);
  assert.equal(r1.tail, ' - B01 First Floor Plan');

  const shortRev = 'Alpine Learning Center - B01 Floor Plan - Rev 2';
  const r2 = splitFileNameMiddle(shortRev);
  assert.equal(r2.head + r2.tail, shortRev);
  assert.equal(r2.tail, ' - B01 Floor Plan - Rev 2');

  const underscore = 'Springfield_Elementary_Renovation_2026_Sheet_B01.pdf';
  const r3 = splitFileNameMiddle(underscore);
  assert.equal(r3.head + r3.tail, underscore);
  assert.ok(r3.head.length >= 6 && r3.tail.endsWith('B01.pdf'));
});

test('#1845: mobile project file rows render middle-truncation head/tail spans and scoped CSS', () => {
  const tree = read('src/home/ProjectsFolderTree.jsx');
  assert.match(tree, /import \{ splitFileNameMiddle \} from '\.\/fileNameDisplay\.js';/);
  assert.match(tree, /className="projects-mobile-file-name"/);
  assert.match(tree, /className="projects-mobile-file-name-head"/);
  assert.match(tree, /className="projects-mobile-file-name-tail"/);

  const css = read('src/home/hub.css');
  assert.match(css, /\.survey-hub \.projects-mobile-file-copy > span/);
  assert.doesNotMatch(css, /\.survey-hub \.projects-mobile-file-copy span,/);
  assert.match(css, /\.survey-hub \.projects-mobile-file-name-head\s*\{[\s\S]*?flex:\s*0 1 auto;[\s\S]*?text-overflow:\s*ellipsis;/);
  assert.match(css, /\.survey-hub \.projects-mobile-file-name-tail\s*\{[\s\S]*?flex:\s*0 0 auto;[\s\S]*?white-space:\s*pre;/);
});

test('#1847: CreateProjectModal and DialogCard constrain grid columns so long PDF filenames truncate instead of overflowing', () => {
  const modal = read('src/home/CreateProjectModal.jsx');
  const gridMatches = modal.match(/gridTemplateColumns:\s*'minmax\(0, 1fr\)'/g) || [];
  assert.equal(gridMatches.length, 2, 'outer form grid and Selected PDF files grid both bound track width to minmax(0, 1fr)');
  assert.match(modal, /aria-label="Selected PDF files" style=\{\{[^}]*minWidth:\s*0/);
  assert.match(modal, /maxWidth:\s*'100%'[^}]*display:\s*'flex'/);
  assert.match(modal, /flex:\s*'1 1 0'[^}]*overflow:\s*'hidden'[^}]*textOverflow:\s*'ellipsis'[^}]*whiteSpace:\s*'nowrap'/);
  assert.match(modal, /className="hub-icon-btn dialog-close-touch-pad" aria-label=\{`Remove \$\{file\.name\}`\} style=\{\{ flexShrink: 0 \}\}/);

  const card = read('src/components/DialogCard.jsx');
  assert.match(card, /minWidth:\s*0,\s*minHeight:\s*0,\s*overflowX:\s*'hidden',\s*overflowY:\s*'auto'/);
});
