// KAL-1052: a list whose read failed is not an empty list. The services answer
// { data: [], error } and never throw, so the windows must look at `error`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

test('who has access and the team look at the error and offer another try', () => {
  for (const file of ['src/home/AccessManagementModal.jsx', 'src/home/ManageTeamModal.jsx']) {
    const source = read(file);
    assert.match(source, /const unread = colRes\?\.error \|\| invRes\?\.error;\s*if \(unread\) throw unread;/, file);
    assert.match(source, /onClick=\{refresh\}>Try again</, file);
  }
  assert.match(read('src/home/DocumentsLedger.jsx'), /if \(live && !res\?\.error\) setTeamCollab/);
});

test('every panel that says a load failed has a Try again button', () => {
  for (const file of [
    'src/components/ConnectedAgentsPanel.jsx',
    'src/components/AgentLearnedDialog.jsx',
    'src/components/VersionCompareDialog.jsx',
    'src/components/OfficeDriveImportDialog.jsx',
    'src/components/DriveFilePicker.jsx',
    'src/components/SheetSyncButton.jsx',
    'src/components/company/CompanyPanel.jsx',
    'src/components/company/CompanySignOn.jsx',
    'src/guest/GuestLinksSection.jsx',
    'src/projectItems/ProjectWalkthruPanel.jsx',
    'src/projectItems/ProjectActivityPanel.jsx',
  ]) assert.match(read(file), /<button[^]*?Try again\s*<\/button>/, file);
});

test('a guest link that only lost its connection can be tried again', () => {
  const gate = read('src/guest/GuestLinkGate.jsx');
  assert.match(gate, /const over = Boolean\(user && LINK_IS_OVER\.test\(error\)\);/);
  assert.match(gate, /user && !over \? \(\s*<button[^>]*onClick=\{\(\) => setAttempt/);
  assert.match(gate, /\[client, token, user, authReady, attempt\]/);
});
