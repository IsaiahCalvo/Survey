/**
 * UnsupportedAnnotationsNotice.jsx — bottom-right toast telling the user that
 * some annotations in the opened PDF aren't displayed (but stay in the file).
 *
 * UX (owner-approved 2026-07-17): non-blocking, dismissible, shown once per
 * document open (PDFViewer resets + re-arms it on every document load). The
 * message names what we can in plain English ("2 stamps and 1 sound clip …
 * aren't displayed. They're not deleted — they stay in the file and will
 * still be included when you export.") and buckets anything unnameable as
 * "annotations of a type we don't recognize" — never raw PDF subtype jargon.
 * Redaction marks get a stronger warning because their covered text remains
 * readable. The notice stays until the user dismisses it.
 *
 * Default export UnsupportedAnnotationsNotice takes `unsupportedCounts`
 * ({ Stamp: 2, ... } from the importer) and `onDismiss`.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { formatUnsupportedAnnotationNotice } from '../utils/unsupportedAnnotationNotice';
import { DESKTOP_RIGHT_RAIL_WIDTH } from '../utils/floatingUiGeometry.js';
import BodyPortal from './BodyPortal.js';
import Icon from '../Icons';
import usePhoneLayout from '../hooks/usePhoneLayout.js';
import { useTooltip } from './Tooltip';

const COLLAPSED_DISMISS_MS = 3000;
const EXPANDED_DISMISS_MS = 5000;
const EXIT_ANIMATION_MS = 300;
const DESKTOP_RAIL_GAP = 20;

const UnsupportedAnnotationsNotice = ({ unsupportedCounts, onDismiss }) => {
  const tip = useTooltip();
  const [isVisible, setIsVisible] = useState(true);
  const [isExiting, setIsExiting] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const isMobile = usePhoneLayout();
  const dismissCompletionRef = useRef(null);
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;
  const noticeIdentity = Object.entries(unsupportedCounts || {})
    .filter(([, count]) => Number(count) > 0)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([type, count]) => `${type}:${count}`)
    .join('|');
  const hasRedactions = Number(unsupportedCounts?.Redact) > 0;

  const clearDismissCompletion = useCallback(() => {
    if (dismissCompletionRef.current !== null) {
      clearTimeout(dismissCompletionRef.current);
      dismissCompletionRef.current = null;
    }
  }, []);

  const handleDismiss = useCallback(() => {
    clearDismissCompletion();
    setIsExiting(true);
    dismissCompletionRef.current = setTimeout(() => {
      dismissCompletionRef.current = null;
      setIsVisible(false);
      onDismissRef.current?.();
    }, EXIT_ANIMATION_MS);
  }, [clearDismissCompletion]);


  useEffect(() => () => clearDismissCompletion(), [clearDismissCompletion]);

  useEffect(() => {
    clearDismissCompletion();
    setIsVisible(true);
    setIsExiting(false);
    setIsExpanded(false);
  }, [clearDismissCompletion, noticeIdentity]);

  useEffect(() => {
    if (!isVisible || isExiting || hasRedactions) return undefined;
    const dismissAfter = isMobile && !isExpanded
      ? COLLAPSED_DISMISS_MS
      : EXPANDED_DISMISS_MS;
    const timer = setTimeout(handleDismiss, dismissAfter);
    return () => clearTimeout(timer);
  }, [handleDismiss, hasRedactions, isExpanded, isExiting, isMobile, isVisible, noticeIdentity]);

  const message = formatUnsupportedAnnotationNotice(unsupportedCounts);
  if (!isVisible || !message) {
    return null;
  }

  const notice = (
    <div
      // #1945 / #1946: styles.css moves it clear of an open Survey panel on
      // desktop and hides it under an open phone sheet (it comes back when the
      // sheet closes).
      className="unsupported-annotations-notice"
      role={isMobile ? 'button' : undefined}
      tabIndex={isMobile ? 0 : undefined}
      aria-expanded={isMobile ? isExpanded : undefined}
      aria-label={isMobile
        ? `Unsupported annotation. ${isExpanded ? 'Hide' : 'Show'} details`
        : undefined}
      onClick={() => { if (isMobile) setIsExpanded((expanded) => !expanded); }}
      onKeyDown={(event) => {
        if (!isMobile || (event.key !== 'Enter' && event.key !== ' ')) return;
        event.preventDefault();
        setIsExpanded((expanded) => !expanded);
      }}
      style={{
        position: 'fixed',
        bottom: isMobile ? 'calc(var(--mobile-viewer-dock-height, 72px) + 12px)' : 20,
        right: isMobile ? 12 : DESKTOP_RIGHT_RAIL_WIDTH + DESKTOP_RAIL_GAP,
        width: isMobile && isExpanded ? 'calc(100vw - 116px)' : 'auto',
        maxWidth: isMobile ? (isExpanded ? 340 : 248) : 400,
        backgroundColor: 'var(--surface-1)',
        border: '1px solid var(--border)',
        borderRadius: 8,
        padding: isMobile ? '10px 12px' : '12px 16px',
        boxShadow: '0 4px 20px rgba(0, 0, 0, 0.4)',
        zIndex: 10000,
        display: 'flex',
        alignItems: isMobile && !isExpanded ? 'center' : 'flex-start',
        gap: isMobile ? 9 : 12,
        opacity: isExiting ? 0 : 1,
        transform: isExiting ? 'translateY(10px)' : 'translateY(0)',
        transition: 'opacity 0.3s ease, transform 0.3s ease, translate var(--motion-panel, 200ms) cubic-bezier(0.33, 1, 0.68, 1)',
        cursor: isMobile ? 'pointer' : 'default',
        fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Helvetica Neue", "Segoe UI", Roboto, Ubuntu, "Noto Sans", Arial, sans-serif',
      }}
    >
      {/* Circled information mark: explanatory notice, not visibility toggle. */}
      <div
        aria-label="Information"
        style={{
          flexShrink: 0,
          width: 20,
          height: 20,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Icon name="infoCircle" size={20} color="var(--accent)" />
      </div>

      {/* Message */}
      <div style={{ flex: 1 }}>
        <div
          style={{
            fontSize: 13,
            fontWeight: 500,
            color: 'var(--text-2)',
            marginBottom: !isMobile || isExpanded ? 4 : 0,
            whiteSpace: isMobile && !isExpanded ? 'nowrap' : 'normal',
          }}
        >
          {hasRedactions
            ? 'Redactions are not applied'
            : (isMobile ? 'Unsupported annotation' : 'Some annotations aren’t displayed')}
        </div>
        {(!isMobile || isExpanded) && (
          <div
            style={{
              fontSize: 12,
              color: 'var(--text-3)',
              lineHeight: 1.4,
            }}
          >
            {message}
          </div>
        )}
      </div>

      {/* Dismiss button */}
      <button
        onClick={(event) => { event.stopPropagation(); handleDismiss(); }}
        style={{
          flexShrink: 0,
          background: 'none',
          border: 'none',
          padding: 4,
          cursor: 'pointer',
          color: 'var(--text-disabled)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
        {...tip('Dismiss', 'below')}
        aria-label="Dismiss"
      >
        <Icon name="close" size={16} />
      </button>
    </div>
  );

  return <BodyPortal>{notice}</BodyPortal>;
};

export default UnsupportedAnnotationsNotice;
