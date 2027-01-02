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
    'src/components/AgentLearnedDialog.jsx',
    'src/components/VersionCompareDialog.jsx',
    'src/components/SheetSyncButton.jsx',
    'src/components/company/CompanySignOn.jsx',
    'src/guest/GuestLinksSection.jsx',
    'src/projectItems/ProjectWalkthruPanel.jsx',
    'src/projectItems/ProjectActivityPanel.jsx',
  ]) assert.match(read(file), /<button[^]*?Try again\s*<\/button>/, file);
  // Settings' pages share one row for it, and its button always has something to call.
  assert.match(read('src/components/settingsRows.jsx'), /export function Failed\(\{ children, onRetry \}\)[^]*?<Button onClick=\{onRetry\}>Try again<\/Button>/);
  for (const [file, lists] of [['SettingsConnected', 3], ['SettingsPlan', 1], ['SettingsSecurity', 1], ['UsageIndicator', 1], ['company/CompanyPanel', 2]]) {
    const all = read(`src/components/${file}.jsx`).match(/<Failed\b[^>]*/g) || [];
    assert.equal(all.length, lists, file);
    for (const one of all) assert.match(one, /onRetry=\{/, file);
  }
  assert.match(read('src/components/SettingsConnected.jsx'), /row\.action === 'retry' && <Button onClick=\{again\}>Try again</);
});

test('a guest link that only lost its connection can be tried again', () => {
  const gate = read('src/guest/GuestLinkGate.jsx');
  assert.match(gate, /const over = Boolean\(user && LINK_IS_OVER\.test\(error\)\);/);
  assert.match(gate, /user && !over \? \(\s*<button[^>]*onClick=\{\(\) => setAttempt/);
  assert.match(gate, /\[client, token, user, authReady, attempt\]/);
});
