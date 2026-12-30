import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { selectModeActionState } from '../src/utils/disabledActions.js';
import { documentSelectionShareBlock } from '../src/home/documentSelectionShare.js';

const mine = { id: 'a', user_id: 'me' };
const other = { id: 'b', user_id: 'me' };
const local = { id: 'device', device_file: true, my_role: 'owner' };
const state = (docs, user = 'me') => selectModeActionState('share', 'Share', {
  count: docs.length,
  can: documentSelectionShareBlock(docs, user),
});

test('Share opens only for one cloud document the user manages', () => {
  assert.deepEqual(state([mine]), { enabled: true, tooltip: 'Share' });
  assert.equal(state([{ ...mine, user_id: 'other', my_role: 'owner' }]).enabled, true);
  assert.equal(state([{ ...mine, user_id: 'other', my_role: 'editor' }]).tooltip, 'Only the owner can share this');
  assert.equal(state([]).enabled, false);
});

test('multiple targets cannot open a share dialog with no document or silently drop a device file', () => {
  for (const docs of [[mine, other], [local, mine], [other, local]]) {
    assert.deepEqual(state(docs), { enabled: false, tooltip: 'Share one document at a time' });
  }
});

test('device-only picks explain how to share, including when signed out', () => {
  assert.match(state([local]).tooltip, /Save it to your account first/);
  assert.match(state([local], null).tooltip, /Sign in and save it to your account first/);
});

test('Select, preview and row menu check the full selection before sharing', async () => {
  const src = await readFile(new URL('../src/home/DocumentsLedger.jsx', import.meta.url), 'utf8');
  assert.match(src, /const selectedRaw = selectedDocs\.map\(\(d\) => d\.raw\);/);
  assert.match(src, /documentSelectionShareBlock\(selectedRaw, user\?\.id\)/);
  assert.match(src, /can=\{\{ share: selectionBlock\('share'\)/);
  assert.match(src, /activateOrExplain\(selectionBlock\('share'\)/);
  assert.match(src, /label: 'Invite people or copy link…', reason: selectionBlock\('share'\)/);
});
