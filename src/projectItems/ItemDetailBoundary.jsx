/* Contained lazy-chunk and render error boundaries for ProjectItemsPanel
   (#1871). Ensures a stale post-deploy chunk (e.g. ItemPhotosLazy) or an
   unexpected render error inside ItemDetail stays contained inside the item
   detail pane/sheet with Try again + Reload recovery instead of crashing the
   entire app to the top-level "Oops! Something went wrong" screen. */
import React, { createElement, lazy, useEffect, useState } from 'react';
import { Icon } from '../home/HubShell';
import { useTooltip } from '../components/Tooltip';
import { formatErrorForDisplay, serializeErrorForLog } from '../components/errorBoundarySerialize';
import { recordReactCrash } from '../utils/crashLog';
import { resolveSafeLazyExport } from './itemDetailSafetyLogic.js';

function reloadPage() {
  try {
    window.location.reload();
  } catch {
    /* ignore in non-browser environments */
  }
}

function CloseDetailButton({ onClose }) {
  const tip = useTooltip();
  if (!onClose) return null;
  return (
    <button
      type="button"
      className="hub-icon-btn"
      aria-label="Close details"
      {...tip('Close')}
      onClick={onClose}
    >
      <Icon name="close" size={14} />
    </button>
  );
}

function SectionFallback({ label = 'This section', testAttr = 'data-item-section-fallback', onRetry }) {
  const attr = testAttr ? { [testAttr]: 'true' } : {};
  return (
    <div role="status" className="item-section-fallback" {...attr}>
      <div className="item-section-fallback__msg">
        {label} couldn&apos;t load. The app may have updated while this tab was open.
      </div>
      <div className="item-section-fallback__actions">
        {onRetry && (
          <button type="button" className="btn" onClick={onRetry}>
            Try again
          </button>
        )}
        <button type="button" className="btn primary" onClick={reloadPage}>
          Reload page
        </button>
      </div>
    </div>
  );
}

/**
 * Retryable, undefined-safe React.lazy wrapper for named or default exports.
 *
 * Unlike bare `React.lazy(() => import(...).then((m) => ({ default: m.Foo })))`:
 * - Guards rejected fetches AND `undefined`/missing exports (e.g. post-deploy
 *   `vite:preloadError` resolving to `undefined`).
 * - Renders an inline fallback with Try again + Reload instead of crashing the
 *   whole app.
 * - Never pins a failed import forever: clicking Try again or remounting after
 *   closing and reopening the item starts a fresh dynamic import attempt.
 */
export function createSafeLazyExport(
  loader,
  { pick = (m) => m?.default, label = 'This section', testAttr = 'data-item-section-fallback' } = {},
) {
  const makeAttempt = () => {
    const entry = { failed: false, retry: null };
    entry.Lazy = lazy(async () => {
      const result = await resolveSafeLazyExport(loader, pick);
      if (result.ok) {
        return { default: result.component };
      }
      entry.failed = true;
      console.warn(`[ProjectItems] ${label} lazy chunk failed:`, serializeErrorForLog(result.error));
      return {
        default: function SafeLazyFallback() {
          return (
            <SectionFallback
              label={label}
              testAttr={testAttr}
              onRetry={() => entry.retry?.()}
            />
          );
        },
      };
    });
    return entry;
  };

  let current = makeAttempt();

  return function SafeLazyExport(props) {
    const [entry, setEntry] = useState(() => current);
    useEffect(() => {
      entry.retry = () => {
        if (current === entry) current = makeAttempt();
        setEntry(current);
      };
      return () => {
        entry.retry = null;
        if (entry.failed && current === entry) current = makeAttempt();
      };
    }, [entry]);
    return createElement(entry.Lazy, props);
  };
}

/**
 * Local boundary for optional sub-sections inside ItemDetail (such as Photos)
 * so a failure in one sub-section never prevents the issue itself from opening.
 */
export class ItemSectionErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, lastResetKey: props.resetKey };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  static getDerivedStateFromProps(nextProps, prevState) {
    if (nextProps.resetKey !== prevState.lastResetKey) {
      return { hasError: false, lastResetKey: nextProps.resetKey };
    }
    return null;
  }

  componentDidCatch(error, errorInfo) {
    console.warn(`[ProjectItems] ${this.props.label || 'Section'} error contained:`, serializeErrorForLog(error), errorInfo);
    try { recordReactCrash(error, errorInfo?.componentStack); } catch { /* never throw from boundary */ }
  }

  handleRetry = () => {
    this.setState({ hasError: false });
  };

  render() {
    if (this.state.hasError) {
      return (
        <SectionFallback
          label={this.props.label || 'This section'}
          testAttr={this.props.testAttr || 'data-item-section-fallback'}
          onRetry={this.handleRetry}
        />
      );
    }
    return this.props.children;
  }
}

/**
 * Local boundary for ItemDetail itself. Even if an unexpected runtime error
 * occurs while rendering an issue or task, only the detail pane/sheet shows a
 * recovery card — the project list and Issues table remain usable.
 */
export class ItemDetailErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      errorInfo: null,
      lastResetKey: props.resetKey,
    };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  static getDerivedStateFromProps(nextProps, prevState) {
    if (nextProps.resetKey !== prevState.lastResetKey) {
      return { hasError: false, error: null, errorInfo: null, lastResetKey: nextProps.resetKey };
    }
    return null;
  }

  componentDidCatch(error, errorInfo) {
    console.error('ItemDetailErrorBoundary caught an error:', serializeErrorForLog(error), errorInfo);
    try { recordReactCrash(error, errorInfo?.componentStack); } catch { /* never throw from boundary */ }
    this.setState({ error, errorInfo });
  }

  handleRetry = () => {
    this.setState({ hasError: false, error: null, errorInfo: null });
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }
    const { itemCode = 'this item', phone = false, onClose } = this.props;
    return (
      <div
        className={`item-detail${phone ? ' is-sheet' : ''}`}
        data-item-detail-error="true"
        role={phone ? 'dialog' : 'region'}
        aria-modal={phone || undefined}
        aria-label={`${itemCode} error`}
      >
        <div className="item-detail__head">
          <span className="item-code">{itemCode}</span>
          <span style={{ flex: 1 }} />
          <CloseDetailButton onClose={onClose} />
        </div>
        <div className="item-detail__body item-detail-error">
          <h3 className="item-detail-error__title">Couldn&apos;t open {itemCode}</h3>
          <p className="item-detail-error__copy">
            Something went wrong while opening this item. Try again or reload the page.
          </p>
          {this.state.error && (
            <details className="item-detail-error__details">
              <summary>Error details</summary>
              <pre>
                {formatErrorForDisplay(this.state.error)}
                {this.state.errorInfo?.componentStack ? `\n\n${this.state.errorInfo.componentStack}` : ''}
              </pre>
            </details>
          )}
          <div className="item-detail-error__actions">
            <button type="button" className="btn primary" onClick={this.handleRetry}>
              Try again
            </button>
            <button type="button" className="btn" onClick={reloadPage}>
              Reload page
            </button>
            {onClose && (
              <button type="button" className="btn ghost" onClick={onClose}>
                Close
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
}
