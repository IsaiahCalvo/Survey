import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (file) => readFileSync(new URL(`../src/home/${file}`, import.meta.url), 'utf8');
const css = read('homeLibrary.css');
const bits = read('HomeLibraryBits.jsx');
const ledger = read('DocumentsLedger.jsx');

test('a label chip ends in "…": its words sit in a box of their own', () => {
  assert.match(css, /\.home-tag-chip__text \{[^}]*text-overflow: ellipsis/);
  for (const source of [bits, ledger]) assert.doesNotMatch(source, /className="home-tag-chip">\{tag\}/);
});

test('the rail label rows fill the rail, so counts line up', () => {
  assert.match(css, /\.home-nav-tags > \.expander__inner \{ display: flex; flex-direction: column/);
});

test('a typed label takes the spelling of the one you already have', () => {
  assert.match(bits, /parseTagInput\(text\)\.map\(\(tag\) => known\.find\(/);
});

test('Merge from Home says that drawn annotations stay out', () => {
  const dialog = readFileSync(new URL('../src/components/PdfToolsDialog.jsx', import.meta.url), 'utf8');
  assert.match(dialog, /joined in the order they are listed\. Annotations you added in Survey aren’t included\./);
});

test('a locked document shows a lock beside its name, with its label', () => {
  assert.match(ledger, /note \? `Locked: \$\{note\}` : 'Locked'/);
  assert.equal((ledger.match(/d\.raw\?\.locked_at != null && <LockedBadge/g) || []).length, 2);
});

test('a double click on the button that opens a dialog does not shut it again', () => {
  const card = readFileSync(new URL('../src/components/DialogCard.jsx', import.meta.url), 'utf8');
  assert.match(card, /closeFromScrim = \(event\) => \{ if \(!\(event\.detail > 1\)\) \(onScrim \|\| onClose\)/);
});

test('a new file takes a free name, counting the files kept on this device', () => {
  assert.match(ledger, /onSuiteImport\(\{ names: listDocuments\.map\(\(d\) => d\?\.name\) \}\)/);
});

test('Export list works on the first press while the search box still has the caret', () => {
  assert.match(ledger, /placeholder="Search documents"[^\n]*dismissActionSelector="[^"]*\[data-sheet-register-export\]/);
});

test('a documents list that could not load shows no "0" in the rail', () => {
  assert.match(read('SurveyHub.jsx'), /useRailDocumentsNav\(\{ user, documents, loading: documentsUnknown,/);
});

test('a row draws its focus ring inside itself, whole', () => {
  assert.match(css, /\.documents-ledger-row:focus-visible::after \{[^}]*inset 0 0 0 2px var\(--text-2\)/);
});

test('an Excel or Visio file that fails names the file', () => {
  assert.match(readFileSync(new URL('../src/Dashboard.jsx', import.meta.url), 'utf8'), /Couldn’t turn “\$\{file\.name\}” into a PDF/);
});

test('deleting a file kept on this device closes its open tab', () => {
  assert.match(read('deviceFileActions.js'), /remove: \(id\) => \{ leaveOpenTabs\(id\); return deviceFiles\(\)\.remove\(id\); \}/);
});

test('a file kept on this device knows its page count, also after a page is added', () => {
  assert.match(read('deviceFileActions.js'), /add\(\{ name: file\.name, bytes: file, pageCount \}\)/);
  assert.match(read('deviceFileActions.js'), /replaceBytes\(file\.id, file, \{ pageCount \}\)/);
  assert.match(read('../AppShell.jsx'), /await replaceDeviceFilePages\(newFile\)/);
  assert.match(read('../Dashboard.jsx'), /keepFileOnDevice\(file, \{ pageCount: Number\.isInteger\(readable\) \? readable : null \}\)/);
});
