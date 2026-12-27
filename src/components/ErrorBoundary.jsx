/**
 * ErrorBoundary.jsx — top-level React error boundary with a fallback screen.
 *
 * Default-exports the ErrorBoundary class component: catches render errors in its
 * children via getDerivedStateFromError/componentDidCatch, logs a serialized error,
 * and renders a full-height fallback UI with "Reload Page" and "Try Again" actions
 * (the latter resets the boundary). Wraps the app so crashes show a recovery screen
 * instead of a blank page.
 */
import React from 'react';
import { COLORS, TYPOGRAPHY, BORDERS } from '../theme';
import Icon from '../Icons';
import { serializeErrorForLog, formatErrorForDisplay } from './errorBoundarySerialize';
import { recordReactCrash } from '../utils/crashLog';
import { copyTextToClipboard } from '../utils/clipboard.js';

/**
 * ErrorBoundary - Catches errors in child components and displays fallback UI
 */
class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      errorInfo: null,
      code: null,
      copied: false,
    };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true };
  }

  componentDidCatch(error, errorInfo) {
    console.error('ErrorBoundary caught an error:', serializeErrorForLog(error), errorInfo);
    // Kept on this device for Settings -> Crash reports.
    // Its id goes to the server with the report, so the code on screen finds it.
    let code = null;
    try { code = recordReactCrash(error, errorInfo?.componentStack)?.id || null; } catch { /* never throw from here */ }
    this.setState({
      error,
      errorInfo,
      code,
      copied: false,
    });
  }

  copyCode = async () => {
    const { ok } = await copyTextToClipboard(this.state.code, { surface: 'crash_code' });
    if (ok) this.setState({ copied: true });
  };

  handleReset = () => {
    this.setState({
      hasError: false,
      error: null,
      errorInfo: null,
    });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            minHeight: '100vh',
            background: COLORS.background.primary,
            padding: '40px 20px',
            fontFamily: TYPOGRAPHY.fontFamily.default,
          }}
        >
          <div
            style={{
              maxWidth: '600px',
              width: '100%',
              background: COLORS.background.secondary,
              borderRadius: BORDERS.radius.lg,
              padding: '32px',
              border: `1px solid ${COLORS.border.default}`,
            }}
          >
            {/* Error Icon */}
            <div
              style={{
                width: '64px',
                height: '64px',
                borderRadius: '50%',
                background: COLORS.status.dangerBgDark,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                margin: '0 auto 24px',
              }}
            >
              <Icon name="close" size={32} color={COLORS.status.dangerText} />
            </div>

            {/* Title */}
            <h1
              style={{
                margin: '0 0 12px 0',
                fontSize: TYPOGRAPHY.fontSize['3xl'],
                fontWeight: TYPOGRAPHY.fontWeight.semibold,
                color: COLORS.text.secondary,
                textAlign: 'center',
              }}
            >
              Survey ran into a problem
            </h1>

            {/* Description */}
            <p
              style={{
                margin: '0 0 24px 0',
                fontSize: TYPOGRAPHY.fontSize.md,
                color: COLORS.text.muted,
                textAlign: 'center',
                lineHeight: TYPOGRAPHY.lineHeight.normal,
              }}
            >
              This is our fault, not yours. Work you already saved is safe. Reload the
              page to carry on.
            </p>

            {this.state.code && (
              <p
                style={{
                  margin: '0 0 24px 0',
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '10px',
                  fontSize: TYPOGRAPHY.fontSize.base,
                  color: COLORS.text.muted,
                }}
              >
                <span>
                  If it keeps happening, send us this code:{' '}
                  <span data-crash-code="" style={{ fontFamily: TYPOGRAPHY.fontFamily.mono, color: COLORS.text.secondary, userSelect: 'all' }}>{this.state.code}</span>
                </span>
                <button type="button" className="hub-btn" style={{ minWidth: 96, justifyContent: 'center' }} onClick={this.copyCode}>
                  {this.state.copied ? 'Copied' : 'Copy code'}
                </button>
              </p>
            )}

            {/* Error Details (collapsible) */}
            {this.state.error && (
              <details
                style={{
                  marginBottom: '24px',
                  padding: '16px',
                  background: COLORS.background.dark,
                  borderRadius: BORDERS.radius.md,
                  border: `1px solid ${COLORS.border.default}`,
                }}
              >
                <summary
                  style={{
                    cursor: 'pointer',
                    fontSize: TYPOGRAPHY.fontSize.base,
                    color: COLORS.text.muted,
                    fontWeight: TYPOGRAPHY.fontWeight.medium,
                    marginBottom: '12px',
                    userSelect: 'none',
                  }}
                >
                  Error details
                </summary>
                <pre
                  style={{
                    margin: '12px 0 0 0',
                    padding: '12px',
                    background: COLORS.background.primary,
                    borderRadius: BORDERS.radius.sm,
                    fontSize: TYPOGRAPHY.fontSize.sm,
                    color: COLORS.status.error,
                    overflow: 'auto',
                    maxHeight: '200px',
                    fontFamily: TYPOGRAPHY.fontFamily.mono,
                    whiteSpace: 'pre-wrap',
                    wordWrap: 'break-word',
                  }}
                >
                  {formatErrorForDisplay(this.state.error)}
                  {this.state.errorInfo && `\n\n${this.state.errorInfo.componentStack}`}
                </pre>
              </details>
            )}

            {/* Actions */}
            <div
              style={{
                display: 'flex',
                gap: '12px',
                justifyContent: 'center',
              }}
            >
              <button
                onClick={() => window.location.reload()}
                style={{
                  padding: '10px 20px',
                  background: COLORS.accent.primary,
                  color: COLORS.text.primary,
                  border: 'none',
                  borderRadius: BORDERS.radius.md,
                  fontSize: TYPOGRAPHY.fontSize.md,
                  fontWeight: TYPOGRAPHY.fontWeight.medium,
                  cursor: 'pointer',
                  fontFamily: TYPOGRAPHY.fontFamily.default,
                  transition: 'background var(--state-time, 0.15s) var(--state-ease, ease)',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = COLORS.accent.primaryHover;
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = COLORS.accent.primary;
                }}
              >
                Reload page
              </button>
              <button
                onClick={this.handleReset}
                style={{
                  padding: '10px 20px',
                  background: COLORS.background.elevated,
                  color: COLORS.text.tertiary,
                  border: `1px solid ${COLORS.border.default}`,
                  borderRadius: BORDERS.radius.md,
                  fontSize: TYPOGRAPHY.fontSize.md,
                  fontWeight: TYPOGRAPHY.fontWeight.medium,
                  cursor: 'pointer',
                  fontFamily: TYPOGRAPHY.fontFamily.default,
                  transition: 'var(--state-all, all 0.15s ease)',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = COLORS.border.light;
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = COLORS.background.elevated;
                }}
              >
                Try again
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
