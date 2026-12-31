import { useEffect, useId, useRef, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import Icon from '../Icons';
import { useTooltip } from './Tooltip';
import MenuGlide from './MenuGlide.jsx';
import './AnnotationDropdown.css';
import { registerLightPopover } from './dismissRules.js';
import { useBackLayer } from '../utils/backNavigation.js';

/**
 * True when focus already sits on a real control outside the closing popover:
 * the press that closed it landed on (and focused) something else. Shared with
 * AnnotationSizeControl.
 */
export function focusMovedElsewhere(event) {
  if (typeof document === 'undefined') return false;
  const active = document.activeElement;
  if (!active || active === document.body || active === document.documentElement) return false;
  const content = event?.currentTarget;
  if (content && typeof content.contains === 'function' && content.contains(active)) return false;
  return true;
}

/**
 * Shared annotation-toolbar dropdown. Simple menus pass options/onSelect;
 * richer menus (counter series, alignment) can pass children while retaining
 * the same Radix positioning, surface, heading, and dismissal behavior.
 */
export default function AnnotationDropdown({
  open,
  onOpenChange,
  label,
  // The tooltip's words where the full name says more than a hint should.
  tipLabel = label,
  dialogLabel,
  value,
  triggerContent,
  triggerRef,
  triggerProps = {},
  options = [],
  onSelect,
  renderOption,
  children,
  footer = null,
  align = 'start',
  contentWidth,
  className = '',
  contentClassName = '',
  disabled = false,
  dataMarker,
  preserveFocus = false,
  outsideBoundarySelector,
  // PASS 7 (boards 8-15): a setting pill is a PREVIEW, a value and a chevron.
  // `preview` is the drawing on the left (a stroke sample, an arrowhead, a
  // line style); `width` is the pill's own width token so every pill of the
  // same kind measures the same across tools. A caller that passes neither
  // still gets the old single-slot trigger.
  preview,
  width,
  // w42 (2026-09-26): the narrow-window look — the pill keeps its drawing and
  // chevron and drops the word ("Solid" becomes just the line). Only a pill
  // with a preview can collapse; its aria-label and tooltip still name it.
  compact = false,
}) {
  const tip = useTooltip();
  const [focusedIndex, setFocusedIndex] = useState(0);
  const optionRefs = useRef([]);
  const hostRef = useRef(null);
  const contentRef = useRef(null);
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;
  const keepEditorFocusForCycleRef = useRef(false);
  const editorFocusElementRef = useRef(null);
  const selectedIndex = options.findIndex((option) => option.value === value);
  useBackLayer(Boolean(open), () => onOpenChange?.(false));

  useEffect(() => {
    if (!open || options.length === 0) return;
    setFocusedIndex(selectedIndex >= 0 ? selectedIndex : 0);
  }, [open, options.length, selectedIndex]);

  // A press on the page closes an open menu. Radix closes on a press it hears
  // on the document, and the page's own layers keep a press from getting
  // there, so a page click left the Pen type and Opacity menus open (Codex
  // wave 1 recheck). The picked mark's bar and the colour button keep their
  // presses too, so Opacity stayed open under the menu they opened (KAL-1053).
  // A press in this menu, or in one opened over it, is not outside.
  useEffect(() => {
    if (!open || typeof document === 'undefined') return undefined;
    const onPagePress = (event) => {
      const target = event.target;
      if (hostRef.current?.contains(target) || contentRef.current?.contains(target)) return;
      if (!target?.closest?.('[data-mobile-pdf-surface], .selection-quick-bar, [data-annotation-color-trigger]')) return;
      onOpenChange?.(false);
    };
    document.addEventListener('pointerdown', onPagePress, true);
    return () => document.removeEventListener('pointerdown', onPagePress, true);
  }, [open, onOpenChange]);

  // R2 (dismissRules.js): on the bare page that press only closes the menu, so
  // the armed tool draws nothing. Registered once per opening: a fresh entry
  // on every render would climb over a menu opened from this one. Radix keeps
  // Escape.
  useEffect(() => {
    if (!open) return undefined;
    return registerLightPopover({
      contains: (target) => Boolean(hostRef.current?.contains(target) || contentRef.current?.contains(target)),
      close: () => onOpenChangeRef.current?.(false),
      escape: false,
    });
  }, [open]);

  const moveFocus = (event, currentIndex) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onSelect?.(options[currentIndex]?.value);
      onOpenChange?.(false);
      return;
    }
    const lastIndex = options.length - 1;
    let nextIndex = currentIndex;
    if (event.key === 'ArrowDown') nextIndex = currentIndex === lastIndex ? 0 : currentIndex + 1;
    else if (event.key === 'ArrowUp') nextIndex = currentIndex === 0 ? lastIndex : currentIndex - 1;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = lastIndex;
    else return;
    event.preventDefault();
    setFocusedIndex(nextIndex);
    optionRefs.current[nextIndex]?.focus();
  };

  const markerProps = dataMarker ? { [dataMarker]: 'true' } : {};
  const shouldKeepEditorFocus = () => (
    preserveFocus
    && !document.activeElement?.closest?.('.annotation-dropdown, .annotation-dropdown__popover')
  );
  // w42 (2026-09-26, owner: popovers must never go under the rails): every
  // menu is portalled into the page's top layer. The text bar's font menus
  // (preserveFocus) used to stay inside the sub-bar so the text editor would
  // treat a press in them as a press on the formatting bar; they now carry the
  // bar's own opt-out marker (data-rich-text-toolbar) instead, so they keep
  // that behaviour and still open above the right rail.
  const renderContent = (content) => <Popover.Portal>{content}</Popover.Portal>;
  const isCompact = compact && !!preview;
  const labelTip = tip(tipLabel, 'below');
  // The name hides the pill's own words from a screen reader: the value is
  // read after it ("Pen type, Basic"), unless the name says it already.
  const valueId = useId();

  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <div ref={hostRef} className={`annotation-dropdown ${className}`.trim()} {...markerProps}>
        <Popover.Trigger asChild>
          <button
            ref={triggerRef}
            type="button"
            className={`chrome-pill annotation-dropdown__trigger${isCompact ? ' chrome-pill--compact' : ''}`}
            aria-label={label}
            aria-describedby={String(label ?? '').includes(': ') ? undefined : valueId}
            {...labelTip}
            disabled={disabled}
            {...triggerProps}
            style={width ? { '--chrome-pill-w': width, ...(triggerProps.style || {}) } : triggerProps.style}
            onMouseDown={(event) => {
              labelTip.onMouseDown?.(event);
              triggerProps.onMouseDown?.(event);
              if (preserveFocus) {
                keepEditorFocusForCycleRef.current = true;
                editorFocusElementRef.current = document.activeElement;
                event.preventDefault();
                event.stopPropagation();
              }
            }}
          >
            {preview ? <span className="chrome-pill__preview" aria-hidden="true">{preview}</span> : null}
            <span id={valueId} className="chrome-pill__label annotation-dropdown__trigger-content">
              {triggerContent ?? options.find((option) => option.value === value)?.label ?? value}
            </span>
            {/* Board 15: the pill's chevron is 9px — smaller than a tool glyph,
                because it only has to say "there is a list behind this". */}
            <span className="chrome-pill__chevron annotation-dropdown__chevron" aria-hidden="true">
              <Icon name="chevronDown" size={9} color="currentColor" />
            </span>
          </button>
        </Popover.Trigger>
      </div>
      {renderContent(
        <Popover.Content
          ref={contentRef}
          className={`annotation-dropdown__popover ${contentClassName}`.trim()}
          aria-label={dialogLabel}
          data-annotation-dropdown-popover="true"
          {...markerProps}
          {...(preserveFocus ? { 'data-rich-text-toolbar': 'true' } : {})}
          align={align}
          sideOffset={6}
          collisionPadding={8}
          style={contentWidth ? { '--annotation-dropdown-width': contentWidth } : undefined}
          onEscapeKeyDown={(event) => {
            // A field in the menu that owns its Escape (an inline rename:
            // Escape drops the edit) keeps the menu open.
            if (event.target?.closest?.('[data-own-escape]')) event.preventDefault();
          }}
          onOpenAutoFocus={(event) => {
            const keepEditorFocus = keepEditorFocusForCycleRef.current || shouldKeepEditorFocus();
            keepEditorFocusForCycleRef.current = keepEditorFocus;
            if (keepEditorFocus && !editorFocusElementRef.current) {
              editorFocusElementRef.current = document.activeElement;
            }
            if (keepEditorFocus) event.preventDefault();
          }}
          onCloseAutoFocus={(event) => {
            // Dismiss rules R1/R6 (owner 2026-09-23, src/components/dismissRules.js):
            // when this menu closed because the press went to another control
            // (another dropdown, the width pill), focus is already there. Handing
            // it back to this trigger would count as "focus outside" for the menu
            // that press just opened and close it again, so the second dropdown
            // never stayed open. Leave focus where the user put it.
            // (The text-editor focus cycle below keeps its own handling.)
            if (!keepEditorFocusForCycleRef.current && focusMovedElsewhere(event)) {
              editorFocusElementRef.current = null;
              event.preventDefault();
              return;
            }
            if (keepEditorFocusForCycleRef.current) {
              event.preventDefault();
              const editorElement = editorFocusElementRef.current;
              window.requestAnimationFrame(() => {
                window.requestAnimationFrame(() => {
                  const focusTarget = document.querySelector('[contenteditable="plaintext-only"]')
                    || (editorElement?.isConnected ? editorElement : null);
                  focusTarget?.focus?.({ preventScroll: true });
                });
              });
            }
            keepEditorFocusForCycleRef.current = false;
            editorFocusElementRef.current = null;
          }}
          onMouseDownCapture={(event) => {
            if (preserveFocus) {
              event.preventDefault();
              event.stopPropagation();
            }
          }}
          onPointerDownCapture={(event) => {
            if (preserveFocus) event.preventDefault();
          }}
          onPointerDownOutside={(event) => {
            if (outsideBoundarySelector && event.target?.closest?.(outsideBoundarySelector)) event.preventDefault();
          }}
          onFocusOutside={(event) => {
            if (outsideBoundarySelector && event.target?.closest?.(outsideBoundarySelector)) event.preventDefault();
          }}
        >
          {/* PASS 7 (board 15): a menu is rows and nothing else — no title row,
              no pointer arrow. The control it opens from already says what it
              is, and the chrome is 36px tall, so a second label was a second
              thing to read. The accessible name lives on the listbox. */}
          {children ?? (
            <div className="annotation-dropdown__options" role="listbox" aria-label={label}>
              <MenuGlide />
              {options.map((option, index) => {
                const active = option.value === value;
                return (
                  <button
                    key={option.value}
                    ref={(element) => { optionRefs.current[index] = element; }}
                    type="button"
                    role="option"
                    aria-selected={active}
                    tabIndex={focusedIndex === index ? 0 : -1}
                    className={active ? 'is-active' : ''}
                    style={{ '--menu-row': index, ...option.style }}
                    onPointerDown={(event) => {
                      if (preserveFocus) event.preventDefault();
                    }}
                    onMouseDown={(event) => {
                      if (preserveFocus) {
                        event.preventDefault();
                        event.stopPropagation();
                      }
                    }}
                    onFocus={() => setFocusedIndex(index)}
                    onKeyDown={(event) => moveFocus(event, index)}
                    onClick={() => {
                      if (preserveFocus && editorFocusElementRef.current?.isConnected) {
                        editorFocusElementRef.current.focus({ preventScroll: true });
                      }
                      onSelect?.(option.value);
                      onOpenChange?.(false);
                    }}
                  >
                    {renderOption ? renderOption(option, active) : option.label}
                  </button>
                );
              })}
            </div>
          )}
          {footer}
        </Popover.Content>
      )}
    </Popover.Root>
  );
}
