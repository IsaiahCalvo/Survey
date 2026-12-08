// #2379: a guest's try-out (no account, no document id) showed "Syncing..."
// for ever, because the provider's null shape had no isDocShared and the
// chip waited on a "is this shared?" check that never runs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  combineCollaborationSyncStatus,
  isTryOutDocument,
  TRY_OUT_SYNC_STATUS,
} from '../src/utils/collaborationSyncStatus.js';
import { getCompactSyncStatusMessage, getSyncStatusViewModel } from '../src/utils/syncStatusViewModel.js';
import { getMobileSyncPresentation } from '../src/mobile/mobilePdfViewerModel.js';

test('a PDF with no account and no document id is a try-out', () => {
  assert.equal(isTryOutDocument({ userId: null, documentId: undefined }), true);
  assert.equal(isTryOutDocument({ userId: 'u1', documentId: undefined }), false);
  assert.equal(isTryOutDocument({ userId: null, documentId: 'device-1' }), false);
  assert.equal(isTryOutDocument({ userId: 'u1', documentId: 'd1' }), false);
});

test('the try-out status skips the live-collaboration check', () => {
  for (const isSharedDocument of [undefined, null, false, true]) {
    const shown = combineCollaborationSyncStatus({
      annotationStatus: TRY_OUT_SYNC_STATUS,
      transportState: null,
      isSharedDocument,
    });
    assert.equal(shown.stage, 'try-out');
  }
});

test('the try-out chip says Not saved, with no retry and no cloud words', () => {
  const view = getSyncStatusViewModel(TRY_OUT_SYNC_STATUS, 0, false, { offline: false });
  assert.equal(view.label, 'Not saved');
  assert.equal(view.tone, 'warning');
  assert.equal(view.canRetry, false);
  assert.doesNotMatch(view.detail, /cloud|backed up|syncing/i);
  const compact = getCompactSyncStatusMessage(TRY_OUT_SYNC_STATUS, 0, { offline: false });
  assert.match(compact, /not saved/i);
  assert.doesNotMatch(compact, /cloud/i);
  const mobile = getMobileSyncPresentation(TRY_OUT_SYNC_STATUS, 0, true, { offline: false });
  assert.equal(mobile.label, 'Not saved');
  assert.equal(mobile.color, 'var(--warning)');
});

test('the provider null shape says the document is not shared', () => {
  const source = readFileSync(resolve('src/components/collab/YDocProvider.jsx'), 'utf8');
  const start = source.indexOf('const NULL_CTX_DISABLED = Object.freeze({');
  const end = source.indexOf('});', start);
  assert.ok(start > 0 && end > start);
  assert.match(source.slice(start, end), /\bisDocShared: false,/);
});

test('the viewer shows the try-out status for a guest PDF with no id', () => {
  const source = readFileSync(resolve('src/PDFViewer.jsx'), 'utf8');
  assert.match(
    source,
    /annotationStatus: isTryOutDocument\(\{ userId: user\?\.id, documentId: pdfFile\?\.id \}\)\s*\?\s*TRY_OUT_SYNC_STATUS\s*:\s*cloudSyncStatus,/,
  );
});
