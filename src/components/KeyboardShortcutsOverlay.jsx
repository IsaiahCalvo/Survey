/**
 * KeyboardShortcutsOverlay.jsx — self-toggling keyboard-shortcuts reference modal.
 *
 * Default-exports the KeyboardShortcutsOverlay component: holds its own open
 * state. Opens on "?" or Cmd/Ctrl+/ (only when focus is not in a text field —
 * typing a question mark into a text box, the Survey panel or search must stay
 * a question mark), on the OPEN_SHORTCUTS_EVENT window event (the viewer's
 * left-rail keyboard button, the Home account menu), and on the desktop app's
 * Help > Keyboard Shortcuts menu item. Escape, the X, the backdrop, "?" again
 * or Cmd/Ctrl+/ again close it. The rows come from src/utils/keyboardShortcuts.js,
 * which a test keeps in step with the real key handlers. Stops wheel/touch
 * events from reaching the PDF handler so the list scrolls natively. Renders
 * null when closed (after a 120 ms exit through MotionPresence).
 */
import React from 'react';
import { createPortal } from 'react-dom';
import { assignShortcut, canAssignShortcut, eventChord, installShortcutRemapping, resetShortcut, shortcutBinding } from '../utils/customKeyboardShortcuts.js';
import { COLORS, TYPOGRAPHY, BORDERS, SHADOWS } from '../theme';
import Icon from '../Icons';
import { useFocusTrap } from '../hooks/useFocusTrap';
import MotionPresence from './MotionPresence.jsx';
import './KeyboardShortcutsOverlay.css';
import { isTypingTarget } from '../utils/typingTarget.js';
import {
  OPEN_SHORTCUTS_EVENT,
  chordKeycaps,
  isShortcutsSheetKey,
  shortcutSectionsFor,
} from '../utils/keyboardShortcuts';

// Rows run on past the edge: the list fades there, so a half row reads as more
// to scroll to, not as a cut-off one.
const markMore = (list) => {
  if (!list) return;
  list.toggleAttribute('data-more-above', list.scrollTop > 1);
  list.toggleAttribute('data-more-below', list.scrollTop + list.clientHeight < list.scrollHeight - 1);
};

const KeyboardShortcutsOverlay = () => {
  const [isOpen, setIsOpen] = React.useState(false);
  const [editingChord, setEditingChord] = React.useState(null);
  const [bindingTick, setBindingTick] = React.useState(0);
  const [bindingError, setBindingError] = React.useState('');
  React.useEffect(() => installShortcutRemapping(), []);
  const modalContentRef = React.useRef(null);
  const isOpenRef = React.useRef(isOpen);
  isOpenRef.current = isOpen;

  // KAL-444: the sheet is mounted on Home AND in the viewer, so its key needs
  // the same "not while typing" guard the arrow-key nudge and the other
  // single-key shortcuts obey (isTypingTarget: inputs, text areas,
  // contentEditable editors, Fabric's hidden textarea, and menus and other
  // widgets that own their keys). Once the sheet is open the key always closes
  // it, even though focus is inside it.
  React.useEffect(() => {
    const onKeyDown = (event) => {
      if (editingChord) return;
      if (!isShortcutsSheetKey(event)) return;
      if (!isOpenRef.current && isTypingTarget(document.activeElement)) return;
      event.preventDefault();
      if (event.repeat) return;
      setIsOpen((prev) => !prev);
    };
    const open = () => setIsOpen(true);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener(OPEN_SHORTCUTS_EVENT, open);
    // Desktop app: Help > Keyboard Shortcuts.
    const unsubscribeMenu = typeof window.electronAPI?.onKeyboardShortcutsMenu === 'function'
      ? window.electronAPI.onKeyboardShortcutsMenu(open)
      : null;
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener(OPEN_SHORTCUTS_EVENT, open);
      if (typeof unsubscribeMenu === 'function') unsubscribeMenu();
    };
  }, [editingChord]);

  // Accessibility: Tab stays inside the overlay, Escape closes it (the trap
  // listens in the capture phase, so it has to own Escape), and focus returns to whatever was focused before '?'.
  const closeOverlay = React.useCallback(() => setIsOpen(false), []);
  // Done with a key field: focus stays in the window. Left on the page, the
  // next Escape dropped the picked mark behind it and the window stayed open.
  const leaveField = () => modalContentRef.current?.focus({ preventScroll: true });
  useFocusTrap(modalContentRef, isOpen, { avoidTextFields: true, onEscape: () => { if (editingChord) leaveField(); else closeOverlay(); } });

  // No floating hint pill — the overlay stays reachable via the '?' key, but
  // the bottom-right "Press ? for keyboard shortcuts" prompt is not shown.
  // Closed: MotionPresence plays the sheet's exit (motion.css), then nothing.
  // It stays in the same portal open or shut; a MotionPresence outside the
  // portal is a new one, with no last sheet to fade out.
  if (typeof document === 'undefined') return null;
  if (!isOpen) {
    return createPortal(<MotionPresence open={false} />, document.body);
  }

  const isMac = typeof navigator !== 'undefined' && /(Mac|iPhone|iPod|iPad)/i.test(`${navigator.platform || ''} ${navigator.userAgent || ''}`);
  // Keys only the desktop app's menu provides (Open, Export) are left off the
  // web sheet, where the browser keeps those keys for itself.
  const isDesktopApp = typeof window !== 'undefined' && Boolean(window.electronAPI);
  const shortcuts = shortcutSectionsFor({ isDesktopApp }).map((section) => ({
    category: section.title,
    items: section.items.map((item) => ({
      chords: item.chords,
      keyGroups: item.chords.map((chord) => chordKeycaps(shortcutBinding(chord), { isMac })),
      description: item.label,
    })),
  }));

  return createPortal(
    <MotionPresence open>
    <div
      data-keyboard-shortcuts-modal="true"
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        background: COLORS.background.overlay,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        // Keep the guest sample notice behind the modal and its close button.
        zIndex: 100001,
      }}
      onClick={() => setIsOpen(false)}
    >
      <div
        ref={modalContentRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        className="keyboard-shortcuts-sheet"
        style={{
          // The panel every dialog wears; it was one step raised, with bare
          // black or white words, and looked like no other dialog.
          background: COLORS.background.tertiary,
          color: 'var(--text-1)',
          borderRadius: BORDERS.radius.dialog,
          outline: 'none',
          display: 'flex',
          flexDirection: 'column',
          width: 'min(620px, calc(100vw - 32px))',
          boxSizing: 'border-box',
          maxHeight: '80vh',
          overflow: 'hidden',
          boxShadow: SHADOWS.xl,
          border: `1px solid ${COLORS.border.default}`,
        }}
        onClick={(e) => e.stopPropagation()}
        onWheel={(e) => {
          // Stop event from bubbling to PDF handler, but allow native smooth scrolling
          e.stopPropagation();
          // Don't preventDefault - let native browser scrolling work smoothly
          // The PDF handler already checks for modal and returns early, so this is safe
        }}
        onTouchMove={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            // The title and the X stay put; only the rows scroll.
            flex: 'none',
            padding: 'clamp(14px, 4vw, 24px) clamp(14px, 4vw, 24px) 16px',
          }}
        >
          <h2
            style={{
              margin: 0,
              fontSize: TYPOGRAPHY.fontSize['2xl'],
              fontWeight: 700,
              letterSpacing: '-0.03em',
              color: 'var(--text-1)',
              fontFamily: TYPOGRAPHY.fontFamily.default,
              userSelect: 'none',
            }}
          >
            Keyboard shortcuts
          </h2>
          {/* The one dialog x (DialogCard, Settings): 24px, no box, a 13px glyph. */}
          <button
            type="button"
            aria-label="Close keyboard shortcuts"
            className="hub-icon-btn"
            onClick={() => setIsOpen(false)}
          >
            <Icon name="close" size={13} />
          </button>
        </div>

        {/* Above the rows, not among them: the reason a key was refused shows
            wherever the list is scrolled to, and nothing moves to make room. */}
        <p
          role={bindingError ? 'alert' : undefined}
          style={{ flex: 'none', color: bindingError ? 'var(--danger-text)' : COLORS.text.muted, margin: 0, padding: '0 clamp(14px, 4vw, 24px) 16px', fontSize: '13px' }}
        >
          {bindingError || 'To change a shortcut, click it or press Enter on it, then press the new keys.'}
        </p>

        {/* Shortcuts List */}
        {/* KAL-444: the list grew from 6 honest-ish rows to every key the app
            answers to, so rows are compact enough to scan instead of scroll. */}
        <div
          data-shortcuts-scroll="true"
          ref={markMore}
          onScroll={(e) => markMore(e.currentTarget)}
          style={{
            flex: '1 1 auto',
            minHeight: 0,
            overflow: 'auto',
            padding: '0 clamp(14px, 4vw, 24px) clamp(14px, 4vw, 24px)',
            scrollBehavior: 'smooth',
            WebkitOverflowScrolling: 'touch',
          }}
        >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {shortcuts.map((section, idx) => (
            <div key={idx}>
              <h3
                style={{
                  margin: '0 0 10px 0',
                  fontWeight: TYPOGRAPHY.fontWeight.semibold,
                  color: COLORS.text.tertiary,
                  fontFamily: TYPOGRAPHY.fontFamily.default,
                  fontSize: TYPOGRAPHY.fontSize.sm,
                }}
              >
                {section.category}
              </h3>
              {/* 2026-11-10 polish: one list per section with hairlines
                  between rows, not a boxed card per row inside the dialog's
                  card (cards in cards read busy). */}
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                {section.items.map((item, itemIdx) => (
                  <div
                    key={itemIdx}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '12px',
                      minHeight: '40px',
                      padding: '4px 2px',
                      borderTop: itemIdx === 0 ? 'none' : `1px solid ${COLORS.border.default}`,
                    }}
                  >
                    <div
                      className="shortcut-row-label"
                      style={{
                        fontSize: TYPOGRAPHY.fontSize.md,
                        color: 'var(--text-2)',
                        fontFamily: TYPOGRAPHY.fontFamily.default,
                      }}
                    >
                      {item.description}
                    </div>
                    <div style={{ display: 'flex', gap: '4px', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                      {item.keyGroups.map((keys, groupIdx) => (
                        <React.Fragment key={groupIdx}>
                          {groupIdx > 0 && <span className="shortcut-key-or">or</span>}
                          {canAssignShortcut(item.chords[groupIdx]) ? (
                            <input
                              aria-label={`Shortcut for ${item.description}`}
                              className="shortcut-key-field"
                              readOnly
                              value={editingChord === item.chords[groupIdx] ? 'Press keys…' : item.keyGroups[groupIdx].join(' + ')}
                              // Sized to its keys where field-sizing is missing (Safari, iOS).
                              size={Math.max(3, (editingChord === item.chords[groupIdx] ? 'Press keys…' : item.keyGroups[groupIdx].join(' + ')).length)}
                              // A press or Enter starts the change. Tab only passes
                              // through: each row it reached asked for keys and
                              // then refused the next Tab in red (KAL-1052).
                              onClick={() => { setEditingChord(item.chords[groupIdx]); setBindingError(''); }}
                              onBlur={() => setEditingChord(null)}
                              onKeyDown={(event) => {
                                if (event.key === 'Tab') return;
                                if (editingChord !== item.chords[groupIdx]) {
                                  if (event.key !== 'Enter' && event.key !== ' ') return;
                                  event.preventDefault(); event.stopPropagation();
                                  if (!event.repeat) { setEditingChord(item.chords[groupIdx]); setBindingError(''); }
                                  return;
                                }
                                if (event.repeat) { event.preventDefault(); event.stopPropagation(); return; }
                                event.preventDefault(); event.stopPropagation();
                                if (event.key === 'Escape') { leaveField(); return; }
                                const chord = eventChord(event);
                                if (!chord) return;
                                const error = assignShortcut(item.chords[groupIdx], chord);
                                setBindingError(error || '');
                                if (!error) { setBindingTick(bindingTick + 1); leaveField(); }
                              }}
                             
                            />
                          ) : <kbd className="shortcut-key-fixed">{keys.join(' + ')}</kbd>}
                          {shortcutBinding(item.chords[groupIdx]) !== item.chords[groupIdx] && <button type="button" className="hub-btn hub-btn--tertiary" aria-label={`Reset shortcut for ${item.description}`} onClick={() => { setBindingError(resetShortcut(item.chords[groupIdx]) || ''); setBindingTick(bindingTick + 1); }}>Reset</button>}
                        </React.Fragment>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
        </div>
      </div>
    </div>
    </MotionPresence>,
    document.body
  );
};

export default KeyboardShortcutsOverlay;
