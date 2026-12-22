// Regression tests for Survey #1845 follow-up:
// 1. Sibling-aware shared-prefix splitting when project files share a long
//    prefix without " - " (underscores/spaces/hyphens) or share a trailing
//    " - <status>" suffix.
// 2. Tail max-width in hub.css gives long sheet suffixes (e.g.
//    " - C01 Video System Diagram.pdf") enough room at 390px instead of
//    clamping at 82% and cutting off the end of the sheet name.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { splitFileNameMiddle } from '../src/home/fileNameDisplay.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

test('#1845: sibling-aware split preserves sheet codes for underscore, space, and hyphen shared prefixes', () => {
  const underscored = [
    'Pass254_Alpine_Learning_export_QA_A01_Cover_Page.pdf',
    'Pass254_Alpine_Learning_export_QA_C01_Video_System_Diagram.pdf',
    'Site Notes.pdf',
  ];
  const uC01 = splitFileNameMiddle(underscored[1], underscored);
  assert.equal(uC01.head + uC01.tail, underscored[1]);
  assert.equal(uC01.head, 'Pass254_Alpine_Learning_export_QA');
  assert.equal(uC01.tail, '_C01_Video_System_Diagram.pdf');

  const spaced = [
    'Pass254 Alpine Learning export QA A01 Cover Page.pdf',
    'Pass254 Alpine Learning export QA C01 Video System Diagram.pdf',
  ];
  const sC01 = splitFileNameMiddle(spaced[1], spaced);
  assert.equal(sC01.head + sC01.tail, spaced[1]);
  assert.equal(sC01.head, 'Pass254 Alpine Learning export QA');
  assert.equal(sC01.tail, ' C01 Video System Diagram.pdf');

  const hyphenated = [
    'Pass254-Alpine-Learning-export-QA-A01-Cover-Page.pdf',
    'Pass254-Alpine-Learning-export-QA-C01-Video-System-Diagram.pdf',
  ];
  const hC01 = splitFileNameMiddle(hyphenated[1], hyphenated);
  assert.equal(hC01.head + hC01.tail, hyphenated[1]);
  assert.equal(hC01.head, 'Pass254-Alpine-Learning-export-QA');
  assert.equal(hC01.tail, '-C01-Video-System-Diagram.pdf');

  // Unrelated short file in the same project stays unsplit.
  assert.deepEqual(splitFileNameMiddle('Site Notes.pdf', underscored), {
    head: 'Site Notes.pdf',
    tail: '',
  });
});

test('#1845: sibling-aware split disambiguates files sharing both a job prefix and trailing dash suffix', () => {
  const permitSet = [
    'Pass254 Alpine Learning export QA - A01 Cover Page - Issued for Permit.pdf',
    'Pass254 Alpine Learning export QA - B01 First Floor Plan - Issued for Permit.pdf',
    'Pass254 Alpine Learning export QA - C01 Video System Diagram - Issued for Permit.pdf',
  ];
  const results = permitSet.map((name) => splitFileNameMiddle(name, permitSet));
  for (let i = 0; i < permitSet.length; i += 1) {
    assert.equal(results[i].head + results[i].tail, permitSet[i]);
    assert.equal(results[i].head, 'Pass254 Alpine Learning export QA');
  }
  assert.equal(results[0].tail, ' - A01 Cover Page - Issued for Permit.pdf');
  assert.equal(results[1].tail, ' - B01 First Floor Plan - Issued for Permit.pdf');
  assert.equal(results[2].tail, ' - C01 Video System Diagram - Issued for Permit.pdf');
});

test('#1845: unrelated file with shorter shared token does not collapse a multi-sheet job prefix', () => {
  const mixed = [
    'Pass254_Alpine_Learning_export_QA_A01_Cover_Page.pdf',
    'Pass254_Alpine_Learning_export_QA_B01_First_Floor_Plan.pdf',
    'Pass254_Alpine_Learning_export_QA_C01_Video_System_Diagram.pdf',
    'Pass254_Other_Job_Z01_Summary.pdf',
  ];
  const c01 = splitFileNameMiddle(mixed[2], mixed);
  assert.equal(c01.head, 'Pass254_Alpine_Learning_export_QA');
  assert.equal(c01.tail, '_C01_Video_System_Diagram.pdf');
});

test('#1845: ProjectsFolderTree passes sibling names and hub.css avoids clamping long sheet tails at 82%', () => {
  const tree = read('src/home/ProjectsFolderTree.jsx');
  assert.match(tree, /splitFileNameLines\(f\.name,\s*siblingNames\)/);

  const css = read('src/home/hub.css');
  const tailRule = css.match(/\.survey-hub \.projects-mobile-file-name-tail\s*\{[^}]*\}/);
  assert.ok(tailRule, 'expected .projects-mobile-file-name-tail rule in hub.css');
  assert.doesNotMatch(tailRule[0], /max-width:\s*82%/, '82% cap truncates C01 Video System Diagram.pdf at 390px');
  // A name too long for a line puts its tail on a second one (issue 2709),
  // so the tail may take the whole row.
  assert.match(tailRule[0], /max-width:\s*100%/);
  assert.match(css, /\.survey-hub \.projects-mobile-file-name\s*\{[^}]*flex-wrap:\s*wrap;/);
});

test('#1845: mobile Documents list renders middle-truncation head/tail spans with sibling names and CSS', () => {
  const docs = read('src/home/DocumentsLedger.jsx');
  assert.match(docs, /import \{ splitFileNameLines \} from '\.\/fileNameDisplay\.js';/);
  assert.match(docs, /splitFileNameLines\(d\.name,\s*allDocNames\)/);
  assert.match(docs, /className="mobile-card-title mobile-doc-file-name"/);
  assert.match(docs, /className="mobile-doc-file-name-head"/);
  assert.match(docs, /className="mobile-doc-file-name-tail"/);

  const css = read('src/home/hub.css');
  assert.match(css, /\.survey-hub \.mobile-doc-file-name\s*\{[\s\S]*?display:\s*flex;/);
  assert.match(css, /\.survey-hub \.mobile-doc-file-name-head\s*\{[\s\S]*?flex:\s*0 1 auto;[\s\S]*?text-overflow:\s*ellipsis;/);
  const docTailRule = css.match(/\.survey-hub \.mobile-doc-file-name-tail\s*\{[^}]*\}/);
  assert.ok(docTailRule, 'expected .mobile-doc-file-name-tail rule in hub.css');
  assert.match(docTailRule[0], /flex:\s*0 0 auto;/);
  assert.match(docTailRule[0], /white-space:\s*pre;/);
  assert.match(docTailRule[0], /max-width:\s*100%/);
  assert.match(css, /\.survey-hub \.mobile-doc-file-name\s*\{[^}]*flex-wrap:\s*wrap;/);

  // Verify the exact Alpine + Camden set from Codex's PR #1937 check keeps every
  // sheet suffix distinct when passed as sibling names.
  const docsList = [
    'Pass254 Alpine Learning export QA - A01 Cover Page.pdf',
    'Pass254 Alpine Learning export QA - A02 Legend.pdf',
    'Pass254 Alpine Learning export QA - A03 Drawing List.pdf',
    'Camden E-101 First Floor.pdf',
    'Camden E-102 Second Floor.pdf',
    'Camden T-201 Riser.pdf',
  ];
  const alpineTails = docsList.slice(0, 3).map((name) => {
    const { head, tail } = splitFileNameMiddle(name, docsList);
    assert.equal(head + tail, name);
    assert.equal(head, 'Pass254 Alpine Learning export QA');
    return tail;
  });
  assert.deepEqual(alpineTails, [
    ' - A01 Cover Page.pdf',
    ' - A02 Legend.pdf',
    ' - A03 Drawing List.pdf',
  ]);
});
