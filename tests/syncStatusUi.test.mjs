import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { getCompactSyncStatusMessage, getSyncStatusViewModel } from '../src/utils/syncStatusViewModel.js';
import { getSyncedDelayMs, MIN_SYNC_ACTIVITY_VISIBLE_MS } from '../src/utils/syncStatusTiming.js';
import { combineCollaborationSyncStatus } from '../src/utils/collaborationSyncStatus.js';

const appSource = () => readFileSync(resolve('src/viewerShared.js'), 'utf8')
  + '\n' + readFileSync(resolve('src/PDFViewer.jsx'), 'utf8');
const providerSource = () => readFileSync(
  resolve('src/components/collab/YDocProvider.jsx'),
  'utf8',
);
const syncChipSource = () => readFileSync(
  resolve('src/components/SyncStatusChip.jsx'),
  'utf8',
);
const mobileChromeSource = () => readFileSync(
  resolve('src/mobile/MobilePdfViewerChrome.jsx'),
  'utf8',
);

test('sync status view model exposes pending debounce as visible saving state', () => {
  assert.deepEqual(
    getSyncStatusViewModel({ stage: 'pending' }, 0),
    {
      state: 'syncing',
      label: 'Saving...',
      detail: 'Your changes are saved on this device and are waiting to be backed up.',
      retryLabel: 'Backup will retry automatically.',
    },
  );
  assert.deepEqual(
    getSyncStatusViewModel({ stage: 'syncing' }, 0),
    {
      state: 'syncing',
      label: 'Saving...',
      detail: 'Survey is loading and backing up this document’s cloud changes.',
      retryLabel: 'Keep this document open while backup finishes.',
    },
  );
  // Recovered from 90f10085 (KAL-370); detail/retryLabel copy added in 27bd12739.
  assert.deepEqual(
    getSyncStatusViewModel({ stage: 'hydrating' }, 0),
    {
      state: 'syncing',
      label: 'Saving...',
      detail: 'Survey is loading and backing up this document’s cloud changes.',
      retryLabel: 'Keep this document open while backup finishes.',
    },
  );
  assert.deepEqual(
    getSyncStatusViewModel({ stage: 'migrating' }, 0),
    {
      state: 'syncing',
      label: 'Saving...',
      detail: 'Survey is loading and backing up this document’s cloud changes.',
      retryLabel: 'Keep this document open while backup finishes.',
    },
  );
  assert.deepEqual(
    getSyncStatusViewModel({ stage: 'idle' }, 0),
    {
      state: 'synced',
      label: 'Up to date',
      detail: 'Everything is backed up to the cloud.',
      retryLabel: '',
    },
  );
  assert.deepEqual(
    getSyncStatusViewModel(null, 0),
    {
      state: 'synced',
      label: 'Up to date',
      detail: 'Everything is backed up to the cloud.',
      retryLabel: '',
    },
  );
  assert.deepEqual(
    getSyncStatusViewModel({ stage: 'idle' }, 0, true),
    {
      state: 'syncing',
      label: 'Saving...',
      detail: 'Survey is backing up your locally saved changes now.',
      retryLabel: 'Keep this document open while backup finishes.',
    },
  );
});

test('sync status view model keeps queued and error states visible', () => {
  assert.deepEqual(
    getSyncStatusViewModel({ stage: 'queued' }, 0),
    {
      state: 'offline',
      label: 'Saved locally',
      detail: 'Your changes are safe on this device and are waiting for cloud backup.',
      retryLabel: 'Backup is retrying automatically.',
    },
  );
  assert.deepEqual(
    getSyncStatusViewModel({ stage: 'synced' }, 2),
    {
      state: 'offline',
      label: 'Offline · 2 saved locally',
      detail: 'Your changes are safe on this device and are waiting for cloud backup.',
      retryLabel: 'Backup is retrying automatically.',
    },
  );
  assert.deepEqual(
    getSyncStatusViewModel({ stage: 'error', error: new Error('boom') }, 0),
    {
      state: 'offline',
      label: 'Not saved',
      detail: 'Cloud backup could not finish. Your changes are safe on this device.',
      retryLabel: 'Backup is retrying automatically.',
    },
  );
});

test('yellow and red sync states explain the cause, local backup, and retry behavior', () => {
  assert.deepEqual(
    getSyncStatusViewModel({ stage: 'pending' }, 0),
    {
      state: 'syncing',
      label: 'Saving...',
      detail: 'Your changes are saved on this device and are waiting to be backed up.',
      retryLabel: 'Backup will retry automatically.',
    },
  );
  assert.deepEqual(
    getSyncStatusViewModel({ stage: 'error', error: 'realtime timed_out' }, 2),
    {
      state: 'offline',
      label: 'Offline · 2 saved locally',
      detail: 'The connection to cloud backup timed out. Your changes are safe on this device.',
      retryLabel: 'Backup is retrying automatically.',
    },
  );
  assert.equal(
    getCompactSyncStatusMessage({ stage: 'pending' }, 0),
    'Changes are saved locally and backing up now.',
  );
  assert.equal(
    getCompactSyncStatusMessage({ stage: 'error', error: 'realtime timed_out' }, 2),
    'Cloud backup timed out; changes are safe and retrying.',
  );
});

// Phone walk 2026-10-28: a healthy save with appends in flight reports
// 'pending' with a queue size; it read "Offline · N saved locally" for ~2 s.
test('a healthy save in flight with queued appends reads Saving..., not Offline', () => {
  assert.equal(getSyncStatusViewModel({ stage: 'pending' }, 2).label, 'Saving...');
  assert.equal(getSyncStatusViewModel({ stage: 'pending' }, 2).state, 'syncing');
  assert.equal(
    getCompactSyncStatusMessage({ stage: 'pending' }, 2),
    'Changes are saved locally and backing up now.',
  );
  // Still offline when the work is only queued, or the append failed.
  assert.equal(getSyncStatusViewModel({ stage: 'queued' }, 2).state, 'offline');
  assert.equal(getSyncStatusViewModel({ stage: 'error', error: 'x' }, 2).state, 'offline');
});

test('desktop and mobile sync indicators keep details compact without moving adjacent tools', () => {
  const desktop = syncChipSource();
  const mobile = mobileChromeSource();
  assert.match(desktop, /aria-expanded=/);
  assert.match(desktop, /sync-status-details/);
  assert.match(desktop, /data-sync-message/);
  assert.match(desktop, /aria-label="Retry now"/);
  assert.doesNotMatch(desktop, />Retry now</);
  // Owner 2026-12-08: the phone has no sync button. The dot on your
  // picture carries the state; the Active users sheet holds the words and Retry.
  assert.doesNotMatch(mobile, /mobile-pdf-tools__sync-details/);
  assert.match(mobile, /data-sync-dot=\{syncTone\}/);
  assert.match(mobile, /mobile-pdf-users-sheet__sync/);
  assert.match(mobile, /aria-label="Retry now"/);
  assert.doesNotMatch(mobile, />Retry now</);
});

test('fast successful sync stays visible for the minimum activity duration', () => {
  assert.equal(getSyncedDelayMs(1000, 1000), MIN_SYNC_ACTIVITY_VISIBLE_MS);
  assert.equal(getSyncedDelayMs(1000, 1300), MIN_SYNC_ACTIVITY_VISIBLE_MS - 300);
  assert.equal(getSyncedDelayMs(1000, 1900), 0);
  assert.equal(getSyncedDelayMs(null, 1000), 0);
});

test('shared-document transport health prevents a false green annotation status', () => {
  const annotationStatus = { stage: 'idle', healthy: true, error: null };
  assert.deepEqual(
    combineCollaborationSyncStatus({
      annotationStatus,
      transportState: 'offline',
      isSharedDocument: true,
    }),
    {
      stage: 'error',
      healthy: false,
      error: 'live collaboration is offline',
    },
  );
  assert.equal(
    combineCollaborationSyncStatus({
      annotationStatus,
      transportState: 'connecting',
      isSharedDocument: true,
    }).stage,
    'hydrating',
  );
  assert.equal(
    combineCollaborationSyncStatus({
      annotationStatus,
      transportState: 'offline',
      isSharedDocument: false,
    }),
    annotationStatus,
    'a private document keeps the independent durable-save status',
  );
  assert.deepEqual(
    combineCollaborationSyncStatus({
      annotationStatus,
      transportState: 'offline',
      isSharedDocument: null,
    }),
    {
      stage: 'hydrating',
      healthy: true,
      error: 'checking whether this document uses live collaboration',
    },
    'an unresolved sharing lookup stays yellow instead of showing a false red failure',
  );
});

test('a real annotation save error is never hidden by a connecting transport', () => {
  const annotationError = {
    stage: 'error',
    healthy: false,
    error: 'save failed',
  };
  assert.equal(
    combineCollaborationSyncStatus({
      annotationStatus: annotationError,
      transportState: 'connecting',
      isSharedDocument: true,
    }),
    annotationError,
  );
});

test('shared-state lookup stays fail-safe and refreshes when sharing changes after open', () => {
  const provider = providerSource();
  assert.match(provider, /useState\(null\)/);
  assert.match(provider, /tables:\s*\['document_collaborators'\]/);
  assert.match(provider, /setInterval\(refreshSharedState,\s*30_000\)/);
  assert.match(provider, /isDocShared === true/);
  assert.match(appSource(), /isSharedDocument:\s*yjsIsDocShared/);
});

test('sync failures emit privacy-safe analytics categories without raw error text', () => {
  const src = appSource();
  assert.match(src, /survey_cloud_sync_status_changed/);
  assert.match(src, /queueDepthBucket/);
  assert.match(src, /sharedState/);
  assert.doesNotMatch(src, /survey_cloud_sync_status_changed[\s\S]{0,400}errorText,/);
});

// 2026-07-17: five tests pinning the retired useAnnotationCloudSync hook's
// internal status transitions and forceFlush ordering were deleted with the
// hook module (it was unmounted — pinned by
// tests/annotationInitialHydrationSource.test.mjs — so none of those
// transitions ever ran). The live status producer is useAnnotationDoc
// (stage: idle/hydrating/syncing/error + forceFlush), consumed through the
// view-model contract tested above and the Save wiring tested below.

test('normal app-state Save invokes cloudSyncForceFlush', () => {
  const src = appSource();
  const saveIndex = src.indexOf("actionType: 'app-state-save'");
  const flushIndex = src.indexOf('await cloudSyncForceFlush();', saveIndex);
  const completeIndex = src.indexOf('[PDFSaveExport] action complete', saveIndex);

  assert.ok(saveIndex > 0, 'expected app-state save action');
  assert.ok(flushIndex > saveIndex, 'expected normal Save to call cloudSyncForceFlush');
  assert.ok(completeIndex > flushIndex, 'expected save completion log after force flush');
});

test('losing the signal turns the sync light to Offline at once, not after a failed save', async () => {
  const offline = getSyncStatusViewModel({ stage: 'idle' }, 0, false, { offline: true });
  assert.equal(offline.state, 'offline');
  assert.equal(offline.label, 'Offline');
  assert.match(offline.detail, /saved on this device/);
  assert.equal(getSyncStatusViewModel({ stage: 'idle' }, 0, false, { offline: false }).state, 'synced');
  // A save error while offline says "Offline", not "Not saved".
  assert.equal(getSyncStatusViewModel({ stage: 'error', error: 'Failed to fetch' }, 0, false, { offline: true }).label, 'Offline');
  assert.equal(getSyncStatusViewModel({ stage: 'error', error: 'Failed to fetch' }, 0, false, { offline: false }).label, 'Not saved');
  assert.equal(getSyncStatusViewModel({ stage: 'error' }, 2, false, { offline: true }).label, 'Offline · 2 saved locally');
  // With a connection and a server that says no, the marks wait here: that is not offline (KAL-1018).
  assert.equal(getSyncStatusViewModel({ stage: 'error', error: 'Internal Server Error' }, 2, false, { offline: false }).label, 'Saved locally');
  assert.equal(getSyncStatusViewModel({ stage: 'error', error: 'Failed to fetch' }, 2, false, { offline: false }).label, 'Offline · 2 saved locally');
  assert.match(getCompactSyncStatusMessage({ stage: 'idle' }, 0, { offline: true }), /offline/i);
  // The offline copy and device-file labels are unchanged.
  assert.equal(getSyncStatusViewModel({ stage: 'offline-copy' }, 0, false, { offline: true }).label, 'Offline copy');
  // The tab's unsaved dot does not light up just because the signal dropped.
  const { isCloudSaveConfirmed } = await import('../src/utils/cloudSaveBaseline.js');
  const saved = isCloudSaveConfirmed({ isCloudDocument: true, cloudSyncEnabled: true, status: { stage: 'idle' } });
  assert.equal(saved, true);
  // Both the desktop chip and the phone pill follow the browser's online events.
  assert.match(syncChipSource(), /useBrowserOnline\(\)/);
  assert.match(mobileChromeSource(), /useBrowserOnline\(\)/);
});

test('an edit the server turned down reads "Not saved" with the reason, never "safe on this device"', () => {
  for (const reason of ['gone', 'locked', 'denied']) {
    const view = getSyncStatusViewModel({ stage: 'blocked', reason }, 0);
    assert.equal(view.state, 'offline');
    assert.equal(view.label, 'Not saved');
    assert.doesNotMatch(view.detail, /safe on this device/i);
    assert.match(view.detail, /not saved/i);
    assert.equal(getCompactSyncStatusMessage({ stage: 'blocked', reason }), view.detail);
  }
  assert.match(getSyncStatusViewModel({ stage: 'blocked', reason: 'gone' }).detail, /Archive/);
  assert.match(getSyncStatusViewModel({ stage: 'blocked', reason: 'locked' }).detail, /locked/);
  // A permission error no longer claims the change is safe.
  const denied = getSyncStatusViewModel({ stage: 'error', error: 'new row violates row-level security policy' }, 0, false, { offline: false });
  assert.doesNotMatch(denied.detail, /safe on this device/i);
  // The shared-document status passes the blocked stage through.
  assert.equal(combineCollaborationSyncStatus({ annotationStatus: { stage: 'blocked', reason: 'gone' }, transportState: 'connecting', isSharedDocument: true }).stage, 'blocked');
});

// 2026-11-14: a file only on this device is saved (amber, not red), has no
// cloud backup to retry, and the popup's sentence wraps instead of cutting off.
test('a file only on this device: amber dot, no retry, the whole sentence shows', () => {
  const view = getSyncStatusViewModel({ stage: 'device-only' });
  assert.equal(view.tone, 'warning');
  assert.equal(view.canRetry, false);
  assert.equal(getSyncStatusViewModel({ stage: 'blocked', reason: 'gone' }).canRetry, false);
  assert.notEqual(getSyncStatusViewModel({ stage: 'error', error: 'x' }).canRetry, false);
  const desktop = syncChipSource();
  assert.match(desktop, /const canRetry = typeof onRetry === 'function' && retryable;/);
  assert.match(desktop, /const dotColor = tone \? `var\(--\$\{tone\}\)` : dotColors\[state\];/);
  assert.doesNotMatch(desktop, /data-sync-message style=\{\{[^}]*nowrap/);
  const mobile = mobileChromeSource();
  assert.match(mobile, /cloudSyncOnRetry === 'function' && sync\.canRetry !== false/);
});


test('KAL-1052: marks a full device could not keep are never called saved on it', () => {
  for (const status of [
    { stage: 'error', healthy: false, error: 'offline', notOnDevice: 2 },
    { stage: 'offline-copy', healthy: true, notOnDevice: 2 },
    { stage: 'device-only', healthy: true, notOnDevice: 2 },
    { stage: 'pending', healthy: true, notOnDevice: 2 },
  ]) {
    const view = getSyncStatusViewModel(status, 2, false, { offline: true });
    assert.equal(view.label, 'Not saved · 2');
    for (const words of [view.detail, getCompactSyncStatusMessage(status, 2, { offline: true })]) {
      assert.match(words, /no room left\. Your last 2 changes are not saved on it\. Keep this document open/);
      assert.doesNotMatch(words, /safe|saved on this device/);
    }
    assert.equal(combineCollaborationSyncStatus({ annotationStatus: status, transportState: 'offline', isSharedDocument: true }), status);
  }
});

test('photos and recordings that wait on this device keep the dot off "Up to date" (KAL-1018)', () => {
  const waiting = { stage: 'idle', healthy: true, filesWaiting: 2 };
  assert.equal(getSyncStatusViewModel(waiting, 0, false, { offline: false }).label, 'Saved locally');
  assert.match(getSyncStatusViewModel(waiting, 0, false, { offline: false }).detail, /^2 files are saved on this device/);
  assert.equal(getSyncStatusViewModel(waiting, 0, false, { offline: true }).label, 'Offline');
  assert.equal(getSyncStatusViewModel({ ...waiting, filesWaiting: 0 }, 0, false, { offline: false }).label, 'Up to date');
});
