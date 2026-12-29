/* PR 2004 follow-up: two notices said untrue things during an offline hold
   (#1997). Back online, a held or unchecked copy sends nothing until the
   server shows the same file, so the notice must not say "syncing". With the
   held copy gone the marks are hidden and read-only, so the Move ask must not
   tell the person to erase them first. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

test('back online with a held or unchecked copy does not say changes are syncing', () => {
  const src = read('../src/PDFViewer.jsx');
  assert.match(src, /import \{ heldOfflineCopy, openedFromUnverifiedCopy \} from '\.\/services\/offlineDocuments\.js';/);
  const start = src.indexOf('const cameBack = !deviceOnlineRef.current && deviceOnline;');
  const block = src.slice(start, src.indexOf('}, [offlineNoticeShown, notOnDeviceCount, deviceOnline', start));
  assert.ok(start > -1 && block.length < 2000);
  assert.match(block, /const checkingCopy = heldOfflineCopy\(pdfFile\.id\) \|\| openedFromUnverifiedCopy\(pdfFile\.id\);/);
  assert.match(block, /checkingCopy\n\s+\? 'You are back online\. Checking this copy against the server before anything is sent\.'\n\s+: 'You are back online\. Your changes are syncing\.'/);
});

test('the Move ask does not say to erase marks first when they are hidden', () => {
  const src = read('../src/hooks/useAnnotationDoc.js');
  const move = src.slice(src.indexOf('let heldMarksHidden = false;'), src.indexOf('const tryServerAgain = () => {'));
  assert.ok(move.length > 0);
  assert.match(move, /showToast\(heldMarksHidden\n\s+\? '[^']*They are hidden here[^']*'\n\s+: '[^']*Erase any you don’t want first\.'/);
  const hiddenText = move.match(/\? '([^']*)'/)[1];
  assert.equal(/Erase any you don’t want first/.test(hiddenText), false);
  const gate = src.slice(src.indexOf('if (heldCopyGone) {'), src.indexOf('handle = await openAnnotationDoc({'));
  assert.match(gate, /^if \(heldCopyGone\) \{\n\s+heldMarksHidden = true;/);
  // Only the hidden case sets it.
  assert.equal(src.split('heldMarksHidden = true').length, 2);
});
