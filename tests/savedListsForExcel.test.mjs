import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Excel reads a CSV with no byte-order mark in the computer's old letters, so
// "Déplacer" opens as "DÃ©placer". Every list Survey saves starts with one.
const starts = {
  'src/sidebar/MarkupsPanel.jsx': /new Blob\(\['\\ufeff', markupRowsToCsv\(/,
  'src/PDFViewer.jsx': /new Blob\(\['\\ufeff', csvContent\]/,
  'src/components/company/CompanyPanel.jsx': /`\\ufeff\$\{activityToCsv\(/,
  'src/tools/defs/pdf-page-sizes.js': /`\\ufeff\$\{toCsv\(/,
  'src/home/ManageTeamModal.jsx': /new Blob\(\['\\ufeff', teamCsv\(/,
};

for (const [file, start] of Object.entries(starts)) {
  test(`${file} saves a list that opens right in Excel`, () => {
    assert.match(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'), start);
  });
}
