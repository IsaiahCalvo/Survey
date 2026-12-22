import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { pageEditRefusal } from '../src/utils/pageEditAccess.js';
import { readDocumentEditState } from '../src/services/documentLockService.js';

test('page changes are refused on a locked, view-only, archived or removed document', () => {
  assert.equal(pageEditRefusal(), null);
  assert.equal(pageEditRefusal({ documentLocked: true, canEdit: false }), 'This document is locked. Unlock it to change its pages.');
  assert.equal(pageEditRefusal({ blockedReason: 'locked' }), 'This document is locked. Unlock it to change its pages.');
  assert.match(pageEditRefusal({ canEdit: false }), /view this document/);
  assert.match(pageEditRefusal({ blockedReason: 'view-only', canEdit: false }), /view this document/);
  assert.match(pageEditRefusal({ blockedReason: 'archived' }), /Archive/);
  assert.match(pageEditRefusal({ accessRevoked: true }), /no longer edit/);
  assert.match(pageEditRefusal({ blockedReason: 'denied' }), /no longer edit/);
});

test('the viewer asks for every page operation, whatever the page sync flag says', () => {
  const src = readFileSync(new URL('../src/PDFViewer.jsx', import.meta.url), 'utf8');
  assert.match(src, /\n {4}blocked: pageOpsBlocked,\n/);
  assert.match(src, /undo: undoPageOperation, redo: redoPageOperation, refused: pageEditRefused/);
  const sidebar = readFileSync(new URL('../src/PDFSidebar.jsx', import.meta.url), 'utf8');
  for (const name of ['onDuplicatePage', 'onInsertBlankPage', 'onDeletePage', 'onCutPage', 'onPastePage', 'onRotatePage', 'onReorderPages']) {
    assert.ok(sidebar.includes(`${name}={canEditPages ? ${name} : undefined}`), name);
  }
});

test('an unreadable row is never taken for an unlocked one', async () => {
  const client = (answer) => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: answer }) }) }) });
  assert.equal(await readDocumentEditState('d', client(async () => ({ data: null, error: null }))), null);
  assert.equal(await readDocumentEditState('d', client(async () => ({ data: null, error: new Error('x') }))), null);
  assert.equal(await readDocumentEditState('d', client(async () => { throw new Error('offline'); })), null);
  assert.deepEqual(
    await readDocumentEditState('d', client(async () => ({ data: { locked_at: null, user_archived_at: null }, error: null }))),
    { lockedAt: null, archivedAt: null },
  );
});
