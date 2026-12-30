/* Survey Hub — small modals for Documents bulk actions.
   MoveCopyModal — pick a destination project; move the documents there or
   copy them there (copy leaves the originals in place), matching the
   Move/Copy feature from the original app.
   ConfirmModal — a simple confirm gate, used before deleting.

   Literal hex colors: these overlays render outside the `.survey-hub` root,
   where the palette CSS variables are not in scope.
*/
import { useEffect, useRef, useState } from 'react';
import { Icon } from './HubShell';
import { useFocusTrap } from '../hooks/useFocusTrap';
import Spinner from '../components/Spinner';
import { C } from '../uiPalette';
import { useTooltip } from '../components/Tooltip';
import { renameSelectionRange } from './documentSelection.js';
import MotionPresence from '../components/MotionPresence.jsx';
import DialogCard from '../components/DialogCard.jsx';
import ButtonGroup from '../components/ButtonGroup.jsx';
import { DIALOG_FIELD_STYLE, DIALOG_LABEL_STYLE } from '../components/DialogCard.jsx';
import { failureWords } from '../utils/failureWords.js';
import { searchKey } from '../utils/searchText.js';
import { isPhoneLayout } from '../utils/layoutMode.js';
import ClearSearch from '../components/ClearSearch.jsx';


const overlay = {
  position: 'fixed', inset: 0, background: C.scrim,
  display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1300,
  fontFamily: 'var(--font-ui)',
};

// What "No projects match" takes, so a search in a short list moves nothing.
const NO_MATCH_HEIGHT = 96;

export function MoveCopyModal({ open, onClose, projects = [], count = 0, onConfirm, initialMode = 'move', currentProjectId = null, itemName = '' }) {
  const tip = useTooltip();
  const [mode, setMode] = useState(initialMode); // 'move' | 'copy'
  const [destId, setDestId] = useState(null);
  const cardRef = useRef(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [query, setQuery] = useState('');
  // The list keeps the height it opened with while a search shortens it, so
  // the buttons stay under the pointer.
  const listRef = useRef(null);
  const [listHeight, setListHeight] = useState(undefined);
  const search = (value) => {
    if (!query) setListHeight(listRef.current?.offsetHeight);
    setQuery(value);
  };
  const needle = searchKey(query);
  const shownProjects = needle ? projects.filter((p) => searchKey(p.name).includes(needle)) : projects;

  const handleConfirm = async () => {
    if (!destId || submitting) return;
    if (mode === 'move' && currentProjectId != null && String(destId) === String(currentProjectId)) return;
    setSubmitting(true);
    setSubmitError('');
    try {
      await onConfirm?.(destId, mode);
      onClose?.();
    } catch (error) {
      setSubmitError(failureWords(`Couldn’t ${mode} the ${count === 1 ? 'document' : 'documents'}`, error));
    } finally {
      setSubmitting(false);
    }
  };


  // Accessibility (KAL-66): Tab stays inside the dialog, Escape closes it,
  // and focus returns to whatever opened it.
  useFocusTrap(cardRef, open, { onEscape: submitting ? undefined : onClose, avoidTextFields: isPhoneLayout() });

  // The select row has separate Move and Copy buttons (owner 2026-10-02);
  // each opens this picker already set to its own mode.
  useEffect(() => {
    if (open) { setSubmitError(''); setQuery(''); setListHeight(undefined); setMode(initialMode === 'copy' ? 'copy' : 'move'); }
  }, [open, initialMode]);

  // Closed: MotionPresence plays the exit of the last open card (motion.css).
  if (!open) return <MotionPresence open={false} />;

  return (
    <MotionPresence open>
    <div onClick={submitting ? undefined : onClose} style={overlay}>
      <div ref={cardRef} role="dialog" aria-modal="true" aria-label="Move or copy documents" onClick={(e) => e.stopPropagation()} style={{ width: 420, maxWidth: '92vw', background: C.card, border: `1px solid ${C.rule}`, borderRadius: 'var(--radius-dialog)', boxShadow: 'var(--shadow-dialog)', color: C.ink, overflow: 'hidden' }}>
        <div style={{ padding: '16px 18px 14px', borderBottom: `1px solid ${C.rule}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <div className="dialog-heading">
            <div style={{ fontSize: 11, letterSpacing: 0, color: C.muted, fontWeight: 600 }}>Move or copy</div>
            <div style={{ fontSize: 17, fontWeight: 700, letterSpacing: '-0.015em', marginTop: 4, overflowWrap: 'anywhere' }}>{count === 1 && itemName ? itemName : `${count} ${count === 1 ? 'document' : 'documents'}`}</div>
          </div>
          <button disabled={submitting} onClick={onClose} aria-label="Close" {...tip('Close')} className="hub-icon-btn"><Icon name="close" size={13} /></button>
        </div>
        <div style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <ButtonGroup
            label="Move or copy"
            fill
            value={mode}
            options={[{ value: 'move', label: 'Move', disabled: submitting }, { value: 'copy', label: 'Copy', disabled: submitting }]}
            onChange={(next) => { setMode(next); setSubmitError(''); }}
          />
          <div style={{ fontSize: 11, color: C.muted, lineHeight: 1.4 }}>
            {mode === 'move'
              ? `Moves the ${count === 1 ? 'document' : 'documents'} into the chosen project.`
              : `Copies the ${count === 1 ? 'document' : 'documents'} into the chosen project; ${count === 1 ? 'the original stays where it is' : 'originals stay where they are'}.`}
          </div>
          <input
            type="text"
            role="searchbox"
            enterKeyHint="search"
            aria-label="Search projects"
            placeholder="Search projects"
            className="dialog-prompt-input"
            value={query}
            onChange={(event) => search(event.target.value)}
            style={DIALOG_FIELD_STYLE}
          />
          {submitError && (
            <div role="alert" style={{ fontSize: 12, color: C.dangerText, lineHeight: 1.4 }}>
              {submitError}
            </div>
          )}
          <div>
            <div style={{ fontSize: 11, letterSpacing: 0, color: C.muted, fontWeight: 600, marginBottom: 8 }}>Destination project</div>
            <div ref={listRef} style={{ boxSizing: 'border-box', maxHeight: 200, minHeight: projects.length ? Math.max(NO_MATCH_HEIGHT, (query && listHeight) || 0) : undefined, overflowY: 'auto', border: `1px solid ${C.rule}`, borderRadius: 6 }}>
              {projects.length === 0 && <div style={{ padding: '12px', fontSize: 12, color: C.muted }}>No projects to move into. Make one on the Projects page first.</div>}
              {projects.length > 0 && shownProjects.length === 0 && (
                <div role="status" style={{ padding: '12px', fontSize: 12, color: C.muted }}>
                  No projects match.
                  <ClearSearch query={query} onClear={() => setQuery('')} />
                </div>
              )}
              {shownProjects.map((p, i) => {
                // Moving into the project it is already in does nothing.
                const here = mode === 'move' && currentProjectId != null && String(p.id) === String(currentProjectId);
                return (
                <button
                  type="button"
                  key={p.id}
                  disabled={here}
                  onClick={() => setDestId(p.id)}
                  aria-pressed={destId === p.id}
                  style={{
                    display: 'block', width: '100%', padding: '9px 12px', fontSize: 13,
                    cursor: here ? 'not-allowed' : 'pointer', color: here ? 'var(--text-disabled)' : C.ink, textAlign: 'left', fontFamily: 'inherit',
                    // UX 2026-09-17 (owner ruling: no warm fill on a selected thing).
                    // A destination is a ROW, so it takes the approved row cue — a
                    // surface step plus the 2px gold left edge below.
                    background: destId === p.id ? 'var(--surface-3)' : 'transparent',
                    border: 0, borderLeft: `2px solid ${destId === p.id ? C.gold : 'transparent'}`,
                    // A line between rows, so a long list doesn't run together.
                    borderTop: i ? `1px solid ${C.rule}` : 0,
                  }}
                >
                  {p.name}{here ? ' (it is here now)' : ''}
                </button>
                );
              })}
            </div>
          </div>
        </div>
        <div data-on-ground="" style={{ padding: '12px 16px', borderTop: `1px solid ${C.rule}`, background: C.deep, display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button disabled={submitting} onClick={onClose} className="hub-btn dialog-touch-pad">Cancel</button>
          <button
            disabled={!destId || submitting || (mode === 'move' && currentProjectId != null && String(destId) === String(currentProjectId))}
            onClick={handleConfirm}
            className="hub-btn hub-btn--primary dialog-touch-pad"
          >
            {/* KAL-73: ring to the left of the participle label while the batch runs. */}
            {submitting && <Spinner size={14} color="currentColor" />}
            {submitting ? (mode === 'move' ? 'Moving…' : 'Copying…') : (mode === 'move' ? 'Move here' : 'Copy here')}
          </button>
        </div>
      </div>
    </div>
    </MotionPresence>
  );
}

// #2351: "Close without saving" (plain) and Save (primary) for ConfirmModal.
function SaveChoiceButtons({ disabled, confirmLabel, saveLabel, onConfirm, onSave, onClose }) {
  return (
    <>
      <button disabled={disabled} onClick={() => { onConfirm?.(); onClose(); }} className="hub-btn dialog-touch-pad">{confirmLabel}</button>
      <button disabled={disabled} onClick={() => { onSave(); onClose(); }} className="hub-btn hub-btn--primary dialog-touch-pad">{saveLabel}</button>
    </>
  );
}

export function ConfirmModal({ open, onClose, children, title = 'Are you sure?', message = '', confirmLabel = 'Confirm', busyLabel = null, danger = false, onConfirm, saveLabel = null, onSave = null, zIndex }) {
  // KAL-73: when onConfirm returns a promise (bulk delete etc.), the modal
  // stays up with a ring + participle label until it settles. Synchronous
  // confirms keep the old close-immediately behavior — no one-frame spinner.
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) setSubmitting(false);
  }, [open]);

  const handleConfirm = async () => {
    if (submitting) return;
    const result = onConfirm && onConfirm();
    if (result && typeof result.then === 'function') {
      setSubmitting(true);
      try { await result; } catch { /* the action owns its own error toast */ }
    }
    onClose();
  };

  // The app's one dialog shell (src/components/DialogCard.jsx). Accessibility
  // (KAL-66) comes with it: Tab stays inside, Escape closes, focus returns to
  // the opener - this is the destructive confirm gate, the worst place in the
  // app to let Tab escape onto the rows being deleted.
  return (
    <DialogCard
      open={open}
      title={title}
      message={message}
      onClose={onClose}
      busy={submitting}
      zIndex={zIndex}
      footer={(
        <>
          <button disabled={submitting} onClick={onClose} className="hub-btn dialog-touch-pad">Cancel</button>
          {/* #2351: with a Save choice (close with unsaved files), Save is the
              primary button and the close-without-saving one is plain, as in
              every desktop editor's Save / Don't Save / Cancel. */}
          {saveLabel && onSave ? (
            <SaveChoiceButtons disabled={submitting} confirmLabel={confirmLabel} saveLabel={saveLabel} onConfirm={onConfirm} onSave={onSave} onClose={onClose} />
          ) : (
          /* A delete confirm is still the dialog's primary action, so it keeps
              the filled shape and only swaps gold for the destructive red
              (is-danger on PRIMARY = --danger-fill + white label). */
          <button
            disabled={submitting}
            onClick={handleConfirm}
            className={danger ? 'hub-btn hub-btn--primary is-danger dialog-touch-pad' : 'hub-btn hub-btn--primary dialog-touch-pad'}
          >
            {submitting && <Spinner size={14} color="currentColor" />}
            {submitting ? (busyLabel || `${confirmLabel}…`) : confirmLabel}
          </button>
          )}
        </>
      )}
    >
      {children}
    </DialogCard>
  );
}

export function RenameModal({ open, onClose, title = 'Rename', fieldLabel = 'Name', initialName = '', onConfirm, maxLength }) {
  const [name, setName] = useState(initialName);
  const inputRef = useRef(null);

  // The field gets the name in the SAME render that opens the dialog. It
  // used to be set from the effect below, one render late: the preselection
  // was made on the empty field and React then wrote the name in, which puts
  // the caret at the end (measured: 15,15 on "Sheet A-103.pdf").
  const [openedWith, setOpenedWith] = useState(null);
  const [saving, setSaving] = useState(false);
  // Once, as it opens: while the save runs the lists already show the new
  // name, and put the old one back if it fails. What was typed stays.
  if (open && openedWith === null) {
    setOpenedWith(initialName);
    setName(initialName);
    setSaving(false);
  } else if (!open && openedWith !== null) {
    setOpenedWith(null);
  }

  useEffect(() => {
    if (openedWith === null) return undefined;
    // Shell audit 2026-10-13 (Drawboard, Finder): the name is preselected
    // WITHOUT its ".pdf", so typing replaces the name and keeps the type.
    const [start, end] = renameSelectionRange(openedWith);
    const frame = requestAnimationFrame(() => {
      const input = inputRef.current;
      if (!input) return;
      input.focus();
      try { input.setSelectionRange(start, end); } catch { input.select(); }
    });
    return () => cancelAnimationFrame(frame);
  }, [openedWith]);

  const trimmed = name.trim();
  // Owner 2026-10-02: only a real change is saved. The same name just closes.
  const unchanged = trimmed === (openedWith || '').trim();
  // KAL-1018: the window stays up while it saves, and when it could not be
  // saved (`false`), so the name does not have to be typed again.
  const submit = async () => {
    if (!trimmed || saving) return;
    if (!unchanged) {
      const result = onConfirm?.(trimmed);
      if (typeof result?.then === 'function') {
        setSaving(true);
        const saved = await result.catch(() => false);
        setSaving(false);
        if (saved === false) return;
      }
    }
    onClose?.();
  };

  // Design review 2026-10-27: Rename was its own card with a 44px field and
  // 44px buttons on a mouse too. It now sits on the one dialog shell
  // (DialogCard: KAL-66 focus trap, Escape closes, focus goes back to the
  // opener) with the shared field, which grows to 44px on a touch screen.
  return (
    <DialogCard
      open={open}
      title={title}
      onClose={onClose}
      busy={saving}
      footer={(
        <>
          <button type="button" disabled={saving} onClick={onClose} className="hub-btn dialog-touch-pad">Cancel</button>
          <button type="button" disabled={!trimmed || unchanged || saving} aria-busy={saving || undefined} onClick={submit} className="hub-btn hub-btn--primary dialog-touch-pad" style={{ position: 'relative' }}>
            <span style={saving ? { visibility: 'hidden' } : undefined}>Save</span>
            {saving && <span style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}><Spinner size={14} color="currentColor" /></span>}
          </button>
        </>
      )}
    >
      <label style={{ display: 'block' }}>
        <span style={DIALOG_LABEL_STYLE}>{fieldLabel}</span>
        <input
          ref={inputRef}
          className="dialog-prompt-input"
          aria-label={fieldLabel}
          value={name}
          maxLength={maxLength}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              submit();
            }
          }}
          style={DIALOG_FIELD_STYLE}
        />
      </label>
    </DialogCard>
  );
}
