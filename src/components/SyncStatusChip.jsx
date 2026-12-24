/**
 * SyncStatusChip.jsx — cloud-sync status pill (green "Up to date" / orange
 * "Syncing…" / red "Offline · N saved locally").
 *
 * Default export SyncStatusChip derives its visual state via
 * getSyncStatusViewModel(status, queueSize, manualSyncing); renders either
 * CompactSyncStatusChip (icon-only, collapsed sidebar rail) or
 * ExpandedSyncStatusChip. Clicking runs onRetry with exponential-backoff
 * attempts and dispatches a `crdt:manual-retry-failed` window event on
 * exhaustion. Returns null when `enabled` is false (local-only/free tier).
 */
import { useEffect, useMemo, useState, useRef } from 'react';
import { getCompactSyncStatusMessage, getSyncStatusViewModel } from '../utils/syncStatusViewModel.js';
import Spinner from './Spinner';
import Icon from '../Icons';
import DismissBarrier from './DismissBarrier';
import { useTooltip } from './Tooltip';
import useBrowserOnline from '../hooks/useBrowserOnline.js';

/**
 * Cloud sync status indicator.
 *
 * UX: a small pill that reads at-a-glance whether the document is in sync.
 *   - Solid green dot · "Up to date" — everyone sees the latest, nothing pending.
 *   - Orange spinner · "Syncing…"     — saving local changes or pulling new ones.
 *   - Red dot · "Offline · N saved locally" — connection lost; changes queued.
 *
 * Compact mode (used by the collapsed sidebar rail): icon-only with a
 * right-side hover tooltip that matches the rail's existing tab tooltips.
 *
 * Hidden entirely when `enabled` is false (e.g. user is on the free tier and
 * cloud sync is gated). The local-only fallback path makes a chip meaningless
 * since there is nothing to sync.
 */
// `row` (owner 2026-09-23): the expanded desktop sidebar footer is one row,
// with this pill on its right end. The pill is 24px tall to match the faces
// and the history button, a long label shortens ("Offline · 3 saved locally"
// reads "Offline · 3"), the full label stays in the tooltip, and the details
// card opens upward, lined up with the pill's right edge so it stays on screen.
// `badge` (owner 2026-12-08: "get rid of the sync status ... it can live in
// the bottom right-hand corner of the glyph"): no chip of its own. The dot
// sits on your own picture in the rail foot, where your presence dot was
// (PresenceAvatars `ownBadge`), still a button named by its state, so a click
// syncs now or opens the details. `badgeSide` says where the details open:
// 'right' beside the collapsed rail, 'up' above the one-row footer.
// `listRow`: the same state as one row of the people list, for a touch
// screen, where the dot on your picture is no target of its own (a finger
// meant for your face landed on it): the words, the sentence while it is not
// up to date, and Retry now, as the phone's Active users sheet shows them.
export default function SyncStatusChip({ status, queueSize = 0, enabled = true, compact = false, onRetry = null, row = false, badge = false, badgeSide = 'right', listRow = false }) {
  // UX: when the user manually clicks the chip, force the chip into the orange
  // syncing-spinner state for ~1.2s so they get visible feedback that the click
  // landed — even when the underlying sync resolves instantly or fails silently
  // (e.g. test seam short-circuit). Without this the chip looks broken on click.
  // Feedback 2026-04-29 from UAT log inspection.
  const [manualSyncing, setManualSyncing] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const tip = useTooltip();
  const manualRun = useRef(null);
  useEffect(() => {
    if (!enabled) setManualSyncing(false);
    return () => manualRun.current?.abort();
  }, [enabled]);
  const rootRef = useRef(null);
  const dismissInsideRefs = useMemo(() => [rootRef], []);
  const offline = !useBrowserOnline();

  if (!enabled) return null;
  const { state, label, detail, retryLabel, tone, canRetry: retryable = true } = getSyncStatusViewModel(status, queueSize, manualSyncing, { offline });
  const compactMessage = getCompactSyncStatusMessage(status, queueSize, { offline });

// UX 2026-09-17 (revision-2 palette, owner amendment b): the sync status DOT
// keeps green / yellow / red. Everything else green in the chrome went gold,
// but a person has to tell "saved" from "broken" at a glance and gold already
// means "selected". These are the palette's --success / --warning / --danger.
//
// The status colour paints the dot (and, while syncing, the spinner that
// stands in for it) and NOTHING else. tokens.css is explicit that --success
// "appears on status dots and NOTHING else: never a button, never a border,
// never text", and it is the right call on contrast as well: the words
// "Up to date" in #548c71 on the chip's own plate measured 4.02:1, under the
// 4.50:1 WCAG AA wants at 12px. The label reads in --text-2 (9.3:1) in every
// state, so "Up to date", "Saving…" and "Offline" are all equally legible and
// the dot beside them carries the meaning.
  const dotColors = {
    synced:  'var(--success)',
    syncing: 'var(--warning)',
    offline: 'var(--danger)'
  };
  const dotColor = tone ? `var(--${tone})` : dotColors[state];

  // UX: chip is always clickable when a retry handler is provided, regardless of
  // state. Even when "Up to date", a user typing rapidly may want to manually
  // confirm a flush rather than wait for the auto-debounce.
  // Not where nothing can be retried (a file only on this device, an edit
  // the server turned down).
  const canRetry = typeof onRetry === 'function' && retryable;
  const accessibleLabel = `${String(label).replace(/(\.\.\.|…)$/, '')}. ${detail} ${retryLabel}`.trim();

  // UX: retry for up to ~6 seconds with exponential backoff (immediate, +1s, +2s,
  // +3s = max 4 attempts). Spinner stays orange the whole time. On success the
  // spinner stays visible for at least 1.2s from the last click. On final
  // failure the spinner clears and the chip reflects whatever state the auto-saver
  // is in (typically red/offline). Each attempt logs its outcome so we can
  // diagnose why a sync is failing in production.
  const handleManualClick = async () => {
    if (!canRetry) return;
    // 2026-04-29 — user wants to be able to keep clicking; do NOT lock out new
    // clicks while a retry loop is in flight. Each click starts a fresh attempt
    // sequence. Retire the old timer so it cannot clear newer feedback.
    setManualSyncing(true);
    manualRun.current?.abort();
    const run = new AbortController();
    manualRun.current = run;
    const started = Date.now();
    const wait = (ms) => new Promise((resolve) => {
      const timer = setTimeout(finish, ms);
      function finish() {
        clearTimeout(timer);
        run.signal.removeEventListener('abort', finish);
        resolve();
      }
      run.signal.addEventListener('abort', finish, { once: true });
    });

    const delays = [0, 1000, 2000, 3000];
    let succeeded = false;
    for (let i = 0; i < delays.length; i++) {
      if (delays[i] > 0) {
        await wait(delays[i]);
        if (run.signal.aborted) return;
      }
      try {
        console.warn(`[SyncChip] manual retry attempt ${i + 1}/${delays.length}`);
        const result = onRetry();
        if (result && typeof result.then === 'function') {
          await result;
        }
        if (run.signal.aborted) return;
        console.warn(`[SyncChip] manual retry attempt ${i + 1} succeeded`);
        succeeded = true;
        break;
      } catch (err) {
        if (run.signal.aborted) return;
        console.warn(`[SyncChip] manual retry attempt ${i + 1} failed`, err?.message || err);
      }
    }
    if (!succeeded) {
      console.warn('[SyncChip] manual retry: all attempts failed; leaving chip in current state');
      // Surface the stuck-queue banner immediately on manual-retry exhaustion so
      // the user knows their data is still unsaved without waiting the 30s
      // queuedAt threshold. YDocProvider listens for this event.
      try {
        if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
          window.dispatchEvent(new CustomEvent('crdt:manual-retry-failed'));
        }
      } catch {
        /* swallow */
      }
    }
    // A fast flush may resolve before React paints even one frame.
    const remaining = 1200 - (Date.now() - started);
    if (succeeded && remaining > 0) await wait(remaining);
    if (!run.signal.aborted) {
      manualRun.current = null;
      setManualSyncing(false);
    }
  };

  // SUITE-RULES "Save status": a press on the dot opens the details in every
  // state, "Up to date" too (KAL-999). The wide chip still syncs when green.
  const showsDetails = badge || state !== 'synced';

  const handlePrimaryAction = () => {
    if (!badge && (state === 'synced' || manualSyncing)) {
      setDetailsOpen(false);
      void handleManualClick();
      return;
    }
    setDetailsOpen((open) => !open);
  };

  if (listRow) {
    return (
      <div
        data-presence-sync-row={state}
        role="status"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          minHeight: 'var(--menu-item-h, 28px)',
          padding: '2px 12px 6px',
          fontSize: '12px',
          color: 'var(--text-1)',
        }}
      >
        {/* As wide as the faces below, so the dot sits in their column. */}
        <span aria-hidden="true" style={{ width: '20px', flex: '0 0 20px', display: 'grid', placeItems: 'center' }}>
          {state === 'syncing'
            ? <Spinner size={12} color={dotColor} />
            : <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: dotColor }} />}
        </span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: 'block' }}>{label}</span>
          {state !== 'synced' && compactMessage && (
            <span style={{ display: 'block', fontSize: '11px', color: 'var(--text-3)', whiteSpace: 'normal' }}>{compactMessage}</span>
          )}
        </span>
        {canRetry && state !== 'synced' && (
          <button
            type="button"
            aria-label="Retry now"
            {...tip('Retry now', 'above')}
            onClick={() => { void handleManualClick(); }}
            style={{
              width: '32px',
              height: '32px',
              flex: '0 0 32px',
              display: 'grid',
              placeItems: 'center',
              border: 0,
              borderRadius: '50%',
              background: 'transparent',
              color: 'var(--text-2)',
              padding: 0,
              cursor: 'pointer',
            }}
          >
            <Icon name="retry" size={17} color="currentColor" />
          </button>
        )}
      </div>
    );
  }

  return (
    <div ref={rootRef} style={{ position: 'relative', display: 'inline-flex', ...(row ? { minWidth: 0, maxWidth: '100%' } : null) }}>
      <DismissBarrier
        active={detailsOpen}
        insideRefs={dismissInsideRefs}
        onDismiss={() => setDetailsOpen(false)}
      />
      {badge
        ? <BadgeSyncStatusDot state={state} label={label} accessibleLabel={accessibleLabel} dotColor={dotColor} detailsOpen={detailsOpen} onActivate={handlePrimaryAction} tipSide={badgeSide === 'up' ? 'above' : 'right'} />
        : compact
        ? <CompactSyncStatusChip state={state} label={label} accessibleLabel={accessibleLabel} dotColor={dotColor} detailsOpen={detailsOpen} onActivate={handlePrimaryAction} />
        : <ExpandedSyncStatusChip state={state} label={label} accessibleLabel={accessibleLabel} dotColor={dotColor} detailsOpen={detailsOpen} onActivate={handlePrimaryAction} row={row} />}
      {detailsOpen && showsDetails && (
        <div
          id="sync-status-details"
          className="sync-status-details"
          role="dialog"
          aria-label="Sync status details"
          style={{
            position: 'absolute',
            left: badge ? (badgeSide === 'up' ? '-14px' : '28px') : compact ? '36px' : row ? undefined : '50%',
            right: row && !badge ? 0 : undefined,
            bottom: badge ? (badgeSide === 'up' ? 'calc(100% + 12px)' : '-8px') : compact ? '-12px' : 'calc(100% + 8px)',
            transform: compact || row || badge ? undefined : 'translateX(-50%)',
            width: 'min(320px, calc(100vw - 32px))',
            padding: '7px 8px 7px 10px',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--border)',
            background: 'var(--surface-1)',
            color: 'var(--text-1)',
            boxShadow: 'var(--shadow-popover)',
            zIndex: 3000,
            fontSize: '12px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          {/* Wraps: a cut-off sentence ("…save it to yo…") said nothing. */}
          <span data-sync-message style={{ minWidth: 0, flex: 1, lineHeight: 1.3 }}>{compactMessage}</span>
          {canRetry && (
            <button
              type="button"
              aria-label="Retry now"
              {...tip('Retry now', 'above')}
              onClick={() => {
                setDetailsOpen(false);
                void handleManualClick();
              }}
              style={{
                width: '28px',
                height: '28px',
                flex: '0 0 28px',
                display: 'grid',
                placeItems: 'center',
                border: 0,
                borderRadius: '50%',
                background: 'transparent',
                /* UX: a button glyph is chrome, not a status dot, so it reads
                   in --text-2 like the message beside it. tokens.css forbids
                   the status greens/ambers on a button outright. */
                color: 'var(--text-2)',
                padding: 0,
                cursor: 'pointer',
              }}
            >
              <Icon name="retry" size={17} color="currentColor" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function BadgeSyncStatusDot({ state, label, accessibleLabel, dotColor, detailsOpen, onActivate, tipSide }) {
  const tip = useTooltip();
  return (
    <div
      role="button"
      data-sync-status-chip=""
      data-sync-badge={state}
      aria-live="polite"
      aria-label={accessibleLabel}
      aria-expanded={detailsOpen}
      aria-controls={detailsOpen ? 'sync-status-details' : undefined}
      tabIndex={0}
      onClick={onActivate}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onActivate(); } }}
      {...(detailsOpen ? {} : tip(label, tipSide))}
      style={{
        // A 14px target round an 8px dot with the face's 2px ring: as big as
        // it can be without covering the face's centre, where a click opens
        // the people list (PresenceAvatars OWN_BADGE_BOX).
        width: '14px',
        height: '14px',
        display: 'grid',
        placeItems: 'center',
        borderRadius: '50%',
        cursor: 'pointer',
      }}
    >
      <span aria-hidden="true" style={{
        width: '8px',
        height: '8px',
        boxSizing: 'content-box',
        borderRadius: '50%',
        border: '2px solid var(--surface-1)',
        background: dotColor,
        transition: 'background-color var(--motion-state, 150ms) var(--ease-out, ease-out)',
      }} />
    </div>
  );
}

function CompactSyncStatusChip({ state, label, accessibleLabel, dotColor, detailsOpen, onActivate }) {
  const tip = useTooltip();
  return (
    <div
      role="button"
      data-sync-status-chip=""
      // Owner 2026-10-02: a chrome icon - it hovers and presses like every
      // rail icon (src/styles/states.css section 5), never with a plate. The
      // class (not data-glyph-only) marks it.
      className="chrome-icon-btn"
      aria-live="polite"
      aria-label={accessibleLabel}
      aria-expanded={detailsOpen}
      aria-controls={detailsOpen ? 'sync-status-details' : undefined}
      tabIndex={0}
      onClick={onActivate}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onActivate(); } }}
      // The shared tooltip; its details panel is open, the hint would only
      // repeat it.
      {...(detailsOpen ? {} : tip(label, 'right'))}
      style={{
        position: 'relative',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: '28px',
        height: '28px',
        /* UX: the container inherits neutral ink; only the dot (or the spinner
           standing in for it) carries the status colour. */
        color: 'var(--text-2)',
        cursor: 'pointer'
      }}
    >
      {state === 'syncing' ? (
        <Spinner size={14} color={dotColor} />
      ) : (
        <span aria-hidden="true" style={{
          width: '10px',
          height: '10px',
          borderRadius: '50%',
          background: dotColor
        }} />
      )}
    </div>
  );
}

const shortRowLabel = (label) => {
  const offline = /^Offline · (\d+)/.exec(label || '');
  if (offline) return `Offline · ${offline[1]}`;
  if (label === 'Syncing now...') return 'Syncing...';
  return label;
};

function ExpandedSyncStatusChip({ state, label, accessibleLabel, dotColor, detailsOpen, onActivate, row = false }) {
  const tip = useTooltip();
  return (
    <div
      role="button"
      data-sync-status-chip=""
      aria-live="polite"
      aria-label={accessibleLabel}
      aria-expanded={detailsOpen}
      aria-controls={detailsOpen ? 'sync-status-details' : undefined}
      tabIndex={0}
      onClick={onActivate}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onActivate(); } }}
      {...tip(label, 'above')}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: row ? '6px' : '8px',
        padding: row ? '0 9px' : '5px 10px',
        ...(row ? { height: '24px', boxSizing: 'border-box', maxWidth: '100%', minWidth: 0 } : null),
        borderRadius: '999px',
        /* UX: the chip is a raised pill on the sidebar footer, which paints
           --surface-1, so it takes the next surface step up rather than a
           white wash. Its edge is decoration — the fill step is what says
           "chip" — so the hairline is the subtle --border, not the
           identifying one. */
        background: 'var(--surface-2)',
        border: '1px solid var(--border)',
        /* UX: the LABEL is plain information, so it reads in --text-2 in every
           state; the dot next to it is what turns green / amber / red. */
        color: 'var(--text-2)',
        fontSize: row ? '11.5px' : '12px',
        fontWeight: 500,
        userSelect: 'none',
        whiteSpace: 'nowrap',
        cursor: 'pointer'
      }}
    >
      {state === 'syncing' ? (
        <Spinner size={12} color={dotColor} />
      ) : (
        <span aria-hidden="true" style={{
          width: '8px',
          height: '8px',
          borderRadius: '50%',
          background: dotColor
        }} />
      )}
      <span style={row ? { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' } : undefined}>{row ? shortRowLabel(label) : label}</span>
    </div>
  );
}
