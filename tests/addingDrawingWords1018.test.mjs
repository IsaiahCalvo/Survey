// KAL-1018: an 18-page Plot job took 25 s on a phone and only said "Adding the
// job…"; New / Import behind it flipped between its two labels at each page.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const dialog = fs.readFileSync(new URL('../src/home/WalkthruHandoffDialog.jsx', import.meta.url), 'utf8');
const dashboard = fs.readFileSync(new URL('../src/Dashboard.jsx', import.meta.url), 'utf8');
const start = dialog.indexOf('export function addingWords(');
const addingWords = new Function(`${dialog.slice(start, dialog.indexOf('\n}\n', start) + 2).replace('export ', '')} return addingWords;`)();

test('a long import says which drawing it is on', () => {
  assert.equal(addingWords({ step: 0, drawings: 18, job: true }), 'Adding the job…');
  assert.equal(addingWords({ step: 5, drawings: 18, job: true }), 'Adding drawing 5 of 18…');
  assert.equal(addingWords({ step: 20, drawings: 18, job: true }), 'Adding drawing 18 of 18…');
  assert.equal(addingWords({ step: 1, drawings: 1, job: false }), 'Adding the walk…');
});

test('both ways in count each drawing, reused ones too, and hold one upload', () => {
  assert.equal(dashboard.match(/alreadyHere\.push\(name\); onStep\?\.\(\);/g).length, 2);
  assert.equal(dashboard.match(/addPdfToProject: async \([^)]*\) => \{\n\s+onStep\?\.\(\);/g).length, 2);
  assert.match(dashboard, /onSend=\{asOneUpload\(sendWalkthruWalk\)\}/);
  assert.match(dashboard, /onSend=\{asOneUpload\(sendJobFile\)\}/);
});

test('an import that asks nothing says it in the New / Import window', () => {
  const modal = fs.readFileSync(new URL('../src/home/SuiteImportModal.jsx', import.meta.url), 'utf8');
  assert.match(modal, /\{progress \|\| 'Importing into Survey…'\}/);
  assert.match(dashboard, /progress=\{arrivingWords\}/);
  assert.match(dashboard, /onStep \}\)\.finally\(\(\) => setArrivingWords\(''\)\)/);
});
